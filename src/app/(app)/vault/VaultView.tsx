"use client";
import clsx from "clsx";
import { Download, Eye, FileText, FolderLock, ImageIcon, Search, Trash2, Upload } from "lucide-react";
import { type FormEvent, useEffect, useMemo, useRef, useState } from "react";
import { useSettings } from "@/components/SettingsProvider";
import { Badge, Button, Card, EmptyState, ErrorNote, Field, Input, Modal, PageHeader, Select, Spinner, Textarea } from "@/components/ui";
import { unwrap, useMutation, useSupabaseQuery } from "@/lib/hooks";
import { getSupabase } from "@/lib/supabase/client";
import type { VaultDocument } from "@/lib/types";

const BUCKET = "vault";
const CATEGORIES = ["Receipts", "IDs", "Contracts", "Bank & Wallets", "Medical", "Car", "Property", "Other"];
const MAX_BYTES = 25 * 1024 * 1024;

const isImage = (d: Pick<VaultDocument, "mime_type">) => d.mime_type.startsWith("image/");
const isPdf = (d: Pick<VaultDocument, "mime_type">) => d.mime_type === "application/pdf";
const fmtSize = (b: number) => (b < 1024 * 1024 ? `${Math.max(1, Math.round(b / 1024))} KB` : `${(b / 1024 / 1024).toFixed(1)} MB`);
const fileNameOf = (d: VaultDocument) => d.storage_path.split("/").pop()!.replace(/^[0-9a-f-]{36}-/, "");

