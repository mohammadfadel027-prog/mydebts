"use client";
import { type FormEvent, useEffect, useState } from "react";
import { Button, CurrencySwitch, ErrorNote, Field, Input, Modal, Segmented } from "@/components/ui";
import { formatMoney, parseAmountInput, roundMoney } from "@/lib/finance";
import { localDateIso, localTimeHm, useMutation, unwrap } from "@/lib/hooks";
import { getSupabase } from "@/lib/supabase/client";
import type { Contact, Currency, DebtDirection, DebtStatus, DebtTransaction } from "@/lib/types";
import { normalizeLebanesePhone } from "@/lib/whatsapp";
import { ContactPicker, NEW_CONTACT } from "./ContactPicker";

export function TransactionForm({
  open,
  onClose,
  contacts,
  contactId,
  editing,
  onSaved,
  onContactCreated,
}: {
  open: boolean;
  onClose: () => void;
  contacts: Contact[];
  contactId: string | null;
  editing?: DebtTransaction | null;
  onSaved: () => void;
  /** Called with the new contact id when one was created inline. */
  onContactCreated?: (id: string) => void;
}) {
  const [cid, setCid] = useState("");
  const [direction, setDirection] = useState<DebtDirection>("receivable");
  const [amountRaw, setAmountRaw] = useState("");
  const [currency, setCurrency] = useState<Currency>("USD");
  const [date, setDate] = useState("");
  const [time, setTime] = useState("");
  const [description, setDescription] = useState("");
  const [status, setStatus] = useState<DebtStatus>("pending");
  const [newName, setNewName] = useState("");
  const [newPhone, setNewPhone] = useState("");

  useEffect(() => {
    if (!open) return;
    const when = editing ? new Date(editing.occurred_at) : new Date();
    setCid(editing?.contact_id ?? contactId ?? "");
    setDirection(editing?.direction ?? "receivable");
    setAmountRaw(editing ? String(editing.amount) : "");
    setCurrency(editing?.currency ?? "USD");
    setDate(localDateIso(when));
    setTime(localTimeHm(when));
    setDescription(editing?.description ?? "");
    setStatus(editing?.status ?? "pending");
    setNewName("");
    setNewPhone("");
    // eslint-disable-next-line react-hooks/exhaustive-deps -- reset only when the dialog opens
  }, [open, editing, contactId]);

  const parsed = parseAmountInput(amountRaw);
  const amount = parsed === null ? null : roundMoney(parsed, currency);

  const save = useMutation(async () => {
    if (!cid) throw new Error("Pick a person, or choose “+ New person”.");
    if (amount === null || amount <= 0) throw new Error("Enter a valid amount (e.g. 50, 1.5m, 750k).");
    const occurredAt = new Date(`${date}T${time || "00:00"}`);
    if (Number.isNaN(occurredAt.getTime())) throw new Error("Invalid date/time.");

    const sb = getSupabase();
    let targetId = cid;

    // "+ New person": create the contact on the fly, no separate step needed
    if (cid === NEW_CONTACT) {
      const name = newName.trim();
      if (!name) throw new Error("Type the new person's name.");
      const existing = contacts.find((c) => c.name.toLowerCase() === name.toLowerCase());
      if (existing) {
        targetId = existing.id;
      } else {
        const res = await sb
          .from("contacts")
          .insert({ name, phone: newPhone.trim() || null })
          .select("id")
          .single();
        if (res.error?.code === "23505") throw new Error(`A contact named "${name}" already exists.`);
        targetId = (unwrap(res) as { id: string }).id;
      }
      onContactCreated?.(targetId);
    }

    const payload = {
      contact_id: targetId,
      direction,
      amount,
      currency,
      occurred_at: occurredAt.toISOString(),
      description: description.trim() || null,
      status,
      paid_at: status === "paid" ? (editing?.paid_at ?? new Date().toISOString()) : null,
    };
    unwrap(editing ? await sb.from("debt_transactions").update(payload).eq("id", editing.id) : await sb.from("debt_transactions").insert(payload));
    onSaved();
    onClose();
  });

  return (
    <Modal open={open} onClose={onClose} title={editing ? "Edit transaction" : "New transaction"}>
      <form
        className="space-y-4"
        onSubmit={(e: FormEvent) => {
          e.preventDefault();
          void save.run();
        }}
      >
        <Segmented
          className="w-full"
          value={direction}
          onChange={setDirection}
          options={[
            { value: "receivable", label: "They owe me", activeClass: "text-emerald-600" },
            { value: "payable", label: "I owe them", activeClass: "text-rose-600" },
          ]}
        />

        {cid !== NEW_CONTACT ? (
          <Field label="Person" hint={contacts.length > 8 ? `${contacts.length} contacts — start typing to filter` : undefined}>
            <ContactPicker
              contacts={contacts}
              value={cid}
              autoFocus={!editing && !contactId}
              onChange={setCid}
              onPickNew={(typedName) => {
                setNewName(typedName);
                setCid(NEW_CONTACT);
              }}
            />
          </Field>
        ) : null}

        {cid === NEW_CONTACT ? (
          <div className="rounded-xl border border-dashed border-brand-500/60 bg-brand-50/40 p-3 dark:bg-brand-950/20">
            <div className="mb-2 flex items-center justify-between gap-2">
              <span className="text-xs font-semibold uppercase tracking-wide text-brand-700 dark:text-brand-300">New person</span>
              <button
                type="button"
                onClick={() => {
                  setCid("");
                  setNewName("");
                  setNewPhone("");
                }}
                className="text-xs font-medium text-muted underline underline-offset-2 hover:text-ink"
              >
                Pick an existing person instead
              </button>
            </div>
            <div className="grid gap-3 sm:grid-cols-2">
            <Field label="New person's name">
              <Input required value={newName} onChange={(e) => setNewName(e.target.value)} placeholder="e.g. Rami Haddad" />
            </Field>
            <Field
              label="WhatsApp number (optional)"
              hint={newPhone && !normalizeLebanesePhone(newPhone) ? <span className="text-amber-600">Not a valid Lebanese number</span> : undefined}
            >
              <Input
                autoFocus
                type="tel"
                inputMode="tel"
                value={newPhone}
                onChange={(e) => setNewPhone(e.target.value)}
                placeholder="70 123 456"
              />
            </Field>
            </div>
          </div>
        ) : null}

        <div className="grid grid-cols-[1fr_auto] items-end gap-3">
          <Field
            label="Amount"
            hint={amount !== null ? formatMoney(amount, currency) : currency === "LBP" ? "Shortcuts: 500k, 1.5m" : "e.g. 25 or 12.50"}
          >
            <Input
              autoFocus={Boolean(contactId) && cid !== NEW_CONTACT}
              required
              inputMode="decimal"
              value={amountRaw}
              onChange={(e) => setAmountRaw(e.target.value)}
              placeholder={currency === "USD" ? "0.00" : "0"}
              className="text-lg font-semibold tabular-nums"
            />
          </Field>
          <div className="pb-6">
            <CurrencySwitch value={currency} onChange={setCurrency} />
          </div>
        </div>

        <div className="grid grid-cols-2 gap-3">
          <Field label="Date">
            <Input type="date" required value={date} onChange={(e) => setDate(e.target.value)} />
          </Field>
          <Field label="Time">
            <Input type="time" value={time} onChange={(e) => setTime(e.target.value)} />
          </Field>
        </div>

        <Field label="Description">
          <Input value={description} onChange={(e) => setDescription(e.target.value)} placeholder="What was it for?" />
        </Field>

        <Field label="Status">
          <Segmented
            value={status}
            onChange={setStatus}
            options={[
              { value: "pending", label: "Pending", activeClass: "text-amber-600" },
              { value: "paid", label: "Paid", activeClass: "text-emerald-600" },
            ]}
          />
        </Field>

        <ErrorNote error={save.error} />
        <div className="flex justify-end gap-2">
          <Button type="button" variant="secondary" onClick={onClose}>
            Cancel
          </Button>
          <Button type="submit" loading={save.pending}>
            {editing ? "Save changes" : "Add transaction"}
          </Button>
        </div>
      </form>
    </Modal>
  );
}
