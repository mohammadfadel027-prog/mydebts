"use client";
import clsx from "clsx";
import { Pencil, Plus, Search, Smartphone, Trash2 } from "lucide-react";
import { type FormEvent, useEffect, useMemo, useState } from "react";
import { useSettings } from "@/components/SettingsProvider";
import {
  Badge,
  Button,
  Card,
  EmptyState,
  ErrorNote,
  Field,
  Input,
  Modal,
  PageHeader,
  Segmented,
  Spinner,
  StatCard,
  Textarea,
} from "@/components/ui";
import { formatMoney, parseAmountInput, roundMoney, telecomToUsd } from "@/lib/finance";
import { unwrap, useMutation, useSupabaseQuery } from "@/lib/hooks";
import { getSupabase } from "@/lib/supabase/client";
import type { CreditKind, TelecomCredit, TelecomProvider } from "@/lib/types";

const PROVIDER_STYLE: Record<TelecomProvider, string> = {
  alfa: "bg-red-100 text-red-700 dark:bg-red-950 dark:text-red-300",
  touch: "bg-sky-100 text-sky-700 dark:bg-sky-950 dark:text-sky-300",
};

/** Integer-cent sum to avoid float drift across many rows. */
const sumCredits = (rows: TelecomCredit[]) => rows.reduce((s, r) => s + Math.round(r.credit_amount * 100), 0) / 100;
/** What Jarde will count: ticked rows only. */
const included = (rows: TelecomCredit[]) => rows.filter((r) => r.include_in_jarde);

