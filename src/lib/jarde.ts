/**
 * "Jarde" = full inventory of what I hold right now, valued in USD.
 *
 *   Liquid assets   = Σ channel balances (LBP converted at market rate,
 *                     telecom credit × telecom rate)
 *   Net worth       = Liquid assets
 *                   + pending receivables (Debts page, USD + LBP→USD)
 *                   + telecom credit held by others (Credits page × rate)
 *                   − pending payables
 */
import type { Currency } from "./types";
import { type DualAmount, lbpToUsd, roundMoney, telecomToUsd, toMinor, fromMinor } from "./finance";

export type ChannelValuation = "cash" | "telecom";

export interface AssetChannel {
  key: string; // key inside jarde_snapshots.balances
  group: string; // card the input is rendered in
  label: string;
  currency: Currency;
  valuation: ChannelValuation;
}

/** Add / remove a wallet here — the UI and totals follow automatically. */
export const ASSET_CHANNELS: AssetChannel[] = [
  { key: "cash_usd", group: "Physical Cash", label: "Cash USD", currency: "USD", valuation: "cash" },
  { key: "cash_lbp", group: "Physical Cash", label: "Cash LBP", currency: "LBP", valuation: "cash" },
  { key: "omt_usd", group: "OMT Wallet", label: "OMT USD", currency: "USD", valuation: "cash" },
  { key: "omt_lbp", group: "OMT Wallet", label: "OMT LBP", currency: "LBP", valuation: "cash" },
  { key: "topup_usd", group: "Top-Up App", label: "Top-Up USD", currency: "USD", valuation: "cash" },
  { key: "topup_lbp", group: "Top-Up App", label: "Top-Up LBP", currency: "LBP", valuation: "cash" },
  { key: "katsh_usd", group: "Katsh Wallet", label: "Katsh USD", currency: "USD", valuation: "cash" },
  { key: "katsh_lbp", group: "Katsh Wallet", label: "Katsh LBP", currency: "LBP", valuation: "cash" },
  { key: "wee_usd", group: "Wee Card", label: "Wee USD", currency: "USD", valuation: "cash" },
  { key: "wee_lbp", group: "Wee Card", label: "Wee LBP", currency: "LBP", valuation: "cash" },
  { key: "mahal_usd", group: "Mahal", label: "Mahal USD", currency: "USD", valuation: "cash" },
  { key: "mahal_lbp", group: "Mahal", label: "Mahal LBP", currency: "LBP", valuation: "cash" },
  { key: "whish_usd", group: "Whish", label: "Whish USD", currency: "USD", valuation: "cash" },
  { key: "whish_lbp", group: "Whish", label: "Whish LBP", currency: "LBP", valuation: "cash" },
  { key: "ipocket_usd", group: "iPocket Wallet", label: "iPocket USD", currency: "USD", valuation: "cash" },
  { key: "ipocket_lbp", group: "iPocket Wallet", label: "iPocket LBP", currency: "LBP", valuation: "cash" },
  { key: "alfa_credit", group: "Telecom Credits", label: "Alfa credit $", currency: "USD", valuation: "telecom" },
  { key: "touch_credit", group: "Telecom Credits", label: "Touch credit $", currency: "USD", valuation: "telecom" },
  { key: "binance_usd", group: "Crypto Exchanges", label: "Binance (USDT)", currency: "USD", valuation: "cash" },
  { key: "mexc_usd", group: "Crypto Exchanges", label: "MEXC (USDT)", currency: "USD", valuation: "cash" },
];

export const CHANNEL_GROUPS = [...new Set(ASSET_CHANNELS.map((c) => c.group))];

/**
 * Free-form rows the user types on the Jarde page: "Others" and "Mahal Balance".
 * Each row carries its own label and may hold a USD amount, an LBP amount, or both.
 */
export type CustomGroup = "others" | "mahal";
export const CUSTOM_GROUPS: { key: CustomGroup; label: string; hint: string }[] = [
  { key: "others", label: "Others", hint: "Anything not covered above" },
  { key: "mahal", label: "Mahal Balance", hint: "Balances held at the shop" },
];

export interface CustomRow {
  id: string;
  group: CustomGroup;
  label: string;
  usd: number;
  lbp: number;
}

/** UI-side row: amounts stay as typed text so "-", "1." and "1,200.5" all survive. */
export interface CustomRowDraft {
  id: string;
  group: CustomGroup;
  label: string;
  usd: string;
  lbp: string;
}

/** "1,200.5" → 1200.5 · "-" → 0 · "" → 0. Accepts decimals and negatives. */
export function parseAmount(text: string | number | null | undefined): number {
  if (typeof text === "number") return Number.isFinite(text) ? text : 0;
  const n = Number(String(text ?? "").replace(/[,\s]/g, ""));
  return Number.isFinite(n) ? n : 0;
}

export const draftToRow = (d: CustomRowDraft): CustomRow => ({
  id: d.id,
  group: d.group,
  label: d.label,
  usd: parseAmount(d.usd),
  lbp: parseAmount(d.lbp),
});

export const rowToDraft = (r: CustomRow): CustomRowDraft => ({
  id: r.id,
  group: r.group,
  label: r.label,
  usd: r.usd ? String(r.usd) : "",
  lbp: r.lbp ? String(r.lbp) : "",
});

