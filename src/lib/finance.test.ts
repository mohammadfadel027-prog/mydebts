import { describe, expect, it } from "vitest";
import {
  aggregateExpensesByMonth,
  computeRunningBalance,
  formatMoney,
  lbpToUsd,
  ledgerTotals,
  outstandingBalance,
  parseAmountInput,
  telecomToUsd,
  usdToLbp,
} from "./finance";
import { computeJarde, draftToRow, parseAmount } from "./jarde";
import { buildReminderMessage, normalizeLebanesePhone, whatsappLink } from "./whatsapp";
import type { DebtTransaction } from "./types";

const tx = (p: Partial<DebtTransaction> & Pick<DebtTransaction, "id" | "amount" | "currency">): DebtTransaction => ({
  user_id: "u",
  contact_id: "c1",
  direction: "receivable",
  description: null,
  occurred_at: "2026-01-01T10:00:00Z",
  status: "pending",
  paid_at: null,
  created_at: "2026-01-01T10:00:00Z",
  ...p,
});

describe("conversion", () => {
  it("converts LBP↔USD at market rate", () => {
    expect(lbpToUsd(89_500, 89_500)).toBe(1);
    expect(lbpToUsd(1_000_000, 89_500)).toBe(11.17);
    expect(usdToLbp(20, 89_500)).toBe(1_790_000);
  });
  it("applies the telecom rule 100 credit $ = 93.5 real $", () => {
    expect(telecomToUsd(100)).toBe(93.5);
    expect(telecomToUsd(15.3)).toBe(14.31); // 14.3055 → 14.31
    expect(telecomToUsd(0.1 + 0.2)).toBe(0.28);
    expect(() => telecomToUsd(10, 1.2)).toThrow();
  });
});

describe("debts ledger", () => {
  const txs = [
    tx({ id: "3", amount: 50, currency: "USD", direction: "payable", occurred_at: "2026-01-03T09:00:00Z" }),
    tx({ id: "1", amount: 100.1, currency: "USD", occurred_at: "2026-01-01T09:00:00Z" }),
    tx({ id: "2", amount: 2_000_000, currency: "LBP", occurred_at: "2026-01-02T09:00:00Z" }),
    tx({ id: "4", amount: 0.2, currency: "USD", status: "paid", paid_at: "x", occurred_at: "2026-01-04T09:00:00Z" }),
  ];

  it("computes a chronological running balance per currency", () => {
    const rows = computeRunningBalance(txs);
    expect(rows.map((r) => r.id)).toEqual(["1", "2", "3", "4"]);
    expect(rows.map((r) => r.running)).toEqual([
      { USD: 100.1, LBP: 0 },
      { USD: 100.1, LBP: 2_000_000 },
      { USD: 50.1, LBP: 2_000_000 },
      { USD: 50.1, LBP: 2_000_000 }, // paid rows don't move the balance
    ]);
  });

  it("totals pending receivables and payables", () => {
    expect(outstandingBalance(txs)).toEqual({ USD: 50.1, LBP: 2_000_000 });
    expect(ledgerTotals(txs)).toEqual({
      receivable: { USD: 100.1, LBP: 2_000_000 },
      payable: { USD: 50, LBP: 0 },
      net: { USD: 50.1, LBP: 2_000_000 },
    });
  });
});

describe("expenses", () => {
  it("aggregates per month and per currency without mixing", () => {
    const [sep, aug] = aggregateExpensesByMonth([
      { amount: 10.1, currency: "USD", spent_on: "2026-09-01", category_id: "a" },
      { amount: 20.2, currency: "USD", spent_on: "2026-09-15", category_id: "a" },
      { amount: 500_000, currency: "LBP", spent_on: "2026-09-02", category_id: null },
      { amount: 5, currency: "USD", spent_on: "2026-08-30", category_id: "b" },
    ]);
    expect(sep.month).toBe("2026-09");
    expect(sep.total).toEqual({ USD: 30.3, LBP: 500_000 });
    expect(sep.byCategory.get("a")).toEqual({ USD: 30.3, LBP: 0 });
    expect(aug.total).toEqual({ USD: 5, LBP: 0 });
  });
});

