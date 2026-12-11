"use client";
import clsx from "clsx";
import {
  ArrowDownLeft,
  ArrowUpRight,
  Check,
  FileDown,
  HandCoins,
  MessageCircle,
  Pencil,
  Plus,
  Scale,
  Search,
  Trash2,
  Undo2,
  UserPlus,
} from "lucide-react";
import { useMemo, useRef, useState } from "react";
import { useSettings } from "@/components/SettingsProvider";
import { Badge, Button, Card, EmptyState, ErrorNote, Input, Money, PageHeader, Segmented, Spinner, StatCard } from "@/components/ui";
import {
  type DualAmount,
  balancesByContact,
  computeRunningBalance,
  dualToUsd,
  formatMoney,
  ledgerTotals,
} from "@/lib/finance";
import { unwrap, useMutation, useSupabaseQuery } from "@/lib/hooks";
import { getSupabase } from "@/lib/supabase/client";
import type { Contact, DebtTransaction } from "@/lib/types";
import { buildReminderMessage, whatsappLink } from "@/lib/whatsapp";
import { ContactForm } from "./ContactForm";
import { TransactionForm } from "./TransactionForm";

type Filter = "all" | "owes_me" | "i_owe" | "settled";
const ZERO: DualAmount = { USD: 0, LBP: 0 };

const initials = (name: string) =>
  name
    .split(/\s+/)
    .slice(0, 2)
    .map((p) => p[0]?.toUpperCase())
    .join("");

