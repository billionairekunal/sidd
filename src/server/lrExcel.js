import { lrKind } from "../lib/lrFields.js";

// LR History → Excel: sheet "LRs" (one row per LR, every detail) and sheet "Goods" (one row per goods line).
// Colours are ARGB. Same status colours as StatusBadge.
const NAVY = "FF08164E", LINE = "FFD5DDEE", STRIPE = "FFF5F8FF";
const STATUS = { Draft: ["FFE8EDF3", "FF475569"], "In Transit": ["FFDBE8FF", "FF1D4ED8"], Delivered: ["FFD9F3F8", "FF0B7285"], Paid: ["FFDCF5E3", "FF15803D"], Disputed: ["FFFDE2E2", "FFB91C1C"], Cancelled: ["FF1F2B37", "FFFFFFFF"] };
const RUPEE = '[>=10000000]"₹"##\\,##\\,##\\,##0.00;[>=100000]"₹"##\\,##\\,##0.00;"₹"##,##0.00'; // ₹12,34,567.00
const fill = (argb) => ({ type: "pattern", pattern: "solid", fgColor: { argb } });

// "2026-12-21" → an Excel date. Excel has no time zones, so India's date and time are written as if they were UTC.
const day = (s) => (/^\d{4}-\d{2}-\d{2}/.test(s || "") ? new Date(`${String(s).slice(0, 10)}T00:00:00Z`) : null);
const ist = (s) => (s ? new Date(Date.parse(`${String(s).slice(0, 19).replace(" ", "T")}Z`) + 5.5 * 3600_000) : null); // the DB keeps UTC
// "40 Nos", "1,200" → 40, 1200 (quantity and weight are typed as text).
const num = (s) => {
  const m = String(s ?? "").replace(/,/g, "").match(/\d+(\.\d+)?/);
  return m ? Number(m[0]) : null;
};
const sum = (items, key) => items.reduce((t, i) => (num(i[key]) == null ? t : (t || 0) + num(i[key])), null);
const money = (v) => (Number(v) ? Number(v) : null); // 0 = nothing filled

