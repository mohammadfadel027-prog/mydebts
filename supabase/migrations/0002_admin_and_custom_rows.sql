-- =============================================================================
-- 0002 — admin panel support + free-form Jarde rows
-- Run this in the Supabase SQL editor after 0001_init.sql
-- =============================================================================

-- ---------------------------------------------------------------------------
-- Admin flag. Grant it to yourself once with:
--   update public.user_settings set is_admin = true
--   where user_id = (select id from auth.users where email = 'you@example.com');
-- ---------------------------------------------------------------------------
alter table public.user_settings
  add column if not exists is_admin boolean not null default false;

-- A user must never be able to promote themselves: the owner_all policy allows
-- updates, so strip is_admin from what normal clients may change.
create or replace function public.protect_is_admin()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  -- service_role (admin panel / SQL editor) bypasses this; anyone else is pinned
  if current_setting('request.jwt.claims', true) is not null
     and coalesce((current_setting('request.jwt.claims', true)::jsonb ->> 'role'), '') = 'authenticated'
     and new.is_admin is distinct from old.is_admin then
    new.is_admin := old.is_admin;
  end if;
  return new;
end $$;

drop trigger if exists trg_protect_is_admin on public.user_settings;
create trigger trg_protect_is_admin before update on public.user_settings
  for each row execute function public.protect_is_admin();

-- ---------------------------------------------------------------------------
-- Free-form Jarde rows ("Others" and "Mahal Balance")
-- [{ "id": "...", "group": "others" | "mahal", "label": "Gold", "usd": 120, "lbp": 500000 }]
-- ---------------------------------------------------------------------------
alter table public.jarde_snapshots
  add column if not exists custom_rows jsonb not null default '[]'::jsonb;

alter table public.jarde_snapshots
  drop constraint if exists jarde_custom_rows_is_array;
alter table public.jarde_snapshots
  add constraint jarde_custom_rows_is_array check (jsonb_typeof(custom_rows) = 'array');
