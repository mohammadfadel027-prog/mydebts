-- =============================================================================
-- MyDebts — personal finance & task manager for Lebanon
-- Supabase / PostgreSQL 15+ schema
--
-- Conventions
--   * Every row belongs to auth.users via user_id and is protected by RLS.
--   * Money is numeric(20,2). USD uses cents; LBP is stored in whole lira
--     (the .00 is always zero) so a single column type serves both currencies.
--   * USD and LBP are NEVER summed together in the DB. Conversion happens in
--     the app using the user's configurable market rate (user_settings).
-- =============================================================================

create extension if not exists "pgcrypto";
create extension if not exists "pg_trgm";

-- ---------------------------------------------------------------------------
-- Enums
-- ---------------------------------------------------------------------------
create type currency_code     as enum ('USD', 'LBP');
create type debt_direction    as enum ('receivable', 'payable');   -- owed to me / I owe
create type debt_status       as enum ('pending', 'paid');
create type task_priority     as enum ('low', 'medium', 'high', 'urgent');
create type telecom_provider  as enum ('alfa', 'touch');
create type credit_kind       as enum ('owed', 'stored');          -- owed to me / parked in their line

-- ---------------------------------------------------------------------------
-- Shared trigger: keep updated_at fresh
-- ---------------------------------------------------------------------------
create or replace function public.set_updated_at()
returns trigger language plpgsql as $$
begin
  new.updated_at := now();
  return new;
end $$;

-- ---------------------------------------------------------------------------
-- user_settings — one row per user (exchange rate, telecom rate)
-- ---------------------------------------------------------------------------
create table public.user_settings (
  user_id        uuid primary key references auth.users (id) on delete cascade,
  lbp_per_usd    numeric(12,2) not null default 89500 check (lbp_per_usd > 0),
  telecom_rate   numeric(6,4)  not null default 0.9350 check (telecom_rate > 0 and telecom_rate <= 1),
  display_name   text,
  created_at     timestamptz not null default now(),
  updated_at     timestamptz not null default now()
);
create trigger trg_user_settings_updated before update on public.user_settings
  for each row execute function public.set_updated_at();

-- ---------------------------------------------------------------------------
-- PAGE 1 — Debts & Receivables
-- ---------------------------------------------------------------------------
create table public.contacts (
  id          uuid primary key default gen_random_uuid(),
  user_id     uuid not null default auth.uid() references auth.users (id) on delete cascade,
  name        text not null check (length(trim(name)) > 0),
  phone       text,               -- international format, e.g. 96170123456
  notes       text,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now(),
  unique (user_id, name)
);
create trigger trg_contacts_updated before update on public.contacts
  for each row execute function public.set_updated_at();

create table public.debt_transactions (
  id           uuid primary key default gen_random_uuid(),
  user_id      uuid not null default auth.uid() references auth.users (id) on delete cascade,
  contact_id   uuid not null references public.contacts (id) on delete cascade,
  direction    debt_direction not null,
  amount       numeric(20,2) not null check (amount > 0),
  currency     currency_code  not null,
  description  text,
  occurred_at  timestamptz not null default now(),   -- date + time of the transaction
  status       debt_status not null default 'pending',
  paid_at      timestamptz,
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now(),
  constraint lbp_whole_lira check (currency <> 'LBP' or amount = trunc(amount)),
  constraint paid_at_matches_status check ((status = 'paid') = (paid_at is not null))
);
create trigger trg_debt_tx_updated before update on public.debt_transactions
  for each row execute function public.set_updated_at();

create index idx_debt_tx_user_contact_time on public.debt_transactions (user_id, contact_id, occurred_at);
create index idx_debt_tx_user_pending     on public.debt_transactions (user_id, direction, currency)
  where status = 'pending';

-- Outstanding balance per contact & currency (+ = they owe me, − = I owe them)
create view public.contact_balances with (security_invoker = true) as
select
  c.user_id,
  c.id   as contact_id,
  c.name,
  c.phone,
  coalesce(sum(case when t.status = 'pending' and t.currency = 'USD'
                    then case t.direction when 'receivable' then t.amount else -t.amount end end), 0) as balance_usd,
  coalesce(sum(case when t.status = 'pending' and t.currency = 'LBP'
                    then case t.direction when 'receivable' then t.amount else -t.amount end end), 0) as balance_lbp,
  count(t.id) filter (where t.status = 'pending') as pending_count,
  max(t.occurred_at) as last_activity
