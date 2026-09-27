"use client";
import clsx from "clsx";
import {
  Banknote,
  Bitcoin,
  Calculator as CalculatorIcon,
  CreditCard,
  FileDown,
  History,
  Landmark,
  Plus,
  PencilLine,
  Save,
  Smartphone,
  Store,
  Trash2,
  TrendingUp,
  Wallet,
} from "lucide-react";
import Link from "next/link";
import { type ReactNode, useEffect, useMemo, useState } from "react";
import { useSettings } from "@/components/SettingsProvider";
import { Button, Card, ErrorNote, Field, Input, Modal, PageHeader, Spinner } from "@/components/ui";
import { evaluateExpression } from "@/lib/calc";
import { formatMoney, ledgerTotals, telecomToUsd } from "@/lib/finance";
import { unwrap, useMutation, useSupabaseQuery } from "@/lib/hooks";
import {
  ASSET_CHANNELS,
  CHANNEL_GROUPS,
  CUSTOM_GROUPS,
  type CustomGroup,
  type CustomRowDraft,
  channelUsdValue,
  computeJarde,
  customRowUsd,
  draftToRow,
  emptyCustomRowDraft,
  parseAmount,
  parseCustomRows,
  rowToDraft,
} from "@/lib/jarde";
import { getSupabase } from "@/lib/supabase/client";
import type { DebtTransaction, JardeSnapshot, TelecomCredit } from "@/lib/types";

const GROUP_ICON: Record<string, ReactNode> = {
  "Physical Cash": <Banknote className="size-4" />,
  "OMT Wallet": <Landmark className="size-4" />,
  "Top-Up App": <Wallet className="size-4" />,
  "Katsh Wallet": <Wallet className="size-4" />,
  "Wee Card": <CreditCard className="size-4" />,
  "iPocket Wallet": <Wallet className="size-4" />,
  Mahal: <Store className="size-4" />,
  Whish: <Wallet className="size-4" />,
  "Telecom Credits": <Smartphone className="size-4" />,
  "Crypto Exchanges": <Bitcoin className="size-4" />,
};

/** Keep raw strings while typing ("1,500,000", "12.", "-40") and parse for math. */
const toNumber = (s: string | undefined) => parseAmount(s);