// type: id = a number to read, not to add (LR no., invoice, mobile): all its digits stay, also a 0 in front.
// total = added up in the last row.
const GROUPS = [
  ["LR", "FF0A4FD6", [
    ["LR No.", 9, (l) => l.lr_no, "id"],
    ["LR Date", 13, (l) => day(l.lr_date), "date"],
    ["LR Type", 36, lrKind],
    ["Status", 13, (l) => l.status, "status"],
  ]],
  ["TRUCK AND DRIVER", "FF0E7C66", [
    ["Truck No.", 17, (l) => l.vehicle?.vehicle_no],
    ["Truck Type", 16, (l) => l.vehicle?.vehicle_type],
    ["Transporter / Truck Owner", 28, (l) => l.transporter?.name || l.other_company || l.vehicle?.owner_name],
    ["Driver", 24, (l) => l.driver?.name || l.vehicle?.driver_name],
    ["Driver Mobile", 15, (l) => l.driver?.phone || l.vehicle?.driver_phone, "id"],
  ]],
  ["ROUTE", "FFB45309", [
    ["From", 22, (l) => l.from_location],
    ["To", 22, (l) => l.to_location],
    ["From place", 20, (l) => l.from_place],
    ["To place", 20, (l) => l.to_place],
  ]],
  ["CONSIGNOR (SENDER)", "FF6D28D9", [
    ["Consignor", 36, (l) => l.consignor_name],
    ["Consignor Address", 46, (l) => l.consignor_address],
    ["Consignor GST No.", 20, (l) => l.consignor_gstin],
  ]],
  ["CONSIGNEE (RECEIVER)", "FFBE185D", [
    ["Consignee", 36, (l) => l.consignee_name],
    ["Consignee Address", 46, (l) => l.consignee_address],
    ["Consignee GST No.", 20, (l) => l.consignee_gstin],
  ]],
  ["INVOICE AND PAPERS", "FF0369A1", [
    ["Invoice / Challan No.", 21, (l) => l.invoice_no, "id"],
    ["Returnable Doc No.", 19, (l) => l.doc_no, "id"],
    ["Invoice / Doc Date", 18, (l) => day(l.invoice_date), "date"],
    ["Invoice Value", 17, (l) => money(l.invoice_value), "money", "total"],
    ["Tax (GST)", 15, (l) => money(l.invoice_tax), "money", "total"],
    ["Invoice Total", 17, (l) => money(l.invoice_total), "money", "total"],
    ["E-way Bill No.", 18, (l) => l.eway_bill_no, "id"],
    ["PO No.", 16, (l) => l.ref_no, "id"],
    ["Seal No.", 14, (l) => l.seal_no, "id"],
  ]],
  ["GOODS", "FF4D7C0F", [
    ["Goods", 46, (l) => l.items.map((i) => i.said_to_contain).filter(Boolean).join(", ")],
    ["Quantity", 12, (l) => sum(l.items, "no_of_pkgs"), "number", "total"],
    ["Weight (Kg)", 14, (l) => sum(l.items, "weight_kg"), "number", "total"],
    ["Packing", 16, (l) => l.packing],
  ]],
  ["FREIGHT AND BILL", "FF9A3412", [
    ["Freight Terms", 15, (l) => l.freight_terms],
    ["Freight", 14, (l) => money(l.amount), "money", "total"],
    ["Transporter Trip", 24, (l) => l.t_place],
    ["Client Rate", 14, (l) => money(l.t_client_rate), "money"],
    ["Transporter Rate", 17, (l) => money(l.t_pay_rate), "money"],
    ["Rate Per", 12, (l) => l.t_unit],
    ["Bill No.", 12, (l) => l.bill_no, "id"],
  ]],
  ["MORE DETAILS", "FF475569", [
    ["Delivered On", 20, (l) => ist(l.statusLog.find((s) => s.status === "Delivered")?.changed_at), "time"],
    ["Made By", 20, (l) => l.made_by],
    ["Made On", 20, (l) => ist(l.created_at), "time"],
    ["Remarks", 40, (l) => l.remarks],
  ]],
];
const GOODS = [
  ["GOODS LINES", "FF4D7C0F", [
    ["LR No.", 9, (r) => r.l.lr_no, "id"],
    ["LR Date", 13, (r) => day(r.l.lr_date), "date"],
    ["Truck No.", 17, (r) => r.l.vehicle?.vehicle_no],
    ["Consignor", 36, (r) => r.l.consignor_name],
    ["Consignee", 36, (r) => r.l.consignee_name],
    ["Goods", 50, (r) => r.i.said_to_contain],
    ["Quantity", 12, (r) => num(r.i.no_of_pkgs), "number", "total"],
    ["Weight (Kg)", 14, (r) => num(r.i.weight_kg), "number", "total"],
    ["Invoice No.", 18, (r) => r.i.invoice_no, "id"],
    ["Invoice Value", 17, (r) => money(num(r.i.invoice_value)), "money", "total"],
    ["Rate Per Kg", 14, (r) => money(num(r.i.rate_per_kg)), "money"],
    ["Freight", 14, (r) => money(num(r.i.freight_amount)), "money", "total"],
    ["Received Qty", 15, (r) => num(r.i.received_qty), "number", "total"],
    ["Condition", 16, (r) => r.i.item_condition],
    ["Remarks", 40, (r) => [r.i.remarks, r.i.receiving_remarks].filter(Boolean).join(" / ")],
  ]],
];

const FORMAT = { date: "dd-mm-yyyy", time: "dd-mm-yyyy hh:mm AM/PM", money: RUPEE, number: "#,##0" };