export function CreditsView() {
  const { settings } = useSettings();
  const rate = settings.telecom_rate;
  const q = useSupabaseQuery<TelecomCredit[]>((sb) => sb.from("telecom_credits").select("*").order("last_updated", { ascending: false }));
  const rows = useMemo(() => (q.data ?? []).map((r) => ({ ...r, credit_amount: Number(r.credit_amount) })), [q.data]);

  const [provider, setProvider] = useState<"all" | TelecomProvider>("all");
  const [search, setSearch] = useState("");
  const [modal, setModal] = useState<{ open: boolean; editing?: TelecomCredit | null }>({ open: false });

  const visible = rows.filter(
    (r) => (provider === "all" || r.provider === provider) && r.person_name.toLowerCase().includes(search.trim().toLowerCase()),
  );
  const alfa = sumCredits(rows.filter((r) => r.provider === "alfa"));
  const touch = sumCredits(rows.filter((r) => r.provider === "touch"));
  const total = roundMoney(alfa + touch, "USD");
  const inJarde = roundMoney(sumCredits(included(rows)), "USD");
  const excludedCount = rows.length - included(rows).length;

  const toggleJarde = useMutation(async (r: TelecomCredit) => {
    const next = !r.include_in_jarde;
    q.setData((d) => d?.map((x) => (x.id === r.id ? { ...x, include_in_jarde: next } : x)) ?? d);
    const res = await getSupabase().from("telecom_credits").update({ include_in_jarde: next }).eq("id", r.id);
    if (res.error) {
      await q.reload();
      throw new Error(res.error.message);
    }
  });

  const remove = useMutation(async (r: TelecomCredit) => {
    if (!confirm(`Remove ${r.person_name}'s ${r.provider} credit record?`)) return;
    unwrap(await getSupabase().from("telecom_credits").delete().eq("id", r.id));
    await q.reload();
  });

  return (
    <>
      <PageHeader
        title="Telecom Credits"
        subtitle={`Alfa & Touch credit owed to you or parked on other lines. $100 credit = ${formatMoney(telecomToUsd(100, rate), "USD")} real.`}
        actions={
          <Button onClick={() => setModal({ open: true, editing: null })}>
            <Plus className="size-4" /> Add credit
          </Button>
        }
      />

      <div className="mb-6 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <StatCard label="Alfa credit">
          <p className="text-2xl font-semibold tabular-nums text-ink">{formatMoney(alfa, "USD")}</p>
          <p className="text-xs text-muted">≈ {formatMoney(telecomToUsd(alfa, rate), "USD")} real</p>
        </StatCard>
        <StatCard label="Touch credit">
          <p className="text-2xl font-semibold tabular-nums text-ink">{formatMoney(touch, "USD")}</p>
          <p className="text-xs text-muted">≈ {formatMoney(telecomToUsd(touch, rate), "USD")} real</p>
        </StatCard>
        <StatCard label="Total nominal credit">
          <p className="text-2xl font-semibold tabular-nums text-ink">{formatMoney(total, "USD")}</p>
          <p className="text-xs text-muted">{rows.length} accounts</p>
        </StatCard>
        <StatCard label="Real USD value" tone="brand">
          <p className="text-2xl font-semibold tabular-nums">{formatMoney(telecomToUsd(total, rate), "USD")}</p>
          <p className="text-xs text-white/75">
            {formatMoney(total, "USD")} × {rate}
            {excludedCount ? ` · ${formatMoney(telecomToUsd(inJarde, rate), "USD")} counted in Jarde` : ""}
          </p>
        </StatCard>
      </div>

      <ErrorNote error={q.error || remove.error || toggleJarde.error} />

      <Card className="overflow-hidden">
        <div className="flex flex-wrap items-center gap-3 border-b border-line p-3">
          <div className="relative min-w-48 flex-1">
            <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted" />
            <Input className="pl-9" placeholder="Search person" value={search} onChange={(e) => setSearch(e.target.value)} />
          </div>
          <Segmented
            value={provider}
            onChange={setProvider}
            options={[
              { value: "all", label: "All" },
              { value: "alfa", label: "Alfa", activeClass: "text-red-600" },
              { value: "touch", label: "Touch", activeClass: "text-sky-600" },
            ]}
          />
        </div>

        {q.loading && !q.data ? (
          <Spinner />
        ) : !visible.length ? (
          <EmptyState icon={<Smartphone className="size-6" />} title={rows.length ? "No matches" : "No credit records yet"} />
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[720px] text-sm">
              <thead className="bg-subtle/60 text-left text-[11px] uppercase tracking-wide text-muted">
                <tr>
                  <th className="px-4 py-2 font-medium">Person</th>
                  <th className="px-4 py-2 font-medium">Provider</th>
                  <th className="px-4 py-2 text-right font-medium">Credit $</th>
                  <th className="px-4 py-2 text-right font-medium">Real value</th>
                  <th className="px-4 py-2 font-medium">Last updated</th>
                  <th className="px-4 py-2 font-medium">Notes</th>
                  <th className="px-4 py-2 text-center font-medium">In Jarde</th>
                  <th className="px-4 py-2" />
                </tr>
              </thead>
              <tbody className="divide-y divide-line">
                {visible.map((r) => (
                  <tr key={r.id} className={clsx("hover:bg-subtle/40", !r.include_in_jarde && "opacity-60")}>
                    <td className="px-4 py-3">
                      <p className="font-medium text-ink">{r.person_name}</p>
                      <p className="text-xs text-muted">{r.kind === "owed" ? "Owes me credit" : "Stored on their line"}</p>
                    </td>
                    <td className="px-4 py-3">
                      <Badge className={clsx("uppercase", PROVIDER_STYLE[r.provider])}>{r.provider}</Badge>
                    </td>
                    <td className="px-4 py-3 text-right font-semibold tabular-nums text-ink">{formatMoney(r.credit_amount, "USD")}</td>
                    <td className="px-4 py-3 text-right tabular-nums text-emerald-600">{formatMoney(telecomToUsd(r.credit_amount, rate), "USD")}</td>
                    <td className="px-4 py-3 text-muted">
                      {new Date(r.last_updated).toLocaleDateString("en-GB", { day: "2-digit", month: "short", year: "numeric" })}
                    </td>
                    <td className="max-w-56 truncate px-4 py-3 text-muted" title={r.notes ?? ""}>
                      {r.notes || "—"}
                    </td>
                    <td className="px-4 py-3 text-center">
                      <input
                        type="checkbox"
                        checked={r.include_in_jarde}
                        onChange={() => toggleJarde.run(r)}
                        className="size-4 cursor-pointer accent-brand-600"
                        title={r.include_in_jarde ? "Counted in Jarde — untick to exclude" : "Excluded from Jarde"}
                        aria-label={`Count ${r.person_name} in Jarde`}
                      />
                    </td>
                    <td className="px-4 py-3">
                      <div className="flex justify-end gap-0.5">
                        <button onClick={() => setModal({ open: true, editing: r })} className="rounded-md p-1.5 text-muted hover:bg-subtle hover:text-ink" aria-label="Edit">
                          <Pencil className="size-4" />
                        </button>
                        <button onClick={() => remove.run(r)} className="rounded-md p-1.5 text-muted hover:bg-rose-50 hover:text-rose-600" aria-label="Delete">
                          <Trash2 className="size-4" />
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>

      <CreditForm open={modal.open} editing={modal.editing} rate={rate} onClose={() => setModal({ open: false })} onSaved={() => void q.reload()} />
    </>
  );
}

function CreditForm({
  open,
  editing,
  rate,
  onClose,
  onSaved,
}: {
  open: boolean;
  editing?: TelecomCredit | null;
  rate: number;
  onClose: () => void;
  onSaved: () => void;
}) {
  const [person, setPerson] = useState("");
  const [provider, setProvider] = useState<TelecomProvider>("alfa");
  const [kind, setKind] = useState<CreditKind>("owed");
  const [amountRaw, setAmountRaw] = useState("");
  const [notes, setNotes] = useState("");

  useEffect(() => {
    if (!open) return;
    setPerson(editing?.person_name ?? "");
    setProvider(editing?.provider ?? "alfa");
    setKind(editing?.kind ?? "owed");
    setAmountRaw(editing ? String(editing.credit_amount) : "");
    setNotes(editing?.notes ?? "");
  }, [open, editing]);

  const amount = amountRaw.trim() === "0" ? 0 : parseAmountInput(amountRaw);

  const save = useMutation(async () => {
    if (amount === null) throw new Error("Enter a valid credit amount.");
    const payload = {
      person_name: person.trim(),
      provider,
      kind,
      credit_amount: roundMoney(amount, "USD"),
      notes: notes.trim() || null,
      last_updated: new Date().toISOString(),
    };
    const sb = getSupabase();
    unwrap(editing ? await sb.from("telecom_credits").update(payload).eq("id", editing.id) : await sb.from("telecom_credits").insert(payload));
    onSaved();
    onClose();
  });

  return (
    <Modal open={open} onClose={onClose} title={editing ? "Update credit" : "Add telecom credit"}>
      <form
        className="space-y-4"
        onSubmit={(e: FormEvent) => {
          e.preventDefault();
          void save.run();
        }}
      >
        <Field label="Person">
          <Input autoFocus required value={person} onChange={(e) => setPerson(e.target.value)} />
        </Field>
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="Provider">
            <Segmented
              value={provider}
              onChange={setProvider}
              options={[
                { value: "alfa", label: "Alfa", activeClass: "text-red-600" },
                { value: "touch", label: "Touch", activeClass: "text-sky-600" },
              ]}
            />
          </Field>
          <Field label="Type">
            <Segmented
              value={kind}
              onChange={setKind}
              options={[
                { value: "owed", label: "Owed to me" },
                { value: "stored", label: "Stored" },
              ]}
            />
          </Field>
        </div>
        <Field
          label="Remaining credit ($ units)"
          hint={amount !== null ? `Real value: ${formatMoney(telecomToUsd(amount, rate), "USD")}` : "e.g. 25 or 12.5"}
        >
          <Input required inputMode="decimal" value={amountRaw} onChange={(e) => setAmountRaw(e.target.value)} className="tabular-nums" />
        </Field>
        <Field label="Notes">
          <Textarea value={notes} onChange={(e) => setNotes(e.target.value)} placeholder="Line number, when they'll transfer…" />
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
