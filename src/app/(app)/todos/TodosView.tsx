"use client";
import clsx from "clsx";
import { CalendarDays, Flag, ListTodo, Pencil, Plus, Trash2 } from "lucide-react";
import { type FormEvent, useEffect, useMemo, useState } from "react";
import { Badge, Button, Card, EmptyState, ErrorNote, Field, Input, Modal, PageHeader, Segmented, Select, Spinner, Textarea } from "@/components/ui";
import { todayIso, unwrap, useMutation, useSupabaseQuery } from "@/lib/hooks";
import { getSupabase } from "@/lib/supabase/client";
import type { Task, TaskPriority } from "@/lib/types";

const PRIORITY: Record<TaskPriority, { label: string; rank: number; className: string }> = {
  urgent: { label: "Urgent", rank: 0, className: "bg-rose-100 text-rose-700 dark:bg-rose-950 dark:text-rose-300" },
  high: { label: "High", rank: 1, className: "bg-orange-100 text-orange-700 dark:bg-orange-950 dark:text-orange-300" },
  medium: { label: "Medium", rank: 2, className: "bg-sky-100 text-sky-700 dark:bg-sky-950 dark:text-sky-300" },
  low: { label: "Low", rank: 3, className: "bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-300" },
};

type StatusFilter = "pending" | "completed" | "all";