from public.contacts c
left join public.debt_transactions t on t.contact_id = c.id
group by c.user_id, c.id, c.name, c.phone;

-- ---------------------------------------------------------------------------
-- PAGE 2 — Monthly Expenses
-- ---------------------------------------------------------------------------
create table public.expense_categories (
  id          uuid primary key default gen_random_uuid(),
  user_id     uuid not null default auth.uid() references auth.users (id) on delete cascade,
  name        text not null,
  color       text not null default '#64748b',
  created_at  timestamptz not null default now(),
  unique (user_id, name)
);

-- Templates for things that repeat every month (rent, generator, internet…)
create table public.recurring_expenses (
  id            uuid primary key default gen_random_uuid(),
  user_id       uuid not null default auth.uid() references auth.users (id) on delete cascade,
  category_id   uuid references public.expense_categories (id) on delete set null,
  title         text not null,
  amount        numeric(20,2) not null check (amount > 0),
  currency      currency_code not null,
  day_of_month  smallint not null default 1 check (day_of_month between 1 and 28),
  active        boolean not null default true,
  created_at    timestamptz not null default now()
);

create table public.expenses (
  id            uuid primary key default gen_random_uuid(),
  user_id       uuid not null default auth.uid() references auth.users (id) on delete cascade,
  category_id   uuid references public.expense_categories (id) on delete set null,
  recurring_id  uuid references public.recurring_expenses (id) on delete set null,
  title         text not null,
  amount        numeric(20,2) not null check (amount > 0),
  currency      currency_code not null,
  spent_on      date not null default current_date,
  notes         text,
  created_at    timestamptz not null default now(),
  constraint lbp_whole_lira check (currency <> 'LBP' or amount = trunc(amount))
);
create index idx_expenses_user_date on public.expenses (user_id, spent_on desc);
create index idx_expenses_category  on public.expenses (category_id);
-- A recurring template can only be materialised once per calendar month
create unique index uq_expenses_recurring_month
  on public.expenses (recurring_id, date_trunc('month', spent_on::timestamp))
  where recurring_id is not null;

-- ---------------------------------------------------------------------------
-- PAGE 3 — To-Do
-- ---------------------------------------------------------------------------
create table public.tasks (
  id            uuid primary key default gen_random_uuid(),
  user_id       uuid not null default auth.uid() references auth.users (id) on delete cascade,
  title         text not null,
  notes         text,
  category      text,
  tags          text[] not null default '{}',
  priority      task_priority not null default 'medium',
  due_date      date,
  completed     boolean not null default false,
  completed_at  timestamptz,
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now()
);
create trigger trg_tasks_updated before update on public.tasks
  for each row execute function public.set_updated_at();
create index idx_tasks_user_status_due on public.tasks (user_id, completed, due_date nulls last);
create index idx_tasks_tags on public.tasks using gin (tags);

-- ---------------------------------------------------------------------------
-- PAGE 4 — Document & Image Vault (metadata; bytes live in Storage bucket "vault")
-- ---------------------------------------------------------------------------
create table public.documents (
  id            uuid primary key default gen_random_uuid(),
  user_id       uuid not null default auth.uid() references auth.users (id) on delete cascade,
  title         text not null,
  category      text not null default 'Other',
  tags          text[] not null default '{}',
  storage_path  text not null unique,     -- "<user_id>/<uuid>-<filename>"
  mime_type     text not null,
  size_bytes    bigint not null check (size_bytes > 0),
  notes         text,
  created_at    timestamptz not null default now()
);
create index idx_documents_user_created on public.documents (user_id, created_at desc);
create index idx_documents_tags         on public.documents using gin (tags);
create index idx_documents_title_trgm   on public.documents using gin (title gin_trgm_ops);  -- fast ILIKE '%term%'

-- ---------------------------------------------------------------------------
-- PAGE 5 — "Jarde" snapshots (inventory of liquid & digital assets over time)
-- balances: { "cash_usd": 1200, "cash_lbp": 4500000, "alfa_credit": 50, ... }
-- ---------------------------------------------------------------------------
create table public.jarde_snapshots (
  id                uuid primary key default gen_random_uuid(),
  user_id           uuid not null default auth.uid() references auth.users (id) on delete cascade,
  taken_at          timestamptz not null default now(),
  lbp_per_usd       numeric(12,2) not null check (lbp_per_usd > 0),
  telecom_rate      numeric(6,4)  not null,
  balances          jsonb not null default '{}'::jsonb check (jsonb_typeof(balances) = 'object'),
  liquid_total_usd  numeric(20,2) not null,   -- denormalised for fast history charts
  net_worth_usd     numeric(20,2) not null,
  note              text
);
create index idx_jarde_user_taken on public.jarde_snapshots (user_id, taken_at desc);

