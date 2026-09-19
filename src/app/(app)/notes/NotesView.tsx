"use client";
import clsx from "clsx";
import { NotebookPen, Pencil, Pin, PinOff, Plus, Search, Trash2 } from "lucide-react";
import { type FormEvent, useEffect, useMemo, useState } from "react";
import { Badge, Button, Card, EmptyState, ErrorNote, Field, Input, Modal, PageHeader, Spinner, Textarea } from "@/components/ui";
import { unwrap, useMutation, useSupabaseQuery } from "@/lib/hooks";
import { getSupabase } from "@/lib/supabase/client";
import type { Note } from "@/lib/types";

/** Sticky-note palette: [card background, accent bar] */
const COLORS: Record<string, { label: string; card: string; dot: string }> = {
  default: { label: "Plain", card: "bg-surface", dot: "bg-slate-300" },
  amber: { label: "Amber", card: "bg-amber-50 dark:bg-amber-950/30", dot: "bg-amber-400" },
  emerald: { label: "Green", card: "bg-emerald-50 dark:bg-emerald-950/30", dot: "bg-emerald-400" },
  sky: { label: "Blue", card: "bg-sky-50 dark:bg-sky-950/30", dot: "bg-sky-400" },
  violet: { label: "Violet", card: "bg-violet-50 dark:bg-violet-950/30", dot: "bg-violet-400" },
  rose: { label: "Rose", card: "bg-rose-50 dark:bg-rose-950/30", dot: "bg-rose-400" },
};

const when = (iso: string) => {
  const d = new Date(iso);
  const sameYear = d.getFullYear() === new Date().getFullYear();
  return d.toLocaleDateString("en-GB", { day: "2-digit", month: "short", ...(sameYear ? {} : { year: "numeric" }) });
};