export function VaultView() {
  const q = useSupabaseQuery<VaultDocument[]>((sb) => sb.from("documents").select("*").order("created_at", { ascending: false }));
  const docs = useMemo(() => q.data ?? [], [q.data]);

  const [search, setSearch] = useState("");
  const [category, setCategory] = useState("");
  const [uploadOpen, setUploadOpen] = useState(false);
  const [preview, setPreview] = useState<{ doc: VaultDocument; url: string } | null>(null);
  const [thumbs, setThumbs] = useState<Record<string, string>>({});

  // Signed thumbnail URLs for images (private bucket → no public URLs)
  const requested = useRef(new Set<string>());
  useEffect(() => {
    const paths = docs.filter((d) => isImage(d) && !requested.current.has(d.storage_path)).map((d) => d.storage_path);
    if (!paths.length) return;
    paths.forEach((p) => requested.current.add(p));
    getSupabase()
      .storage.from(BUCKET)
      .createSignedUrls(paths, 60 * 60)
      .then(({ data }) => {
        if (!data) return;
        setThumbs((t) => ({ ...t, ...Object.fromEntries(data.flatMap((x) => (x.signedUrl && x.path ? [[x.path, x.signedUrl] as const] : []))) }));
      });
  }, [docs]);

  const visible = useMemo(() => {
    const s = search.trim().toLowerCase().replace(/^#/, "");
    return docs.filter(
      (d) =>
        (!category || d.category === category) &&
        (!s || d.title.toLowerCase().includes(s) || d.tags.some((t) => t.includes(s)) || d.notes?.toLowerCase().includes(s)),
    );
  }, [docs, search, category]);

  const open = useMutation(async (doc: VaultDocument) => {
    const { data, error } = await getSupabase().storage.from(BUCKET).createSignedUrl(doc.storage_path, 60 * 10);
    if (error) throw new Error(error.message);
    setPreview({ doc, url: data.signedUrl });
  });

  const download = useMutation(async (doc: VaultDocument) => {
    const { data, error } = await getSupabase()
      .storage.from(BUCKET)
      .createSignedUrl(doc.storage_path, 60, { download: fileNameOf(doc) });
    if (error) throw new Error(error.message);
    const a = document.createElement("a");
    a.href = data.signedUrl;
    a.rel = "noopener";
    document.body.appendChild(a);
    a.click();
    a.remove();
  });

  const remove = useMutation(async (doc: VaultDocument) => {
    if (!confirm(`Delete "${doc.title}" permanently?`)) return;
    const sb = getSupabase();
    const { error } = await sb.storage.from(BUCKET).remove([doc.storage_path]);
    if (error) throw new Error(error.message);
    unwrap(await sb.from("documents").delete().eq("id", doc.id));
    setPreview(null);
    await q.reload();
  });

  return (
    <>
      <PageHeader
        title="Document Vault"
        subtitle="Receipts, IDs and contracts — stored privately, only you can open them."
        actions={
          <Button onClick={() => setUploadOpen(true)}>
            <Upload className="size-4" /> Upload
          </Button>
        }
      />

      <div className="mb-4 flex flex-wrap gap-2">
        <div className="relative min-w-56 flex-1">
          <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted" />
          <Input className="pl-9" placeholder="Search title, #tag or notes" value={search} onChange={(e) => setSearch(e.target.value)} />
        </div>
        <div className="flex flex-wrap gap-1.5">
          {["", ...CATEGORIES].map((c) => (
            <button
              key={c || "all"}
              onClick={() => setCategory(c)}
              className={clsx(
                "rounded-full border px-3 py-1.5 text-xs font-medium transition",
                category === c ? "border-brand-600 bg-brand-600 text-white" : "border-line bg-surface text-muted hover:text-ink",
              )}
            >
              {c || "All"}
              {c ? ` (${docs.filter((d) => d.category === c).length})` : ""}
            </button>
          ))}
        </div>
      </div>

      <ErrorNote error={q.error || open.error || download.error || remove.error} />

      {q.loading && !q.data ? (
        <Spinner />
      ) : !visible.length ? (
        <Card>
          <EmptyState icon={<FolderLock className="size-6" />} title={docs.length ? "No matching documents" : "Your vault is empty"}>
            {docs.length ? null : "Upload a photo of a receipt, your ID, or a PDF contract."}
          </EmptyState>
        </Card>
      ) : (
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5">
          {visible.map((d) => (
            <Card key={d.id} className="group overflow-hidden">
              <button onClick={() => open.run(d)} className="relative block aspect-[4/3] w-full bg-subtle" aria-label={`Preview ${d.title}`}>
                {isImage(d) && thumbs[d.storage_path] ? (
                  // eslint-disable-next-line @next/next/no-img-element -- signed, short-lived URLs
                  <img src={thumbs[d.storage_path]} alt={d.title} className="size-full object-cover" loading="lazy" />
                ) : (
                  <div className="grid size-full place-items-center text-muted">
                    {isImage(d) ? <ImageIcon className="size-10" /> : <FileText className="size-10" />}
                    <span className="absolute bottom-2 left-2 rounded bg-surface/90 px-1.5 py-0.5 text-[10px] font-semibold uppercase">
                      {isPdf(d) ? "PDF" : d.mime_type.split("/").pop()?.slice(0, 5)}
                    </span>
                  </div>
                )}
                <span className="absolute inset-0 grid place-items-center bg-slate-950/0 opacity-0 transition group-hover:bg-slate-950/30 group-hover:opacity-100">
                  <Eye className="size-6 text-white" />
                </span>
              </button>
              <div className="p-3">
                <p className="truncate text-sm font-medium text-ink" title={d.title}>
                  {d.title}
                </p>
                <p className="text-[11px] text-muted">
                  {d.category} · {fmtSize(d.size_bytes)}
                </p>
                <div className="mt-2 flex items-center justify-between">
                  <div className="flex min-w-0 flex-wrap gap-1 overflow-hidden">
                    {d.tags.slice(0, 2).map((t) => (
                      <Badge key={t} className="bg-subtle text-muted">
                        #{t}
                      </Badge>
                    ))}
                  </div>
                  <div className="flex shrink-0">
                    <button onClick={() => download.run(d)} className="rounded-md p-1.5 text-muted hover:bg-subtle hover:text-ink" aria-label="Download">
                      <Download className="size-4" />
                    </button>
                    <button onClick={() => remove.run(d)} className="rounded-md p-1.5 text-muted hover:bg-rose-50 hover:text-rose-600" aria-label="Delete">
                      <Trash2 className="size-4" />
                    </button>
                  </div>
                </div>
              </div>
            </Card>
          ))}
        </div>
      )}

      <UploadForm open={uploadOpen} onClose={() => setUploadOpen(false)} onUploaded={() => void q.reload()} />

      <Modal open={!!preview} onClose={() => setPreview(null)} title={preview?.doc.title ?? ""} wide>
        {preview ? (
          <div className="space-y-4">
            {isImage(preview.doc) ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img src={preview.url} alt={preview.doc.title} className="mx-auto max-h-[65vh] rounded-lg object-contain" />
            ) : isPdf(preview.doc) ? (
              <iframe src={preview.url} title={preview.doc.title} className="h-[65vh] w-full rounded-lg border border-line" />
            ) : (
              <EmptyState icon={<FileText className="size-6" />} title="No inline preview for this file type">
                Download it to open.
              </EmptyState>
            )}
            <div className="flex flex-wrap items-center justify-between gap-2 text-sm">
              <div className="text-muted">
                {preview.doc.category} · {fmtSize(preview.doc.size_bytes)} · uploaded{" "}
                {new Date(preview.doc.created_at).toLocaleDateString("en-GB", { dateStyle: "medium" })}
                {preview.doc.notes ? <p className="mt-1 text-ink">{preview.doc.notes}</p> : null}
              </div>
              <div className="flex gap-2">
                <Button variant="secondary" onClick={() => remove.run(preview.doc)}>
                  <Trash2 className="size-4" /> Delete
                </Button>
                <Button onClick={() => download.run(preview.doc)} loading={download.pending}>
                  <Download className="size-4" /> Download
                </Button>
              </div>
            </div>
          </div>
        ) : null}
      </Modal>
    </>
  );
}

