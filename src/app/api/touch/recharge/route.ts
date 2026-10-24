import { randomUUID } from "node:crypto";
import { NextResponse } from "next/server";
import { createSupabaseServer } from "@/lib/supabase/server";

export const runtime = "nodejs";
type ClaimedVoucher = { id: string; voucher_code: string; denomination_type: number; reservation_id: string };

/**
 * Adapter contract: POST {phone, denomination, voucherCode, requestId}; return
 * {status:"success", reference?:string} only after Touch confirms application,
 * or {status:"rejected"} only for a definitive rejection. Timeouts/other
 * responses are ambiguous and the voucher remains reserved for reconciliation.
 */
export async function POST(request: Request) {
  const supabase = await createSupabaseServer();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ ok: false, error: "Sign in to continue." }, { status: 401 });
  const adapterUrl = process.env.TOUCH_RECHARGE_ADAPTER_URL;
  const adapterKey = process.env.TOUCH_RECHARGE_ADAPTER_KEY;
  if (!adapterUrl || !adapterKey) return NextResponse.json({ ok: false, error: "Touch recharge integration is not configured. No voucher was used." }, { status: 503 });
  let body: { phone?: string; denomination?: number };
  try { body = await request.json(); } catch { return NextResponse.json({ ok: false, error: "Invalid request." }, { status: 400 }); }
  const phone = String(body.phone ?? "").trim();
  const denomination = Number(body.denomination);
  if (!/^[+\d][\d\s()-]{5,19}$/.test(phone) || !Number.isFinite(denomination) || denomination <= 0) return NextResponse.json({ ok: false, error: "Enter a valid phone number and amount." }, { status: 400 });
  const requestId = randomUUID();
  const { data, error } = await supabase.rpc("claim_touch_voucher", { p_denomination: denomination, p_phone: phone, p_reservation: requestId });
  if (error) return NextResponse.json({ ok: false, error: "Could not reserve a voucher." }, { status: 500 });
  const voucher = data as ClaimedVoucher | null;
  if (!voucher) return NextResponse.json({ ok: false, error: "No available voucher for that amount." }, { status: 409 });
  try {
    const response = await fetch(adapterUrl, {
      method: "POST", headers: { "content-type": "application/json", authorization: `Bearer ${adapterKey}`, "idempotency-key": requestId },
      body: JSON.stringify({ phone, denomination, voucherCode: voucher.voucher_code, requestId }), signal: AbortSignal.timeout(45_000),
    });
    const result = await response.json().catch(() => null) as { status?: string; reference?: string } | null;
    if (response.ok && result?.status === "success") {
      const done = await supabase.rpc("finish_touch_voucher", { p_id: voucher.id, p_reservation: requestId, p_outcome: "success" });
      if (done.error || done.data !== true) return NextResponse.json({ ok: false, error: "Touch confirmed the recharge, but inventory finalization failed. Reconcile this reserved voucher before retrying.", reference: result.reference }, { status: 500 });
      return NextResponse.json({ ok: true, phone, denomination, reference: result.reference });
    }
    if (response.ok && result?.status === "rejected") {
      await supabase.rpc("finish_touch_voucher", { p_id: voucher.id, p_reservation: requestId, p_outcome: "rejected" });
      return NextResponse.json({ ok: false, error: "Touch rejected the recharge. Voucher returned to available stock." }, { status: 502 });
    }
    return NextResponse.json({ ok: false, error: "Recharge result is unconfirmed. The voucher is reserved; check provider status before retrying." }, { status: 502 });
  } catch {
    return NextResponse.json({ ok: false, error: "Could not confirm the recharge. The voucher remains reserved; check provider status before retrying." }, { status: 502 });
  }
}
