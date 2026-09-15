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
  { key: "topup_usd", group: "Top-Up App", label: "Top-Up balance", currency: "USD", valuation: "cash" },
  { key: "katsh_usd", group: "Katsh Wallet", label: "Katsh USD", currency: "USD", valuation: "cash" },
  { key: "katsh_lbp", group: "Katsh Wallet", label: "Katsh LBP", currency: "LBP", valuation: "cash" },
  { key: "wee_usd", group: "Wee Card", label: "Wee balance", currency: "USD", valuation: "cash" },
  { key: "ipocket_usd", group: "iPocket Wallet", label: "iPocket USD", currency: "USD", valuation: "cash" },
  { key: "ipocket_lbp", group: "iPocket Wallet", label: "iPocket LBP", currency: "LBP", valuation: "cash" },
  { key: "alfa_credit", group: "Telecom Credits", label: "Alfa credit $", currency: "USD", valuation: "telecom" },
  { key: "touch_credit", group: "Telecom Credits", label: "Touch credit $", currency: "USD", valuation: "telecom" },
  { key: "binance_usd", group: "Crypto Exchanges", label: "Binance (USDT)", currency: "USD", valuation: "cash" },
  { key: "mexc_usd", group: "Crypto Exchanges", label: "MEXC (USDT)", currency: "USD", valuation: "cash" },
];

export const CHANNEL_GROUPS = [...new Set(ASSET_CHANNELS.map((c) => c.group))];

export interface JardeInput {
  balances: Record<string, number | undefined>;
  lbpPerUsd: number;
  telecomRate: number;
  receivables: DualAmount; // from Debts page (pending, positive)
  payables: DualAmount; // from Debts page (pending, positive)
  telecomCreditsHeld: number; // Σ credit $ on Credits page (nominal)
}

export interface JardeLine {
  channel: AssetChannel;
  nominal: number;
  usdValue: number;
}

export interface JardeResult {
  lines: JardeLine[];
  byGroupUsd: Record<string, number>;
  nativeTotals: DualAmount; // cash-type channels only, before conversion
  liquidTotalUsd: number;
  receivablesUsd: number;
  telecomHeldUsd: number;
  payablesUsd: number;
  netWorthUsd: number;
}

export function channelUsdValue(c: AssetChannel, nominal: number, lbpPerUsd: number, telecomRate: number): number {
  if (!nominal) return 0;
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

  const receivablesUsd = roundMoney(input.receivables.USD + lbpToUsd(input.receivables.LBP, lbpPerUsd), "USD");
  const payablesUsd = roundMoney(input.payables.USD + lbpToUsd(input.payables.LBP, lbpPerUsd), "USD");
  const telecomHeldUsd = telecomToUsd(input.telecomCreditsHeld, telecomRate);
  const netCents = liquidCents + cents(receivablesUsd) + cents(telecomHeldUsd) - cents(payablesUsd);

  return {
    lines,
    byGroupUsd: Object.fromEntries(Object.entries(byGroupCents).map(([g, c]) => [g, c / 100])),
    nativeTotals: { USD: fromMinor(native.USD, "USD"), LBP: fromMinor(native.LBP, "LBP") },
    liquidTotalUsd: liquidCents / 100,
    receivablesUsd,
    telecomHeldUsd,
    payablesUsd,
    netWorthUsd: netCents / 100,
  };
}
