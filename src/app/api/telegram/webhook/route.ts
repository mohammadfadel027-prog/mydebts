import { createSupabaseAdmin, supabaseOwnerId } from "@/lib/supabase/admin";

export const runtime = "nodejs";

const API = () => `https://api.telegram.org/bot${process.env.TELEGRAM_BOT_TOKEN}`;
type TgUser = { id: number };
type TgMessage = { message_id: number; chat: { id: number; type?: string }; from?: TgUser; text?: string };
type TgCallback = { id: string; from: TgUser; message?: TgMessage; data?: string };
type Update = { message?: TgMessage; callback_query?: TgCallback };
type Session = {
  step?: string;
  direction?: "receivable" | "payable";
  contactId?: string;
  contactName?: string;
  addContactId?: string;
  addContactName?: string;
  subtractContactId?: string;
  subtractContactName?: string;
  creditId?: string;
  creditPerson?: string;
  creditProvider?: "alfa" | "touch";
  creditKind?: "owed" | "stored";
  creditAmount?: number;
  creditNotes?: string;
  currency?: "USD" | "LBP";
  amount?: number;
  description?: string;
};

async function tg(method: string, body: Record<string, unknown>) {
  const r = await fetch(`${API()}/${method}`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
  if (!r.ok) throw new Error(`Telegram API ${method} failed: ${r.status}`);
  return r.json();
}
async function say(chatId: number, text: string, extra: Record<string, unknown> = {}) {
  return tg("sendMessage", { chat_id: chatId, text, ...extra });
}
const menu = { keyboard: [["➕ Record debt", "🔁 Transfer debt"], ["⚖️ Set balance to zero"], ["📊 Balances", "📄 Customer PDF"], ["📱 View credits", "➕ Add credit"], ["🗑 Remove credit", "❔ Help"]], resize_keyboard: true };
const inline = (buttons: { text: string; callback_data: string }[][]) => ({ inline_keyboard: buttons });
const money = (n: number, c: string) => `${new Intl.NumberFormat("en-US", { maximumFractionDigits: c === "LBP" ? 0 : 2 }).format(n)} ${c}`;

async function getSession(id: number): Promise<Session> {
  const sb = createSupabaseAdmin();
  const { data } = await sb.from("telegram_bot_sessions").select("state").eq("telegram_user_id", id).maybeSingle();
  return (data?.state ?? {}) as Session;
}
async function setSession(id: number, state: Session) {
  const { error } = await createSupabaseAdmin().from("telegram_bot_sessions").upsert({ telegram_user_id: id, state, updated_at: new Date().toISOString() });
  if (error) throw error;
}
async function ownerData() {
  const userId = supabaseOwnerId();
  if (!userId) throw new Error("SUPABASE_OWNER_USER_ID is not configured");
  return { sb: createSupabaseAdmin(), userId };
}

async function chooseContact(chatId: number, telegramId: number, purpose: "record" | "pdf") {
  const { sb, userId } = await ownerData();
  const { data, error } = await sb.from("contact_balances").select("contact_id,name,balance_usd,balance_lbp").eq("user_id", userId).order("name");
  if (error) throw error;
  const active = (data ?? []).filter((x) => Number(x.balance_usd) !== 0 || Number(x.balance_lbp) !== 0);
  const current = await getSession(telegramId);
  await setSession(telegramId, purpose === "record" ? { ...current, step: "contact" } : { step: "pdf_contact" });
  const buttons = active.map((x) => [{ text: `${x.name} · ${money(Number(x.balance_usd), "USD")} / ${money(Number(x.balance_lbp), "LBP")}`, callback_data: `contact:${x.contact_id}` }]);
  if (purpose === "record") buttons.push([{ text: "➕ Create new customer", callback_data: "new_contact" }]);
  if (!active.length && purpose === "pdf") return say(chatId, "There are no customers with an outstanding balance yet.", { reply_markup: menu });
  return say(chatId, purpose === "record" ? "Choose a customer with an open balance, or create a new customer:" : "Choose a customer for the PDF statement:", { reply_markup: inline(buttons) });
}

async function chooseTransferContact(chatId: number, telegramId: number, side: "add" | "subtract") {
  const { sb, userId } = await ownerData();
  const { data, error } = await sb.from("contact_balances").select("contact_id,name,balance_usd,balance_lbp").eq("user_id", userId).order("name");
  if (error) throw error;
  const current = await getSession(telegramId);
  const active = (data ?? []).filter((x) => Number(x.balance_usd) !== 0 || Number(x.balance_lbp) !== 0);
  const excluded = side === "subtract" ? current.addContactId : undefined;
  const buttons = active.filter((x) => x.contact_id !== excluded).map((x) => [{
    text: `${x.name} · ${money(Number(x.balance_usd), "USD")} / ${money(Number(x.balance_lbp), "LBP")}`,
    callback_data: `transfer_contact:${side}:${x.contact_id}`,
  }]);
  if (!buttons.length) return say(chatId, "You need two different customers with open balances to transfer between.", { reply_markup: menu });
  await setSession(telegramId, { ...current, step: side === "add" ? "transfer_add" : "transfer_subtract" });
  return say(chatId, side === "add" ? "Choose the customer whose balance will increase (+):" : "Choose the customer whose balance will decrease (−):", { reply_markup: inline(buttons) });
}

async function chooseContactToClear(chatId: number, telegramId: number) {
  const { sb, userId } = await ownerData();
  const { data, error } = await sb.from("contact_balances").select("contact_id,name,balance_usd,balance_lbp").eq("user_id", userId).order("name");
  if (error) throw error;
  const outstanding = (data ?? []).filter((c) => Number(c.balance_usd) !== 0 || Number(c.balance_lbp) !== 0);
  if (!outstanding.length) return say(chatId, "There are no customers with a non-zero balance.", { reply_markup: menu });
  await setSession(telegramId, { step: "zero_balance_contact" });
  const buttons = outstanding.map((c) => [{ text: `${c.name} · ${money(Number(c.balance_usd), "USD")} / ${money(Number(c.balance_lbp), "LBP")}`, callback_data: `zero_contact:${c.contact_id}` }]);
  return say(chatId, "Choose the customer whose USD and LBP balances you want to set to zero:", { reply_markup: inline(buttons) });
}

async function showCredits(chatId: number) {
  const { sb, userId } = await ownerData();
  const [{ data, error }, { data: settings }] = await Promise.all([
    sb.from("telecom_credits").select("person_name,provider,kind,credit_amount,notes,include_in_jarde,last_updated").eq("user_id", userId).order("last_updated", { ascending: false }),
    sb.from("user_settings").select("telecom_rate").eq("user_id", userId).maybeSingle(),
  ]);
  if (error) throw error;
  const credits = data ?? [];
  if (!credits.length) return say(chatId, "No telecom credit records yet. Use ➕ Add credit to record one.", { reply_markup: menu });
  const alfa = credits.filter((c) => c.provider === "alfa").reduce((sum, c) => sum + Number(c.credit_amount), 0);
  const touch = credits.filter((c) => c.provider === "touch").reduce((sum, c) => sum + Number(c.credit_amount), 0);
  const total = alfa + touch;
  const rate = Number(settings?.telecom_rate ?? 0.935);
  const heading = `📱 Telecom credits\nAlfa: ${money(alfa, "USD")} · Touch: ${money(touch, "USD")}\nTotal: ${money(total, "USD")} (≈ ${money(total * rate, "USD")} real value)\n`;
  const lines = credits.map((c) => `• ${c.person_name} · ${String(c.provider).toUpperCase()} · ${c.kind === "owed" ? "Owed to me" : "Stored on line"} · ${money(Number(c.credit_amount), "USD")}${c.include_in_jarde ? "" : " · excluded from Jarde"}${c.notes ? `\n  ${c.notes}` : ""}`);
  let chunk = heading;
  const chunks: string[] = [];
  for (const line of lines) {
    if (chunk.length + line.length + 1 > 3600) { chunks.push(chunk); chunk = ""; }
    chunk += `${chunk ? "\n" : ""}${line}`;
  }
  if (chunk) chunks.push(chunk);
  for (let index = 0; index < chunks.length; index++) await say(chatId, chunks[index], index === chunks.length - 1 ? { reply_markup: menu } : {});
}

async function sendBalancesPdf(chatId: number) {
  const { sb, userId } = await ownerData();
  const [{ data, error }, { data: settings }] = await Promise.all([
    sb.from("contact_balances").select("name,balance_usd,balance_lbp").eq("user_id", userId).order("name"),
    sb.from("user_settings").select("display_name").eq("user_id", userId).maybeSingle(),
  ]);
  if (error) throw error;
  const active = (data ?? []).filter((x) => Number(x.balance_usd) !== 0 || Number(x.balance_lbp) !== 0);
  const totalUsd = active.reduce((n, x) => n + Number(x.balance_usd), 0);
  const totalLbp = active.reduce((n, x) => n + Number(x.balance_lbp), 0);
  const [{ jsPDF }, { default: autoTable }] = await Promise.all([import("jspdf"), import("jspdf-autotable")]);
  const doc = new jsPDF({ orientation: "landscape", unit: "mm", format: "a4" });
  doc.setFontSize(20).text("Customer Balances", 14, 18);
  doc.setFontSize(10).text(`${settings?.display_name ? `${settings.display_name} · ` : ""}${new Date().toLocaleDateString("en-GB")}`, 14, 25);
  autoTable(doc, {
    startY: 32,
    head: [["Customer", "USD balance", "LBP balance"]],
    body: active.length
      ? active.map((x) => [x.name, money(Number(x.balance_usd), "USD"), money(Number(x.balance_lbp), "LBP")])
      : [["No outstanding customer balances", "", ""]],
    foot: [["Net total", money(totalUsd, "USD"), money(totalLbp, "LBP")]],
    styles: { fontSize: 11, cellPadding: 4 },
    headStyles: { fillColor: [30, 41, 59] },
    footStyles: { fillColor: [30, 41, 59], fontStyle: "bold" },
    columnStyles: { 1: { halign: "right" }, 2: { halign: "right" } },
    margin: { left: 14, right: 14 },
  });
  const form = new FormData();
  form.append("chat_id", String(chatId));
  form.append("caption", "Customer balance overview");
  form.append("document", new Blob([doc.output("arraybuffer")], { type: "application/pdf" }), `customer_balances_${new Date().toISOString().slice(0, 10)}.pdf`);
  const response = await fetch(`${API()}/sendDocument`, { method: "POST", body: form });
  const result = await response.json().catch(() => null) as { ok?: boolean; description?: string } | null;
  if (!response.ok || !result?.ok) {
    console.error("Telegram balance PDF upload failed", { status: response.status, description: result?.description });
    return say(chatId, `I couldn't send the balances PDF${result?.description ? `: ${result.description}` : ". Please try again."}`, { reply_markup: menu });
  }
  await say(chatId, "Here is your customer balance overview.", { reply_markup: menu });
}

async function chooseCreditToRemove(chatId: number, telegramId: number) {
  const { sb, userId } = await ownerData();
  const { data, error } = await sb.from("telecom_credits").select("id,person_name,provider,kind,credit_amount").eq("user_id", userId).order("last_updated", { ascending: false });
  if (error) throw error;
  if (!data?.length) return say(chatId, "There are no credit records to remove.", { reply_markup: menu });
  await setSession(telegramId, { step: "credit_remove" });
  const buttons = data.map((c) => [{
    text: `${c.person_name.slice(0, 18)} · ${String(c.provider).toUpperCase()} · ${money(Number(c.credit_amount), "USD")}`,
    callback_data: `remove_credit:${c.id}`,
  }]);
  return say(chatId, "Select the existing credit record to remove:", { reply_markup: inline(buttons) });
}

async function handleCallback(q: TgCallback) {
  const chatId = q.message?.chat.id;
  if (!chatId) return;
  await tg("answerCallbackQuery", { callback_query_id: q.id });
  const id = q.from.id;
  const data = q.data ?? "";
  if (data === "cancel") {
    await setSession(id, {});
    return say(chatId, "Cancelled.", { reply_markup: menu });
  }
  if (data === "dir:receivable" || data === "dir:payable") {
    await setSession(id, { step: "contact", direction: data.slice(4) as Session["direction"] });
    return chooseContact(chatId, id, "record");
  }
  if (data === "transfer_start") return chooseTransferContact(chatId, id, "add");
  if (data.startsWith("zero_contact:")) {
    const s = await getSession(id);
    if (s.step !== "zero_balance_contact") return say(chatId, "This action expired. Start again from the menu.", { reply_markup: menu });
    const contactId = data.slice("zero_contact:".length);
    const { sb, userId } = await ownerData();
    const { data: contact } = await sb.from("contacts").select("id,name").eq("id", contactId).eq("user_id", userId).maybeSingle();
    if (!contact) return say(chatId, "Customer not found. Please start again.", { reply_markup: menu });
    const { data: balance } = await sb.from("contact_balances").select("balance_usd,balance_lbp").eq("user_id", userId).eq("contact_id", contactId).maybeSingle();
    await setSession(id, { step: "zero_balance_confirm", contactId, contactName: contact.name });
    return say(chatId, `Set ${contact.name}'s balance to zero?\nCurrent balance: ${money(Number(balance?.balance_usd ?? 0), "USD")} · ${money(Number(balance?.balance_lbp ?? 0), "LBP")}\n\nThis records adjustment entries and keeps the transaction history.`, { reply_markup: inline([[{ text: "✅ Set to zero", callback_data: "confirm_zero_balance" }, { text: "Cancel", callback_data: "cancel" }]]) });
  }
  if (data === "confirm_zero_balance") {
    const s = await getSession(id);
    if (s.step !== "zero_balance_confirm" || !s.contactId) return say(chatId, "This action expired. Start again from the menu.", { reply_markup: menu });
    const { sb, userId } = await ownerData();
    const { data: result, error } = await sb.rpc("zero_contact_debt_balance", { p_user_id: userId, p_contact_id: s.contactId });
    if (error) throw error;
    await setSession(id, {});
    const cleared = Array.isArray(result) ? result[0] : result;
    const amounts = cleared
      ? `${money(Number(cleared.usd_before), "USD")} · ${money(Number(cleared.lbp_before), "LBP")}`
      : "the existing balance";
    return say(chatId, `✅ ${s.contactName}'s balance is now zero.\nCleared: ${amounts}`, { reply_markup: menu });
  }
  if (data.startsWith("transfer_contact:")) {
    const [, side, contactId] = data.split(":");
    const s = await getSession(id);
    const expectedStep = side === "add" ? "transfer_add" : "transfer_subtract";
    if ((side !== "add" && side !== "subtract") || s.step !== expectedStep) return say(chatId, "This transfer step expired. Start again from the menu.", { reply_markup: menu });
    const { sb, userId } = await ownerData();
    const { data: contact } = await sb.from("contacts").select("id,name").eq("id", contactId).eq("user_id", userId).maybeSingle();
    if (!contact) return say(chatId, "Customer not found. Please start the transfer again.", { reply_markup: menu });
    if (side === "add") {
      await setSession(id, { ...s, step: "transfer_subtract", addContactId: contact.id, addContactName: contact.name });
      return chooseTransferContact(chatId, id, "subtract");
    }
    if (contact.id === s.addContactId) return say(chatId, "Choose a different customer for the second side of the transfer.");
    await setSession(id, { ...s, step: "transfer_currency", subtractContactId: contact.id, subtractContactName: contact.name });
    return say(chatId, `Transfer between ${s.addContactName} (+) and ${contact.name} (−). Choose currency:`, { reply_markup: inline([[{ text: "USD", callback_data: "transfer_currency:USD" }, { text: "LBP", callback_data: "transfer_currency:LBP" }]]) });
  }
  if (data.startsWith("transfer_currency:")) {
    const s = await getSession(id);
    if (s.step !== "transfer_currency") return say(chatId, "This transfer step expired. Start again from the menu.", { reply_markup: menu });
    const currency = data.slice("transfer_currency:".length);
    if (currency !== "USD" && currency !== "LBP") return say(chatId, "Choose USD or LBP.");
    await setSession(id, { ...s, step: "transfer_amount", currency });
    return say(chatId, `Enter the amount in ${currency}${currency === "LBP" ? " (whole lira)" : ""}:`);
  }
  if (data === "save_transfer") {
    const s = await getSession(id);
    if (s.step !== "transfer_confirm" || !s.addContactId || !s.subtractContactId || !s.currency || !s.amount) return say(chatId, "This transfer expired. Please start again.", { reply_markup: menu });
    const { sb, userId } = await ownerData();
    const { error } = await sb.rpc("transfer_debt_between_contacts", {
      p_user_id: userId,
      p_add_contact_id: s.addContactId,
      p_subtract_contact_id: s.subtractContactId,
      p_amount: s.amount,
      p_currency: s.currency,
      p_add_description: `Balance transfer (+) with ${s.subtractContactName}${s.description ? ` · ${s.description}` : ""}`,
      p_subtract_description: `Balance transfer (−) with ${s.addContactName}${s.description ? ` · ${s.description}` : ""}`,
    });
    if (error) throw error;
    await setSession(id, {});
    return say(chatId, `✅ Transfer recorded\n${s.addContactName}: +${money(s.amount, s.currency)}\n${s.subtractContactName}: −${money(s.amount, s.currency)}${s.description ? `\nNote: ${s.description}` : ""}`, { reply_markup: menu });
  }
  if (data.startsWith("credit_provider:")) {
    const s = await getSession(id);
    const provider = data.slice("credit_provider:".length);
    if (s.step !== "credit_provider" || (provider !== "alfa" && provider !== "touch")) return say(chatId, "This credit entry expired. Start again from the menu.", { reply_markup: menu });
    await setSession(id, { ...s, step: "credit_kind", creditProvider: provider });
    return say(chatId, "Choose what this credit represents:", { reply_markup: inline([[{ text: "Owed to me", callback_data: "credit_kind:owed" }, { text: "Stored on their line", callback_data: "credit_kind:stored" }]]) });
  }
  if (data.startsWith("credit_kind:")) {
    const s = await getSession(id);
    const kind = data.slice("credit_kind:".length);
    if (s.step !== "credit_kind" || (kind !== "owed" && kind !== "stored")) return say(chatId, "This credit entry expired. Start again from the menu.", { reply_markup: menu });
    await setSession(id, { ...s, step: "credit_person", creditKind: kind });
    return say(chatId, "Enter the person's name or phone line:");
  }
  if (data.startsWith("remove_credit:")) {
    const s = await getSession(id);
    if (s.step !== "credit_remove") return say(chatId, "This remove action expired. Start again from the menu.", { reply_markup: menu });
    const creditId = data.slice("remove_credit:".length);
    const { sb, userId } = await ownerData();
    const { data: credit } = await sb.from("telecom_credits").select("id,person_name,provider,kind,credit_amount").eq("id", creditId).eq("user_id", userId).maybeSingle();
    if (!credit) return say(chatId, "Credit record not found. Refresh the list and try again.", { reply_markup: menu });
    await setSession(id, { step: "credit_remove_confirm", creditId });
    return say(chatId, `Remove this credit record?\n${credit.person_name} · ${String(credit.provider).toUpperCase()} · ${credit.kind === "owed" ? "Owed to me" : "Stored on line"}\n${money(Number(credit.credit_amount), "USD")}`, { reply_markup: inline([[{ text: "🗑 Confirm removal", callback_data: "confirm_remove_credit" }, { text: "Cancel", callback_data: "cancel" }]]) });
  }
  if (data === "confirm_remove_credit") {
    const s = await getSession(id);
    if (s.step !== "credit_remove_confirm" || !s.creditId) return say(chatId, "This remove action expired. Start again from the menu.", { reply_markup: menu });
    const { sb, userId } = await ownerData();
    const { error } = await sb.from("telecom_credits").delete().eq("id", s.creditId).eq("user_id", userId);
    if (error) throw error;
    await setSession(id, {});
    return say(chatId, "✅ Credit record removed.", { reply_markup: menu });
  }
  if (data === "save_credit") {
    const s = await getSession(id);
    if (s.step !== "credit_confirm" || !s.creditPerson || !s.creditProvider || !s.creditKind || !s.creditAmount) return say(chatId, "This credit entry expired. Please start again.", { reply_markup: menu });
    const { sb, userId } = await ownerData();
    const { error } = await sb.from("telecom_credits").insert({
      user_id: userId,
      person_name: s.creditPerson,
      provider: s.creditProvider,
      kind: s.creditKind,
      credit_amount: s.creditAmount,
      notes: s.creditNotes || null,
      last_updated: new Date().toISOString(),
    });
    if (error) throw error;
    await setSession(id, {});
    return say(chatId, `✅ Credit recorded\n${s.creditPerson} · ${s.creditProvider.toUpperCase()} · ${s.creditKind === "owed" ? "Owed to me" : "Stored on line"}\n${money(s.creditAmount, "USD")}${s.creditNotes ? `\nNote: ${s.creditNotes}` : ""}`, { reply_markup: menu });
  }
  if (data === "new_contact") {
    const s = await getSession(id);
    await setSession(id, { ...s, step: "new_name" });
    return say(chatId, "Send the new customer's name:");
  }
  if (data.startsWith("contact:")) {
    const contactId = data.slice(8);
    const s = await getSession(id);
    if (s.step === "pdf_contact") return sendStatement(chatId, contactId);
    const { sb, userId } = await ownerData();
    const { data: contact } = await sb.from("contacts").select("name").eq("id", contactId).eq("user_id", userId).maybeSingle();
    if (!contact) return say(chatId, "Customer not found. Please start again.", { reply_markup: menu });
    await setSession(id, { ...s, step: "currency", contactId, contactName: contact.name });
    return say(chatId, `Customer: ${contact.name}\nChoose the currency:`, { reply_markup: inline([[{ text: "USD", callback_data: "currency:USD" }, { text: "LBP", callback_data: "currency:LBP" }]]) });
  }
  if (data.startsWith("currency:")) {
    const s = await getSession(id);
    if (s.step !== "currency") return say(chatId, "Please start a new record from the menu.", { reply_markup: menu });
    await setSession(id, { ...s, step: "amount", currency: data.slice(9) as "USD" | "LBP" });
    return say(chatId, `Enter the amount in ${data.slice(9)}${data.endsWith("LBP") ? " (whole lira)" : ""}:`);
  }
  if (data === "save_record") {
    const s = await getSession(id);
    if (s.step !== "confirm" || !s.contactId || !s.direction || !s.currency || !s.amount) return say(chatId, "This entry expired. Please start again.", { reply_markup: menu });
    const { sb, userId } = await ownerData();
    const { error } = await sb.from("debt_transactions").insert({ user_id: userId, contact_id: s.contactId, direction: s.direction, amount: s.amount, currency: s.currency, description: s.description || null, status: "pending" });
    if (error) throw error;
    await setSession(id, {});
    return say(chatId, `✅ Recorded ${money(s.amount, s.currency)} for ${s.contactName}.`, { reply_markup: menu });
  }
}

async function sendStatement(chatId: number, contactId: string) {
  const { sb, userId } = await ownerData();
  const [{ data: contact }, { data: tx }, { data: settings }] = await Promise.all([
    sb.from("contacts").select("id,name,phone").eq("id", contactId).eq("user_id", userId).single(),
    sb.from("debt_transactions").select("id,user_id,contact_id,direction,amount,currency,description,occurred_at,status,paid_at,created_at").eq("user_id", userId).eq("contact_id", contactId).order("occurred_at"),
    sb.from("user_settings").select("display_name,lbp_per_usd").eq("user_id", userId).maybeSingle(),
  ]);
  if (!contact || !tx) return say(chatId, "Could not load this customer statement.", { reply_markup: menu });
  const [{ jsPDF }, { default: autoTable }] = await Promise.all([import("jspdf"), import("jspdf-autotable")]);
  const doc = new jsPDF();
  doc.setFontSize(18).text("Customer Account Statement", 14, 18);
  doc.setFontSize(11).text(`${contact.name}${contact.phone ? ` · ${contact.phone}` : ""}`, 14, 27);
  doc.text(`Outstanding USD: ${money(tx.filter((x) => x.currency === "USD" && x.status === "pending").reduce((n, x) => n + (x.direction === "receivable" ? Number(x.amount) : -Number(x.amount)), 0), "USD")}`, 14, 36);
  doc.text(`Outstanding LBP: ${money(tx.filter((x) => x.currency === "LBP" && x.status === "pending").reduce((n, x) => n + (x.direction === "receivable" ? Number(x.amount) : -Number(x.amount)), 0), "LBP")}`, 14, 43);
  autoTable(doc, { startY: 50, head: [["Date", "Direction", "Amount", "Currency", "Status", "Description"]], body: tx.map((x) => [new Date(x.occurred_at).toLocaleDateString("en-GB"), x.direction === "receivable" ? "Owed to me" : "I owe", Number(x.amount).toLocaleString("en-US"), x.currency, x.status, x.description ?? ""]), styles: { fontSize: 8 } });
  const bytes = doc.output("arraybuffer");
  const form = new FormData();
  form.append("chat_id", String(chatId));
  form.append("caption", `Statement for ${contact.name}${settings?.display_name ? ` · ${settings.display_name}` : ""}`);
  form.append("document", new Blob([bytes], { type: "application/pdf" }), `statement_${contact.name.replace(/[^\w-]/g, "_")}.pdf`);
  const r = await fetch(`${API()}/sendDocument`, { method: "POST", body: form });
  if (!r.ok) throw new Error(`Telegram PDF upload failed: ${r.status}`);
  await setSession(chatId, {});
}

async function message(m: TgMessage) {
  const chatId = m.chat.id;
  const id = m.from!.id;
  const text = (m.text ?? "").trim();
  if (text === "/start" || text === "❔ Help") {
    await setSession(id, {});
    return say(chatId, "Welcome to MyDebts. This private bot records transactions in your existing ledger. Choose an action below.", { reply_markup: menu });
  }
  if (text === "➕ Record debt" || text === "/record") return say(chatId, "Choose the debt direction:", { reply_markup: inline([[{ text: "Customer owes me", callback_data: "dir:receivable" }, { text: "I owe customer", callback_data: "dir:payable" }]]) });
  if (text === "🔁 Transfer debt" || text === "/transfer") return chooseTransferContact(chatId, id, "add");
  if (text === "⚖️ Set balance to zero" || text === "/zero_balance") return chooseContactToClear(chatId, id);
  if (text === "➕ Add credit" || text === "/credit_add") {
    await setSession(id, { step: "credit_provider" });
    return say(chatId, "Choose the telecom provider:", { reply_markup: inline([[{ text: "Alfa", callback_data: "credit_provider:alfa" }, { text: "Touch", callback_data: "credit_provider:touch" }]]) });
  }
  if (text === "📱 View credits" || text === "/credits") return showCredits(chatId);
  if (text === "🗑 Remove credit" || text === "/credit_remove") return chooseCreditToRemove(chatId, id);
  if (text === "📊 Balances" || text === "/balances") {
    return sendBalancesPdf(chatId);
  }
  if (text === "📄 Customer PDF" || text === "/pdf") return chooseContact(chatId, id, "pdf");
  const s = await getSession(id);
  if (s.step === "new_name") {
    if (!text || text.length > 100) return say(chatId, "Please send a customer name up to 100 characters.");
    const { sb, userId } = await ownerData();
    const { data, error } = await sb.from("contacts").insert({ user_id: userId, name: text }).select("id,name").single();
    if (error?.code === "23505") return say(chatId, "That customer name already exists. Choose them from the customer list.", { reply_markup: menu });
    if (error) throw error;
    await setSession(id, { ...s, step: "currency", contactId: data.id, contactName: data.name });
    return say(chatId, `Created ${data.name}. Choose the transaction currency:`, { reply_markup: inline([[{ text: "USD", callback_data: "currency:USD" }, { text: "LBP", callback_data: "currency:LBP" }]]) });
  }
  if (s.step === "amount") {
    const amount = Number(text.replace(/,/g, ""));
    if (!Number.isFinite(amount) || amount <= 0 || (s.currency === "LBP" && !Number.isInteger(amount))) return say(chatId, `Enter a valid positive ${s.currency === "LBP" ? "whole-lira " : ""}amount:`);
    await setSession(id, { ...s, step: "description", amount });
    return say(chatId, "Add an optional note or description, or send - to skip:");
  }
  if (s.step === "transfer_amount") {
    const amount = Number(text.replace(/,/g, ""));
    if (!Number.isFinite(amount) || amount <= 0 || (s.currency === "LBP" && !Number.isInteger(amount))) return say(chatId, `Enter a valid positive ${s.currency === "LBP" ? "whole-lira " : ""}amount:`);
    await setSession(id, { ...s, step: "transfer_description", amount });
    return say(chatId, "Add an optional transfer note, or send - to skip:");
  }
  if (s.step === "transfer_description") {
    const description = text === "-" ? "" : text.slice(0, 500);
    await setSession(id, { ...s, step: "transfer_confirm", description });
    return say(chatId, `Confirm balance transfer\nIncrease (+): ${s.addContactName}\nDecrease (−): ${s.subtractContactName}\nAmount: ${money(s.amount!, s.currency!)}${description ? `\nNote: ${description}` : ""}\n\nBoth ledger entries will be saved together. Continue?`, { reply_markup: inline([[{ text: "✅ Confirm transfer", callback_data: "save_transfer" }, { text: "Cancel", callback_data: "cancel" }]]) });
  }
  if (s.step === "credit_person") {
    if (!text || text.length > 100) return say(chatId, "Please enter a name up to 100 characters.");
    await setSession(id, { ...s, step: "credit_amount", creditPerson: text });
    return say(chatId, "Enter remaining credit in telecom dollar units (for example 25 or 12.5):");
  }
  if (s.step === "credit_amount") {
    const amount = Number(text.replace(/,/g, ""));
    if (!Number.isFinite(amount) || amount <= 0 || Math.round(amount * 100) !== amount * 100) return say(chatId, "Enter a positive amount with up to two decimal places.");
    await setSession(id, { ...s, step: "credit_notes", creditAmount: amount });
    return say(chatId, "Add an optional note, or send - to skip:");
  }
  if (s.step === "credit_notes") {
    const creditNotes = text === "-" ? "" : text.slice(0, 500);
    await setSession(id, { ...s, step: "credit_confirm", creditNotes });
    return say(chatId, `Confirm credit entry\nPerson: ${s.creditPerson}\nProvider: ${s.creditProvider?.toUpperCase()}\nType: ${s.creditKind === "owed" ? "Owed to me" : "Stored on their line"}\nRemaining credit: ${money(s.creditAmount!, "USD")}${creditNotes ? `\nNote: ${creditNotes}` : ""}\n\nSave this record?`, { reply_markup: inline([[{ text: "✅ Save credit", callback_data: "save_credit" }, { text: "Cancel", callback_data: "cancel" }]]) });
  }
  if (s.step === "description") {
    const description = text === "-" ? "" : text.slice(0, 500);
    await setSession(id, { ...s, step: "confirm", description });
    return say(chatId, `Confirm transaction\nCustomer: ${s.contactName}\nDirection: ${s.direction === "receivable" ? "Customer owes me" : "I owe customer"}\nAmount: ${money(s.amount!, s.currency!)}${description ? `\nNote: ${description}` : ""}\n\nSave this entry?`, { reply_markup: inline([[{ text: "✅ Save", callback_data: "save_record" }, { text: "Cancel", callback_data: "cancel" }]]) });
  }
  if (text === "/cancel") { await setSession(id, {}); return say(chatId, "Cancelled.", { reply_markup: menu }); }
  return say(chatId, "Use the menu buttons to continue.", { reply_markup: menu });
}

export async function POST(req: Request) {
  const token = process.env.TELEGRAM_BOT_TOKEN;
  const secret = process.env.TELEGRAM_WEBHOOK_SECRET;
  const owner = Number(process.env.TELEGRAM_OWNER_ID);
  if (!token || !secret || !owner || !supabaseOwnerId() || !process.env.SUPABASE_SERVICE_ROLE_KEY) return Response.json({ error: "Telegram bot is not configured" }, { status: 503 });
  if (req.headers.get("x-telegram-bot-api-secret-token") !== secret) return new Response("Unauthorized", { status: 401 });
  try {
    const update = await req.json() as Update;
    const user = update.message?.from ?? update.callback_query?.from;
    const chatId = update.message?.chat.id ?? update.callback_query?.message?.chat.id;
    if (!user || !chatId) return Response.json({ ok: true });
    const chatType = update.message?.chat.type;
    if ((chatType && chatType !== "private") || chatId !== user.id) return Response.json({ ok: true });
    if (user.id !== owner) {
      if (update.message) await say(chatId, "⛔ This bot is private and only its owner can use it.");
      if (update.callback_query) await tg("answerCallbackQuery", { callback_query_id: update.callback_query.id, text: "Private bot", show_alert: true });
      return Response.json({ ok: true });
    }
    if (update.callback_query) await handleCallback(update.callback_query);
    else if (update.message) await message(update.message);
    return Response.json({ ok: true });
  } catch (error) {
    console.error("Telegram webhook error", error);
    return Response.json({ ok: true });
  }
}
