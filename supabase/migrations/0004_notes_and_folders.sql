-- =============================================================================
-- 0004 — Notes page + folders for the Document Vault
-- =============================================================================

-- ---------------------------------------------------------------------------
-- Notes
-- ---------------------------------------------------------------------------
create table if not exists public.notes (
  id          uuid primary key default gen_random_uuid(),
  user_id     uuid not null default auth.uid() references auth.users (id) on delete cascade,
  title       text not null default '',
  body        text not null default '',
  tags        text[] not null default '{}',
  color       text not null default 'default',
  pinned      boolean not null default false,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now(),
  constraint note_not_empty check (length(trim(title)) > 0 or length(trim(body)) > 0)
);

drop trigger if exists trg_notes_updated on public.notes;
create trigger trg_notes_updated before update on public.notes
  for each row execute function public.set_updated_at();

create index if not exists idx_notes_user_pinned on public.notes (user_id, pinned desc, updated_at desc);
create index if not exists idx_notes_tags        on public.notes using gin (tags);
create index if not exists idx_notes_search      on public.notes using gin (title gin_trgm_ops);

-- ---------------------------------------------------------------------------
-- Vault folders (one optional level of nesting: parent_id)
-- ---------------------------------------------------------------------------
create table if not exists public.vault_folders (
  id          uuid primary key default gen_random_uuid(),
  user_id     uuid not null default auth.uid() references auth.users (id) on delete cascade,
  parent_id   uuid references public.vault_folders (id) on delete cascade,
  name        text not null check (length(trim(name)) > 0),
  created_at  timestamptz not null default now(),
  unique (user_id, parent_id, name)
);
create index if not exists idx_vault_folders_user on public.vault_folders (user_id, parent_id);

-- Deleting a folder keeps the files; they fall back to "Unfiled"
alter table public.documents
  add column if not exists folder_id uuid references public.vault_folders (id) on delete set null;
create index if not exists idx_documents_folder on public.documents (folder_id);

-- ---------------------------------------------------------------------------
-- RLS — owner only, same shape as every other table
-- ---------------------------------------------------------------------------
do $$
declare t text;
begin
  foreach t in array array['notes', 'vault_folders'] loop
    execute format('alter table public.%I enable row level security', t);
    if not exists (select 1 from pg_policies where schemaname = 'public' and tablename = t and policyname = 'owner_all') then
      execute format(
        'create policy "owner_all" on public.%I for all to authenticated
           using (user_id = (select auth.uid()))
           with check (user_id = (select auth.uid()))', t);
    end if;
  end loop;
end $$;

-- A folder may only be nested under one of your own folders, one level deep
create or replace function public.assert_folder_parent()
returns trigger language plpgsql security invoker as $$
declare parent_parent uuid;
begin
  if new.parent_id is null then return new; end if;
  if new.parent_id = new.id then raise exception 'a folder cannot be its own parent'; end if;
  select parent_id into parent_parent from public.vault_folders
   where id = new.parent_id and user_id = new.user_id;
  if not found then raise exception 'parent folder not found'; end if;
  if parent_parent is not null then raise exception 'folders can only be nested one level deep'; end if;
  return new;
end $$;

drop trigger if exists trg_vault_folder_parent on public.vault_folders;
create trigger trg_vault_folder_parent before insert or update of parent_id on public.vault_folders
  for each row execute function public.assert_folder_parent();