export function NotesView() {
  const q = useSupabaseQuery<Note[]>((sb) =>
    sb.from("notes").select("*").order("pinned", { ascending: false }).order("updated_at", { ascending: false }),
  );
  const notes = useMemo(() => q.data ?? [], [q.data]);

  const [search, setSearch] = useState("");
  const [tag, setTag] = useState("");
  const [modal, setModal] = useState<{ open: boolean; editing?: Note | null }>({ open: false });
  const [quick, setQuick] = useState("");

  const tags = useMemo(() => [...new Set(notes.flatMap((n) => n.tags))].sort(), [notes]);

  const visible = useMemo(() => {
    const s = search.trim().toLowerCase();
    return notes.filter(
      (n) =>
        (!tag || n.tags.includes(tag)) &&
        (!s || n.title.toLowerCase().includes(s) || n.body.toLowerCase().includes(s) || n.tags.some((t) => t.includes(s))),
    );
  }, [notes, search, tag]);

  const quickAdd = useMutation(async () => {
    const body = quick.trim();
    if (!body) return;
    // first line becomes the title when it looks like one
    const [first, ...rest] = body.split("\n");
    const hasTitle = rest.length > 0 && first.length <= 60;
    unwrap(
      await getSupabase()
        .from("notes")
        .insert(hasTitle ? { title: first, body: rest.join("\n").trim() } : { title: "", body }),
    );
    setQuick("");
    await q.reload();
  });

  const togglePin = useMutation(async (n: Note) => {
    q.setData((d) => d?.map((x) => (x.id === n.id ? { ...x, pinned: !n.pinned } : x)) ?? d);
    const res = await getSupabase().from("notes").update({ pinned: !n.pinned }).eq("id", n.id);
    if (res.error) {
      await q.reload();
      throw new Error(res.error.message);
    }
    await q.reload();
  });

  const remove = useMutation(async (n: Note) => {
    if (!confirm(`Delete "${n.title || n.body.slice(0, 40)}"?`)) return;
    unwrap(await getSupabase().from("notes").delete().eq("id", n.id));
    await q.reload();
  });

  const pinned = visible.filter((n) => n.pinned);
  const rest = visible.filter((n) => !n.pinned);

  return (
    <>
      <PageHeader
        title="Notes"
        subtitle={`${notes.length} note${notes.length === 1 ? "" : "s"} · everything stays private to your account.`}
        actions={
          <Button onClick={() => setModal({ open: true, editing: null })}>
            <Plus className="size-4" /> Note
          </Button>
        }
      />

      <Card className="mb-4 p-3">
        <form
          className="flex flex-col gap-2 sm:flex-row"
          onSubmit={(e) => {
            e.preventDefault();
            void quickAdd.run();
          }}
        >
          <Textarea
            value={quick}
            onChange={(e) => setQuick(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter" && (e.ctrlKey || e.metaKey)) {
                e.preventDefault();
                void quickAdd.run();
              }
            }}
            placeholder="Jot something down… (first line becomes the title, Ctrl+Enter to save)"
            className="min-h-11 flex-1 resize-y"
          />
          <Button type="submit" loading={quickAdd.pending} disabled={!quick.trim()} className="sm:self-end">
            Save
          </Button>
        </form>
      </Card>

      <div className="mb-4 flex flex-wrap items-center gap-2">
        <div className="relative min-w-56 flex-1">
          <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted" />
          <Input className="pl-9" placeholder="Search notes" value={search} onChange={(e) => setSearch(e.target.value)} />
        </div>
        {tags.length ? (
          <div className="flex flex-wrap gap-1.5">
            <button
              onClick={() => setTag("")}
              className={clsx(
                "rounded-full border px-3 py-1.5 text-xs font-medium transition",
                !tag ? "border-brand-600 bg-brand-600 text-white" : "border-line bg-surface text-muted hover:text-ink",
              )}
            >
              All
            </button>
            {tags.map((t) => (
              <button
                key={t}
                onClick={() => setTag(t === tag ? "" : t)}
                className={clsx(
                  "rounded-full border px-3 py-1.5 text-xs font-medium transition",
                  t === tag ? "border-brand-600 bg-brand-600 text-white" : "border-line bg-surface text-muted hover:text-ink",
                )}
              >
                #{t}
              </button>
            ))}
          </div>
        ) : null}
      </div>

      <ErrorNote error={q.error || remove.error || togglePin.error || quickAdd.error} />

      {q.loading && !q.data ? (
        <Spinner />
      ) : !visible.length ? (
        <Card>
          <EmptyState icon={<NotebookPen className="size-6" />} title={notes.length ? "No matching notes" : "No notes yet"}>
            {notes.length ? null : "Use the box above for something quick, or the Note button for a full one."}
          </EmptyState>
        </Card>
      ) : (
        <div className="space-y-6">
          {pinned.length ? (
            <section>
              <h2 className="mb-2 text-xs font-semibold uppercase tracking-wide text-muted">Pinned</h2>
              <NoteGrid notes={pinned} onEdit={(n) => setModal({ open: true, editing: n })} onPin={togglePin.run} onDelete={remove.run} />
            </section>
          ) : null}
          {rest.length ? (
            <section>
              {pinned.length ? <h2 className="mb-2 text-xs font-semibold uppercase tracking-wide text-muted">Others</h2> : null}
              <NoteGrid notes={rest} onEdit={(n) => setModal({ open: true, editing: n })} onPin={togglePin.run} onDelete={remove.run} />
            </section>
          ) : null}
        </div>
      )}

      <NoteForm
        open={modal.open}
        editing={modal.editing}
        onClose={() => setModal({ open: false })}
        onSaved={() => void q.reload()}
      />
    </>
  );
}

function NoteGrid({
  notes,
  onEdit,
  onPin,
  onDelete,
}: {
  notes: Note[];
  onEdit: (n: Note) => void;
  onPin: (n: Note) => void;
  onDelete: (n: Note) => void;
}) {
  return (
    <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
      {notes.map((n) => {
        const c = COLORS[n.color] ?? COLORS.default;
        return (
          <Card key={n.id} className={clsx("group flex flex-col p-4", c.card)}>
            <div className="mb-1 flex items-start gap-2">
              <button onClick={() => onEdit(n)} className="min-w-0 flex-1 text-left">
                {n.title ? <h3 className="truncate font-semibold text-ink">{n.title}</h3> : null}
              </button>
              <button
                onClick={() => onPin(n)}
                className={clsx("rounded-md p-1", n.pinned ? "text-brand-600" : "text-muted opacity-0 group-hover:opacity-100")}
                aria-label={n.pinned ? "Unpin" : "Pin"}
              >
                {n.pinned ? <Pin className="size-4 fill-current" /> : <Pin className="size-4" />}
              </button>
            </div>

            <button onClick={() => onEdit(n)} className="flex-1 text-left">
              <p className="line-clamp-[8] whitespace-pre-wrap text-sm text-ink/90">{n.body}</p>
            </button>

            <div className="mt-3 flex items-end justify-between gap-2">
              <div className="min-w-0">
                <div className="flex flex-wrap gap-1">
                  {n.tags.slice(0, 3).map((t) => (
                    <Badge key={t} className="bg-black/5 text-muted dark:bg-white/10">
                      #{t}
                    </Badge>
                  ))}
                </div>
                <p className="mt-1 text-[11px] text-muted">{when(n.updated_at)}</p>
              </div>
              <div className="flex shrink-0 opacity-100 transition sm:opacity-0 sm:group-hover:opacity-100">
                <button onClick={() => onEdit(n)} className="rounded-md p-1.5 text-muted hover:text-ink" aria-label="Edit">
                  <Pencil className="size-4" />
                </button>
                <button onClick={() => onDelete(n)} className="rounded-md p-1.5 text-muted hover:text-rose-600" aria-label="Delete">
                  <Trash2 className="size-4" />
                </button>
              </div>
            </div>
          </Card>
        );
      })}
    </div>
  );
}

