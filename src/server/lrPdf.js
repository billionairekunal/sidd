import { PDFDocument, StandardFonts, rgb, degrees } from "pdf-lib";
import { amountInWords } from "../lib/amountInWords.js";
import { COMPANY, DECLARATION, lrDetails, lrKind } from "../lib/lrFields.js";

// The LR as an A4 PDF for email — the Classic way bill drawn straight into a PDF (no browser,
// no outside service: the LR never leaves our server). Takes ~20 ms.
// ponytail: built-in Helvetica (no font files), so ₹ prints as "Rs." and non-English letters are dropped.
// Embed a TTF with @pdf-lib/fontkit if Marathi names ever need to print.

const W = 595.28; // A4 in points
const H = 841.89;
const M = 34; // 12 mm margin
const CW = W - 2 * M;
const INK = rgb(0.067, 0.094, 0.153);
const NAVY = rgb(0.106, 0.165, 0.29);
const GREY = rgb(0.42, 0.45, 0.5);
const SOFT = rgb(0.953, 0.957, 0.965);
const RED = rgb(0.78, 0.1, 0.1);

// Helvetica only knows Latin-1: map the usual typed symbols, drop the rest.
export const clean = (v) =>
  String(v ?? "")
    .replace(/₹\s*/g, "Rs. ")
    .replace(/[‘’]/g, "'")
    .replace(/[“”]/g, '"')
    .replace(/[–—]/g, "-")
    .replace(/[·•]/g, "-")
    .replace(/\r/g, "")
    .replace(/[^\x20-\x7E\n]/g, "");

const num = (v) => Number.parseFloat(v) || 0;
const inr = (n) => Number(n || 0).toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const MON = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const fmtDate = (v) => {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(v || ""));
  return m ? `${m[3]} ${MON[m[2] - 1]} ${m[1]}` : clean(v);
};

// Text → lines that fit `width` (long words are cut).
function wrap(text, font, size, width) {
  const out = [];
  for (const para of clean(text).split("\n")) {
    let line = "";
    for (let word of para.split(/\s+/).filter(Boolean)) {
      while (font.widthOfTextAtSize(word, size) > width) {
        let i = word.length - 1;
        while (i > 1 && font.widthOfTextAtSize(word.slice(0, i), size) > width) i--;
        if (line) out.push(line), (line = "");
        out.push(word.slice(0, i));
        word = word.slice(i);
      }
      const next = line ? `${line} ${word}` : word;
      if (font.widthOfTextAtSize(next, size) <= width) line = next;
      else out.push(line), (line = word);
    }
    out.push(line);
  }
  return out;
}