export function TodosView() {
  const q = useSupabaseQuery<Task[]>((sb) => sb.from("tasks").select("*").order("created_at", { ascending: false }));
  const tasks = useMemo(() => q.data ?? [], [q.data]);

  const [status, setStatus] = useState<StatusFilter>("pending");
  const [category, setCategory] = useState("");
  const [tag, setTag] = useState("");
  const [sort, setSort] = useState<"due" | "priority" | "created">("due");
  const [quickTitle, setQuickTitle] = useState("");
  const [modal, setModal] = useState<{ open: boolean; editing?: Task | null }>({ open: false });

  const categories = useMemo(() => [...new Set(tasks.map((t) => t.category).filter(Boolean) as string[])].sort(), [tasks]);
  const tags = useMemo(() => [...new Set(tasks.flatMap((t) => t.tags))].sort(), [tasks]);
  const today = todayIso();

  const visible = useMemo(() => {
    const list = tasks.filter(
      (t) =>
        (status === "all" || (status === "completed" ? t.completed : !t.completed)) &&
        (!category || t.category === category) &&
        (!tag || t.tags.includes(tag)),
    );
    return list.sort((a, b) => {
      if (sort === "priority") return PRIORITY[a.priority].rank - PRIORITY[b.priority].rank;
      if (sort === "due") return (a.due_date ?? "9999").localeCompare(b.due_date ?? "9999") || PRIORITY[a.priority].rank - PRIORITY[b.priority].rank;
      return b.created_at.localeCompare(a.created_at);
    });
  }, [tasks, status, category, tag, sort]);

  const counts = {
    pending: tasks.filter((t) => !t.completed).length,
    completed: tasks.filter((t) => t.completed).length,
    overdue: tasks.filter((t) => !t.completed && t.due_date && t.due_date < today).length,
  };

  const toggle = useMutation(async (t: Task) => {
    const completed = !t.completed;
    q.setData((d) => d?.map((x) => (x.id === t.id ? { ...x, completed } : x)) ?? d); // optimistic
    const res = await getSupabase()
      .from("tasks")
      .update({ completed, completed_at: completed ? new Date().toISOString() : null })
      .eq("id", t.id);
    if (res.error) {
      await q.reload();
      throw new Error(res.error.message);
    }
  });

  const quickAdd = useMutation(async () => {
    if (!quickTitle.trim()) return;
    unwrap(await getSupabase().from("tasks").insert({ title: quickTitle.trim(), category: category || null }));
    setQuickTitle("");
    await q.reload();
  });

  const remove = useMutation(async (t: Task) => {
    if (!confirm(`Delete "${t.title}"?`)) return;
    unwrap(await getSupabase().from("tasks").delete().eq("id", t.id));
    await q.reload();
  });

  return (
    <>
      <PageHeader
        title="To-Do"
        subtitle={`${counts.pending} pending · ${counts.completed} done${counts.overdue ? ` · ${counts.overdue} overdue` : ""}`}
        actions={
          <Button onClick={() => setModal({ open: true, editing: null })}>
            <Plus className="size-4" /> Task
          </Button>
        }
      />

      <Card className="mb-4 p-3">
        <form
          className="flex gap-2"
          onSubmit={(e) => {
            e.preventDefault();
            void quickAdd.run();
          }}
        >
          <Input placeholder="Quick add a task and press Enter…" value={quickTitle} onChange={(e) => setQuickTitle(e.target.value)} />
          <Button type="submit" loading={quickAdd.pending} disabled={!quickTitle.trim()}>
            Add
          </Button>
        </form>
      </Card>

      <div className="mb-4 flex flex-wrap items-center gap-2">
        <Segmented
          value={status}
          onChange={setStatus}
          options={[
            { value: "pending", label: `Pending (${counts.pending})` },
            { value: "completed", label: `Completed (${counts.completed})` },
            { value: "all", label: "All" },
          ]}
        />
        <Select value={category} onChange={(e) => setCategory(e.target.value)} className="w-40">
          <option value="">All categories</option>
          {categories.map((c) => (
            <option key={c}>{c}</option>
          ))}
        </Select>
        <Select value={tag} onChange={(e) => setTag(e.target.value)} className="w-36">
          <option value="">All tags</option>
          {tags.map((t) => (
            <option key={t} value={t}>
              #{t}
            </option>
          ))}
        </Select>
        <Select value={sort} onChange={(e) => setSort(e.target.value as typeof sort)} className="w-40">
          <option value="due">Sort: due date</option>
          <option value="priority">Sort: priority</option>
          <option value="created">Sort: newest</option>
        </Select>
      </div>

      <ErrorNote error={q.error || toggle.error || remove.error || quickAdd.error} />

      <Card className="overflow-hidden">
        {q.loading && !q.data ? (
          <Spinner />
        ) : !visible.length ? (
          <EmptyState icon={<ListTodo className="size-6" />} title={status === "completed" ? "Nothing completed yet" : "All clear 🎉"} />
        ) : (
          <ul className="divide-y divide-line">
            {visible.map((t) => {
              const overdue = !t.completed && t.due_date && t.due_date < today;
              const dueToday = !t.completed && t.due_date === today;
              return (
                <li key={t.id} className="group flex items-start gap-3 px-4 py-3">
                  <input
                    type="checkbox"
                    checked={t.completed}
                    onChange={() => toggle.run(t)}
                    className="mt-0.5 size-5 shrink-0 cursor-pointer rounded accent-brand-600"
                    aria-label={t.completed ? "Mark as pending" : "Mark as completed"}
                  />
                  <div className="min-w-0 flex-1">
                    <p className={clsx("text-sm font-medium", t.completed ? "text-muted line-through" : "text-ink")}>{t.title}</p>
                    {t.notes ? <p className="mt-0.5 line-clamp-2 text-xs text-muted">{t.notes}</p> : null}
                    <div className="mt-1.5 flex flex-wrap items-center gap-1.5">
                      <Badge className={PRIORITY[t.priority].className}>
                        <Flag className="size-3" /> {PRIORITY[t.priority].label}
                      </Badge>
                      {t.category ? <Badge className="bg-subtle text-muted">{t.category}</Badge> : null}
                      {t.tags.map((x) => (
                        <button key={x} onClick={() => setTag(x)} className="text-[11px] text-brand-600 hover:underline">
                          #{x}
                        </button>
                      ))}
                      {t.due_date ? (
                        <span
                          className={clsx(
                            "inline-flex items-center gap-1 text-[11px]",
                            overdue ? "font-semibold text-rose-600" : dueToday ? "font-semibold text-amber-600" : "text-muted",
                          )}
                        >
                          <CalendarDays className="size-3" />
                          {overdue ? "Overdue · " : dueToday ? "Today · " : ""}
                          {new Date(`${t.due_date}T00:00:00`).toLocaleDateString("en-GB", { day: "2-digit", month: "short" })}
                        </span>
                      ) : null}
                    </div>
                  </div>
                  <div className="flex gap-0.5 opacity-100 transition sm:opacity-0 sm:group-hover:opacity-100">
                    <button onClick={() => setModal({ open: true, editing: t })} className="rounded-md p-1.5 text-muted hover:bg-subtle hover:text-ink" aria-label="Edit">
                      <Pencil className="size-4" />
                    </button>
                    <button onClick={() => remove.run(t)} className="rounded-md p-1.5 text-muted hover:bg-rose-50 hover:text-rose-600" aria-label="Delete">
                      <Trash2 className="size-4" />
                    </button>
                  </div>
                </li>
              );
            })}
          </ul>
        )}
      </Card>

      <TaskForm open={modal.open} editing={modal.editing} categories={categories} onClose={() => setModal({ open: false })} onSaved={() => void q.reload()} />
    </>
  );
}

