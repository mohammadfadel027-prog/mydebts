"use client";
import clsx from "clsx";
import { ChevronRight, Folder, FolderOpen, FolderPlus, Inbox, Layers, Pencil, Trash2 } from "lucide-react";
import { useState } from "react";
import { Button, Card, ErrorNote, Field, Input, Modal, Select } from "@/components/ui";
import { unwrap, useMutation } from "@/lib/hooks";
import { getSupabase } from "@/lib/supabase/client";
import type { VaultFolder } from "@/lib/types";

export const ALL = "__all__";
export const UNFILED = "__unfiled__";

export interface FolderNode extends VaultFolder {
  children: VaultFolder[];
}

/** Flat list → one level of nesting, alphabetical. */
export function buildTree(folders: VaultFolder[]): FolderNode[] {
  const roots = folders.filter((f) => !f.parent_id).sort((a, b) => a.name.localeCompare(b.name));
  return roots.map((r) => ({
    ...r,
    children: folders.filter((f) => f.parent_id === r.id).sort((a, b) => a.name.localeCompare(b.name)),
  }));
}

export function FolderPanel({
  folders,
  counts,
  selected,
  onSelect,
  onChanged,
}: {
  folders: VaultFolder[];
  counts: { total: number; unfiled: number; byFolder: Map<string, number> };
  selected: string;
  onSelect: (id: string) => void;
  onChanged: () => void;
}) {
  const [form, setForm] = useState<{ open: boolean; editing?: VaultFolder | null; parentId?: string | null }>({ open: false });
  const tree = buildTree(folders);

  const remove = useMutation(async (f: VaultFolder) => {
    const kids = folders.filter((x) => x.parent_id === f.id).length;
    const msg = kids
      ? `Delete "${f.name}" and its ${kids} sub-folder${kids > 1 ? "s" : ""}? Files inside move to Unfiled — nothing is deleted.`
      : `Delete "${f.name}"? Files inside move to Unfiled — nothing is deleted.`;
    if (!confirm(msg)) return;
    unwrap(await getSupabase().from("vault_folders").delete().eq("id", f.id));
    onSelect(ALL);
    onChanged();
  });

  const Row = ({ node, depth }: { node: VaultFolder; depth: number }) => {
    const active = selected === node.id;
    const count = counts.byFolder.get(node.id) ?? 0;
    return (
      <li>
        <div
          className={clsx(
            "group flex items-center gap-1.5 rounded-lg pr-1 text-sm transition",
            active ? "bg-brand-50 text-brand-700 dark:bg-brand-950/50 dark:text-brand-300" : "text-muted hover:bg-subtle hover:text-ink",
          )}
          style={{ paddingLeft: depth * 14 }}
        >
          <button onClick={() => onSelect(node.id)} className="flex min-w-0 flex-1 items-center gap-2 py-2 pl-2 text-left">
            {depth > 0 ? <ChevronRight className="size-3 shrink-0 opacity-50" /> : null}
            {active ? <FolderOpen className="size-4 shrink-0" /> : <Folder className="size-4 shrink-0" />}
            <span className="truncate">{node.name}</span>
            <span className="ml-auto shrink-0 text-[11px] tabular-nums opacity-70">{count || ""}</span>
          </button>
          <div className="flex shrink-0 opacity-0 transition group-hover:opacity-100">
            {depth === 0 ? (
              <button
                onClick={() => setForm({ open: true, editing: null, parentId: node.id })}
                className="rounded p-1 hover:text-ink"
                title="New sub-folder"
              >
                <FolderPlus className="size-3.5" />
              </button>
            ) : null}
            <button onClick={() => setForm({ open: true, editing: node })} className="rounded p-1 hover:text-ink" title="Rename">
              <Pencil className="size-3.5" />
            </button>
            <button onClick={() => remove.run(node)} className="rounded p-1 hover:text-rose-600" title="Delete folder">
              <Trash2 className="size-3.5" />
            </button>
          </div>
        </div>
      </li>
    );
  };

  return (
    <Card className="p-2 lg:sticky lg:top-6">
      <ul className="space-y-0.5">
        <li>
          <button
            onClick={() => onSelect(ALL)}
            className={clsx(
              "flex w-full items-center gap-2 rounded-lg px-3 py-2 text-sm transition",
              selected === ALL ? "bg-brand-50 text-brand-700 dark:bg-brand-950/50 dark:text-brand-300" : "text-muted hover:bg-subtle hover:text-ink",
            )}
          >
            <Layers className="size-4" /> All files
            <span className="ml-auto text-[11px] tabular-nums opacity-70">{counts.total || ""}</span>
          </button>
        </li>
        {tree.map((root) => (
          <div key={root.id}>
            <Row node={root} depth={0} />
            {root.children.length ? (
              <ul className="space-y-0.5">
                {root.children.map((child) => (
                  <Row key={child.id} node={child} depth={1} />
                ))}
              </ul>
            ) : null}
          </div>
        ))}
        <li>
          <button
            onClick={() => onSelect(UNFILED)}
            className={clsx(
              "flex w-full items-center gap-2 rounded-lg px-3 py-2 text-sm transition",
              selected === UNFILED ? "bg-brand-50 text-brand-700 dark:bg-brand-950/50 dark:text-brand-300" : "text-muted hover:bg-subtle hover:text-ink",
            )}
          >
            <Inbox className="size-4" /> Unfiled
            <span className="ml-auto text-[11px] tabular-nums opacity-70">{counts.unfiled || ""}</span>
          </button>
        </li>
      </ul>

      <ErrorNote error={remove.error} />

      <Button variant="secondary" size="sm" className="mt-2 w-full" onClick={() => setForm({ open: true, editing: null, parentId: null })}>
        <FolderPlus className="size-4" /> New folder
      </Button>

      <FolderForm
        open={form.open}
        editing={form.editing}
        parentId={form.parentId ?? null}
        folders={folders}
        onClose={() => setForm({ open: false })}
        onSaved={onChanged}
      />
    </Card>
  );
}