-- ---------------------------------------------------------------------------
-- PAGE 6 — Telecom credit tracking (Alfa / Touch)
-- ---------------------------------------------------------------------------
create table public.telecom_credits (
  id              uuid primary key default gen_random_uuid(),
  user_id         uuid not null default auth.uid() references auth.users (id) on delete cascade,
  person_name     text not null,
  provider        telecom_provider not null,
  kind            credit_kind not null default 'owed',
  credit_amount   numeric(12,2) not null check (credit_amount >= 0),  -- in telecom "$" units
  notes           text,
  last_updated    timestamptz not null default now(),
  created_at      timestamptz not null default now()
);
create index idx_telecom_user_provider on public.telecom_credits (user_id, provider);

-- ---------------------------------------------------------------------------
-- Row Level Security — owner-only access on every table
-- ---------------------------------------------------------------------------
do $$
declare t text;
begin
  foreach t in array array[
    'user_settings','contacts','debt_transactions','expense_categories',
    'recurring_expenses','expenses','tasks','documents','jarde_snapshots','telecom_credits'
  ] loop
    execute format('alter table public.%I enable row level security', t);
    execute format(
      'create policy "owner_all" on public.%I for all to authenticated
         using (user_id = (select auth.uid()))
         with check (user_id = (select auth.uid()))', t);
  end loop;
end $$;

-- A debt transaction may only point at one of the caller's own contacts
create or replace function public.assert_contact_owner()
returns trigger language plpgsql security invoker as $$
begin
  if not exists (select 1 from public.contacts where id = new.contact_id and user_id = new.user_id) then
    raise exception 'contact % does not belong to user', new.contact_id;
  end if;
  return new;
end $$;
create trigger trg_debt_tx_contact_owner before insert or update of contact_id on public.debt_transactions
  for each row execute function public.assert_contact_owner();

-- ---------------------------------------------------------------------------
-- New-user bootstrap: settings row + default expense categories
-- ---------------------------------------------------------------------------
create or replace function public.handle_new_user()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  insert into public.user_settings (user_id) values (new.id) on conflict do nothing;
  insert into public.expense_categories (user_id, name, color) values
    (new.id, 'Utilities',     '#0ea5e9'),
    (new.id, 'Rent',          '#8b5cf6'),
    (new.id, 'Generator',     '#f59e0b'),
    (new.id, 'Groceries',     '#22c55e'),
    (new.id, 'Personal',      '#ec4899'),
    (new.id, 'Subscriptions', '#6366f1'),
    (new.id, 'Transport',     '#14b8a6'),
    (new.id, 'Other',         '#64748b')
  on conflict do nothing;
  return new;
end $$;

create trigger on_auth_user_created after insert on auth.users
  for each row execute function public.handle_new_user();

-- ---------------------------------------------------------------------------
-- Storage — private "vault" bucket, files namespaced by user id folder
-- ---------------------------------------------------------------------------
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('vault', 'vault', false, 26214400,  -- 25 MB
        array['image/jpeg','image/png','image/webp','image/heic','application/pdf',
              'application/msword',
              'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
              'application/vnd.ms-excel',
              'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
              'text/plain'])
on conflict (id) do nothing;

create policy "vault_owner_select" on storage.objects for select to authenticated
  using (bucket_id = 'vault' and (storage.foldername(name))[1] = (select auth.uid())::text);
create policy "vault_owner_insert" on storage.objects for insert to authenticated
  with check (bucket_id = 'vault' and (storage.foldername(name))[1] = (select auth.uid())::text);
create policy "vault_owner_update" on storage.objects for update to authenticated
  using (bucket_id = 'vault' and (storage.foldername(name))[1] = (select auth.uid())::text);
create policy "vault_owner_delete" on storage.objects for delete to authenticated
  using (bucket_id = 'vault' and (storage.foldername(name))[1] = (select auth.uid())::text);
