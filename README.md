# MyDebts — Personal Finance & Tasks for Lebanon

Dual-currency (USD / LBP) debts ledger, expenses, "Jarde" asset dashboard, Alfa/Touch credit tracker,
to-do list and private document vault.

## Tech stack

| Layer      | Choice                                    | Why                                                                     |
| ---------- | ----------------------------------------- | ----------------------------------------------------------------------- |
| Framework  | **Next.js 16 (App Router)** + React 19    | File-based routing, server auth guard in `proxy.ts`, easy Vercel deploy |
| Styling    | **Tailwind CSS v4**                       | CSS-first tokens (`globals.css`), automatic dark mode                   |
| Backend    | **Supabase** (Postgres + Auth + Storage)  | No custom API server: Row Level Security makes the browser client safe  |
| PDF        | **jsPDF + jspdf-autotable** (lazy-loaded) | ~300 KB, loaded only when you click "Export PDF"                        |
| Icons      | lucide-react                              |                                                                         |
| Tests      | Vitest (pure money math)                  |                                                                         |

## Architecture

```
Browser (React client components)
  │  supabase-js (anon/publishable key + user JWT)
  ▼
Supabase ─ Auth (email/password, PKCE)
         ─ Postgres  (RLS: user_id = auth.uid() on every table)
         ─ Storage   (private "vault" bucket, folder = user id)

Next.js server
  proxy.ts            → refreshes auth cookie, redirects signed-out users to /login
  (app)/layout.tsx    → server-side getUser(), wraps pages in SettingsProvider + AppShell
  auth/callback       → exchanges email-confirmation code for a session
```

```
src/
├─ proxy.ts                      auth guard (Next 16 replacement for middleware.ts)
├─ app/
│  ├─ login/                     sign in / sign up
│  ├─ auth/callback/route.ts
│  └─ (app)/                     authenticated area
│     ├─ debts/                  Page 1 — ledger, running balance, PDF, WhatsApp
│     ├─ expenses/               Page 2 — monthly view, categories, recurring bills
│     ├─ todos/                  Page 3
│     ├─ vault/                  Page 4
│     ├─ jarde/                  Page 5 — asset inventory & net worth
│     ├─ credits/                Page 6 — Alfa / Touch credits
│     └─ settings/               exchange rate, telecom rate, name
├─ components/                   ui.tsx (design system), AppShell, SettingsProvider
└─ lib/
   ├─ finance.ts                 ★ money math (minor units, conversions, running balance)
   ├─ jarde.ts                   ★ asset channel config + net-worth calculation
   ├─ whatsapp.ts                ★ Lebanese phone normalisation + wa.me links
   ├─ pdf/statement.ts           ★ PDF statements
   ├─ finance.test.ts            unit tests for all of the above
   ├─ hooks.ts                   useSupabaseQuery / useMutation
   └─ supabase/                  browser, server & proxy clients
```

## Setup

1. Create a project at [supabase.com](https://supabase.com).
2. **SQL Editor** → paste and run `supabase/migrations/0001_init.sql`
   (or `supabase db push` with the Supabase CLI).
3. `cp .env.example .env.local` and fill in the URL + publishable (anon) key.
4. Supabase → **Authentication → URL Configuration**: set Site URL to `http://localhost:3000`
   and add `http://localhost:3000/auth/callback` (plus your production URL) to Redirect URLs.
5. Install and run:

```bash
npm install
npm run dev
```

```bash
npm test
```

## Money rules (see `src/lib/finance.ts`)

| Rule | Formula |
| --- | --- |
| Storage | `numeric(20,2)`; LBP constrained to whole lira |
| Arithmetic | integers only — USD in cents, LBP in lira |
| Signed debt effect | receivable → `+amount`, payable → `−amount`, paid → `0` |
| Running balance | chronological cumulative sum of signed effect, **per currency** |
| LBP → USD | `round(lbp / lbpPerUsd, 2)` (rate is user-configurable, default 89,500) |
| Telecom credit | `realUsd = round(credit × 0.935, 2)` → **$100 credit = $93.50** |
| Liquid assets | Σ cash channels (LBP converted) + Σ telecom channels × rate |
| Net worth | liquid + receivables(USD) + telecom credit held by others × rate − payables(USD) |

USD and LBP debts are **never merged** in the ledger — someone who borrowed 2,000,000 LBP owes lira, not
dollars at today's rate. "≈ USD" figures are shown only as a guide.

## Customising

- **Add/remove a wallet on Jarde:** edit `ASSET_CHANNELS` in `src/lib/jarde.ts` (e.g. add Whish Money).
  Balances are stored as JSON, so no migration is needed.
- **Expense categories:** seeded on signup by the `handle_new_user` trigger; add more in the
  `expense_categories` table.

## Admin panel (`/admin`)

Visible only to users whose `user_settings.is_admin` is true. It lists every account and can
create users, set a password (shown once so you can pass it on), suspend/re-activate access and
grant admin rights. It needs `SUPABASE_SERVICE_ROLE_KEY` in the server environment.

Passwords are stored by Supabase as bcrypt hashes and cannot be read back by anyone — the panel
deliberately never stores a readable copy. "Knowing" a password means setting it yourself.

Grant yourself admin once:

```sql
update public.user_settings set is_admin = true
where user_id = (select id from auth.users where email = 'you@example.com');
```

## Private Telegram debt bot

The bot uses this app's existing Supabase ledger. It supports adding a receivable/payable in USD or LBP,
viewing open customer balances and totals by currency, and sending a customer's full transaction statement
as a PDF. Only the Telegram numeric user ID in `TELEGRAM_OWNER_ID` can use it; requests also require the
webhook secret Telegram sends in its request header.

1. Create a bot with Telegram's `@BotFather`; set `TELEGRAM_BOT_TOKEN` in `.env.local` and in the production
   hosting environment. Keep this token private.
2. Set `TELEGRAM_OWNER_ID` to your numeric Telegram user ID and `SUPABASE_OWNER_USER_ID` to the UUID of the
   Supabase account whose ledger the bot should use. Set `TELEGRAM_WEBHOOK_SECRET` to a random string of
   32+ letters/numbers/underscores (Telegram accepts 1–256 characters from that set).
3. Run `supabase/migrations/0007_telegram_bot.sql` in the Supabase SQL Editor.
4. Deploy the app to a public HTTPS URL, then register the webhook by POSTing to
   `https://api.telegram.org/bot<TOKEN>/setWebhook` with JSON `{ "url": "https://YOUR_HOST/api/telegram/webhook",
   "secret_token": "YOUR_WEBHOOK_SECRET" }`.
5. Open the bot chat and send `/start`.

Telegram session state is stored in a server-only table with no client RLS policies. The route checks the
Telegram owner ID before performing ledger operations and checks Telegram's webhook secret on each update.

## Known limitations

- jsPDF's built-in Helvetica can't draw Arabic script. If contact names or descriptions are in Arabic,
  embed a font such as Noto Naskh Arabic with `doc.addFileToVFS` + `doc.addFont` in `lib/pdf/statement.ts`.
- A partial repayment is recorded by editing the amount or by adding an opposite-direction entry.
- WhatsApp links open the app with the message pre-filled; the user still taps **Send**.