function NoteForm({
  open,
  editing,
  onClose,
  onSaved,
}: {
  open: boolean;
  editing?: Note | null;
  onClose: () => void;
  onSaved: () => void;
}) {
  const [title, setTitle] = useState("");
  const [body, setBody] = useState("");
  const [tags, setTags] = useState("");
  const [color, setColor] = useState("default");
  const [pinned, setPinned] = useState(false);

  useEffect(() => {
    if (!open) return;
    setTitle(editing?.title ?? "");
    setBody(editing?.body ?? "");
    setTags(editing?.tags.join(", ") ?? "");
    setColor(editing?.color ?? "default");
    setPinned(editing?.pinned ?? false);
  }, [open, editing]);

  const save = useMutation(async () => {
    if (!title.trim() && !body.trim()) throw new Error("Write a title or some text first.");
    const payload = {
      title: title.trim(),
      body: body.trim(),
      tags: [...new Set(tags.split(",").map((t) => t.trim().replace(/^#/, "").toLowerCase()).filter(Boolean))],
      color,
      pinned,
    };
    const sb = getSupabase();
    unwrap(editing ? await sb.from("notes").update(payload).eq("id", editing.id) : await sb.from("notes").insert(payload));
    onSaved();
    onClose();
  });

  return (
    <Modal open={open} onClose={onClose} title={editing ? "Edit note" : "New note"} wide>
      <form
        className="space-y-4"
        onSubmit={(e: FormEvent) => {
          e.preventDefault();
          void save.run();
        }}
      >
        <Field label="Title">
          <Input autoFocus value={title} onChange={(e) => setTitle(e.target.value)} placeholder="Optional" />
        </Field>
        <Field label="Note">
          <Textarea
            value={body}
            onChange={(e) => setBody(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter" && (e.ctrlKey || e.metaKey)) {
                e.preventDefault();
                void save.run();
              }
            }}
            className="min-h-64 font-[inherit] leading-relaxed"
            placeholder="Write anything — it keeps your line breaks."
          />
        </Field>
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="Tags" hint="Comma separated">
            <Input value={tags} onChange={(e) => setTags(e.target.value)} placeholder="university, ideas, shop" />
          </Field>
          <Field label="Colour">
            <div className="flex flex-wrap items-center gap-2 pt-1.5">
              {Object.entries(COLORS).map(([key, c]) => (
                <button
                  key={key}
                  type="button"
                  onClick={() => setColor(key)}
                  title={c.label}
                  aria-label={c.label}
                  className={clsx(
                    "size-7 rounded-full border-2 transition",
                    c.dot,
                    color === key ? "border-ink scale-110" : "border-transparent hover:scale-105",
                  )}
                />
              ))}
            </div>
          </Field>
        </div>
        <label className="flex w-fit cursor-pointer items-center gap-2 text-sm text-muted">
          <input type="checkbox" checked={pinned} onChange={(e) => setPinned(e.target.checked)} className="size-4 accent-brand-600" />
          {pinned ? <Pin className="size-4" /> : <PinOff className="size-4" />} Keep pinned at the top
        </label>
        <ErrorNote error={save.error} />
        <div className="flex justify-end gap-2">
          <Button type="button" variant="secondary" onClick={onClose}>
            Cancel
          </Button>
          <Button type="submit" loading={save.pending}>
            Save note
          </Button>
        </div>
      </form>
    </Modal>
  );
}
