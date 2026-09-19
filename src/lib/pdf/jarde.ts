/**
 * Jarde snapshot PDF: every number that was entered, plus the people and
 * telecom lines counted at that moment.
 */
import { dualToUsd, formatMoney, lbpToUsd, roundMoney, telecomToUsd } from "../finance";
import { ASSET_CHANNELS, channelUsdValue, customRowUsd, parseCustomRows } from "../jarde";
import type { JardeSnapshot } from "../types";

const BRAND: [number, number, number] = [15, 118, 110];
const MUTED: [number, number, number] = [100, 116, 139];
const DARK: [number, number, number] = [30, 41, 59];

async function loadPdf() {
  const [{ jsPDF }, { default: autoTable }] = await Promise.all([import("jspdf"), import("jspdf-autotable")]);
  return { jsPDF, autoTable };
}

type Doc = InstanceType<Awaited<ReturnType<typeof loadPdf>>["jsPDF"]>;
const lastY = (doc: Doc) => (doc as unknown as { lastAutoTable: { finalY: number } }).lastAutoTable.finalY;

export async function downloadJardeSnapshot(snapshot: JardeSnapshot, opts: { ownerName?: string | null } = {}) {
  const { jsPDF, autoTable } = await loadPdf();
  const doc = new jsPDF({ unit: "mm", format: "a4" });
  const pageW = doc.internal.pageSize.getWidth();

  const rate = Number(snapshot.lbp_per_usd);
  const telecomRate = Number(snapshot.telecom_rate);
  const takenAt = new Date(snapshot.taken_at);
  const usd = (n: number) => formatMoney(n, "USD");

  // ---- header ----
  doc.setFillColor(...BRAND);
  doc.rect(0, 0, pageW, 26, "F");
  doc.setTextColor(255, 255, 255);
  doc.setFont("helvetica", "bold").setFontSize(16).text("Jarde Snapshot", 14, 12);
  doc
    .setFont("helvetica", "normal")
    .setFontSize(9)
    .text(takenAt.toLocaleString("en-GB", { dateStyle: "full", timeStyle: "short" }), 14, 19);
  doc.text(`Rate: ${rate.toLocaleString("en-US")} LBP / $1`, pageW - 14, 12, { align: "right" });
  doc.text(`Telecom: $100 = ${usd(telecomToUsd(100, telecomRate))}`, pageW - 14, 19, { align: "right" });
  doc.setTextColor(0, 0, 0);

  // ---- headline figures ----
  const liquid = Number(snapshot.liquid_total_usd);
  const net = Number(snapshot.net_worth_usd);
  const boxes: { label: string; value: string }[] = [
    { label: "Liquid & digital assets", value: usd(liquid) },
    { label: "Net worth", value: usd(net) },
  ];
  const bw = (pageW - 28) / boxes.length;
  boxes.forEach((b, i) => {
    const x = 14 + i * bw;
    doc.setDrawColor(226, 232, 240).setFillColor(248, 250, 252).roundedRect(x + 1, 32, bw - 2, 18, 2, 2, "FD");
    doc.setFontSize(8).setTextColor(...MUTED).text(b.label.toUpperCase(), x + 5, 38);
    doc.setFont("helvetica", "bold").setFontSize(13).setTextColor(15, 23, 42).text(b.value, x + 5, 46);
    doc.setFont("helvetica", "normal").setTextColor(0, 0, 0);
  });
  let y = 56;

  const section = (title: string) => {
    if (y > doc.internal.pageSize.getHeight() - 40) {
      doc.addPage();
      y = 20;
    }
    doc.setFont("helvetica", "bold").setFontSize(11).setTextColor(15, 23, 42).text(title, 14, y);
    doc.setFont("helvetica", "normal").setTextColor(0, 0, 0);
    y += 3;
  };

  const table = (head: string[], body: (string | number)[][], foot?: (string | number)[][]) => {
    autoTable(doc, {
      startY: y,
      head: [head],
      body,
      foot,
      styles: { fontSize: 8.5, cellPadding: 2 },
      headStyles: { fillColor: BRAND, textColor: 255, fontStyle: "bold" },
      footStyles: { fillColor: DARK, textColor: 255, fontStyle: "bold" },
      alternateRowStyles: { fillColor: [248, 250, 252] },
      columnStyles: Object.fromEntries(head.map((h, i) => [i, i === 0 ? {} : { halign: "right" as const }])),
      margin: { left: 14, right: 14 },
    });
    y = lastY(doc) + 8;
  };

  // ---- 1. wallet balances that were entered ----
  const balances = snapshot.balances ?? {};
  const walletRows = ASSET_CHANNELS.filter((c) => Number(balances[c.key]) !== 0 && balances[c.key] !== undefined).map((c) => {
    const nominal = Number(balances[c.key]) || 0;
    return [
      `${c.group} — ${c.label}`,
      formatMoney(nominal, c.currency).replace(" LBP", " LBP"),
      usd(channelUsdValue(c, nominal, rate, telecomRate)),
    ];
  });
  if (walletRows.length) {
    section("Balances entered");
    table(["Wallet / account", "Entered", "USD value"], walletRows);
  }

  // ---- 2. free-form rows (Others / Mahal Balance) ----
  const custom = parseCustomRows(snapshot.custom_rows);
  if (custom.length) {
    section("Others & Mahal Balance");
    table(
      ["Line", "USD", "LBP", "USD value"],
      custom.map((r) => [
        `${r.group === "mahal" ? "Mahal" : "Others"} — ${r.label || "(unnamed)"}`,
        r.usd ? formatMoney(r.usd, "USD") : "",
        r.lbp ? formatMoney(r.lbp, "LBP").replace(" LBP", "") : "",
        usd(customRowUsd(r, rate)),
      ]),
    );
  }

  // ---- 3. the people counted in this snapshot ----
  const debts = snapshot.debt_rows ?? [];
  if (debts.length) {
    const owed = debts.filter((d) => d.usd > 0 || d.lbp > 0);
    const owing = debts.filter((d) => d.usd < 0 || d.lbp < 0);
    const sum = (rows: typeof debts, key: "usd" | "lbp") =>
      rows.reduce((s, r) => s + Math.round((r[key] || 0) * (key === "usd" ? 100 : 1)), 0) / (key === "usd" ? 100 : 1);

    section("Debts counted in this snapshot");
    table(
      ["Person", "USD", "LBP", "Total USD"],
      debts.map((d) => [
        d.name,
        formatMoney(d.usd, "USD"),
        formatMoney(d.lbp, "LBP").replace(" LBP", ""),
        usd(dualToUsd({ USD: d.usd, LBP: d.lbp }, rate)),
      ]),
      [
        ["Owed to me", formatMoney(sum(owed, "usd"), "USD"), formatMoney(sum(owed, "lbp"), "LBP").replace(" LBP", ""), usd(dualToUsd({ USD: sum(owed, "usd"), LBP: sum(owed, "lbp") }, rate))],
        ["I owe", formatMoney(sum(owing, "usd"), "USD"), formatMoney(sum(owing, "lbp"), "LBP").replace(" LBP", ""), usd(dualToUsd({ USD: sum(owing, "usd"), LBP: sum(owing, "lbp") }, rate))],
      ],
    );
  }

  // ---- 4. telecom credit lines counted ----
  const credits = snapshot.credit_rows ?? [];
  if (credits.length) {
    const totalCredit = credits.reduce((s, c) => s + Math.round((c.credit || 0) * 100), 0) / 100;
    section("Telecom credit counted");
    table(
      ["Person", "Provider", "Credit $", "Real USD"],
      credits.map((c) => [c.name, c.provider.toUpperCase(), formatMoney(c.credit, "USD"), usd(telecomToUsd(c.credit, telecomRate))]),
      [["Total", "", formatMoney(totalCredit, "USD"), usd(telecomToUsd(totalCredit, telecomRate))]],
    );
  }

  // ---- 5. how the net worth was reached ----
  const receivables = debts.reduce(
    (a, d) => ({ USD: a.USD + Math.max(0, d.usd), LBP: a.LBP + Math.max(0, d.lbp) }),
    { USD: 0, LBP: 0 },
  );
  const payables = debts.reduce(
    (a, d) => ({ USD: a.USD + Math.max(0, -d.usd), LBP: a.LBP + Math.max(0, -d.lbp) }),
    { USD: 0, LBP: 0 },
  );
  const creditUsd = telecomToUsd(credits.reduce((s, c) => s + (c.credit || 0), 0), telecomRate);

  section("How the total was reached");
  table(
    ["", "USD"],
    [
      ["Liquid & digital assets", usd(liquid)],
      ["+ Owed to me", usd(roundMoney(receivables.USD + lbpToUsd(receivables.LBP, rate), "USD"))],
      ["+ Telecom credit held", usd(creditUsd)],
      ["- I owe", usd(roundMoney(payables.USD + lbpToUsd(payables.LBP, rate), "USD"))],
    ],
    [["Net worth", usd(net)]],
  );

  if (snapshot.note) {
    doc.setFontSize(9).setTextColor(...MUTED).text(`Note: ${snapshot.note}`, 14, y);
  }

  // ---- footer on every page ----
  const pages = doc.getNumberOfPages();
  const h = doc.internal.pageSize.getHeight();
  for (let i = 1; i <= pages; i++) {
    doc.setPage(i);
    doc.setFontSize(8).setTextColor(...MUTED);
    doc.text(
      `${opts.ownerName ? `${opts.ownerName} · ` : ""}LBP converted at ${rate.toLocaleString("en-US")} · generated ${new Date().toLocaleString("en-GB", { dateStyle: "medium", timeStyle: "short" })}`,
      14,
      h - 8,
    );
    doc.text(`Page ${i} / ${pages}`, pageW - 14, h - 8, { align: "right" });
  }

  const stamp = takenAt.toISOString().slice(0, 16).replace(/[:T]/g, "-");
  doc.save(`jarde_${stamp}.pdf`);
}