describe("jarde", () => {
  it("sums liquid assets and net worth in USD", () => {
    const r = computeJarde({
      balances: { cash_usd: 1000, cash_lbp: 8_950_000, alfa_credit: 100, binance_usd: 250.55 },
      lbpPerUsd: 89_500,
      telecomRate: 0.935,
      receivables: { USD: 300, LBP: 895_000 },
      payables: { USD: 40, LBP: 0 },
      telecomCreditsHeld: 20,
    });
    expect(r.liquidTotalUsd).toBe(1444.05); // 1000 + 100 (LBP) + 93.5 (Alfa) + 250.55
    expect(r.receivablesUsd).toBe(310);
    expect(r.telecomHeldUsd).toBe(18.7);
    expect(r.netWorthUsd).toBe(1732.75); // 1444.05 + 310 + 18.7 − 40
  });
});

describe("jarde decimals & negatives", () => {
  it("parses typed text, including negatives and decimals", () => {
    expect(parseAmount("1,200.50")).toBe(1200.5);
    expect(parseAmount("-40.25")).toBe(-40.25);
    expect(parseAmount("-")).toBe(0);
    expect(parseAmount("")).toBe(0);
    expect(parseAmount("abc")).toBe(0);
  });

  it("subtracts negative balances from the totals", () => {
    const r = computeJarde({
      balances: { cash_usd: 100.25, mahal_usd: -40.5, whish_lbp: -89_500 },
      lbpPerUsd: 89_500,
      telecomRate: 0.935,
      receivables: { USD: 0, LBP: 0 },
      payables: { USD: 0, LBP: 0 },
      telecomCreditsHeld: 0,
    });
    expect(r.liquidTotalUsd).toBe(58.75); // 100.25 − 40.50 − 1.00
    expect(r.netWorthUsd).toBe(58.75);
  });

  it("counts negative free-form rows", () => {
    const rows = [
      { id: "1", group: "mahal" as const, label: "Shop float", usd: "250.75", lbp: "" },
      { id: "2", group: "mahal" as const, label: "Owed to supplier", usd: "-100.25", lbp: "" },
    ].map(draftToRow);
    const r = computeJarde({
      balances: {},
      lbpPerUsd: 89_500,
      telecomRate: 0.935,
      receivables: { USD: 0, LBP: 0 },
      payables: { USD: 0, LBP: 0 },
      telecomCreditsHeld: 0,
      customRows: rows,
    });
    expect(r.customTotalsUsd.mahal).toBe(150.5);
    expect(r.liquidTotalUsd).toBe(150.5);
  });
});

describe("formatting & input", () => {
  it("formats money", () => {
    expect(formatMoney(1234.5, "USD")).toBe("$1,234.50");
    expect(formatMoney(-1_500_000, "LBP")).toBe("-1,500,000 LBP");
  });
  it("parses Lebanese-style amounts", () => {
    expect(parseAmountInput("1,500,000")).toBe(1_500_000);
    expect(parseAmountInput("1.5m")).toBe(1_500_000);
    expect(parseAmountInput("750k")).toBe(750_000);
    expect(parseAmountInput("$20.5")).toBe(20.5);
    expect(parseAmountInput("abc")).toBeNull();
  });
});

describe("whatsapp", () => {
  it("normalises Lebanese numbers", () => {
    expect(normalizeLebanesePhone("03 123 456")).toBe("9613123456");
    expect(normalizeLebanesePhone("+961 70 123 456")).toBe("96170123456");
    expect(normalizeLebanesePhone("0096176123456")).toBe("96176123456");
    expect(normalizeLebanesePhone("12")).toBeNull();
  });
  it("builds a wa.me deep link with both currencies", () => {
    const msg = buildReminderMessage({ name: "Rami", balance: { USD: 120, LBP: 3_000_000 } });
    expect(msg).toContain("$120.00");
    expect(msg).toContain("3,000,000 LBP");
    expect(whatsappLink("70123456", msg)).toMatch(/^https:\/\/wa\.me\/96170123456\?text=/);
  });
});
