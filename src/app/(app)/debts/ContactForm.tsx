"use client";
import { type FormEvent, useEffect, useState } from "react";
import { Button, ErrorNote, Field, Input, Modal, Textarea } from "@/components/ui";
import { useMutation, unwrap } from "@/lib/hooks";
import { getSupabase } from "@/lib/supabase/client";
import type { Contact } from "@/lib/types";
import { normalizeLebanesePhone } from "@/lib/whatsapp";

export function ContactForm({
  open,
  onClose,
  editing,
  onSaved,
}: {
  open: boolean;
  onClose: () => void;
  editing?: Contact | null;
  onSaved: (c: Contact) => void;
}) {
  const [name, setName] = useState("");
  const [phone, setPhone] = useState("");
  const [notes, setNotes] = useState("");

  useEffect(() => {
    if (!open) return;
    setName(editing?.name ?? "");
    setPhone(editing?.phone ?? "");
    setNotes(editing?.notes ?? "");
  }, [open, editing]);

  const save = useMutation(async () => {
    const payload = { name: name.trim(), phone: phone.trim() || null, notes: notes.trim() || null };
    const sb = getSupabase();
    const q = editing
      ? sb.from("contacts").update(payload).eq("id", editing.id).select().single()
      : sb.from("contacts").insert(payload).select().single();
    const res = await q;
    if (res.error?.code === "23505") throw new Error(`A contact named "${payload.name}" already exists.`);
    onSaved(unwrap(res) as Contact);
    onClose();
  });

  const normalized = normalizeLebanesePhone(phone);

  return (
    <Modal open={open} onClose={onClose} title={editing ? "Edit contact" : "New contact"}>
      <form
        className="space-y-4"
        onSubmit={(e: FormEvent) => {
          e.preventDefault();
          void save.run();
        }}
      >
        <Field label="Name">
          <Input autoFocus required value={name} onChange={(e) => setName(e.target.value)} placeholder="e.g. Rami Haddad" />
        </Field>
        <Field
          label="WhatsApp number"
          hint={
            phone ? (
              normalized ? (
                <span className="text-emerald-600">Will message +{normalized}</span>
              ) : (
                <span className="text-amber-600">Not a valid Lebanese number — reminder will open without a recipient</span>
              )
            ) : (
              "03 123 456, 70 123 456 or +961…"
            )
          }
        >
          <Input type="tel" inputMode="tel" value={phone} onChange={(e) => setPhone(e.target.value)} placeholder="70 123 456" />
        </Field>
        <Field label="Notes">
          <Textarea value={notes} onChange={(e) => setNotes(e.target.value)} />
        </Field>
        <ErrorNote error={save.error} />
        <div className="flex justify-end gap-2">
          <Button type="button" variant="secondary" onClick={onClose}>
            Cancel
          </Button>
          <Button type="submit" loading={save.pending}>
            Save contact
          </Button>
        </div>
      </form>
    </Modal>
  );
}
