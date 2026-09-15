"use client";
import clsx from "clsx";
import { CalendarClock, Pencil, Plus, Receipt, Repeat, Search, Trash2 } from "lucide-react";
import { type FormEvent, useEffect, useMemo, useState } from "react";
import { useSettings } from "@/components/SettingsProvider";
import {
  Button,
  Card,
  CurrencySwitch,
  EmptyState,
  ErrorNote,
  Field,
  Input,
  Modal,
  PageHeader,
  Segmented,
  Select,
  Spinner,
  StatCard,
  Textarea,
} from "@/components/ui";
import { aggregateExpensesByMonth, dualToUsd, formatMoney, parseAmountInput, roundMoney, zeroDual } from "@/lib/finance";
import { todayIso, unwrap, useMutation, useSupabaseQuery } from "@/lib/hooks";
import { getSupabase } from "@/lib/supabase/client";
import type { Currency, Expense, ExpenseCategory, RecurringExpense } from "@/lib/types";

// ---- month helpers (all string based, no timezone surprises) ---------------
const pad = (n: number) => String(n).padStart(2, "0");
const addMonths = (ym: string, delta: number) => {
  const [y, m] = ym.split("-").map(Number);
  const d = new Date(Date.UTC(y, m - 1 + delta, 1));
  return `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}`;
};
const monthEnd = (ym: string) => {
  const [y, m] = ym.split("-").map(Number);
  return `${ym}-${pad(new Date(Date.UTC(y, m, 0)).getUTCDate())}`;
};
const monthLabel = (ym: string) =>
  new Date(`${ym}-01T00:00:00`).toLocaleDateString("en-GB", { month: "long", year: "numeric" });

