-- Persistent Telegram bot conversation state. The webhook still independently
-- checks the configured Telegram owner ID before reading or writing any data.
create table if not exists public.telegram_bot_sessions (
  telegram_user_id bigint primary key,
  state jsonb not null default '{}'::jsonb,
  updated_at timestamptz not null default now()
);

alter table public.telegram_bot_sessions enable row level security;
-- No client-facing policies: only the server-side service role may access this table.
