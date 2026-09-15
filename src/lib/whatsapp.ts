import { type DualAmount, formatMoney } from "./finance";

/**
 * Normalise a Lebanese phone number to wa.me format (digits only, with 961).
 *   "03 123 456"     → "9613123456"
 *   "+961 70 123456" → "96170123456"
 *   "0096176123456"  → "96176123456"
 * Returns null when it can't be a valid number.
 */
export function normalizeLebanesePhone(raw: string | null | undefined): string | null {
  if (!raw) return null;
  let d = raw.replace(/\D/g, "");
  if (d.startsWith("00")) d = d.slice(2);
  if (!d.startsWith("961")) {
    if (d.startsWith("0")) d = d.slice(1); // local trunk prefix, e.g. 03 → 3
    d = `961${d}`;
  }
  // 961 + 7 digits (03xxxxxx style) or 8 digits (70/71/76/78/79/81…)
  return /^961\d{7,8}$/.test(d) ? d : null;
}

export function buildReminderMessage(opts: {
  name: string;
  balance: DualAmount;
  fromName?: string | null;
  lbpPerUsd?: number;
}): string {
  const { name, balance, fromName } = opts;
  const owesMe = balance.USD > 0 || balance.LBP > 0;
  const iOwe = balance.USD < 0 || balance.LBP < 0;

  const lines: string[] = [`Hi ${name} 👋`, ""];
  if (owesMe && !iOwe) lines.push("Friendly reminder of your outstanding balance:");
  else if (iOwe && !owesMe) lines.push("Just confirming the balance I owe you:");
  else lines.push("Here is our current balance summary:");
  lines.push("");

  const row = (cur: "USD" | "LBP", label: string) => {
    const v = balance[cur];
    if (v === 0) return `• ${label}: settled ✅`;
    return `• ${label}: ${formatMoney(Math.abs(v), cur)} ${v > 0 ? "(owed to me)" : "(I owe you)"}`;
  };
  lines.push(row("USD", "USD"), row("LBP", "LBP"));
  lines.push("", `Updated: ${new Date().toLocaleDateString("en-GB")}`, "Thank you 🙏");
  if (fromName) lines.push(`— ${fromName}`);
  return lines.join("\n");
}

/** https://wa.me/<number>?text=… — falls back to the contact picker if no number. */
export function whatsappLink(phone: string | null | undefined, message: string): string {
  const n = normalizeLebanesePhone(phone);
  const text = encodeURIComponent(message);
  return n ? `https://wa.me/${n}?text=${text}` : `https://wa.me/?text=${text}`;
}