function TaskForm({
  open,
  editing,
  categories,
  onClose,
  onSaved,
}: {
  open: boolean;
  editing?: Task | null;
  categories: string[];
  onClose: () => void;
  onSaved: () => void;
}) {
  const [title, setTitle] = useState("");
  const [notes, setNotes] = useState("");
  const [category, setCategory] = useState("");
  const [tags, setTags] = useState("");
  const [priority, setPriority] = useState<TaskPriority>("medium");
  const [due, setDue] = useState("");

  useEffect(() => {
    if (!open) return;
    setTitle(editing?.title ?? "");
    setNotes(editing?.notes ?? "");
    setCategory(editing?.category ?? "");
    setTags(editing?.tags.join(", ") ?? "");
    setPriority(editing?.priority ?? "medium");
    setDue(editing?.due_date ?? "");
  }, [open, editing]);

  const save = useMutation(async () => {
    const payload = {
      title: title.trim(),
      notes: notes.trim() || null,
      category: category.trim() || null,
      tags: [...new Set(tags.split(",").map((t) => t.trim().replace(/^#/, "").toLowerCase()).filter(Boolean))],
      priority,
      due_date: due || null,
    };
    const sb = getSupabase();
    unwrap(editing ? await sb.from("tasks").update(payload).eq("id", editing.id) : await sb.from("tasks").insert(payload));
    onSaved();
    onClose();
  });

  return (
    <Modal open={open} onClose={onClose} title={editing ? "Edit task" : "New task"}>
      <form
        className="space-y-4"
        onSubmit={(e: FormEvent) => {
          e.preventDefault();
          void save.run();
        }}
      >
        <Field label="Title">
          <Input autoFocus required value={title} onChange={(e) => setTitle(e.target.value)} />
        </Field>
        <Field label="Notes">
          <Textarea value={notes} onChange={(e) => setNotes(e.target.value)} />
        </Field>
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="Category">
            <Input list="task-categories" value={category} onChange={(e) => setCategory(e.target.value)} placeholder="Work, Home, Bills…" />
            <datalist id="task-categories">
              {categories.map((c) => (
                <option key={c} value={c} />
              ))}
            </datalist>
          </Field>
          <Field label="Due date">
            <Input type="date" value={due} onChange={(e) => setDue(e.target.value)} />
          </Field>
        </div>
        <Field label="Tags" hint="Comma separated">
          <Input value={tags} onChange={(e) => setTags(e.target.value)} placeholder="omt, bank, family" />
        </Field>
        <Field label="Priority">
          <Segmented
            className="w-full"
            value={priority}
            onChange={setPriority}
            options={(["low", "medium", "high", "urgent"] as TaskPriority[]).map((p) => ({ value: p, label: PRIORITY[p].label }))}
          />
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
