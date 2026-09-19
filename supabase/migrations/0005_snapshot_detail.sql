-- =============================================================================
-- 0005 — remember what a Jarde snapshot was built from, so its PDF can show
--        the people and credit lines that were counted at that moment.
--   debt_rows:   [{ "name": "Rami", "usd": 250, "lbp": 2000000 }]
--   credit_rows: [{ "name": "Ali", "provider": "alfa", "credit": 25 }]
-- =============================================================================

alter table public.jarde_snapshots
  add column if not exists debt_rows   jsonb not null default '[]'::jsonb,
  add column if not exists credit_rows jsonb not null default '[]'::jsonb;

alter table public.jarde_snapshots drop constraint if exists jarde_debt_rows_is_array;
alter table public.jarde_snapshots
  add constraint jarde_debt_rows_is_array check (jsonb_typeof(debt_rows) = 'array');

alter table public.jarde_snapshots drop constraint if exists jarde_credit_rows_is_array;
alter table public.jarde_snapshots
  add constraint jarde_credit_rows_is_array check (jsonb_typeof(credit_rows) = 'array');