/** lr = the LR as getFull() returns it. mark = "" | "REVISED" | "CANCELLED". Returns a Uint8Array. */
export async function lrPdf(lr, { mark = "", copyLabel = "Consignor Copy" } = {}) {
  const pdf = await PDFDocument.create();
  pdf.setTitle(clean(`LR ${lr.lr_no} - ${COMPANY.name}`));
  pdf.setAuthor(COMPANY.name);
  const page = pdf.addPage([W, H]);
  const reg = await pdf.embedFont(StandardFonts.Helvetica);
  const bold = await pdf.embedFont(StandardFonts.HelveticaBold);

  // y counts down from the top of the page, like the screen.
  const text = (s, x, y, { size = 9, font = reg, color = INK } = {}) =>
    page.drawText(clean(s), { x, y: H - y - size * 0.8, size, font, color });
  const textRight = (s, xr, y, o = {}) => text(s, xr - (o.font || reg).widthOfTextAtSize(clean(s), o.size || 9), y, o);
  const textCenter = (s, xc, y, o = {}) => text(s, xc - (o.font || reg).widthOfTextAtSize(clean(s), o.size || 9) / 2, y, o);
  const rect = (x, y, w, h, o = {}) =>
    page.drawRectangle({ x, y: H - y - h, width: w, height: h, borderColor: o.fill ? undefined : INK, borderWidth: o.fill ? 0 : 0.8, color: o.fill, ...o.extra });
  const line = (x1, y1, x2, y2, o = {}) =>
    page.drawLine({ start: { x: x1, y: H - y1 }, end: { x: x2, y: H - y2 }, thickness: o.t ?? 0.8, color: o.color ?? INK, dashArray: o.dash });

  // A labelled box: small grey LABEL, then the bold value (or a dotted line to fill by hand).
  const LABEL = 6.2;
  const boxHeight = (value, w, size = 8.8) => 8 + LABEL + 3 + Math.max(1, wrap(value, bold, size, w - 12).length) * (size + 2) + 4;
  const box = (label, value, x, y, w, size = 8.8) => {
    if (!label) return; // filler cell
    text(String(label).toUpperCase(), x + 6, y + 6, { size: LABEL, font: bold, color: GREY });
    const v = clean(value);
    if (!v.trim()) return line(x + 6, y + 6 + LABEL + 14, x + w - 6, y + 6 + LABEL + 14, { t: 0.5, color: GREY, dash: [1, 1.5] });
    wrap(v, bold, size, w - 12).forEach((l, i) => text(l, x + 6, y + 6 + LABEL + 4 + i * (size + 2), { size, font: bold }));
  };
  // A row of equal boxes; returns its height.
  const boxRow = (cells, y, size) => {
    const w = CW / cells.length;
    const h = Math.max(...cells.map(([, v]) => boxHeight(v, w, size)));
    rect(M, y, CW, h);
    cells.forEach(([k, v], i) => {
      if (i) line(M + i * w, y, M + i * w, y + h);
      box(k, v, M + i * w, y, w, size);
    });
    return h;
  };

  let y = M;

  // Top line
  text("SUBJECT TO PUNE JURISDICTION", M, y + 3, { size: 6.8, color: GREY });
  let xr = W - M;
  for (const [s, o] of [
    [copyLabel.toUpperCase(), { font: bold, size: 7.5 }],
    ...(lrKind(lr) ? [[lrKind(lr).toUpperCase(), { font: bold, size: 7.5 }]] : []),
    ...(mark ? [[mark, { font: bold, size: 7.5, color: RED }]] : []),
  ]) {
    const w = o.font.widthOfTextAtSize(s, o.size) + 10;
    rect(xr - w, y - 1, w, 13, { extra: o.color ? { borderColor: o.color, borderWidth: 1.2 } : {} });
    text(s, xr - w + 5, y + 2, o);
    xr -= w + 5;
  }
  y += 18;

  // Header: logo + company | Sr. No. / Date
  const RW = 147; // 52 mm
  const HH = 92;
  rect(M, y, CW, HH);
  line(W - M - RW, y, W - M - RW, y + HH);
  page.drawCircle({ x: M + 40, y: H - y - HH / 2, size: 24, color: rgb(0, 0, 0) });
  textCenter("ST", M + 40, y + HH / 2 - 8, { size: 18, font: bold, color: rgb(1, 1, 1) });
  const cx = (M + 70 + W - M - RW) / 2;
  let hy = y + 14;
  if (COMPANY.blessing) (textCenter(`|| ${COMPANY.blessing} ||`, cx, hy - 8, { size: 7 }), (hy += 2));
  textCenter(COMPANY.name, cx, hy, { size: 19, font: bold, color: NAVY });
  hy += 25;
  textCenter(COMPANY.address, cx, hy, { size: 8 });
  hy += 12;
  const gst = [COMPANY.gstin && `GSTIN: ${COMPANY.gstin}`, COMPANY.cell && `Cell: ${COMPANY.cell}`].filter(Boolean).join("   -   ");
  if (gst) (textCenter(gst, cx, hy, { size: 8, font: bold }), (hy += 14));
  const wb = "W A Y   B I L L";
  const wbw = bold.widthOfTextAtSize(wb, 8.5) + 20;
  rect(cx - wbw / 2, hy, wbw, 14, { fill: NAVY });
  textCenter(wb, cx, hy + 3, { size: 8.5, font: bold, color: rgb(1, 1, 1) });
  const rx = W - M - RW;
  text("SR. NO.", rx + 8, y + 8, { size: LABEL, font: bold, color: GREY });
  text(lr.lr_no, rx + 8, y + 20, { size: 17, font: bold, color: NAVY });
  line(rx, y + 50, W - M, y + 50);
  box("Date", fmtDate(lr.lr_date), rx, y + 52, RW, 10.5);
  y += HH;

  // Consignor / Consignee
  const half = CW / 2;
  const party = (title, name, address, gstin) => {
    const n = wrap(name, bold, 10, half - 12);
    const a = wrap(address, reg, 8, half - 12).filter(Boolean);
    return { title, n, a, gstin, h: 8 + LABEL + 4 + n.length * 12 + a.length * 10 + 16 + 6 };
  };
  const parties = [
    party("Consignor", lr.consignor_name, lr.consignor_address, lr.consignor_gstin),
    party("Consignee", lr.consignee_name, lr.consignee_address, lr.consignee_gstin),
  ];
  const ph = Math.max(...parties.map((p) => p.h), 70);
  rect(M, y, CW, ph);
  line(M + half, y, M + half, y + ph);
  parties.forEach((p, i) => {
    const x = M + i * half + 6;
    let py = y + 6;
    text(p.title.toUpperCase(), x, py, { size: LABEL, font: bold, color: GREY });
    py += LABEL + 4;
    for (const l of p.n) (text(l, x, py, { size: 10, font: bold }), (py += 12));
    for (const l of p.a) (text(l, x, py, { size: 8, color: rgb(0.22, 0.25, 0.32) }), (py += 10));
    text("GSTIN:", x, y + ph - 14, { size: 8, font: bold, color: GREY });
    text(String(p.gstin || "").toUpperCase(), x + 30, y + ph - 14, { size: 8, font: bold });
  });
  y += ph;

  // Trip + every other box the LR form fills
  y += boxRow(
    [
      ["Lorry No.", lr.vehicle?.vehicle_no],
      ["From", lr.from_location],
      ["To", lr.to_location],
      ["Invoice No.", lr.invoice_no],
      ["Invoice Value", lr.invoice_total != null ? `Rs. ${Number(lr.invoice_total).toLocaleString("en-IN")}` : ""],
    ],
    y
  );
  const details = lrDetails(lr);
  for (let i = 0; i < details.length; i += 5) {
    const row = details.slice(i, i + 5);
    while (row.length < 5) row.push(["", ""]);
    y += boxRow(row, y, 8.2);
  }

  // Goods table
  const items = lr.items || [];
  const paid = lr.freight_terms === "Paid"; // "To Pay" and "To Be Billed" are both still to be paid
  const totals = items.reduce((t, i) => ({ weight: t.weight + num(i.weight_kg), freight: t.freight + num(i.freight_amount) }), { weight: 0, freight: 0 });
  const total = num(lr.amount) || totals.freight;
  const cols = [
    ["SAID TO CONTAIN", 0, "l"],
    ["WEIGHT (KG)", 62, "r"],
    ["RATE PER KG", 52, "r"],
    ["TO PAY (RS.)", 70, "r"],
    ["PAID (RS.)", 70, "r"],
    ["REMARKS", 92, "l"],
  ];
  cols[0][1] = CW - cols.slice(1).reduce((s, c) => s + c[1], 0);
  const xs = cols.reduce((a, c) => (a.push(a[a.length - 1] + c[1]), a), [M]);
  const cell = (s, i, yy, o = {}) =>
    cols[i][2] === "r" ? textRight(s, xs[i + 1] - 5, yy, o) : text(s, xs[i] + 5, yy, o);
  const vlines = (y1, y2) => xs.slice(1, -1).forEach((x) => line(x, y1, x, y2));

  const top = y;
  rect(M, y, CW, 20, { fill: SOFT });
  cols.forEach(([h], i) => cell(h, i, y + 7, { size: 6.5, font: bold, color: NAVY }));
  y += 20;
  line(M, y, W - M, y);
  for (const it of items) {
    const first = wrap(
      [it.said_to_contain, it.no_of_pkgs && `(Qty ${it.no_of_pkgs})`].filter(Boolean).join(" "),
      bold, 8.5, cols[0][1] - 10
    );
    const inv = [it.invoice_no && `Inv ${it.invoice_no}`, it.invoice_value && `Value Rs. ${Number(it.invoice_value).toLocaleString("en-IN")}`]
      .filter(Boolean).join(" - ");
    const sub = inv ? wrap(inv, reg, 7.5, cols[0][1] - 10) : [];
    const rem = wrap(it.remarks, reg, 7.5, cols[5][1] - 10);
    const h = Math.max(first.length * 11 + sub.length * 9, rem.length * 9, 11) + 10;
    let ty = y + 5;
    for (const l of first) (text(l, xs[0] + 5, ty, { size: 8.5, font: bold }), (ty += 11));
    for (const l of sub) (text(l, xs[0] + 5, ty, { size: 7.5, color: GREY }), (ty += 9));
    cell(it.weight_kg, 1, y + 5, { size: 8.5 });
    cell(it.rate_per_kg, 2, y + 5, { size: 8.5 });
    if (it.freight_amount) cell(inr(it.freight_amount), paid ? 4 : 3, y + 5, { size: 8.5 });
    rem.forEach((l, i) => text(l, xs[5] + 5, y + 5 + i * 9, { size: 7.5 }));
    y += h;
    line(M, y, W - M, y, { t: 0.4, color: rgb(0.82, 0.84, 0.86) });
  }
  // Blank ruled rows like the paper, as room allows (the footer needs ~190 pt).
  const room = H - M - 190 - y - 20;
  for (let i = Math.min(Math.max(0, 11 - items.length), Math.floor(room / 20)); i > 0; i--) {
    y += 20;
    line(M, y, W - M, y, { t: 0.4, color: rgb(0.9, 0.91, 0.92) });
  }
  rect(M, y, CW, 20, { fill: rgb(0.976, 0.98, 0.984) });
  line(M, y, W - M, y);
  cell("TOTAL", 0, y + 7, { size: 7, font: bold });
  if (totals.weight) cell(totals.weight.toLocaleString("en-IN"), 1, y + 7, { size: 8.5, font: bold });
  if (total) cell(`Rs. ${inr(total)}`, paid ? 4 : 3, y + 7, { size: 8.5, font: bold });
  cell(lr.freight_terms, 5, y + 7, { size: 7.5, font: bold });
  y += 20;
  rect(M, top, CW, y - top);
  vlines(top, y);

  // Freight in words | Remarks
  const fw = total ? amountInWords(total) : "";
  const wh = Math.max(boxHeight(fw, half, 8.2), boxHeight(lr.remarks, half, 8.2));
  rect(M, y, CW, wh);
  line(M + half, y, M + half, y + wh);
  box("Freight in words", fw, M, y, half, 8.2);
  box("Remarks", lr.remarks, M + half, y, half, 8.2);
  y += wh;

  // Footer: declaration + signature, at the bottom of the page
  const fy = Math.max(y + 24, H - M - 70);
  const dl = wrap(DECLARATION, reg, 7, CW - 200);
  line(M, fy, M, fy + dl.length * 9 + 2, { t: 1.5, color: rgb(0.8, 0.84, 0.88) });
  dl.forEach((l, i) => text(l, M + 7, fy + 2 + i * 9, { size: 7, color: GREY }));
  const sx = W - M - 88;
  textCenter(`For ${COMPANY.name}`, sx, fy - 10, { size: 8.5, font: bold, color: NAVY });
  line(sx - 88, fy + 42, sx + 88, fy + 42, { t: 0.6, color: GREY });
  textCenter("Authorised Signatory", sx, fy + 46, { size: 7 });
  textCenter("Computer generated LR, emailed by Siddheshwer Transport.", W / 2, H - M + 8, { size: 6, color: GREY });

  if (mark === "CANCELLED") {
    page.drawText("CANCELLED", { x: 120, y: 300, size: 90, font: bold, color: RED, opacity: 0.18, rotate: degrees(35) });
  }
  return pdf.save();
}
