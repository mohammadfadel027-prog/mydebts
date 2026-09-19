/**
 * PDF statements with jsPDF + jspdf-autotable.
 * Loaded lazily (dynamic import) so the ~300 KB PDF engine only ships when
 * someone clicks "Export PDF".
 */
import type { Contact, Currency, DebtTransaction } from "../types";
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

/**
 * Per-person statement.
 * One ledger table per currency: Date & time | Description | Debt | Paid | Total
 *   Debt  = they took / owe more (positive)
 *   Paid  = money that came back / I owe them (negative)
 *   Total = running balance after that line
 */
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
  const currencies: Currency[] = ["USD", "LBP"];

  for (const currency of currencies) {
    const ofCurrency = rows.filter((r) => r.currency === currency);
    if (!ofCurrency.length) continue;

    const money = (v: number) => formatMoney(v, currency).replace(" LBP", "");
    let debitTotal = 0;
    let creditTotal = 0;

    const body = ofCurrency.map((r) => {
      const settled = r.status === "paid";
      const isDebt = r.direction === "receivable";
      if (!settled) {
        if (isDebt) debitTotal += r.amount;
        else creditTotal += r.amount;
      }
      return [
        `${fmtDate(r.occurred_at)}  ${fmtTime(r.occurred_at)}`,
        `${r.description ?? "—"}${settled ? "  (settled)" : ""}`,
        isDebt ? money(r.amount) : "",
        !isDebt ? money(r.amount) : "",
        money(r.running[currency]),
      ];
    });

    // section title
    doc.setFont("helvetica", "bold").setFontSize(11).setTextColor(15, 23, 42);
    doc.text(`${currency} Ledger`, 14, y + 4);
    doc.setFont("helvetica", "normal").setTextColor(0, 0, 0);

    autoTable(doc, {
      startY: y + 7,
      head: [["Date & time", "Description", "Debt", "Paid", "Total"]],
      body,
      foot: [["Totals", "", money(debitTotal), money(creditTotal), money(bal[currency])]],
      styles: { fontSize: 8.5, cellPadding: 2, overflow: "linebreak" },
      headStyles: { fillColor: BRAND, textColor: 255, fontStyle: "bold" },
      footStyles: { fillColor: [30, 41, 59], textColor: 255, fontStyle: "bold" },
      alternateRowStyles: { fillColor: [248, 250, 252] },
      columnStyles: {
        0: { cellWidth: 36 },
        1: { cellWidth: "auto" },
        2: { halign: "right", cellWidth: 28, textColor: [4, 120, 87] },
        3: { halign: "right", cellWidth: 28, textColor: [190, 18, 60] },
        4: { halign: "right", cellWidth: 32, fontStyle: "bold" },
      },
      didParseCell: (d) => {
        if (d.section === "body" && d.column.index === 1 && String(d.cell.raw).includes("(settled)")) {
          d.cell.styles.textColor = [148, 163, 184];
        }
        if (d.section === "foot" && (d.column.index === 2 || d.column.index === 3)) d.cell.styles.textColor = 255;
      },
      margin: { left: 14, right: 14 },
    });

    y = lastY(doc) + 10;
    if (y > doc.internal.pageSize.getHeight() - 45 && currency !== currencies[currencies.length - 1]) {
      doc.addPage();
      y = 20;
    }
  }

  if (!rows.length) {
    doc.setFontSize(10).setTextColor(...MUTED).text("No transactions recorded yet.", 14, y + 6);
  }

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