function UploadForm({ open, onClose, onUploaded }: { open: boolean; onClose: () => void; onUploaded: () => void }) {
  const { userId } = useSettings();
  const inputRef = useRef<HTMLInputElement>(null);
  const [file, setFile] = useState<File | null>(null);
  const [title, setTitle] = useState("");
  const [category, setCategory] = useState("Receipts");
  const [tags, setTags] = useState("");
  const [notes, setNotes] = useState("");
  const [dragging, setDragging] = useState(false);

  useEffect(() => {
    if (!open) return;
    setFile(null);
    setTitle("");
    setTags("");
    setNotes("");
  }, [open]);

  function pick(f: File | undefined) {
    if (!f) return;
    setFile(f);
    if (!title) setTitle(f.name.replace(/\.[^.]+$/, ""));
  }

  const upload = useMutation(async () => {
    if (!file) throw new Error("Choose a file.");
    if (file.size > MAX_BYTES) throw new Error("Files must be 25 MB or smaller.");
    const safeName = file.name.replace(/[^\w.\-]+/g, "_").slice(-80);
    const path = `${userId}/${crypto.randomUUID()}-${safeName}`;
    const sb = getSupabase();

    const up = await sb.storage.from(BUCKET).upload(path, file, { contentType: file.type || "application/octet-stream", upsert: false });
    if (up.error) throw new Error(up.error.message);

    const ins = await sb.from("documents").insert({
      title: title.trim() || safeName,
      category,
      tags: [...new Set(tags.split(",").map((t) => t.trim().replace(/^#/, "").toLowerCase()).filter(Boolean))],
      storage_path: path,
      mime_type: file.type || "application/octet-stream",
      size_bytes: file.size,
      notes: notes.trim() || null,
    });
    if (ins.error) {
      await sb.storage.from(BUCKET).remove([path]); // don't leave orphaned bytes behind
      throw new Error(ins.error.message);
    }
    onUploaded();
    onClose();
  });

  return (
    <Modal open={open} onClose={onClose} title="Upload document">
      <form
        className="space-y-4"
        onSubmit={(e: FormEvent) => {
          e.preventDefault();
          void upload.run();
        }}
      >
        <div
          onDragOver={(e) => {
            e.preventDefault();
            setDragging(true);
          }}
          onDragLeave={() => setDragging(false)}
          onDrop={(e) => {
            e.preventDefault();
            setDragging(false);
            pick(e.dataTransfer.files[0]);
          }}
          onClick={() => inputRef.current?.click()}
          className={clsx(
            "flex cursor-pointer flex-col items-center gap-2 rounded-xl border-2 border-dashed p-6 text-center transition",
            dragging ? "border-brand-500 bg-brand-50 dark:bg-brand-950/30" : "border-line hover:border-brand-500",
          )}
        >
          <Upload className="size-6 text-muted" />
          {file ? (
            <p className="text-sm font-medium text-ink">
              {file.name} <span className="text-muted">({fmtSize(file.size)})</span>
            </p>
          ) : (
            <p className="text-sm text-muted">Drop a file or tap to choose · images, PDF, Word, Excel · max 25 MB</p>
          )}
          <input
            ref={inputRef}
            type="file"
            hidden
            accept="image/*,application/pdf,.doc,.docx,.xls,.xlsx,.txt"
            onChange={(e) => pick(e.target.files?.[0])}
          />
        </div>
        <Field label="Title">
          <Input required value={title} onChange={(e) => setTitle(e.target.value)} />
        </Field>
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="Category">
            <Select value={category} onChange={(e) => setCategory(e.target.value)}>
              {CATEGORIES.map((c) => (
                <option key={c}>{c}</option>
              ))}
            </Select>
          </Field>
          <Field label="Tags" hint="Comma separated">
            <Input value={tags} onChange={(e) => setTags(e.target.value)} placeholder="2026, car, insurance" />
          </Field>
        </div>
        <Field label="Notes">
          <Textarea value={notes} onChange={(e) => setNotes(e.target.value)} />
        </Field>
        <ErrorNote error={upload.error} />
        <div className="flex justify-end gap-2">
          <Button type="button" variant="secondary" onClick={onClose}>
            Cancel
          </Button>
          <Button type="submit" loading={upload.pending} disabled={!file}>
            Upload
          </Button>
        </div>
      </form>
    </Modal>
  );
}