function FolderForm({
  open,
  editing,
  parentId,
  folders,
  onClose,
  onSaved,
}: {
  open: boolean;
  editing?: VaultFolder | null;
  parentId: string | null;
  folders: VaultFolder[];
  onClose: () => void;
  onSaved: () => void;
}) {
  const [name, setName] = useState("");
  const [parent, setParent] = useState("");
  const [ready, setReady] = useState(false);

  // reset whenever the dialog opens
  if (open && !ready) {
    setName(editing?.name ?? "");
    setParent(editing ? (editing.parent_id ?? "") : (parentId ?? ""));
    setReady(true);
  }
  if (!open && ready) setReady(false);

  const roots = folders.filter((f) => !f.parent_id && f.id !== editing?.id);
  const hasChildren = folders.some((f) => f.parent_id === editing?.id);

  const save = useMutation(async () => {
    const payload = { name: name.trim(), parent_id: parent || null };
    if (!payload.name) throw new Error("Give the folder a name.");
    const sb = getSupabase();
    const res = editing
      ? await sb.from("vault_folders").update(payload).eq("id", editing.id)
      : await sb.from("vault_folders").insert(payload);
    if (res.error?.code === "23505") throw new Error(`You already have a folder called "${payload.name}" here.`);
    unwrap(res);
    onSaved();
    onClose();
  });

  return (
    <Modal open={open} onClose={onClose} title={editing ? "Rename folder" : "New folder"}>
      <form
        className="space-y-4"
        onSubmit={(e) => {
          e.preventDefault();
          void save.run();
        }}
      >
        <Field label="Folder name">
          <Input autoFocus required value={name} onChange={(e) => setName(e.target.value)} placeholder="e.g. Analog II — exams" />
        </Field>
        <Field
          label="Inside"
          hint={hasChildren ? "This folder has sub-folders, so it must stay at the top level." : "Folders can be one level deep."}
        >
          <Select value={parent} onChange={(e) => setParent(e.target.value)} disabled={hasChildren}>
            <option value="">Top level</option>
            {roots.map((f) => (
              <option key={f.id} value={f.id}>
                {f.name}
              </option>
            ))}
          </Select>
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