function addSheet(book, name, groups, rows, title, note) {
  const cols = groups.flatMap(([, color, list]) => list.map(([label, width, get, type, total]) => ({ label, width, get, type, total, color })));
  const HEAD = 4, first = HEAD + 1, last = HEAD + rows.length;
  const ws = book.addWorksheet(name, {
    views: [{ state: "frozen", xSplit: 1, ySplit: HEAD, showGridLines: false, zoomScale: 100 }],
    pageSetup: { paperSize: 8, orientation: "landscape", fitToPage: true, fitToWidth: 1, fitToHeight: 0, printTitlesRow: `3:${HEAD}` },
    properties: { tabColor: { argb: groups[0][1] } },
  });
  ws.columns = cols.map((c) => ({ width: c.width }));

  // Title, and which filters the file was made with.
  for (const [r, text, font, height] of [[1, title, { size: 18, bold: true, color: { argb: "FFFFFFFF" } }, 34], [2, note, { size: 11, color: { argb: "FFC9D6FF" } }, 22]]) {
    const row = ws.getRow(r);
    row.height = height;
    cols.forEach((_, i) => (row.getCell(i + 1).fill = fill(NAVY)));
    Object.assign(row.getCell(1), { value: text, font, alignment: { vertical: "middle", indent: 1 } });
  }
  // Coloured band over each group of columns, then the column names in the same colour.
  let at = 1;
  for (const [label, color, list] of groups) {
    ws.mergeCells(3, at, 3, at + list.length - 1);
    Object.assign(ws.getCell(3, at), { value: label, fill: fill(color), font: { bold: true, size: 10, color: { argb: "FFFFFFFF" } }, alignment: { vertical: "middle", horizontal: list.length > 1 ? "center" : "left" } });
    at += list.length;
  }
  ws.getRow(3).height = 20;
  ws.getRow(HEAD).height = 28;
  const right = (c) => c.type === "money" || c.type === "number";
  const edge = { style: "thin", color: { argb: LINE } };
  cols.forEach((c, i) => {
    Object.assign(ws.getCell(HEAD, i + 1), {
      value: c.label,
      font: { bold: true, size: 11, color: { argb: c.color } },
      fill: fill("FFEAF0FD"),
      alignment: { vertical: "middle", horizontal: right(c) ? "right" : "left" },
      border: { bottom: { style: "medium", color: { argb: c.color } }, right: edge },
    });
  });

  rows.forEach((data, n) => {
    const row = ws.getRow(first + n);
    row.height = 21;
    cols.forEach((c, i) => {
      const cell = row.getCell(i + 1);
      let v = c.get(data) ?? null;
      if (typeof v === "string") v = v.replace(/\s+/g, " ").trim() || null;
      let numFmt = FORMAT[c.type];
      if (c.type === "number" && v % 1) numFmt = "#,##0.00";
      if (c.type === "id" && /^\d{1,15}$/.test(v || "")) {
        numFmt = "0".repeat(v.length);
        v = Number(v);
      }
      cell.value = v;
      if (numFmt) cell.numFmt = numFmt;
      cell.font = { size: 11, bold: i === 0, color: { argb: i === 0 ? "FF0A4FD6" : "FF14213D" } };
      cell.alignment = { vertical: "middle", horizontal: right(c) ? "right" : "left" };
      cell.border = { bottom: edge, right: edge };
      if (n % 2) cell.fill = fill(STRIPE);
      if (c.type === "status" && STATUS[v]) {
        cell.fill = fill(STATUS[v][0]);
        cell.font = { size: 11, bold: true, color: { argb: STATUS[v][1] } };
        cell.alignment = { vertical: "middle", horizontal: "center" };
      }
    });
  });
  if (!rows.length) return;
  ws.autoFilter = { from: { row: HEAD, column: 1 }, to: { row: last, column: cols.length } };

  // Totals follow Excel's own filters (SUBTOTAL 109 adds only the rows that are showing).
  const foot = ws.getRow(last + 1);
  foot.height = 26;
  cols.forEach((c, i) => {
    const cell = foot.getCell(i + 1);
    cell.fill = fill(NAVY);
    cell.font = { bold: true, size: 12, color: { argb: "FFFFFFFF" } };
    cell.alignment = { vertical: "middle", horizontal: right(c) ? "right" : "left" };
    if (i === 0) cell.value = "TOTAL";
    if (!c.total) return;
    const L = ws.getColumn(i + 1).letter;
    const result = rows.reduce((t, r) => t + (c.get(r) || 0), 0);
    cell.value = { formula: `SUBTOTAL(109,${L}${first}:${L}${last})`, result };
    cell.numFmt = c.type === "number" && result % 1 ? "#,##0.00" : FORMAT[c.type];
  });
}

// lrs = full LRs (LR_FULL) + bill_no and made_by. note = the filters in words.
export async function lrsExcel(lrs, { note = "" } = {}) {
  const { default: ExcelJS } = await import("exceljs"); // big: loaded only for a download
  const book = new ExcelJS.Workbook();
  book.creator = "Siddheshwar Transport";
  addSheet(book, "LRs", GROUPS, lrs, "SIDDHESHWAR TRANSPORT  ·  LR HISTORY", note);
  addSheet(book, "Goods", GOODS, lrs.flatMap((l) => l.items.map((i) => ({ l, i }))), "SIDDHESHWAR TRANSPORT  ·  GOODS OF EVERY LR", note);
  return Buffer.from(await book.xlsx.writeBuffer());
}