export function DebtsView() {
  const { settings } = useSettings();
  const rate = settings.lbp_per_usd;

  const contactsQ = useSupabaseQuery<Contact[]>((sb) => sb.from("contacts").select("*").order("name"));
  const txQ = useSupabaseQuery<DebtTransaction[]>((sb) =>
    sb.from("debt_transactions").select("*").order("occurred_at", { ascending: true }),
  );

  const contacts = useMemo(() => contactsQ.data ?? [], [contactsQ.data]);
  const txs = useMemo(() => (txQ.data ?? []).map((t) => ({ ...t, amount: Number(t.amount) })), [txQ.data]);

  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [search, setSearch] = useState("");
  const [filter, setFilter] = useState<Filter>("all");
  const [contactModal, setContactModal] = useState<{ open: boolean; editing?: Contact | null }>({ open: false });
  const [txModal, setTxModal] = useState<{ open: boolean; editing?: DebtTransaction | null }>({ open: false });
  const [pdfBusy, setPdfBusy] = useState<string | null>(null);
  const detailRef = useRef<HTMLDivElement>(null);

  // ---- derived state -------------------------------------------------------
  const balances = useMemo(() => balancesByContact(txs), [txs]);
  const totals = useMemo(() => ledgerTotals(txs), [txs]);

  const visibleContacts = useMemo(() => {
    const q = search.trim().toLowerCase();
    return contacts
      .map((c) => ({ c, b: balances.get(c.id) ?? ZERO }))
      .filter(({ c }) => !q || c.name.toLowerCase().includes(q) || c.phone?.includes(q))
      .filter(({ b }) => {
        if (filter === "owes_me") return b.USD > 0 || b.LBP > 0;
        if (filter === "i_owe") return b.USD < 0 || b.LBP < 0;
        if (filter === "settled") return b.USD === 0 && b.LBP === 0;
        return b.USD !== 0 || b.LBP !== 0;
      })
      .sort((a, b) => Math.abs(dualToUsd(b.b, rate)) - Math.abs(dualToUsd(a.b, rate)) || a.c.name.localeCompare(b.c.name));
  }, [contacts, balances, search, filter, rate]);

  const selected = contacts.find((c) => c.id === selectedId) ?? null;
  const selectedTxs = useMemo(() => txs.filter((t) => t.contact_id === selectedId), [txs, selectedId]);
  // running balance is computed oldest→newest, displayed newest first
  const ledgerRows = useMemo(() => computeRunningBalance(selectedTxs).reverse(), [selectedTxs]);
  const selectedBalance = (selectedId && balances.get(selectedId)) || ZERO;

  // ---- actions -------------------------------------------------------------
  const togglePaid = useMutation(async (t: DebtTransaction) => {
    const paid = t.status !== "paid";
    unwrap(
      await getSupabase()
        .from("debt_transactions")
        .update({ status: paid ? "paid" : "pending", paid_at: paid ? new Date().toISOString() : null })
        .eq("id", t.id),
    );
    await txQ.reload();
  });

  const deleteTx = useMutation(async (t: DebtTransaction) => {
    if (!confirm(`Delete this ${formatMoney(t.amount, t.currency)} transaction?`)) return;
    unwrap(await getSupabase().from("debt_transactions").delete().eq("id", t.id));
    await txQ.reload();
  });

  const toggleJarde = useMutation(async (c: Contact) => {
    const next = !c.include_in_jarde;
    // optimistic: the checkbox flips immediately, the row is tiny
    contactsQ.setData((d) => d?.map((x) => (x.id === c.id ? { ...x, include_in_jarde: next } : x)) ?? d);
    const res = await getSupabase().from("contacts").update({ include_in_jarde: next }).eq("id", c.id);
    if (res.error) {
      await contactsQ.reload();
      throw new Error(res.error.message);
    }
  });

  const deleteContact = useMutation(async (c: Contact) => {
    if (!confirm(`Delete ${c.name} and ALL of their transactions? This cannot be undone.`)) return;
    unwrap(await getSupabase().from("contacts").delete().eq("id", c.id));
    setSelectedId(null);
    await Promise.all([contactsQ.reload(), txQ.reload()]);
  });

  async function exportStatement(c: Contact) {
    setPdfBusy(c.id);
    try {
      const { downloadContactStatement } = await import("@/lib/pdf/statement");
      await downloadContactStatement({
        contact: c,
        transactions: txs.filter((t) => t.contact_id === c.id),
        lbpPerUsd: rate,
        ownerName: settings.display_name,
      });
    } finally {
      setPdfBusy(null);
    }
  }

  async function exportSummary() {
    setPdfBusy("all");
    try {
      const { downloadLedgerSummary } = await import("@/lib/pdf/statement");
      await downloadLedgerSummary({ contacts, balances, transactions: txs, lbpPerUsd: rate, ownerName: settings.display_name });
    } finally {
      setPdfBusy(null);
    }
  }

  const reminderHref = (c: Contact) =>
    whatsappLink(c.phone, buildReminderMessage({ name: c.name.split(" ")[0], balance: balances.get(c.id) ?? ZERO, fromName: settings.display_name }));

  function select(id: string) {
    setSelectedId(id);
    // on small screens the detail panel sits below the list
    requestAnimationFrame(() => {
      if (window.innerWidth < 1024) detailRef.current?.scrollIntoView({ behavior: "smooth", block: "start" });
    });
  }

  const loading = contactsQ.loading || txQ.loading;
  const actionError = togglePaid.error || deleteTx.error || deleteContact.error || toggleJarde.error || contactsQ.error || txQ.error;

  // ---- render --------------------------------------------------------------
  return (
    <>
      <PageHeader
        title="Debts & Receivables"
        subtitle="Who owes you, who you owe — tracked separately in dollars and lira."
        actions={
          <>
            <Button variant="secondary" onClick={exportSummary} loading={pdfBusy === "all"} disabled={!txs.length}>
              <FileDown className="size-4" /> Summary PDF
            </Button>
            <Button variant="secondary" onClick={() => setContactModal({ open: true, editing: null })}>
              <UserPlus className="size-4" /> Contact
            </Button>
            <Button onClick={() => setTxModal({ open: true, editing: null })}>
              <Plus className="size-4" /> Transaction
            </Button>
          </>
        }
      />

      {/* Totals */}
      <div className="mb-6 grid gap-3 sm:grid-cols-3">
        <StatCard label="Owed to me" tone="positive" icon={<ArrowDownLeft className="size-3.5" />}>
          <DualLine usd={totals.receivable.USD} lbp={totals.receivable.LBP} />
        </StatCard>
        <StatCard label="I owe" tone="negative" icon={<ArrowUpRight className="size-3.5" />}>
          <DualLine usd={totals.payable.USD} lbp={totals.payable.LBP} />
        </StatCard>
        <StatCard label="Net position" tone="brand" icon={<Scale className="size-3.5" />}>
          <p className="text-2xl font-semibold tabular-nums">{formatMoney(dualToUsd(totals.net, rate), "USD", { signed: true })}</p>
          <p className="text-xs text-white/75 tabular-nums">
            {formatMoney(totals.net.USD, "USD", { signed: true })} · {formatMoney(totals.net.LBP, "LBP", { signed: true })} @ {rate.toLocaleString()}
          </p>
        </StatCard>
      </div>

      <ErrorNote error={actionError} />

      {loading && !contactsQ.data ? (
        <Spinner />
      ) : !contacts.length ? (
        <Card>
          <EmptyState icon={<HandCoins className="size-6" />} title="No contacts yet">
            <p className="mb-4">Record a transaction and type the person's name right in the form — the contact is created for you.</p>
            <div className="flex flex-wrap justify-center gap-2">
              <Button onClick={() => setTxModal({ open: true, editing: null })}>
                <Plus className="size-4" /> New transaction
              </Button>
              <Button variant="secondary" onClick={() => setContactModal({ open: true, editing: null })}>
                <UserPlus className="size-4" /> Add contact only
              </Button>
            </div>
          </EmptyState>
        </Card>
      ) : (
        <div className="grid items-start gap-4 lg:grid-cols-[minmax(320px,380px)_1fr]">
          {/* Contact list */}
          <Card className="overflow-hidden lg:sticky lg:top-6">
            <div className="space-y-3 border-b border-line p-3">
              <div className="relative">
                <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted" />
                <Input className="pl-9" placeholder="Search name or phone" value={search} onChange={(e) => setSearch(e.target.value)} />
              </div>
              <Segmented
                className="w-full text-xs"
                value={filter}
                onChange={setFilter}
                options={[
                  { value: "all", label: "Outstanding" },
                  { value: "owes_me", label: "Owe me" },
                  { value: "i_owe", label: "I owe" },
                  { value: "settled", label: "Settled" },
                ]}
              />
            </div>
            <ul className="max-h-[65vh] divide-y divide-line overflow-y-auto">
              {visibleContacts.map(({ c, b }) => (
                <li key={c.id}>
                  <div
                    role="button"
                    tabIndex={0}
                    onClick={() => select(c.id)}
                    onKeyDown={(e) => e.key === "Enter" && select(c.id)}
                    className={clsx(
                      "flex cursor-pointer items-center gap-3 px-3 py-3 transition",
                      selectedId === c.id ? "bg-brand-50 dark:bg-brand-950/40" : "hover:bg-subtle",
                    )}
                  >
                    <div className="grid size-10 shrink-0 place-items-center rounded-full bg-subtle text-sm font-semibold text-muted">
                      {initials(c.name)}
                    </div>
                    <div className="min-w-0 flex-1">
                      <p className="flex items-center gap-1.5 truncate text-sm font-medium text-ink">
                        <input
                          type="checkbox"
                          checked={c.include_in_jarde}
                          onClick={(e) => e.stopPropagation()}
                          onChange={() => toggleJarde.run(c)}
                          className="size-3.5 shrink-0 cursor-pointer accent-brand-600"
                          title={c.include_in_jarde ? "Counted in Jarde — untick to exclude" : "Excluded from Jarde"}
                          aria-label={`Count ${c.name} in Jarde`}
                        />
                        <span className={clsx("truncate", !c.include_in_jarde && "text-muted")}>{c.name}</span>
                      </p>
                      <p className="flex flex-wrap gap-x-2 text-xs">
                        <Money amount={b.USD} currency="USD" toned />
                        <Money amount={b.LBP} currency="LBP" toned />
                      </p>
                    </div>
                    <div className="flex shrink-0 gap-1" onClick={(e) => e.stopPropagation()}>
                      <a
                        href={reminderHref(c)}
                        target="_blank"
                        rel="noopener noreferrer"
                        title="Send WhatsApp reminder"
                        className="grid size-8 place-items-center rounded-lg text-[#25D366] hover:bg-[#25D366]/10"
                      >
                        <MessageCircle className="size-4" />
                      </a>
                      <button
                        title="Download PDF statement"
                        onClick={() => exportStatement(c)}
                        disabled={pdfBusy === c.id}
                        className="grid size-8 place-items-center rounded-lg text-muted hover:bg-subtle hover:text-ink disabled:opacity-40"
                      >
                        <FileDown className="size-4" />
                      </button>
                      <button
                        title="Delete person and all their transactions"
                        onClick={() => deleteContact.run(c)}
                        className="grid size-8 place-items-center rounded-lg text-muted hover:bg-rose-50 hover:text-rose-600"
                      >
                        <Trash2 className="size-4" />
                      </button>
                    </div>
                  </div>
                </li>
              ))}
              {!visibleContacts.length ? (
                <li className="p-6 text-center text-sm text-muted">
                  {filter === "all" ? "No outstanding balances. Settled customers are available under Settled." : "No matches."}
                </li>
              ) : null}
            </ul>
          </Card>

          {/* Detail / ledger */}
          <div ref={detailRef} className="scroll-mt-4">
            {!selected ? (
              <Card>
                <EmptyState icon={<Scale className="size-6" />} title="Select a person">
                  Their full history, running balance, PDF statement and WhatsApp reminder appear here.
                </EmptyState>
              </Card>
            ) : (
              <Card className="overflow-hidden">
                <div className="flex flex-wrap items-start justify-between gap-3 border-b border-line p-4">
                  <div>
                    <h2 className="flex flex-wrap items-center gap-2 text-lg font-semibold text-ink">
                      {selected.name}
                      {!selected.include_in_jarde ? (
                        <Badge className="bg-slate-200 text-slate-600 dark:bg-slate-800 dark:text-slate-300">Not in Jarde</Badge>
                      ) : null}
                    </h2>
                    <p className="text-xs text-muted">{selected.phone || "No phone number"}</p>
                    <label className="mt-1.5 flex w-fit cursor-pointer items-center gap-1.5 text-xs text-muted">
                      <input
                        type="checkbox"
                        checked={selected.include_in_jarde}
                        onChange={() => toggleJarde.run(selected)}
                        className="size-3.5 cursor-pointer accent-brand-600"
                      />
                      Count this balance in Jarde
                    </label>
                    <div className="mt-3 flex flex-wrap gap-2">
                      <BalancePill label="USD" value={selectedBalance.USD} currency="USD" />
                      <BalancePill label="LBP" value={selectedBalance.LBP} currency="LBP" />
                      <span className="self-center text-xs text-muted tabular-nums">
                        ≈ {formatMoney(dualToUsd(selectedBalance, rate), "USD", { signed: true })}
                      </span>
                    </div>
                  </div>
                  <div className="flex flex-wrap gap-2">
                    <a
                      href={reminderHref(selected)}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex h-8 items-center gap-1.5 rounded-lg bg-[#25D366] px-2.5 text-xs font-medium text-white shadow-sm hover:bg-[#1ebe5b]"
                    >
                      <MessageCircle className="size-4" /> Remind
                    </a>
                    <Button variant="secondary" size="sm" onClick={() => exportStatement(selected)} loading={pdfBusy === selected.id}>
                      <FileDown className="size-4" /> PDF
                    </Button>
                    <Button variant="ghost" size="sm" onClick={() => setContactModal({ open: true, editing: selected })} aria-label="Edit contact">
                      <Pencil className="size-4" />
                    </Button>
                    <Button variant="ghost" size="sm" onClick={() => deleteContact.run(selected)} aria-label="Delete contact">
                      <Trash2 className="size-4" />
                    </Button>
                    <Button size="sm" onClick={() => setTxModal({ open: true, editing: null })}>
                      <Plus className="size-4" /> Add
                    </Button>
                  </div>
                </div>

                {!ledgerRows.length ? (
                  <EmptyState title="No transactions yet">Add what they borrowed or what you owe them.</EmptyState>
                ) : (
                  <>
                    <div className="hidden grid-cols-[130px_1fr_130px_100px_150px_76px] gap-3 border-b border-line bg-subtle/60 px-4 py-2 text-[11px] font-medium uppercase tracking-wide text-muted md:grid">
                      <span>Date</span>
                      <span>Description</span>
                      <span className="text-right">Amount</span>
                      <span>Status</span>
                      <span className="text-right">Balance after</span>
                      <span />
                    </div>
                    <ul className="divide-y divide-line">
                      {ledgerRows.map((r) => {
                        const d = new Date(r.occurred_at);
                        const isPaid = r.status === "paid";
                        return (
                          <li
                            key={r.id}
                            className={clsx(
                              "grid grid-cols-[1fr_auto] items-center gap-x-3 gap-y-1 px-4 py-3 text-sm md:grid-cols-[130px_1fr_130px_100px_150px_76px]",
                              isPaid && "opacity-60",
                            )}
                          >
                            <div className="text-xs text-muted md:text-sm">
                              <span className="text-ink">{d.toLocaleDateString("en-GB", { day: "2-digit", month: "short", year: "numeric" })}</span>
                              <span className="ml-1.5 md:ml-0 md:block md:text-xs">{d.toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit" })}</span>
                            </div>
                            <div className="order-first col-span-2 min-w-0 md:order-none md:col-span-1">
                              <p className={clsx("truncate text-ink", isPaid && "line-through")}>{r.description || "—"}</p>
                              <p className="text-xs text-muted">{r.direction === "receivable" ? "They owe me" : "I owe them"}</p>
                            </div>
                            <div className="text-right font-semibold">
                              <Money amount={r.direction === "receivable" ? r.amount : -r.amount} currency={r.currency} signed toned={!isPaid} />
                            </div>
                            <div>
                              <button
                                onClick={() => togglePaid.run(r)}
                                title={isPaid ? "Mark as pending" : "Mark as paid"}
                                className="rounded-full focus-visible:outline-2 focus-visible:outline-brand-500"
                              >
                                {isPaid ? (
                                  <Badge className="bg-emerald-100 text-emerald-700 dark:bg-emerald-950 dark:text-emerald-300">
                                    <Check className="size-3" /> Paid
                                  </Badge>
                                ) : (
                                  <Badge className="bg-amber-100 text-amber-700 hover:bg-amber-200 dark:bg-amber-950 dark:text-amber-300">
                                    Pending
                                  </Badge>
                                )}
                              </button>
                            </div>
                            <div className="text-right text-xs tabular-nums leading-5">
                              <Money amount={r.running.USD} currency="USD" toned />
                              <br />
                              <Money amount={r.running.LBP} currency="LBP" toned />
                            </div>
                            <div className="flex justify-end gap-0.5">
                              <button
                                onClick={() => togglePaid.run(r)}
                                className="rounded-md p-1.5 text-muted hover:bg-subtle hover:text-ink md:hidden"
                                aria-label="Toggle paid"
                              >
                                {isPaid ? <Undo2 className="size-4" /> : <Check className="size-4" />}
                              </button>
                              <button
                                onClick={() => setTxModal({ open: true, editing: r })}
                                className="rounded-md p-1.5 text-muted hover:bg-subtle hover:text-ink"
                                aria-label="Edit"
                              >
                                <Pencil className="size-4" />
                              </button>
                              <button
                                onClick={() => deleteTx.run(r)}
                                className="rounded-md p-1.5 text-muted hover:bg-rose-50 hover:text-rose-600"
                                aria-label="Delete"
                              >
                                <Trash2 className="size-4" />
                              </button>
                            </div>
                          </li>
                        );
                      })}
                    </ul>
                  </>
                )}
              </Card>
            )}
          </div>
        </div>
      )}

      <ContactForm
        open={contactModal.open}
        editing={contactModal.editing}
        onClose={() => setContactModal({ open: false })}
        onSaved={async (c) => {
          await contactsQ.reload();
          setSelectedId(c.id);
        }}
      />
      <TransactionForm
        open={txModal.open}
        editing={txModal.editing}
        contacts={contacts}
        contactId={selectedId}
        onClose={() => setTxModal({ open: false })}
        onSaved={() => void txQ.reload()}
        onContactCreated={async (id) => {
          await contactsQ.reload();
          setSelectedId(id);
        }}
      />
    </>
  );
}

function DualLine({ usd, lbp }: { usd: number; lbp: number }) {
  return (
    <div className="tabular-nums">
      <p className="text-2xl font-semibold text-ink">{formatMoney(usd, "USD")}</p>
      <p className="text-sm text-muted">{formatMoney(lbp, "LBP")}</p>
    </div>
  );
}

function BalancePill({ label, value, currency }: { label: string; value: number; currency: "USD" | "LBP" }) {
  return (
    <span
      className={clsx(
        "inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1 text-sm font-semibold tabular-nums",
        value > 0 && "bg-emerald-50 text-emerald-700 dark:bg-emerald-950/50 dark:text-emerald-300",
        value < 0 && "bg-rose-50 text-rose-700 dark:bg-rose-950/50 dark:text-rose-300",
        value === 0 && "bg-subtle text-muted",
      )}
    >
      <span className="text-[10px] font-medium opacity-70">{label}</span>
      {formatMoney(value, currency, { signed: true })}
    </span>
  );
}
