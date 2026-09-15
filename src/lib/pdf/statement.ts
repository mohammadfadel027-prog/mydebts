/**
 * PDF statements with jsPDF + jspdf-autotable.
 * Loaded lazily (dynamic import) so the ~300 KB PDF engine only ships when
 * someone clicks "Export PDF".
 */
import type { Contact, DebtTransaction } from "../types";
import {
  type DualAmount,
  computeRunningBalance,
  dualToUsd,
  formatMoney,
  ledgerTotals,
  outstandingBalance,
} from "../finance";

const BRAND: [number, number, number] = [15, 118, 110]; // teal-700
const MUTED: [number, number, number] = [100, 116, 139];

const fmtDate = (iso: string) =>
  new Date(iso).toLocaleDateString("en-GB", { day: "2-digit", month: "short", year: "numeric" });
const fmtTime = (iso: string) => new Date(iso).toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit" });
const stamp = () => new Date().toLocaleString("en-GB", { dateStyle: "medium", timeStyle: "short" });
const fileSafe = (s: string) => s.replace(/[^\w\-]+/g, "_").slice(0, 40);

async function loadPdf() {
  const [{ jsPDF }, { default: autoTable }] = await Promise.all([import("jspdf"), import("jspdf-autotable")]);
  return { jsPDF, autoTable };
}

type Doc = InstanceType<Awaited<ReturnType<typeof loadPdf>>["jsPDF"]>;
const lastY = (doc: Doc) => (doc as unknown as { lastAutoTable: { finalY: number } }).lastAutoTable.finalY;

function header(doc: Doc, title: string, subtitle: string, owner?: string | null) {
  const w = doc.internal.pageSize.getWidth();
  doc.setFillColor(...BRAND);
  doc.rect(0, 0, w, 26, "F");
  doc.setTextColor(255, 255, 255);
  doc.setFont("helvetica", "bold").setFontSize(16).text(title, 14, 12);
  doc.setFont("helvetica", "normal").setFontSize(9).text(subtitle, 14, 19);
  doc.text(`Generated ${stamp()}`, w - 14, 12, { align: "right" });
  if (owner) doc.text(owner, w - 14, 19, { align: "right" });
  doc.setTextColor(0, 0, 0);
}

function footer(doc: Doc) {
  const pages = doc.getNumberOfPages();
  const w = doc.internal.pageSize.getWidth();
  const h = doc.internal.pageSize.getHeight();
  for (let i = 1; i <= pages; i++) {
    doc.setPage(i);
    doc.setFontSize(8).setTextColor(...MUTED);
    doc.text("Positive balance = owed to me · Negative = I owe · LBP and USD are tracked separately", 14, h - 8);
    doc.text(`Page ${i} / ${pages}`, w - 14, h - 8, { align: "right" });
  }
}

function summaryBoxes(doc: Doc, y: number, items: { label: string; value: string; tone?: "pos" | "neg" }[]) {
  const w = doc.internal.pageSize.getWidth() - 28;
  const bw = w / items.length;
  items.forEach((it, i) => {
    const x = 14 + i * bw;
    doc.setDrawColor(226, 232, 240).setFillColor(248, 250, 252).roundedRect(x + 1, y, bw - 2, 18, 2, 2, "FD");
    doc.setFontSize(8).setTextColor(...MUTED).text(it.label.toUpperCase(), x + 5, y + 6);
    const c: [number, number, number] = it.tone === "pos" ? [4, 120, 87] : it.tone === "neg" ? [190, 18, 60] : [15, 23, 42];
    doc.setFont("helvetica", "bold").setFontSize(12).setTextColor(...c).text(it.value, x + 5, y + 14);
    doc.setFont("helvetica", "normal").setTextColor(0, 0, 0);
  });
  return y + 24;
}

const tone = (v: number) => (v > 0 ? "pos" : v < 0 ? "neg" : undefined);

