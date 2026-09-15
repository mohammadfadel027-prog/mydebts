/**
 * Pure money math for a dual-currency (USD / LBP) economy.
 *
 * Rules
 *  - All arithmetic runs on integer *minor units* (USD cents, whole LBP) so
 *    0.1 + 0.2 style float drift can never leak into a balance.
 *  - USD and LBP balances are kept separate. They are only combined when the
 *    caller explicitly converts with a market rate (LBP per 1 USD).
 *  - Telecom "dollars" (Alfa / Touch credit) are worth less than real USD:
 *    100 credit $ = 93.5 real $, i.e. a default rate of 0.935.
 */
import type { Currency, DebtTransaction } from "./types";

export const DEFAULT_LBP_PER_USD = 89_500;
export const DEFAULT_TELECOM_RATE = 0.935;

const MINOR_FACTOR: Record<Currency, number> = { USD: 100, LBP: 1 };

export type DualAmount = Record<Currency, number>;
export const zeroDual = (): DualAmount => ({ USD: 0, LBP: 0 });

// ---------------------------------------------------------------------------
// Rounding & minor units
// ---------------------------------------------------------------------------
export function toMinor(amount: number, currency: Currency): number {
  return Math.round(amount * MINOR_FACTOR[currency]);
}

export function fromMinor(minor: number, currency: Currency): number {
  return minor / MINOR_FACTOR[currency];
}

export function roundMoney(amount: number, currency: Currency): number {
  return fromMinor(toMinor(amount, currency), currency);
}

// ---------------------------------------------------------------------------
// Conversion
// ---------------------------------------------------------------------------
function assertRate(rate: number) {
  if (!Number.isFinite(rate) || rate <= 0) throw new RangeError(`Invalid exchange rate: ${rate}`);
}

/** LBP → USD at `lbpPerUsd` (e.g. 89,500). Rounded to cents. */
export function lbpToUsd(lbp: number, lbpPerUsd: number): number {
  assertRate(lbpPerUsd);
  return roundMoney(lbp / lbpPerUsd, "USD");
}

/** USD → LBP at `lbpPerUsd`. Rounded to whole lira. */
export function usdToLbp(usd: number, lbpPerUsd: number): number {
  assertRate(lbpPerUsd);
  return roundMoney(usd * lbpPerUsd, "LBP");
}

export function toUsd(amount: number, currency: Currency, lbpPerUsd: number): number {
  return currency === "USD" ? roundMoney(amount, "USD") : lbpToUsd(amount, lbpPerUsd);
}

/** Collapse a dual balance into a single USD figure. */
export function dualToUsd(dual: DualAmount, lbpPerUsd: number): number {
  return roundMoney(dual.USD + lbpToUsd(dual.LBP, lbpPerUsd), "USD");
}

/**
 * Telecom credit → real USD value.
 * telecomToUsd(100) === 93.5   (100 × 0.935)
 */
export function telecomToUsd(creditDollars: number, rate: number = DEFAULT_TELECOM_RATE): number {
  if (!Number.isFinite(rate) || rate <= 0 || rate > 1) throw new RangeError(`Invalid telecom rate: ${rate}`);
  // integer math: cents × rate(in 1/10000) to avoid 0.935 float artefacts
  const cents = toMinor(creditDollars, "USD");
  const rateBp = Math.round(rate * 10_000);
  return Math.round((cents * rateBp) / 10_000) / 100;
}

// ---------------------------------------------------------------------------
// Debts ledger
// ---------------------------------------------------------------------------
type LedgerTx = Pick<DebtTransaction, "id" | "direction" | "amount" | "currency" | "status" | "occurred_at"> & {
  created_at?: string;
};

/**
 * Signed effect of one transaction on "what this person owes me".
 *  receivable → +amount   payable → −amount   paid → 0 (settled)
 */
export function signedMinor(tx: LedgerTx): number {
  if (tx.status === "paid") return 0;
  const minor = toMinor(tx.amount, tx.currency);
  return tx.direction === "receivable" ? minor : -minor;
}

export function sortChronologically<T extends LedgerTx>(txs: readonly T[]): T[] {
  return [...txs].sort((a, b) => {
    const d = Date.parse(a.occurred_at) - Date.parse(b.occurred_at);
    if (d !== 0) return d;
    return (a.created_at ?? "").localeCompare(b.created_at ?? "") || a.id.localeCompare(b.id);
  });
}

export type RunningRow<T> = T & { running: DualAmount };

/**
 * Chronological running balance per currency.
 * Each row carries the cumulative USD and LBP balance *after* that row.
 * Positive = the person owes me; negative = I owe them.
 */
export function computeRunningBalance<T extends LedgerTx>(txs: readonly T[]): RunningRow<T>[] {
  const acc = { USD: 0, LBP: 0 };
  return sortChronologically(txs).map((tx) => {
    acc[tx.currency] += signedMinor(tx);
    return { ...tx, running: { USD: fromMinor(acc.USD, "USD"), LBP: fromMinor(acc.LBP, "LBP") } };
  });
}