export function JardeView() {
  const { settings, updateSettings } = useSettings();

  // Only people ticked "count in Jarde" on the Debts page (inner join filter)
  type JardeTx = Pick<DebtTransaction, "id" | "direction" | "amount" | "currency" | "status" | "occurred_at" | "contact_id"> & {
    contacts: { name: string } | { name: string }[] | null;
  };
  const txQ = useSupabaseQuery<JardeTx[]>((sb) =>
    sb
      .from("debt_transactions")
      .select("id,direction,amount,currency,status,occurred_at,contact_id,contacts!inner(name,include_in_jarde)")
      .eq("status", "pending")
      .eq("contacts.include_in_jarde", true),
  );
  const creditsQ = useSupabaseQuery<Pick<TelecomCredit, "id" | "person_name" | "provider" | "credit_amount">[]>((sb) =>
    sb.from("telecom_credits").select("id,person_name,provider,credit_amount").eq("include_in_jarde", true),
  );
  const snapsQ = useSupabaseQuery<JardeSnapshot[]>((sb) =>
    sb.from("jarde_snapshots").select("*").order("taken_at", { ascending: false }).limit(12),
  );

  const [raw, setRaw] = useState<Record<string, string>>({});
  const [customRows, setCustomRows] = useState<CustomRowDraft[]>([]);
  const [rateRaw, setRateRaw] = useState("");
  const [note, setNote] = useState("");
  const [savedAt, setSavedAt] = useState<string | null>(null);
  const [pdfBusy, setPdfBusy] = useState<string | null>(null);
  const [adjustingSnapshot, setAdjustingSnapshot] = useState<JardeSnapshot | null>(null);
  const [adjustmentAmount, setAdjustmentAmount] = useState("");

  // Prefill inputs from the latest snapshot once
  const [hydrated, setHydrated] = useState(false);
  useEffect(() => {
    if (hydrated || snapsQ.loading) return;
    const last = snapsQ.data?.[0];
    if (last) {
      setRaw(Object.fromEntries(Object.entries(last.balances).map(([k, v]) => [k, v ? String(v) : ""])));
      setCustomRows(parseCustomRows((last as { custom_rows?: unknown }).custom_rows).map(rowToDraft));
    }
    setHydrated(true);
  }, [hydrated, snapsQ.loading, snapsQ.data]);

  useEffect(() => setRateRaw(String(settings.lbp_per_usd)), [settings.lbp_per_usd]);

  const lbpPerUsd = toNumber(rateRaw) || settings.lbp_per_usd;
  const telecomRate = settings.telecom_rate;

  const debtTotals = useMemo(
    () => ledgerTotals((txQ.data ?? []).map((t) => ({ ...t, amount: Number(t.amount) }))),
    [txQ.data],
  );
  const telecomHeld = useMemo(
    () => (creditsQ.data ?? []).reduce((s, c) => s + Math.round(Number(c.credit_amount) * 100), 0) / 100,
    [creditsQ.data],
  );

  /** Signed balance per counted person: + they owe me, − I owe them. */
  const debtRows = useMemo(() => {
    const byId = new Map<string, { name: string; usd: number; lbp: number }>();
    for (const t of txQ.data ?? []) {
      const contact = Array.isArray(t.contacts) ? t.contacts[0] : t.contacts;
      const row = byId.get(t.contact_id) ?? { name: contact?.name ?? "Unknown", usd: 0, lbp: 0 };
      const sign = t.direction === "receivable" ? 1 : -1;
      const amount = Number(t.amount) * sign;
      if (t.currency === "USD") row.usd = Math.round((row.usd + amount) * 100) / 100;
      else row.lbp += amount;
      byId.set(t.contact_id, row);
    }
    return [...byId.values()].filter((r) => r.usd || r.lbp).sort((a, b) => a.name.localeCompare(b.name));
  }, [txQ.data]);

  const creditRows = useMemo(
    () =>
      (creditsQ.data ?? [])
        .map((c) => ({ name: c.person_name, provider: c.provider, credit: Number(c.credit_amount) }))
        .filter((c) => c.credit),
    [creditsQ.data],
  );

  const balances = useMemo(() => Object.fromEntries(ASSET_CHANNELS.map((c) => [c.key, toNumber(raw[c.key])])), [raw]);

  const result = useMemo(
    () =>
      computeJarde({
        balances,
        lbpPerUsd,
        telecomRate,
        receivables: debtTotals.receivable,
        payables: debtTotals.payable,
        telecomCreditsHeld: telecomHeld,
        customRows: customRows.map(draftToRow),
      }),
    [balances, lbpPerUsd, telecomRate, debtTotals, telecomHeld, customRows],
  );

  const save = useMutation(async () => {
    if (lbpPerUsd !== settings.lbp_per_usd) {
      const err = await updateSettings({ lbp_per_usd: lbpPerUsd });
      if (err) throw new Error(err);
    }
    unwrap(
      await getSupabase()
        .from("jarde_snapshots")
        .insert({
          lbp_per_usd: lbpPerUsd,
          telecom_rate: telecomRate,
          balances: Object.fromEntries(Object.entries(balances).filter(([, v]) => v !== 0)),
          custom_rows: customRows.map(draftToRow).filter((r) => r.label.trim() || r.usd || r.lbp),
          debt_rows: debtRows,
          credit_rows: creditRows,
          liquid_total_usd: result.liquidTotalUsd,
          net_worth_usd: result.netWorthUsd,
          note: note.trim() || null,
        }),
    );
    setNote("");
    setSavedAt(new Date().toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit" }));
    await snapsQ.reload();
  });

  const removeSnapshot = useMutation(async (id: string) => {
    if (!confirm("Delete this snapshot? The numbers in the form stay as they are.")) return;
    unwrap(await getSupabase().from("jarde_snapshots").delete().eq("id", id));
    await snapsQ.reload();
  });

  const adjustSnapshot = useMutation(async (direction: 1 | -1) => {
    if (!adjustingSnapshot) return;
    const amount = parseAmount(adjustmentAmount);
    if (amount <= 0) throw new Error("Enter an amount greater than zero.");

    const delta = Math.round(amount * 100) / 100 * direction;
    const customRows = parseCustomRows(adjustingSnapshot.custom_rows);
    customRows.push({
      id: typeof crypto !== "undefined" && crypto.randomUUID ? crypto.randomUUID() : String(Math.random()).slice(2),
      group: "others",
      label: "Manual snapshot adjustment",
      usd: delta,
      lbp: 0,
    });

    unwrap(
      await getSupabase()
        .from("jarde_snapshots")
        .update({
          custom_rows: customRows,
          liquid_total_usd: Math.round((Number(adjustingSnapshot.liquid_total_usd) + delta) * 100) / 100,
          net_worth_usd: Math.round((Number(adjustingSnapshot.net_worth_usd) + delta) * 100) / 100,
        })
        .eq("id", adjustingSnapshot.id),
    );
    setAdjustingSnapshot(null);
    setAdjustmentAmount("");
    await snapsQ.reload();
  });

  async function exportSnapshot(snap: JardeSnapshot) {
    setPdfBusy(snap.id);
    try {
      const { downloadJardeSnapshot } = await import("@/lib/pdf/jarde");
      await downloadJardeSnapshot(snap, { ownerName: settings.display_name });
    } finally {
      setPdfBusy(null);
    }
  }

  if (!hydrated) return <Spinner />;

  const prev = snapsQ.data?.[0];
  const delta = prev ? result.netWorthUsd - Number(prev.net_worth_usd) : null;
  const maxGroup = Math.max(1, ...Object.values(result.byGroupUsd).map((v) => Math.abs(v)));

  return (
    <>
      <PageHeader
        title="Jarde"
        subtitle="Count everything you hold — cash, wallets, credits, crypto — and see your real position in USD."
        actions={
          <Button onClick={() => save.run()} loading={save.pending}>
            <Save className="size-4" /> Save snapshot
          </Button>
        }
      />
      <ErrorNote error={save.error || txQ.error || creditsQ.error || snapsQ.error || removeSnapshot.error || adjustSnapshot.error} />

      <div className="grid items-start gap-6 xl:grid-cols-[1fr_380px]">
        {/* ---------------- Inputs ---------------- */}
        <div className="space-y-4">
          <Card className="flex flex-wrap items-end gap-4 p-4">
            <Field label="Market rate (LBP per $1)" className="w-48">
              <Input inputMode="numeric" value={rateRaw} onChange={(e) => setRateRaw(e.target.value)} className="font-semibold tabular-nums" />
            </Field>
            <div className="text-xs text-muted">
              <p>
                Telecom rule: <span className="font-medium text-ink">$100 credit = {formatMoney(telecomToUsd(100, telecomRate), "USD")}</span>
              </p>
              <p>
                Change in <Link href="/settings" className="text-brand-600 underline">Settings</Link>. Rate is saved with each snapshot.
              </p>
            </div>
          </Card>

          <div className="grid gap-4 md:grid-cols-2">
            {CHANNEL_GROUPS.map((group) => {
              const channels = ASSET_CHANNELS.filter((c) => c.group === group);
              return (
                <Card key={group} className="p-4">
                  <div className="mb-3 flex items-center justify-between">
                    <h3 className="flex items-center gap-2 text-sm font-semibold text-ink">
                      <span className="grid size-7 place-items-center rounded-lg bg-brand-50 text-brand-700 dark:bg-brand-950 dark:text-brand-300">
                        {GROUP_ICON[group]}
                      </span>
                      {group}
                    </h3>
                    <span className="text-sm font-semibold tabular-nums text-ink">{formatMoney(result.byGroupUsd[group] ?? 0, "USD")}</span>
                  </div>
                  <div className={clsx("grid gap-3", channels.length > 1 && "sm:grid-cols-2")}>
                    {channels.map((c) => {
                      const nominal = balances[c.key];
                      const usd = channelUsdValue(c, nominal, lbpPerUsd, telecomRate);
                      const showConv = nominal > 0 && (c.currency === "LBP" || c.valuation === "telecom");
                      return (
                        <Field key={c.key} label={c.label} hint={showConv ? `= ${formatMoney(usd, "USD")}` : undefined}>
                          <div className="relative">
                            <span className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-xs font-medium text-muted">
                              {c.currency === "USD" ? "$" : "LBP"}
                            </span>
                            <Input
                              inputMode="text"
                              placeholder="0"
                              value={raw[c.key] ?? ""}
                              onChange={(e) => setRaw((r) => ({ ...r, [c.key]: e.target.value }))}
                              onBlur={() =>
                                setRaw((r) => ({
                                  ...r,
                                  [c.key]: nominal ? nominal.toLocaleString("en-US", { maximumFractionDigits: 2 }) : "",
                                }))
                              }
                              className={clsx(
                                "text-right tabular-nums",
                                nominal < 0 && "text-rose-600",
                                c.currency === "USD" ? "pl-7" : "pl-11",
                              )}
                            />
                          </div>
                        </Field>
                      );
                    })}
                  </div>
                </Card>
              );
            })}
          </div>

          {/* Free-form tables: Others & Mahal Balance */}
          <div className="grid gap-4 md:grid-cols-2">
            {CUSTOM_GROUPS.map((g) => (
              <CustomTable
                key={g.key}
                group={g.key}
                title={g.label}
                hint={g.hint}
                rows={customRows.filter((r) => r.group === g.key)}
                totalUsd={result.customTotalsUsd[g.key]}
                lbpPerUsd={lbpPerUsd}
                onAdd={() => setCustomRows((rs) => [...rs, emptyCustomRowDraft(g.key)])}
                onChange={(id, patch) => setCustomRows((rs) => rs.map((r) => (r.id === id ? { ...r, ...patch } : r)))}
                onRemove={(id) => setCustomRows((rs) => rs.filter((r) => r.id !== id))}
              />
            ))}
          </div>

          {/* Auto-linked data */}
          <Card className="p-4">
            <h3 className="mb-1 text-sm font-semibold text-ink">Pulled automatically</h3>
            <p className="mb-3 text-xs text-muted">
              Only people and credit lines ticked &quot;count in Jarde&quot; are included — untick anyone you do not want here.
            </p>
            <div className="grid gap-3 sm:grid-cols-3">
              <AutoTile href="/debts" label="Owed to me (ticked people)" usd={result.receivablesUsd}
                detail={`${formatMoney(debtTotals.receivable.USD, "USD")} + ${formatMoney(debtTotals.receivable.LBP, "LBP")}`} tone="pos" />
              <AutoTile href="/credits" label="Telecom credit (ticked rows)" usd={result.telecomHeldUsd}
                detail={`${formatMoney(telecomHeld, "USD")} credit × ${telecomRate}`} tone="pos" />
              <AutoTile href="/debts" label="I owe (ticked people)" usd={-result.payablesUsd}
                detail={`${formatMoney(debtTotals.payable.USD, "USD")} + ${formatMoney(debtTotals.payable.LBP, "LBP")}`} tone="neg" />
            </div>
          </Card>
        </div>

        {/* ---------------- Summary ---------------- */}
        <div className="space-y-4 xl:sticky xl:top-6">
          <Card className="overflow-hidden">
            <div className="bg-gradient-to-br from-brand-600 to-brand-700 p-5 text-white">
              <p className="text-xs font-medium uppercase tracking-wide text-white/75">Net worth</p>
              <p className="mt-1 text-4xl font-semibold tabular-nums">{formatMoney(result.netWorthUsd, "USD")}</p>
              {delta !== null ? (
                <p className="mt-1 flex items-center gap-1 text-xs text-white/80">
                  <TrendingUp className={clsx("size-3.5", delta < 0 && "rotate-180")} />
                  {formatMoney(delta, "USD", { signed: true })} since last snapshot
                </p>
              ) : null}
            </div>
            <dl className="divide-y divide-line text-sm">
              <Row label="Liquid & digital assets" value={formatMoney(result.liquidTotalUsd, "USD")} strong />
              <Row label="+ Receivables" value={formatMoney(result.receivablesUsd, "USD")} className="text-emerald-600" />
              <Row label="+ Telecom credit held" value={formatMoney(result.telecomHeldUsd, "USD")} className="text-emerald-600" />
              <Row label="− Payables" value={formatMoney(-result.payablesUsd, "USD")} className="text-rose-600" />
              <Row label="= Net worth" value={formatMoney(result.netWorthUsd, "USD")} strong />
            </dl>
            <div className="border-t border-line bg-subtle/50 px-4 py-3 text-xs text-muted">
              Cash-type balances before conversion:{" "}
              <span className="font-medium text-ink tabular-nums">
                {formatMoney(result.nativeTotals.USD, "USD")} + {formatMoney(result.nativeTotals.LBP, "LBP")}
              </span>
            </div>
          </Card>

          <Card className="p-4">
            <h3 className="mb-3 text-sm font-semibold text-ink">Where the money is</h3>
            <ul className="space-y-2.5">
              {Object.entries(result.byGroupUsd)
                .filter(([, v]) => v > 0)
                .sort(([, a], [, b]) => b - a)
                .map(([g, v]) => (
                  <li key={g}>
                    <div className="mb-1 flex justify-between text-xs">
                      <span className="text-muted">{g}</span>
                      <span className="font-medium tabular-nums text-ink">
                        {formatMoney(v, "USD")} · {Math.round((v / (result.liquidTotalUsd || 1)) * 100)}%
                      </span>
                    </div>
                    <div className="h-1.5 rounded-full bg-subtle">
                      <div className="h-full rounded-full bg-brand-500" style={{ width: `${Math.min(100, Math.max(0, (v / maxGroup) * 100))}%` }} />
                    </div>
                  </li>
                ))}
              {result.liquidTotalUsd === 0 ? <li className="text-xs text-muted">Enter balances to see the breakdown.</li> : null}
            </ul>
          </Card>

          <MiniCalculator />

          <Card className="p-4">
            <div className="mb-3 flex items-center justify-between">
              <h3 className="flex items-center gap-2 text-sm font-semibold text-ink">
                <History className="size-4" /> Snapshots
              </h3>
              {savedAt ? <span className="text-xs text-emerald-600">Saved {savedAt}</span> : null}
            </div>
            <Input placeholder="Note for next snapshot (optional)" value={note} onChange={(e) => setNote(e.target.value)} className="mb-3" />
            <ul className="divide-y divide-line text-sm">
              {(snapsQ.data ?? []).map((s, i, arr) => {
                const next = arr[i + 1];
                const d = next ? Number(s.net_worth_usd) - Number(next.net_worth_usd) : 0;
                return (
                  <li key={s.id} className="flex items-center justify-between gap-2 py-2">
                    <div className="min-w-0">
                      <p className="text-ink">{new Date(s.taken_at).toLocaleString("en-GB", { dateStyle: "medium", timeStyle: "short" })}</p>
                      <p className="truncate text-xs text-muted">{s.note || `@ ${Number(s.lbp_per_usd).toLocaleString()} LBP/$`}</p>
                    </div>
                    <div className="flex items-center gap-1">
                      <div className="text-right tabular-nums">
                        <p className="font-medium text-ink">{formatMoney(Number(s.net_worth_usd), "USD")}</p>
                        {next ? (
                          <p className={clsx("text-xs", d >= 0 ? "text-emerald-600" : "text-rose-600")}>{formatMoney(d, "USD", { signed: true })}</p>
                        ) : null}
                      </div>
                      <button
                        onClick={() => {
                          adjustSnapshot.setError(null);
                          setAdjustingSnapshot(s);
                          setAdjustmentAmount("");
                        }}
                        className="grid size-10 place-items-center rounded-md text-muted hover:bg-subtle hover:text-ink focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-500"
                        aria-label="Adjust snapshot amount"
                        title="Add or remove an amount from this saved snapshot"
                      >
                        <PencilLine className="size-4" />
                      </button>
                      <button
                        onClick={() => exportSnapshot(s)}
                        disabled={pdfBusy === s.id}
                        className="rounded-md p-1.5 text-muted hover:bg-subtle hover:text-ink disabled:opacity-40"
                        aria-label="Download snapshot PDF"
                        title="PDF of everything counted in this snapshot"
                      >
                        <FileDown className="size-4" />
                      </button>
                      <button
                        onClick={() => removeSnapshot.run(s.id)}
                        className="rounded-md p-1.5 text-muted hover:bg-rose-50 hover:text-rose-600"
                        aria-label="Delete snapshot"
                        title="Delete snapshot"
                      >
                        <Trash2 className="size-4" />
                      </button>
                    </div>
                  </li>
                );
              })}
              {!snapsQ.data?.length ? <li className="py-2 text-xs text-muted">No snapshots yet — save one to track progress.</li> : null}
            </ul>
          </Card>
        </div>
      </div>

      <Modal
        open={Boolean(adjustingSnapshot)}
        onClose={() => {
          setAdjustingSnapshot(null);
          setAdjustmentAmount("");
          adjustSnapshot.setError(null);
        }}
        title="Adjust saved snapshot"
      >
        {adjustingSnapshot ? (
          <form className="space-y-4" onSubmit={(e) => e.preventDefault()}>
            <p className="text-sm text-muted">
              This adjustment applies only to the snapshot from {new Date(adjustingSnapshot.taken_at).toLocaleString("en-GB", { dateStyle: "medium", timeStyle: "short" })}.
              It will be saved as a manual line in the snapshot details.
            </p>
            <Field label="Amount to adjust (USD)">
              <Input
                autoFocus
                inputMode="decimal"
                placeholder="0.00"
                value={adjustmentAmount}
                onChange={(e) => setAdjustmentAmount(e.target.value)}
              />
            </Field>
            {adjustSnapshot.error ? <ErrorNote error={adjustSnapshot.error} /> : null}
            <div className="flex flex-wrap justify-end gap-2">
              <Button type="button" variant="secondary" onClick={() => void adjustSnapshot.run(-1)} loading={adjustSnapshot.pending}>
                Remove amount
              </Button>
              <Button type="button" onClick={() => void adjustSnapshot.run(1)} loading={adjustSnapshot.pending}>
                Add amount
              </Button>
            </div>
          </form>
        ) : null}
      </Modal>
    </>
  );
}

function Row({ label, value, strong, className }: { label: string; value: string; strong?: boolean; className?: string }) {
  return (
    <div className="flex items-center justify-between px-4 py-2.5">
      <dt className={clsx(strong ? "font-medium text-ink" : "text-muted")}>{label}</dt>
      <dd className={clsx("tabular-nums", strong && "font-semibold text-ink", className)}>{value}</dd>
    </div>
  );
}

function AutoTile({ href, label, usd, detail, tone }: { href: string; label: string; usd: number; detail: string; tone: "pos" | "neg" }) {
  return (
    <Link href={href} className="rounded-xl border border-line p-3 transition hover:border-brand-500">
      <p className="text-xs text-muted">{label}</p>
      <p className={clsx("mt-1 text-lg font-semibold tabular-nums", tone === "pos" ? "text-emerald-600" : "text-rose-600")}>
        {formatMoney(usd, "USD", { signed: true })}
      </p>
      <p className="truncate text-[11px] text-muted tabular-nums">{detail}</p>
    </Link>
  );
}

// ---------------------------------------------------------------------------
// Free-form table: name a line, give it USD and/or LBP, delete when done with it
// ---------------------------------------------------------------------------
function CustomTable({
  group,
  title,
  hint,
  rows,
  totalUsd,
  lbpPerUsd,
  onAdd,
  onChange,
  onRemove,
}: {
  group: CustomGroup;
  title: string;
  hint: string;
  rows: CustomRowDraft[];
  totalUsd: number;
  lbpPerUsd: number;
  onAdd: () => void;
  onChange: (id: string, patch: Partial<CustomRowDraft>) => void;
  onRemove: (id: string) => void;
}) {
  return (
    <Card className="p-4">
      <div className="mb-3 flex items-center justify-between">
        <h3 className="flex items-center gap-2 text-sm font-semibold text-ink">
          <span className="grid size-7 place-items-center rounded-lg bg-brand-50 text-brand-700 dark:bg-brand-950 dark:text-brand-300">
            {group === "mahal" ? <Store className="size-4" /> : <Wallet className="size-4" />}
          </span>
          {title}
        </h3>
        <span className="text-sm font-semibold tabular-nums text-ink">{formatMoney(totalUsd, "USD")}</span>
      </div>

      {rows.length ? (
        <>
          <div className="mb-1 grid grid-cols-[1fr_90px_110px_28px] gap-2 px-1 text-[10px] font-medium uppercase tracking-wide text-muted">
            <span>Name</span>
            <span className="text-right">USD</span>
            <span className="text-right">LBP</span>
            <span />
          </div>
          <ul className="space-y-2">
            {rows.map((r) => (
              <li key={r.id} className="grid grid-cols-[1fr_90px_110px_28px] items-center gap-2">
                <Input
                  value={r.label}
                  onChange={(e) => onChange(r.id, { label: e.target.value })}
                  placeholder="What is it?"
                  className="h-9"
                />
                <Input
                  inputMode="text"
                  value={r.usd}
                  onChange={(e) => onChange(r.id, { usd: e.target.value })}
                  placeholder="0"
                  className={clsx("h-9 text-right tabular-nums", parseAmount(r.usd) < 0 && "text-rose-600")}
                />
                <Input
                  inputMode="text"
                  value={r.lbp}
                  onChange={(e) => onChange(r.id, { lbp: e.target.value })}
                  placeholder="0"
                  className={clsx("h-9 text-right tabular-nums", parseAmount(r.lbp) < 0 && "text-rose-600")}
                />
                <button
                  onClick={() => onRemove(r.id)}
                  className="grid size-7 place-items-center rounded-md text-muted hover:bg-rose-50 hover:text-rose-600"
                  aria-label={`Remove ${r.label || "row"}`}
                >
                  <Trash2 className="size-4" />
                </button>
              </li>
            ))}
          </ul>
          <p className="mt-2 px-1 text-[11px] text-muted">
            {rows.length} line{rows.length > 1 ? "s" : ""} ·{" "}
            {rows
              .filter((r) => parseAmount(r.lbp))
              .map((r) => `${r.label || "—"}: ${formatMoney(customRowUsd(draftToRow(r), lbpPerUsd), "USD")}`)
              .join(" · ") || "LBP converted at the rate above"}
          </p>
        </>
      ) : (
        <p className="px-1 py-3 text-xs text-muted">{hint}</p>
      )}

      <Button variant="secondary" size="sm" className="mt-3 w-full" onClick={onAdd}>
        <Plus className="size-4" /> Add line
      </Button>
    </Card>
  );
}

// ---------------------------------------------------------------------------
// Pocket calculator — type an expression or tap the keys
// ---------------------------------------------------------------------------
const CALC_KEYS = ["7", "8", "9", "/", "4", "5", "6", "*", "1", "2", "3", "-", "0", ".", "%", "+"] as const;

function MiniCalculator() {
  const [expr, setExpr] = useState("");
  const [history, setHistory] = useState<string[]>([]);
  const live = evaluateExpression(expr);

  function equals() {
    if (live === null) return;
    setHistory((h) => [`${expr} = ${live.toLocaleString("en-US", { maximumFractionDigits: 6 })}`, ...h].slice(0, 4));
    setExpr(String(live));
  }

  return (
    <Card className="p-4">
      <h3 className="mb-3 flex items-center gap-2 text-sm font-semibold text-ink">
        <CalculatorIcon className="size-4" /> Calculator
      </h3>
      <Input
        value={expr}
        onChange={(e) => setExpr(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === "Enter") {
            e.preventDefault();
            equals();
          }
        }}
        placeholder="e.g. 1,200,000/89500"
        className="text-right text-lg font-semibold tabular-nums"
        aria-label="Calculator expression"
      />
      <p className="mt-1 h-5 text-right text-sm tabular-nums text-muted">
        {expr && live !== null ? `= ${live.toLocaleString("en-US", { maximumFractionDigits: 6 })}` : expr ? "…" : ""}
      </p>

      <div className="mt-2 grid grid-cols-4 gap-1.5">
        {CALC_KEYS.map((k) => (
          <button
            key={k}
            onClick={() => setExpr((v) => v + k)}
            className={clsx(
              "h-10 rounded-lg text-sm font-medium transition",
              /[0-9.]/.test(k) ? "bg-subtle text-ink hover:bg-line" : "bg-brand-50 text-brand-700 hover:bg-brand-100 dark:bg-brand-950 dark:text-brand-300",
            )}
          >
            {k === "*" ? "×" : k === "/" ? "÷" : k}
          </button>
        ))}
        <button onClick={() => setExpr("")} className="h-10 rounded-lg bg-subtle text-sm font-medium text-muted hover:text-ink">
          C
        </button>
        <button onClick={() => setExpr((v) => v.slice(0, -1))} className="h-10 rounded-lg bg-subtle text-sm font-medium text-muted hover:text-ink">
          ⌫
        </button>
        <button
          onClick={equals}
          disabled={live === null}
          className="col-span-2 h-10 rounded-lg bg-brand-600 text-sm font-semibold text-white hover:bg-brand-700 disabled:opacity-40"
        >
          =
        </button>
      </div>

      {history.length ? (
        <ul className="mt-3 space-y-0.5 border-t border-line pt-2 text-[11px] tabular-nums text-muted">
          {history.map((h, i) => (
            <li key={i} className="truncate">
              {h}
            </li>
          ))}
        </ul>
      ) : null}
    </Card>
  );
}
