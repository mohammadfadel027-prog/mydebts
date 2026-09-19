-- =============================================================================
-- 0003 — per-person / per-credit "count this in Jarde" switch
-- Existing rows default to true, so nothing changes until you untick something.
-- =============================================================================

alter table public.contacts
  add column if not exists include_in_jarde boolean not null default true;

alter table public.telecom_credits
  add column if not exists include_in_jarde boolean not null default true;

-- Jarde reads only the included rows, so index that path
create index if not exists idx_contacts_included
  on public.contacts (user_id) where include_in_jarde;

create index if not exists idx_telecom_included
  on public.telecom_credits (user_id) where include_in_jarde;