/** Outstanding balance (pending only) of a set of transactions. */
export function outstandingBalance(txs: readonly LedgerTx[]): DualAmount {
  const acc = { USD: 0, LBP: 0 };
  for (const tx of txs) acc[tx.currency] += signedMinor(tx);
  return { USD: fromMinor(acc.USD, "USD"), LBP: fromMinor(acc.LBP, "LBP") };
}

/** Outstanding balance keyed by contact id. */
export function balancesByContact<T extends LedgerTx & { contact_id: string }>(
  txs: readonly T[],
): Map<string, DualAmount> {
  const groups = new Map<string, T[]>();
  for (const tx of txs) {
    const list = groups.get(tx.contact_id) ?? [];
    list.push(tx);
    groups.set(tx.contact_id, list);
  }
  const out = new Map<string, DualAmount>();
  for (const [id, list] of groups) out.set(id, outstandingBalance(list));
  return out;
}

export interface LedgerTotals {
  receivable: DualAmount; // pending money owed to me
  payable: DualAmount; // pending money I owe (positive numbers)
  net: DualAmount; // receivable − payable
}

export function ledgerTotals(txs: readonly LedgerTx[]): LedgerTotals {
  const r = { USD: 0, LBP: 0 };
  const p = { USD: 0, LBP: 0 };
  for (const tx of txs) {
    if (tx.status !== "pending") continue;
    const minor = toMinor(tx.amount, tx.currency);
    (tx.direction === "receivable" ? r : p)[tx.currency] += minor;
  }
  const f = (m: { USD: number; LBP: number }): DualAmount => ({
    USD: fromMinor(m.USD, "USD"),
    LBP: fromMinor(m.LBP, "LBP"),
  });
  return { receivable: f(r), payable: f(p), net: f({ USD: r.USD - p.USD, LBP: r.LBP - p.LBP }) };
}

// ---------------------------------------------------------------------------
// Expenses
// ---------------------------------------------------------------------------
export interface MonthBucket {
  month: string; // YYYY-MM
  total: DualAmount;
  byCategory: Map<string | null, DualAmount>;
  count: number;
}

export const monthKey = (isoDate: string) => isoDate.slice(0, 7);

export function aggregateExpensesByMonth(
  expenses: readonly { amount: number; currency: Currency; spent_on: string; category_id: string | null }[],
): MonthBucket[] {
  const buckets = new Map<string, { total: DualAmount; byCategory: Map<string | null, DualAmount>; count: number }>();
  for (const e of expenses) {
    const key = monthKey(e.spent_on);
    const b = buckets.get(key) ?? { total: zeroDual(), byCategory: new Map(), count: 0 };
    const minor = toMinor(e.amount, e.currency);
    b.total[e.currency] += minor;
    const cat = b.byCategory.get(e.category_id) ?? zeroDual();
    cat[e.currency] += minor;
    b.byCategory.set(e.category_id, cat);
    b.count++;
    buckets.set(key, b);
  }
  const conv = (d: DualAmount): DualAmount => ({ USD: fromMinor(d.USD, "USD"), LBP: fromMinor(d.LBP, "LBP") });
  return [...buckets.entries()]
    .sort(([a], [b]) => b.localeCompare(a))
    .map(([month, b]) => ({
      month,
      total: conv(b.total),
      byCategory: new Map([...b.byCategory].map(([k, v]) => [k, conv(v)])),
      count: b.count,
    }));
}

// ---------------------------------------------------------------------------
// Formatting & input parsing
// ---------------------------------------------------------------------------
const usdFmt = new Intl.NumberFormat("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const lbpFmt = new Intl.NumberFormat("en-US", { maximumFractionDigits: 0 });

/** $1,234.50  |  1,500,000 LBP  (sign preserved: -$20.00) */
export function formatMoney(amount: number, currency: Currency, opts: { signed?: boolean } = {}): string {
  const abs = Math.abs(amount);
  const sign = amount < 0 ? "-" : opts.signed && amount > 0 ? "+" : "";
  return currency === "USD" ? `${sign}$${usdFmt.format(abs)}` : `${sign}${lbpFmt.format(abs)} LBP`;
}

/** Compact LBP for tight UI: 1.5M LBP, 750K LBP */
export function formatLbpCompact(amount: number): string {
  return `${new Intl.NumberFormat("en-US", { notation: "compact", maximumFractionDigits: 2 }).format(amount)} LBP`;
}

/**
 * Accepts what people actually type in Lebanon:
 * "1,500,000"  "1.5m"  "750k"  "$20"  "20.5"  → number | null
 */
export function parseAmountInput(raw: string): number | null {
  const s = raw.trim().toLowerCase().replace(/[$,\s]|lbp|l\.l\.?|usd/g, "");
  const m = /^(\d+(?:\.\d+)?)([km])?$/.exec(s);
  if (!m) return null;
  const n = Number(m[1]) * (m[2] === "m" ? 1_000_000 : m[2] === "k" ? 1_000 : 1);
  return Number.isFinite(n) && n > 0 ? n : null;
}
