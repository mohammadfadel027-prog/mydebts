"use client";
import { Check, CheckCircle2, PackagePlus, Pencil, Smartphone, Trash2, X } from "lucide-react";
import { useEffect, useMemo, useState, type FormEvent } from "react";
import { Badge, Button, Card, ErrorNote, Field, Input, PageHeader, Select, StatCard } from "@/components/ui";
import { getSupabase } from "@/lib/supabase/client";

type Voucher = { id: string; voucher_code: string; denomination_type: number; status: string; is_used: boolean; used_at: string | null; used_for_phone: string | null; created_at: string };
type TxResult = { ok: boolean; error?: string; reference?: string; denomination?: number; phone?: string };
export function TouchView() {
  const [rows, setRows] = useState<Voucher[]>([]); const [loading, setLoading] = useState(true); const [error, setError] = useState("");
  const [denom, setDenom] = useState(""); const [phone, setPhone] = useState(""); const [codes, setCodes] = useState(""); const [newDenom, setNewDenom] = useState("");
  const [busy, setBusy] = useState(false); const [result, setResult] = useState<TxResult | null>(null);
  const [editingId, setEditingId] = useState<string | null>(null); const [editCode, setEditCode] = useState(""); const [editDenom, setEditDenom] = useState("");
  async function reload() { setLoading(true); const { data, error: e } = await getSupabase().from("touch_vouchers").select("*").order("created_at", { ascending: false }); if (e) setError(e.message); else { setRows((data ?? []) as Voucher[]); setError(""); } setLoading(false); }
  useEffect(() => { void reload(); }, []);
  const denominations = useMemo(() => [...new Set(rows.map((r) => Number(r.denomination_type)))].sort((a,b)=>a-b), [rows]);
  const available = rows.filter((r) => r.status === "available"); const used = rows.filter((r) => r.is_used);
  async function importCodes(e: FormEvent) { e.preventDefault(); setError(""); const value = Number(newDenom); const normalized = codes.split(/[\s,;]+/).map((v) => v.trim()).filter(Boolean); if (!value || normalized.some((v)=>!/^\d{14}$/.test(v))) { setError("Enter a denomination and only 14-digit voucher codes."); return; }
    setBusy(true); const { error: e2 } = await getSupabase().from("touch_vouchers").insert(normalized.map((voucher_code)=>({ voucher_code, denomination_type:value })));
    if (e2) setError(e2.message); else { setCodes(""); setNewDenom(""); await reload(); } setBusy(false);
  }
  function startEdit(voucher: Voucher) { setError(""); setEditingId(voucher.id); setEditCode(voucher.voucher_code); setEditDenom(String(voucher.denomination_type)); }
  function cancelEdit() { setEditingId(null); setEditCode(""); setEditDenom(""); }
  async function saveEdit(voucher: Voucher) {
    const code = editCode.trim(); const amount = Number(editDenom);
    if (!/^\d{14}$/.test(code) || !Number.isFinite(amount) || amount <= 0) { setError("Enter a valid 14-digit code and a denomination greater than zero."); return; }
    setBusy(true); setError("");
    const { data, error: updateError } = await getSupabase().from("touch_vouchers").update({ voucher_code: code, denomination_type: amount }).eq("id", voucher.id).eq("status", "available").select("id").maybeSingle();
    if (updateError) setError(updateError.message);
    else if (!data) setError("This voucher is no longer available to edit. Refresh the inventory and try again.");
    else { cancelEdit(); await reload(); }
    setBusy(false);
  }
  async function deleteVoucher(voucher: Voucher) {
    if (voucher.status !== "available" || !window.confirm(`Delete voucher ${voucher.voucher_code}? This cannot be undone.`)) return;
    setBusy(true); setError("");
    const { data, error: deleteError } = await getSupabase().from("touch_vouchers").delete().eq("id", voucher.id).eq("status", "available").select("id").maybeSingle();
    if (deleteError) setError(deleteError.message);
    else if (!data) setError("This voucher is no longer available to delete. Refresh the inventory and try again.");
    else { if (editingId === voucher.id) cancelEdit(); await reload(); }
    setBusy(false);
  }
  async function recharge(e: FormEvent) { e.preventDefault(); setBusy(true); setError(""); setResult(null); try { const response=await fetch("/api/touch/recharge", { method:"POST", headers:{"content-type":"application/json"}, body:JSON.stringify({ phone, denomination:Number(denom) }) }); const data=(await response.json()) as TxResult; setResult(data); if (data.ok) { setPhone(""); await reload(); } else setError(data.error ?? "Recharge failed."); } catch { setError("Could not reach the recharge service."); } finally { setBusy(false); } }
  return <>
    <PageHeader title="Touch prepaid" subtitle="Manage scratch card stock and submit verified recharges." />
    <div className="mb-5 grid gap-3 sm:grid-cols-3"><StatCard label="Available"><p className="text-2xl font-semibold text-ink">{available.length}</p></StatCard><StatCard label="Used"><p className="text-2xl font-semibold text-ink">{used.length}</p></StatCard><StatCard label="Inventory"><p className="text-2xl font-semibold text-ink">{rows.length}</p></StatCard></div>
    <div className="grid gap-4 xl:grid-cols-[minmax(0,0.85fr)_minmax(0,1.15fr)]">
      <div className="space-y-4">
        <Card className="p-5"><h2 className="mb-4 flex items-center gap-2 font-semibold text-ink"><Smartphone className="size-4"/> Recharge a Touch line</h2>
          <form className="space-y-4" onSubmit={(e)=>void recharge(e)}><Field label="Customer Touch number" hint="Enter the number as accepted by your Touch account."><Input required inputMode="tel" autoComplete="tel" value={phone} onChange={(e)=>setPhone(e.target.value)} placeholder="03 123 456" /></Field><Field label="Voucher amount"><Select required value={denom} onChange={(e)=>setDenom(e.target.value)}><option value="">Select amount</option>{denominations.map((d)=><option key={d} value={d}>${d} · {available.filter((v)=>Number(v.denomination_type)===d).length} available</option>)}</Select></Field><Button type="submit" loading={busy} disabled={!denom || !phone.trim()}>Confirm recharge</Button></form>
          {result?.ok ? <div className="mt-4 rounded-xl bg-emerald-50 p-3 text-sm text-emerald-800"><CheckCircle2 className="mr-1 inline size-4"/> Recharge confirmed · ${result.denomination} to {result.phone}{result.reference ? ` · Ref ${result.reference}` : ""}</div> : null}
          <ErrorNote error={error}/>
          <p className="mt-3 text-xs leading-relaxed text-muted">Recharge submission requires a verified Touch integration adapter. No voucher is consumed when that integration is unavailable.</p>
        </Card>
        <Card className="p-5"><h2 className="mb-4 flex items-center gap-2 font-semibold text-ink"><PackagePlus className="size-4"/> Add scratch cards</h2><form className="space-y-3" onSubmit={(e)=>void importCodes(e)}><Field label="Voucher denomination (USD)"><Input required inputMode="decimal" type="number" min="0.01" step="0.01" value={newDenom} onChange={(e)=>setNewDenom(e.target.value)} placeholder="4.5"/></Field><Field label="Voucher codes" hint="Paste one 14-digit code per line, or separate with commas/spaces."><textarea required value={codes} onChange={(e)=>setCodes(e.target.value)} rows={5} className="w-full rounded-xl border border-line bg-surface p-3 font-mono text-sm text-ink" placeholder="12345678901234"/></Field><Button type="submit" loading={busy}>Import codes</Button></form></Card>
      </div>
      <Card className="overflow-hidden">
        <div className="border-b border-line p-4"><h2 className="font-semibold text-ink">Voucher stock</h2><p className="mt-1 text-xs text-muted">{loading ? "Loading…" : `${available.length} available · ${used.length} used`}</p></div>
        <div className="max-h-[660px] overflow-auto">
          <table className="w-full min-w-[670px] text-left text-sm">
            <thead className="sticky top-0 bg-subtle text-xs text-muted"><tr><th className="px-4 py-3">Code</th><th className="px-4 py-3">Amount</th><th className="px-4 py-3">Status</th><th className="px-4 py-3">Used for / date</th><th className="px-4 py-3">Actions</th></tr></thead>
            <tbody className="divide-y divide-line">{rows.map((r) => {
              const isEditing = editingId === r.id && r.status === "available";
              return <tr key={r.id}>
                <td className="px-4 py-3 font-mono tracking-wide">{isEditing ? <Input aria-label="Voucher code" inputMode="numeric" maxLength={14} value={editCode} onChange={(e) => setEditCode(e.target.value.replace(/\D/g, ""))} className="min-w-40 font-mono"/> : r.voucher_code}</td>
                <td className="px-4 py-3">{isEditing ? <Input aria-label="Voucher denomination" type="number" min="0.01" step="0.01" value={editDenom} onChange={(e) => setEditDenom(e.target.value)} className="w-28"/> : `$${Number(r.denomination_type)}`}</td>
                <td className="px-4 py-3"><Badge className={r.status==="used"?"bg-emerald-100 text-emerald-700":r.status==="processing"?"bg-amber-100 text-amber-700":"bg-sky-100 text-sky-700"}>{r.status}</Badge></td>
                <td className="px-4 py-3 text-xs text-muted">{r.used_for_phone ?? "—"}{r.used_at ? ` · ${new Date(r.used_at).toLocaleString()}` : ""}</td>
                <td className="px-4 py-3"><div className="flex items-center gap-1">
                  {isEditing ? <><Button type="button" size="sm" disabled={busy} onClick={() => void saveEdit(r)} aria-label="Save voucher changes"><Check className="size-4"/>Save</Button><Button type="button" size="icon" variant="ghost" disabled={busy} onClick={cancelEdit} aria-label="Cancel editing"><X className="size-4"/></Button></> : r.status === "available" ? <><Button type="button" size="icon" variant="ghost" disabled={busy} onClick={() => startEdit(r)} aria-label={`Edit voucher ${r.voucher_code}`} title="Edit voucher"><Pencil className="size-4"/></Button><Button type="button" size="icon" variant="ghost" disabled={busy} onClick={() => void deleteVoucher(r)} aria-label={`Delete voucher ${r.voucher_code}`} title="Delete voucher"><Trash2 className="size-4 text-rose-600"/></Button></> : <span className="text-xs text-muted">—</span>}
                </div></td>
              </tr>;
            })}</tbody>
          </table>
          {!loading && rows.length===0 ? <p className="p-8 text-center text-sm text-muted">No vouchers imported yet.</p>:null}
        </div>
      </Card>
    </div>
  </>;
}