export function ExpensesView() {
  const { settings } = useSettings();
  const rate = settings.lbp_per_usd;

  const [mode, setMode] = useState<"month" | "range">("month");
  const [month, setMonth] = useState(todayIso().slice(0, 7));
  const [from, setFrom] = useState(`${todayIso().slice(0, 7)}-01`);
  const [to, setTo] = useState(todayIso());
  const [categoryFilter, setCategoryFilter] = useState("");
  const [search, setSearch] = useState("");
  const [modal, setModal] = useState<{ open: boolean; editing?: Expense | null }>({ open: false });
  const [recurringOpen, setRecurringOpen] = useState(false);

  // Month mode loads 12 months back so the breakdown table has history.
  const qFrom = mode === "month" ? `${addMonths(month, -11)}-01` : from;
  const qTo = mode === "month" ? monthEnd(month) : to;

  const catsQ = useSupabaseQuery<ExpenseCategory[]>((sb) => sb.from("expense_categories").select("id,name,color").order("name"));
  const expQ = useSupabaseQuery<Expense[]>(
    (sb) => sb.from("expenses").select("*").gte("spent_on", qFrom).lte("spent_on", qTo).order("spent_on", { ascending: false }),
    [qFrom, qTo],
  );
  const recQ = useSupabaseQuery<RecurringExpense[]>((sb) => sb.from("recurring_expenses").select("*").order("title"));

  const categories = useMemo(() => catsQ.data ?? [], [catsQ.data]);
  const catById = useMemo(() => new Map(categories.map((c) => [c.id, c])), [categories]);
  const all = useMemo(() => (expQ.data ?? []).map((e) => ({ ...e, amount: Number(e.amount) })), [expQ.data]);

  const inView = useMemo(() => {
    const s = search.trim().toLowerCase();
    return all.filter(
      (e) =>
        (mode === "range" || e.spent_on.startsWith(month)) &&
        (!categoryFilter || e.category_id === categoryFilter) &&
        (!s || e.title.toLowerCase().includes(s) || e.notes?.toLowerCase().includes(s)),
    );
  }, [all, mode, month, categoryFilter, search]);

  const viewTotal = useMemo(() => aggregateExpensesByMonth(inView.map((e) => ({ ...e, spent_on: "0000-00" }))), [inView]);
  const total = viewTotal[0]?.total ?? zeroDual();
  const byCategory = [...(viewTotal[0]?.byCategory ?? new Map())]
    .map(([id, amt]) => ({ id, amt, usd: dualToUsd(amt, rate), cat: id ? catById.get(id) : undefined }))
    .sort((a, b) => b.usd - a.usd);
  const monthly = useMemo(
    () => aggregateExpensesByMonth(categoryFilter ? all.filter((e) => e.category_id === categoryFilter) : all),
    [all, categoryFilter],
  );
  const maxMonthUsd = Math.max(1, ...monthly.map((m) => dualToUsd(m.total, rate)));

  // Recurring templates not yet materialised for the selected month
  const pendingRecurring = useMemo(() => {
    const done = new Set(all.filter((e) => e.recurring_id && e.spent_on.startsWith(month)).map((e) => e.recurring_id));
    return (recQ.data ?? []).filter((r) => r.active && !done.has(r.id));
  }, [all, recQ.data, month]);

  const generate = useMutation(async () => {
    const rows = pendingRecurring.map((r) => ({
      title: r.title,
      amount: r.amount,
      currency: r.currency,
      category_id: r.category_id,
      recurring_id: r.id,
      spent_on: `${month}-${pad(r.day_of_month)}`,
    }));
    const res = await getSupabase().from("expenses").insert(rows);
    if (res.error && res.error.code !== "23505") throw new Error(res.error.message); // unique = already generated
    await expQ.reload();
  });

  const remove = useMutation(async (e: Expense) => {
    if (!confirm(`Delete "${e.title}"?`)) return;
    unwrap(await getSupabase().from("expenses").delete().eq("id", e.id));
    await expQ.reload();
  });

  return (
    <>
      <PageHeader
        title="Monthly Expenses"
        subtitle="Daily spending and monthly bills, totalled per currency."
        actions={
          <>
            <Button variant="secondary" onClick={() => setRecurringOpen(true)}>
              <Repeat className="size-4" /> Recurring
            </Button>
            <Button onClick={() => setModal({ open: true, editing: null })}>
              <Plus className="size-4" /> Expense
            </Button>
          </>
        }
      />

      {/* Filters */}
      <Card className="mb-4 flex flex-wrap items-end gap-3 p-3">
        <Segmented
          value={mode}
          onChange={setMode}
          options={[
            { value: "month", label: "Month" },
            { value: "range", label: "Date range" },
          ]}
        />
        {mode === "month" ? (
          <div className="flex items-center gap-1">
            <Button variant="ghost" size="icon" onClick={() => setMonth(addMonths(month, -1))} aria-label="Previous month">
              ‹
            </Button>
            <Input type="month" value={month} onChange={(e) => e.target.value && setMonth(e.target.value)} className="w-44" />
            <Button variant="ghost" size="icon" onClick={() => setMonth(addMonths(month, 1))} aria-label="Next month">
              ›
            </Button>
          </div>
        ) : (
          <div className="flex items-center gap-2">
            <Input type="date" value={from} max={to} onChange={(e) => setFrom(e.target.value)} className="w-40" />
            <span className="text-muted">→</span>
            <Input type="date" value={to} min={from} onChange={(e) => setTo(e.target.value)} className="w-40" />
          </div>
        )}
        <Select value={categoryFilter} onChange={(e) => setCategoryFilter(e.target.value)} className="w-44">
          <option value="">All categories</option>
          {categories.map((c) => (
            <option key={c.id} value={c.id}>
              {c.name}
            </option>
          ))}
        </Select>
        <div className="relative min-w-40 flex-1">
          <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted" />
          <Input className="pl-9" placeholder="Search" value={search} onChange={(e) => setSearch(e.target.value)} />
        </div>
      </Card>

      {mode === "month" && pendingRecurring.length > 0 ? (
        <Card className="mb-4 flex flex-wrap items-center justify-between gap-3 border-brand-500/40 bg-brand-50/60 p-3 dark:bg-brand-950/30">
          <p className="flex items-center gap-2 text-sm text-ink">
            <CalendarClock className="size-4 text-brand-600" />
            {pendingRecurring.length} recurring bill{pendingRecurring.length > 1 ? "s" : ""} not yet added for {monthLabel(month)}:{" "}
            <span className="text-muted">{pendingRecurring.map((r) => r.title).join(", ")}</span>
          </p>
          <Button size="sm" onClick={() => generate.run()} loading={generate.pending}>
            Add them
          </Button>
        </Card>
      ) : null}

      <div className="mb-6 grid gap-3 sm:grid-cols-3">
        <StatCard label={mode === "month" ? `${monthLabel(month)} · USD` : "Range · USD"}>
          <p className="text-2xl font-semibold tabular-nums text-ink">{formatMoney(total.USD, "USD")}</p>
        </StatCard>
        <StatCard label="LBP">
          <p className="text-2xl font-semibold tabular-nums text-ink">{formatMoney(total.LBP, "LBP")}</p>
        </StatCard>
        <StatCard label="Combined" tone="brand">
          <p className="text-2xl font-semibold tabular-nums">{formatMoney(dualToUsd(total, rate), "USD")}</p>
          <p className="text-xs text-white/75">
            {inView.length} expenses · @ {rate.toLocaleString()} LBP/$
          </p>
        </StatCard>
      </div>

      <ErrorNote error={expQ.error || catsQ.error || remove.error || generate.error} />

      <div className="grid items-start gap-4 lg:grid-cols-[1fr_340px]">
        {/* List */}
        <Card className="overflow-hidden">
          {expQ.loading && !expQ.data ? (
            <Spinner />
          ) : !inView.length ? (
            <EmptyState icon={<Receipt className="size-6" />} title="No expenses in this period" />
          ) : (
            <ul className="divide-y divide-line">
              {inView.map((e) => {
                const cat = e.category_id ? catById.get(e.category_id) : undefined;
                return (
                  <li key={e.id} className="flex items-center gap-3 px-4 py-3">
                    <div
                      className="grid size-10 shrink-0 place-items-center rounded-xl text-xs font-semibold text-white"
                      style={{ background: cat?.color ?? "#64748b" }}
                    >
                      {new Date(`${e.spent_on}T00:00:00`).getDate()}
                    </div>
                    <div className="min-w-0 flex-1">
                      <p className="flex items-center gap-1.5 truncate text-sm font-medium text-ink">
                        {e.title}
                        {e.recurring_id ? <Repeat className="size-3 text-muted" aria-label="Recurring" /> : null}
                      </p>
                      <p className="truncate text-xs text-muted">
                        {cat?.name ?? "Uncategorised"} ·{" "}
                        {new Date(`${e.spent_on}T00:00:00`).toLocaleDateString("en-GB", { day: "2-digit", month: "short" })}
                        {e.notes ? ` · ${e.notes}` : ""}
                      </p>
                    </div>
                    <p className="text-right text-sm font-semibold tabular-nums text-ink">{formatMoney(e.amount, e.currency)}</p>
                    <div className="flex gap-0.5">
                      <button onClick={() => setModal({ open: true, editing: e })} className="rounded-md p-1.5 text-muted hover:bg-subtle hover:text-ink" aria-label="Edit">
                        <Pencil className="size-4" />
                      </button>
                      <button onClick={() => remove.run(e)} className="rounded-md p-1.5 text-muted hover:bg-rose-50 hover:text-rose-600" aria-label="Delete">
                        <Trash2 className="size-4" />
                      </button>
                    </div>
                  </li>
                );
              })}
            </ul>
          )}
        </Card>

        <div className="space-y-4">
          {/* Category breakdown */}
          <Card className="p-4">
            <h3 className="mb-3 text-sm font-semibold text-ink">By category</h3>
            <ul className="space-y-3">
              {byCategory.map(({ id, amt, usd, cat }) => (
                <li key={id ?? "none"}>
                  <div className="mb-1 flex items-baseline justify-between gap-2 text-xs">
                    <span className="flex items-center gap-1.5 text-ink">
                      <span className="size-2 rounded-full" style={{ background: cat?.color ?? "#64748b" }} />
                      {cat?.name ?? "Uncategorised"}
                    </span>
                    <span className="text-right tabular-nums text-muted">
                      {amt.USD ? formatMoney(amt.USD, "USD") : ""}
                      {amt.USD && amt.LBP ? " + " : ""}
                      {amt.LBP ? formatMoney(amt.LBP, "LBP") : ""}
                    </span>
                  </div>
                  <div className="h-1.5 rounded-full bg-subtle">
                    <div
                      className="h-full rounded-full"
                      style={{ width: `${(usd / (dualToUsd(total, rate) || 1)) * 100}%`, background: cat?.color ?? "#64748b" }}
                    />
                  </div>
                </li>
              ))}
              {!byCategory.length ? <li className="text-xs text-muted">Nothing yet.</li> : null}
            </ul>
          </Card>

          {/* Monthly breakdown */}
          <Card className="p-4">
            <h3 className="mb-3 text-sm font-semibold text-ink">Monthly breakdown</h3>
            <ul className="space-y-2">
              {monthly.map((m) => {
                const usd = dualToUsd(m.total, rate);
                return (
                  <li key={m.month}>
                    <button
                      onClick={() => {
                        setMode("month");
                        setMonth(m.month);
                      }}
                      className={clsx("w-full rounded-lg px-2 py-1.5 text-left hover:bg-subtle", mode === "month" && m.month === month && "bg-subtle")}
                    >
                      <div className="flex justify-between text-xs">
                        <span className="font-medium text-ink">{monthLabel(m.month)}</span>
                        <span className="tabular-nums text-ink">{formatMoney(usd, "USD")}</span>
                      </div>
                      <div className="mt-1 h-1 rounded-full bg-subtle">
                        <div className="h-full rounded-full bg-brand-500" style={{ width: `${(usd / maxMonthUsd) * 100}%` }} />
                      </div>
                      <p className="mt-0.5 text-[11px] tabular-nums text-muted">
                        {formatMoney(m.total.USD, "USD")} · {formatMoney(m.total.LBP, "LBP")}
                      </p>
                    </button>
                  </li>
                );
              })}
            </ul>
          </Card>
        </div>
      </div>

      <ExpenseForm
        open={modal.open}
        editing={modal.editing}
        categories={categories}
        onClose={() => setModal({ open: false })}
        onSaved={() => void expQ.reload()}
      />
      <RecurringManager
        open={recurringOpen}
        onClose={() => setRecurringOpen(false)}
        items={recQ.data ?? []}
        categories={categories}
        onChanged={() => void recQ.reload()}
      />
    </>
  );
}