export const emptyCustomRowDraft = (group: CustomGroup): CustomRowDraft => ({
  id: typeof crypto !== "undefined" && crypto.randomUUID ? crypto.randomUUID() : String(Math.random()).slice(2),
  group,
  label: "",
  usd: "",
  lbp: "",
});

export const emptyCustomRow = (group: CustomGroup): CustomRow => ({
  id: typeof crypto !== "undefined" && crypto.randomUUID ? crypto.randomUUID() : String(Math.random()).slice(2),
  group,
  label: "",
  usd: 0,
  lbp: 0,
});

/** Tolerant parse of whatever is stored in jarde_snapshots.custom_rows. */
export function parseCustomRows(raw: unknown): CustomRow[] {
  if (!Array.isArray(raw)) return [];
  return raw.flatMap((r) => {
    if (!r || typeof r !== "object") return [];
    const o = r as Record<string, unknown>;
    const group = o.group === "mahal" ? "mahal" : "others";
    return [
      {
        id: typeof o.id === "string" ? o.id : emptyCustomRow(group).id,
        group,
        label: typeof o.label === "string" ? o.label : "",
        usd: Number(o.usd) || 0,
        lbp: Number(o.lbp) || 0,
      },
    ];
  });
}

export const customRowUsd = (row: CustomRow, lbpPerUsd: number) =>
  roundMoney(roundMoney(row.usd || 0, "USD") + lbpToUsd(row.lbp || 0, lbpPerUsd), "USD");

export interface JardeInput {
  balances: Record<string, number | undefined>;
  lbpPerUsd: number;
  telecomRate: number;
  receivables: DualAmount; // from Debts page (pending, positive)
  payables: DualAmount; // from Debts page (pending, positive)
  telecomCreditsHeld: number; // Σ credit $ on Credits page (nominal)
  customRows?: CustomRow[]; // Others / Mahal Balance
}

export interface JardeLine {
  channel: AssetChannel;
  nominal: number;
  usdValue: number;
}

export interface JardeResult {
  lines: JardeLine[];
  customTotalsUsd: Record<CustomGroup, number>;
  byGroupUsd: Record<string, number>;
  nativeTotals: DualAmount; // cash-type channels only, before conversion
  liquidTotalUsd: number;
  receivablesUsd: number;
  telecomHeldUsd: number;
  payablesUsd: number;
  netWorthUsd: number;
}

export function channelUsdValue(c: AssetChannel, nominal: number, lbpPerUsd: number, telecomRate: number): number {
  if (!nominal || !Number.isFinite(nominal)) return 0;
  if (c.valuation === "telecom") return telecomToUsd(nominal, telecomRate);
  return c.currency === "LBP" ? lbpToUsd(nominal, lbpPerUsd) : roundMoney(nominal, "USD");
}

export function computeJarde(input: JardeInput): JardeResult {
  const { balances, lbpPerUsd, telecomRate } = input;
  const lines: JardeLine[] = ASSET_CHANNELS.map((channel) => {
    const nominal = Number(balances[channel.key]) || 0;
    return { channel, nominal, usdValue: channelUsdValue(channel, nominal, lbpPerUsd, telecomRate) };
  });

  const cents = (usd: number) => toMinor(usd, "USD");
  const byGroupCents: Record<string, number> = {};
  const native = { USD: 0, LBP: 0 };
  let liquidCents = 0;
  for (const l of lines) {
    byGroupCents[l.channel.group] = (byGroupCents[l.channel.group] ?? 0) + cents(l.usdValue);
    liquidCents += cents(l.usdValue);
    if (l.channel.valuation === "cash") native[l.channel.currency] += toMinor(l.nominal, l.channel.currency);
  }

  // Free-form rows count as liquid assets, grouped under their own headings
  const customTotalsCents: Record<CustomGroup, number> = { others: 0, mahal: 0 };
  for (const row of input.customRows ?? []) {
    const usd = customRowUsd(row, lbpPerUsd);
    customTotalsCents[row.group] += cents(usd);
    liquidCents += cents(usd);
    native.USD += toMinor(row.usd || 0, "USD");
    native.LBP += toMinor(row.lbp || 0, "LBP");
  }
  for (const g of CUSTOM_GROUPS) {
    if (customTotalsCents[g.key]) byGroupCents[g.label] = (byGroupCents[g.label] ?? 0) + customTotalsCents[g.key];
  }

  const receivablesUsd = roundMoney(input.receivables.USD + lbpToUsd(input.receivables.LBP, lbpPerUsd), "USD");
  const payablesUsd = roundMoney(input.payables.USD + lbpToUsd(input.payables.LBP, lbpPerUsd), "USD");
  const telecomHeldUsd = telecomToUsd(input.telecomCreditsHeld, telecomRate);
  const netCents = liquidCents + cents(receivablesUsd) + cents(telecomHeldUsd) - cents(payablesUsd);

  return {
    lines,
    customTotalsUsd: { others: customTotalsCents.others / 100, mahal: customTotalsCents.mahal / 100 },
    byGroupUsd: Object.fromEntries(Object.entries(byGroupCents).map(([g, c]) => [g, c / 100])),
    nativeTotals: { USD: fromMinor(native.USD, "USD"), LBP: fromMinor(native.LBP, "LBP") },
    liquidTotalUsd: liquidCents / 100,
    receivablesUsd,
    telecomHeldUsd,
    payablesUsd,
    netWorthUsd: netCents / 100,
  };
}