/** Per-person statement: timestamped history + running balance + totals per currency. */
export async function downloadContactStatement(opts: {
  contact: Contact;
  transactions: DebtTransaction[];
  lbpPerUsd: number;
  ownerName?: string | null;
}) {
  const { contact, transactions, lbpPerUsd, ownerName } = opts;
  const { jsPDF, autoTable } = await loadPdf();
  const doc = new jsPDF({ unit: "mm", format: "a4" });

  header(doc, "Account Statement", `${contact.name}${contact.phone ? `  ·  ${contact.phone}` : ""}`, ownerName);

  const bal = outstandingBalance(transactions);
  let y = summaryBoxes(doc, 32, [
    { label: "Outstanding USD", value: formatMoney(bal.USD, "USD"), tone: tone(bal.USD) },
    { label: "Outstanding LBP", value: formatMoney(bal.LBP, "LBP"), tone: tone(bal.LBP) },
    { label: `~ USD @ ${lbpPerUsd.toLocaleString("en-US")}`, value: formatMoney(dualToUsd(bal, lbpPerUsd), "USD") },
  ]);

  const rows = computeRunningBalance(transactions);
  autoTable(doc, {
    startY: y,
    head: [["Date", "Time", "Description", "Type", "Status", "USD", "LBP", "Bal. USD", "Bal. LBP"]],
    body: rows.map((r) => {
      const sign = r.direction === "receivable" ? "+" : "-";
      return [
        fmtDate(r.occurred_at),
        fmtTime(r.occurred_at),
        r.description ?? "—",
        r.direction === "receivable" ? "Owed to me" : "I owe",
        r.status === "paid" ? "Paid" : "Pending",
        r.currency === "USD" ? `${sign}${formatMoney(r.amount, "USD")}` : "",
        r.currency === "LBP" ? `${sign}${formatMoney(r.amount, "LBP").replace(" LBP", "")}` : "",
        formatMoney(r.running.USD, "USD"),
        formatMoney(r.running.LBP, "LBP").replace(" LBP", ""),
      ];
    }),
    styles: { fontSize: 8, cellPadding: 1.8, overflow: "linebreak" },
    headStyles: { fillColor: BRAND, textColor: 255, fontStyle: "bold" },
    alternateRowStyles: { fillColor: [248, 250, 252] },
    columnStyles: {
      2: { cellWidth: 38 },
      5: { halign: "right" },
      6: { halign: "right" },
      7: { halign: "right", fontStyle: "bold" },
      8: { halign: "right", fontStyle: "bold" },
    },
    didParseCell: (d) => {
      if (d.section === "body" && d.column.index === 4 && d.cell.raw === "Paid") d.cell.styles.textColor = [100, 116, 139];
      if (d.section === "body" && (d.column.index === 5 || d.column.index === 6)) {
        const raw = String(d.cell.raw);
        if (raw.startsWith("+")) d.cell.styles.textColor = [4, 120, 87];
        if (raw.startsWith("-")) d.cell.styles.textColor = [190, 18, 60];
      }
    },
    margin: { left: 14, right: 14 },
  });

  y = lastY(doc) + 6;
  const t = ledgerTotals(transactions);
  autoTable(doc, {
    startY: y,
    head: [["Totals (pending only)", "USD", "LBP"]],
    body: [
      ["Owed to me", formatMoney(t.receivable.USD, "USD"), formatMoney(t.receivable.LBP, "LBP")],
      ["I owe", formatMoney(t.payable.USD, "USD"), formatMoney(t.payable.LBP, "LBP")],
      ["Net balance", formatMoney(t.net.USD, "USD"), formatMoney(t.net.LBP, "LBP")],
    ],
    theme: "grid",
    styles: { fontSize: 9 },
    headStyles: { fillColor: [30, 41, 59] },
    columnStyles: { 1: { halign: "right" }, 2: { halign: "right" } },
    didParseCell: (d) => {
      if (d.section === "body" && d.row.index === 2) d.cell.styles.fontStyle = "bold";
    },
    margin: { left: 14, right: 14 },
    tableWidth: 120,
  });

  footer(doc);
  doc.save(`statement_${fileSafe(contact.name)}_${new Date().toISOString().slice(0, 10)}.pdf`);
}

/** One-page overview of every contact's outstanding balance. */
export async function downloadLedgerSummary(opts: {
  contacts: Contact[];
  balances: Map<string, DualAmount>;
  transactions: DebtTransaction[];
  lbpPerUsd: number;
  ownerName?: string | null;
}) {
  const { contacts, balances, transactions, lbpPerUsd, ownerName } = opts;
  const { jsPDF, autoTable } = await loadPdf();
  const doc = new jsPDF({ unit: "mm", format: "a4" });
  header(doc, "Debts & Receivables Summary", `Market rate: ${lbpPerUsd.toLocaleString("en-US")} LBP / USD`, ownerName);

  const t = ledgerTotals(transactions);
  const y = summaryBoxes(doc, 32, [
    { label: "Owed to me", value: `${formatMoney(t.receivable.USD, "USD")} + ${formatMoney(t.receivable.LBP, "LBP")}`, tone: "pos" },
    { label: "I owe", value: `${formatMoney(t.payable.USD, "USD")} + ${formatMoney(t.payable.LBP, "LBP")}`, tone: "neg" },
  ]);

  const list = contacts
    .map((c) => ({ c, b: balances.get(c.id) ?? { USD: 0, LBP: 0 } }))
    .filter(({ b }) => b.USD !== 0 || b.LBP !== 0)
    .sort((a, b) => dualToUsd(b.b, lbpPerUsd) - dualToUsd(a.b, lbpPerUsd));

  autoTable(doc, {
    startY: y,
    head: [["Person", "Phone", "USD", "LBP", "~ USD total"]],
    body: list.map(({ c, b }) => [
      c.name,
      c.phone ?? "",
      formatMoney(b.USD, "USD"),
      formatMoney(b.LBP, "LBP"),
      formatMoney(dualToUsd(b, lbpPerUsd), "USD"),
    ]),
    foot: [["Net", "", formatMoney(t.net.USD, "USD"), formatMoney(t.net.LBP, "LBP"), formatMoney(dualToUsd(t.net, lbpPerUsd), "USD")]],
    styles: { fontSize: 9 },
    headStyles: { fillColor: BRAND },
    footStyles: { fillColor: [30, 41, 59] },
    columnStyles: { 2: { halign: "right" }, 3: { halign: "right" }, 4: { halign: "right", fontStyle: "bold" } },
    margin: { left: 14, right: 14 },
  });

  footer(doc);
  doc.save(`debts_summary_${new Date().toISOString().slice(0, 10)}.pdf`);
}