// ---------------------------------------------------------------------------
function ExpenseForm({
  open,
  editing,
  categories,
  onClose,
  onSaved,
}: {
  open: boolean;
  editing?: Expense | null;
  categories: ExpenseCategory[];
  onClose: () => void;
  onSaved: () => void;
}) {
  const [title, setTitle] = useState("");
  const [amountRaw, setAmountRaw] = useState("");
  const [currency, setCurrency] = useState<Currency>("USD");
  const [categoryId, setCategoryId] = useState("");
  const [spentOn, setSpentOn] = useState(todayIso());
  const [notes, setNotes] = useState("");

  useEffect(() => {
    if (!open) return;
    setTitle(editing?.title ?? "");
    setAmountRaw(editing ? String(editing.amount) : "");
    setCurrency(editing?.currency ?? "USD");
    setCategoryId(editing?.category_id ?? "");
    setSpentOn(editing?.spent_on ?? todayIso());
    setNotes(editing?.notes ?? "");
  }, [open, editing]);

  const parsed = parseAmountInput(amountRaw);
  const save = useMutation(async () => {
    if (parsed === null) throw new Error("Enter a valid amount.");
    const payload = {
      title: title.trim(),
      amount: roundMoney(parsed, currency),
      currency,
      category_id: categoryId || null,
      spent_on: spentOn,
      notes: notes.trim() || null,
    };
    const sb = getSupabase();
    unwrap(editing ? await sb.from("expenses").update(payload).eq("id", editing.id) : await sb.from("expenses").insert(payload));
    onSaved();
    onClose();
  });

  return (
    <Modal open={open} onClose={onClose} title={editing ? "Edit expense" : "New expense"}>
      <form
        className="space-y-4"
        onSubmit={(e: FormEvent) => {
          e.preventDefault();
          void save.run();
        }}
      >
        <Field label="What">
          <Input autoFocus required value={title} onChange={(e) => setTitle(e.target.value)} placeholder="Generator subscription, groceries…" />
        </Field>
        <div className="grid grid-cols-[1fr_auto] items-end gap-3">
          <Field label="Amount" hint={parsed !== null ? formatMoney(roundMoney(parsed, currency), currency) : "Shortcuts: 500k, 1.2m"}>
            <Input required inputMode="decimal" value={amountRaw} onChange={(e) => setAmountRaw(e.target.value)} className="text-lg font-semibold tabular-nums" />
          </Field>
          <div className="pb-6">
            <CurrencySwitch value={currency} onChange={setCurrency} />
          </div>
        </div>
        <div className="grid grid-cols-2 gap-3">
          <Field label="Category">
            <Select value={categoryId} onChange={(e) => setCategoryId(e.target.value)}>
              <option value="">Uncategorised</option>
              {categories.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
            </Select>
          </Field>
          <Field label="Date">
            <Input type="date" required value={spentOn} onChange={(e) => setSpentOn(e.target.value)} />
          </Field>
        </div>
        <Field label="Notes">
          <Textarea value={notes} onChange={(e) => setNotes(e.target.value)} />
        </Field>
        <ErrorNote error={save.error} />
        <div className="flex justify-end gap-2">
          <Button type="button" variant="secondary" onClick={onClose}>
            Cancel
          </Button>
          <Button type="submit" loading={save.pending}>
            Save
          </Button>
        </div>
      </form>
    </Modal>
  );
}

// ---------------------------------------------------------------------------
function RecurringManager({
  open,
  onClose,
  items,
  categories,
  onChanged,
}: {
  open: boolean;
  onClose: () => void;
  items: RecurringExpense[];
  categories: ExpenseCategory[];
  onChanged: () => void;
}) {
  const [title, setTitle] = useState("");
  const [amountRaw, setAmountRaw] = useState("");
  const [currency, setCurrency] = useState<Currency>("USD");
  const [categoryId, setCategoryId] = useState("");
  const [day, setDay] = useState("1");

  const add = useMutation(async () => {
    const parsed = parseAmountInput(amountRaw);
    if (parsed === null) throw new Error("Enter a valid amount.");
    unwrap(
      await getSupabase()
        .from("recurring_expenses")
        .insert({
          title: title.trim(),
          amount: roundMoney(parsed, currency),
          currency,
          category_id: categoryId || null,
          day_of_month: Math.min(28, Math.max(1, Number(day) || 1)),
        }),
    );
    setTitle("");
    setAmountRaw("");
    onChanged();
  });

  const toggle = useMutation(async (r: RecurringExpense) => {
    unwrap(await getSupabase().from("recurring_expenses").update({ active: !r.active }).eq("id", r.id));
    onChanged();
  });

  const remove = useMutation(async (r: RecurringExpense) => {
    if (!confirm(`Delete recurring "${r.title}"? Past expenses stay.`)) return;
    unwrap(await getSupabase().from("recurring_expenses").delete().eq("id", r.id));
    onChanged();
  });

  return (
    <Modal open={open} onClose={onClose} title="Recurring monthly bills" wide>
      <form
        className="mb-5 grid items-end gap-3 sm:grid-cols-[1.5fr_1fr_auto_1fr_80px_auto]"
        onSubmit={(e) => {
          e.preventDefault();
          void add.run();
        }}
      >
        <Field label="Title">
          <Input required value={title} onChange={(e) => setTitle(e.target.value)} placeholder="Rent" />
        </Field>
        <Field label="Amount">
          <Input required inputMode="decimal" value={amountRaw} onChange={(e) => setAmountRaw(e.target.value)} />
        </Field>
        <CurrencySwitch value={currency} onChange={setCurrency} />
        <Field label="Category">
          <Select value={categoryId} onChange={(e) => setCategoryId(e.target.value)}>
            <option value="">—</option>
            {categories.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name}
              </option>
            ))}
          </Select>
        </Field>
        <Field label="Day">
          <Input type="number" min={1} max={28} value={day} onChange={(e) => setDay(e.target.value)} />
        </Field>
        <Button type="submit" loading={add.pending}>
          <Plus className="size-4" />
        </Button>
      </form>
      <ErrorNote error={add.error || toggle.error || remove.error} />
      <ul className="divide-y divide-line rounded-xl border border-line">
        {items.map((r) => (
          <li key={r.id} className={clsx("flex items-center gap-3 px-4 py-2.5 text-sm", !r.active && "opacity-50")}>
            <input type="checkbox" checked={r.active} onChange={() => toggle.run(r)} className="size-4 accent-brand-600" aria-label="Active" />
            <span className="flex-1 font-medium text-ink">{r.title}</span>
            <span className="text-xs text-muted">day {r.day_of_month}</span>
            <span className="w-32 text-right font-semibold tabular-nums text-ink">{formatMoney(Number(r.amount), r.currency)}</span>
            <button onClick={() => remove.run(r)} className="rounded-md p-1.5 text-muted hover:text-rose-600" aria-label="Delete">
              <Trash2 className="size-4" />
            </button>
          </li>
        ))}
        {!items.length ? <li className="p-4 text-center text-sm text-muted">No recurring bills yet (rent, internet, generator…)</li> : null}
      </ul>
    </Modal>
  );
}
