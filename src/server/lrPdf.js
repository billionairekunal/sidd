import { PDFDocument, StandardFonts, rgb, degrees } from "pdf-lib";
import { BRAND_H, BRAND_NAME, BRAND_ST, BRAND_W } from "../lib/brandName.js";
import { COMPANY, hiredFrom, isReturn, lrKind, lrLook, lrParty, paperOf } from "../lib/lrFields.js";

// The LR as an A4 PDF for email: the Consignment Note design (src/views/ConsignmentNote.jsx), one page per copy.
// Each LR keeps the design it was first sent in (lrLook): "named" (new), "short" (22-31 Dec 2026), "centred" (18-22 Dec 2026), "old" (LR 01-04), "big" (16-18 Dec 2026).
// (Consignee, Truck, Consignor), drawn straight into a PDF on our server: no browser, no outside service. ~30 ms.
// ponytail: built-in Helvetica (no font files), so ₹ prints as "Rs." and non-English letters are dropped.
// Embed a TTF with @pdf-lib/fontkit if Marathi names ever need to print.

const W = 595.28; // A4 in points
const H = 841.89;
const M = 28.35; // 10 mm margin
const CW = W - 2 * M;
const RC = 175.75; // right column, 62 mm
const LW = CW - RC;
const BLACK = rgb(0, 0, 0); // "big" design: pure black, the LR is photocopied
const SOFT = rgb(0.067, 0.094, 0.153); // "old" and "centred" designs
const LOGO = rgb(0.8, 0.8, 0.8); // "centred": light grey ST circle, stands out but uses little ink
const RED = rgb(0.78, 0.1, 0.1);
const FS = 8.8; // body text (12 px on screen)
const LH = 11.5; // line height
const PAD = 5.5;

export const COPIES = ["Consignee Copy", "Truck Copy", "Consignor Copy"];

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

const num = (v) => Number.parseFloat(String(v ?? "").replace(/,/g, "")) || 0;
const dmy = (d) => (d ? String(d).slice(0, 10).split("-").reverse().join("/") : "");
const rs = (n) => `Rs.${Number(n).toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

// Text → lines that fit `width` (long words are cut). `first` = room left on the first line.
function wrap(text, font, size, width, first = width) {
  const out = [];
  for (const para of clean(text).split("\n")) {
    let line = "";
    const room = () => (out.length ? width : first);
    for (let word of para.split(/\s+/).filter(Boolean)) {
      while (font.widthOfTextAtSize(word, size) > room()) {
        let i = word.length - 1;
        while (i > 1 && font.widthOfTextAtSize(word.slice(0, i), size) > room()) i--;
        if (line) out.push(line), (line = "");
        out.push(word.slice(0, i));
        word = word.slice(i);
      }
      const next = line ? `${line} ${word}` : word;
      if (font.widthOfTextAtSize(next, size) <= room()) line = next;
      else out.push(line), (line = word);
    }
    out.push(line);
  }
  return out;
}

function drawCopy(page, reg, bold, lr, copyLabel, mark) {
  const named = lrLook(lr) === "named"; // "short" + the transporter's name
  const short = named || lrLook(lr) === "short"; // "centred" + LR no. and date beside their names, goods written once
  const look = short ? "centred" : lrLook(lr);
  const ret = isReturn(lr); // Returnable LR: its document and total quantity, no invoice, e-way bill, value, weight or packing
  const INK = look === "big" ? BLACK : SOFT;
  // y counts down from the top of the page, like the screen.
  const text = (s, x, y, { size = FS, font = reg, color = INK } = {}) =>
    page.drawText(clean(s), { x, y: H - y - size * 0.78, size, font, color });
  const center = (s, xc, y, o = {}) => text(s, xc - (o.font || reg).widthOfTextAtSize(clean(s), o.size || FS) / 2, y, o);
  const hline = (x1, x2, y, t = 0.8) => page.drawLine({ start: { x: x1, y: H - y }, end: { x: x2, y: H - y }, thickness: t, color: INK });
  const vline = (x, y1, y2, t = 0.8) => page.drawLine({ start: { x, y: H - y1 }, end: { x, y: H - y2 }, thickness: t, color: INK });

  // "Key : value" on one or more lines. Returns the height; draws only when y is given.
  // small = the real place, in small letters after the value (on its own line when it does not fit).
  const kv = (k, v, x, w, y, small = "") => {
    const kw = bold.widthOfTextAtSize(k, FS) + 4;
    const lines = clean(v).trim() ? wrap(v, reg, FS, w - 2 * PAD, w - 2 * PAD - kw) : [""];
    if (y != null) {
      text(k, x + PAD, y + 4, { font: bold });
      lines.forEach((l, i) => text(l, x + PAD + (i ? 0 : kw), y + 4 + i * LH, {}));
    }
    if (!small) return lines.length * LH + 6;
    const ss = 7.4;
    const end = (lines.length > 1 ? 0 : kw) + reg.widthOfTextAtSize(lines.at(-1), FS) + 3;
    const fits = end + reg.widthOfTextAtSize(clean(`(${small})`), ss) <= w - 2 * PAD;
    const rows = fits ? [clean(`(${small})`)] : wrap(`(${small})`, reg, ss, w - 2 * PAD);
    const sy = 4 + (lines.length - (fits ? 1 : 0)) * LH;
    if (y != null) rows.forEach((l, i) => text(l, x + PAD + (fits ? end : 0), y + sy + (fits ? 1 : 0) + i * 9, { size: ss }));
    return lines.length * LH + 6 + (fits ? 0 : rows.length * 9);
  };
  // Lines of text in a box: [[text, {font, size}], …]; text is wrapped. Returns height; draws when y is given.
  const block = (rows, x, w, y) => {
    let h = 4;
    for (const [s, o = {}] of rows) {
      for (const l of wrap(s, o.font || reg, o.size || FS, w - 2 * PAD)) {
        if (y != null) text(l, x + PAD, y + h, o);
        h += (o.size || FS) + 2.7;
      }
    }
    return h + 3;
  };

  const v = lr.vehicle || {};
  const items = lr.items || [];
  const pkgs = items.reduce((s, i) => s + num(i.no_of_pkgs), 0);
  const kg = items.reduce((s, i) => s + num(i.weight_kg), 0);
  const value = lr.invoice_total ?? lr.invoice_value;
  const what = [...new Set(items.map((i) => i.said_to_contain).filter(Boolean))].join(", ");
  const pan = COMPANY.gstin ? COMPANY.gstin.slice(2, 12) : "";
  const tax = num(lr.invoice_tax);
  const freight = num(lr.amount) || items.reduce((s, i) => s + num(i.freight_amount), 0);
  const R = M + LW; // left edge of the right column
  const top = M;
  let y = M;

  // One line of parts spread evenly across the page (big and centred headers).
  const spread = (parts) => {
    const widths = parts.map((p) => (p.box != null ? 13 : 0) + (p.kind ? 12 : 0) + bold.widthOfTextAtSize(clean(p.b || ""), p.size || FS) + reg.widthOfTextAtSize(clean(p.t || ""), FS));
    const gap = (CW - 18 - widths.reduce((a, b) => a + b, 0)) / Math.max(1, parts.length - 1);
    hline(M, W - M, y);
    let x = M + 9;
    parts.forEach((p, i) => {
      let tx = x;
      if (p.box != null) {
        page.drawRectangle({ x, y: H - y - 14, width: 9, height: 9, borderColor: INK, borderWidth: 1 });
        if (p.box) {
          page.drawLine({ start: { x: x + 1.8, y: H - y - 9.6 }, end: { x: x + 3.8, y: H - y - 12 }, thickness: 1.4, color: INK });
          page.drawLine({ start: { x: x + 3.8, y: H - y - 12 }, end: { x: x + 7.5, y: H - y - 6.4 }, thickness: 1.4, color: INK });
        }
        tx += 13;
      }
      if (p.kind) {
        page.drawRectangle({ x, y: H - y - 16, width: widths[i], height: 13, borderColor: INK, borderWidth: 1.4 });
        tx += 6;
      }
      text(p.b || "", tx, y + 6, { font: bold, size: p.size || FS, color: p.color || INK });
      text(p.t || "", tx + bold.widthOfTextAtSize(clean(p.b || ""), p.size || FS), y + 6);
      x += widths[i] + gap;
    });
    y += 19;
  };
  if (look === "big") {
    // Header: the big name, then one line each: address / copies / insurance + freight. `spread` = evenly across the page.
    const k = (CW - 18) / BRAND_W;
    const art = { x: M + 9, y: H - y - 10, scale: k };
    page.drawCircle({ x: art.x + 56 * k, y: art.y - 56 * k, size: 56 * k, color: INK });
    page.drawSvgPath(BRAND_ST, { ...art, color: rgb(1, 1, 1) });
    page.drawSvgPath(BRAND_NAME, { ...art, color: INK });
    y += BRAND_H * k + 18;
    spread([{ t: COMPANY.address }, ...(COMPANY.cell ? [{ t: COMPANY.cell }] : []), ...(pan ? [{ b: "PAN : ", t: pan }] : []), { b: "GSTIN : ", t: COMPANY.gstin }]);
    spread([
      ...COPIES.slice().reverse().map((c) => ({ b: c.toUpperCase(), box: c === copyLabel })),
      ...(lrKind(lr) ? [{ b: lrKind(lr).toUpperCase(), kind: true }] : []),
    ]);
    spread([
      { b: "TRANSIT INSURANCE ", t: "AT OWNER'S RISK" },
      ...(mark ? [{ b: mark, size: 10, color: RED }] : []),
      { b: "Freight : ", t: `${String(lr.freight_terms || "").toUpperCase()}${freight > 0 ? ` ${rs(freight)}` : ""}` },
    ]);
  } else if (look === "centred") {
    // Header like a company letterhead: light grey ST circle on the left (stands out, little ink), name and details in
    // the middle of the page; then one line of copy ticks + LR type and one line of insurance + freight.
    const lines = [
      [COMPANY.name, { font: bold, size: 15 }],
      [COMPANY.address, { size: 9.2 }],
      ...(COMPANY.cell ? [[COMPANY.cell, { size: 9.2 }]] : []),
      [[pan && `PAN : ${pan}`, `GSTIN : ${COMPANY.gstin}`].filter(Boolean).join("        "), { size: 9.2 }],
    ];
    const th = lines.reduce((h, [, o]) => h + o.size + 4, 0) - 4;
    const hh = Math.max(th + 22, 70);
    page.drawCircle({ x: M + 37, y: H - y - hh / 2, size: 25, color: LOGO });
    center("ST", M + 37, y + hh / 2 - 7, { size: 19, font: bold });
    let ly = y + (hh - th) / 2;
    for (const [s, o] of lines) {
      center(s, W / 2, ly, o);
      ly += o.size + 4;
    }
    y += hh;
    spread([
      ...COPIES.slice().reverse().map((c) => ({ b: c.toUpperCase(), box: c === copyLabel })),
      ...(lrKind(lr) ? [{ b: lrKind(lr).toUpperCase(), kind: true }] : []),
    ]);
    spread([
      { b: "TRANSIT INSURANCE ", t: "AT OWNER'S RISK" },
      ...(mark ? [{ b: mark, size: 10, color: RED }] : []),
      ...(ret ? [] : [{ b: "Freight : ", t: `${String(lr.freight_terms || "").toUpperCase()}${freight > 0 ? ` ${rs(freight)}` : ""}` }]),
    ]);
  } else {
    // Header: logo + company | copy ticks, kind, insurance, freight
    const left = [
      [COMPANY.name, { font: bold, size: 11.3 }],
      [COMPANY.address],
      ...(COMPANY.cell ? [[COMPANY.cell]] : []),
      [[pan && `PAN : ${pan}`, `GSTIN: ${COMPANY.gstin}`].filter(Boolean).join("      ")],
    ];
    const right = [
      ...(mark ? [[mark, { font: bold, color: RED, size: 10 }]] : []),
      ...COPIES.slice().reverse().map((c) => [`      ${c.toUpperCase()}`, { font: bold, tick: c === copyLabel }]),
      ...(lrKind(lr) ? [[lrKind(lr).toUpperCase(), { font: bold, kind: true }]] : []),
      ["TRANSIT INSURANCE", { font: bold }],
      ["AT OWNER'S RISK"],
      [`Freight : ${String(lr.freight_terms || "").toUpperCase()}`, { font: bold }],
      ...(freight > 0 ? [[rs(freight)]] : []),
    ];
    const lx = M + 62; // text after the logo
    const hh = Math.max(block(left, lx, LW - 62) + 8, block(right, R, RC) + 4, 62);
    page.drawCircle({ x: M + 32, y: H - y - 32, size: 23, color: rgb(0, 0, 0) });
    center("ST", M + 32, y + 24, { size: 17, font: bold, color: rgb(1, 1, 1) });
    block(left, lx, LW - 62, y + 6);
    // right column, drawn line by line so the tick boxes and kind box sit beside their text
    let ry = y + 6;
    for (const [s, o = {}] of right) {
      const size = o.size || FS;
      if (o.tick != null) {
        page.drawRectangle({ x: R + PAD, y: H - ry - 8.5, width: 8, height: 8, borderColor: INK, borderWidth: 0.7 });
        if (o.tick) {
          page.drawLine({ start: { x: R + PAD + 1.6, y: H - ry - 4.6 }, end: { x: R + PAD + 3.4, y: H - ry - 6.8 }, thickness: 1.1, color: INK });
          page.drawLine({ start: { x: R + PAD + 3.4, y: H - ry - 6.8 }, end: { x: R + PAD + 6.8, y: H - ry - 1.6 }, thickness: 1.1, color: INK });
        }
      }
      if (o.kind) {
        const kw = bold.widthOfTextAtSize(s, size) + 8;
        page.drawRectangle({ x: R + PAD, y: H - ry - size - 3, width: kw, height: size + 5, borderColor: INK, borderWidth: 1.4 });
        text(s, R + PAD + 4, ry + 0.5, { font: bold, size });
        ry += size + 6;
        continue;
      }
      text(s, R + PAD, ry, { ...o, size });
      ry += size + 2.7;
    }
    vline(R, y, y + hh);
    y += hh;
  }
  hline(M, W - M, y);

  // Note no. | date | From / To
  const third = LW / 2;
  const fromH = kv("From :", lr.from_location, R, RC, null, lr.from_place);
  const toH = kv("To :", lr.to_location, R, RC, null, lr.to_place);
  const r2 = Math.max(fromH + toH, 2 * (LH + 6));
  if (short) {
    const mid = y + r2 / 2;
    for (const [k, val, x, size] of [["LR No. :", lr.lr_no, M, 14], ["Date :", dmy(lr.lr_date), M + third, 11]]) {
      text(k, x + PAD, mid - 5, { font: bold, size: 10 });
      text(val, x + PAD + bold.widthOfTextAtSize(k, 10) + 6, mid - size / 2 + (size - 10) * 0.12, { font: bold, size });
    }
  } else {
    text("LR No.", M + PAD, y + 4, { font: bold });
    text(look === "centred" ? "Date" : "Consignment Note Date", M + third + PAD, y + 4, { font: bold });
    hline(M, R, y + LH + 6);
    text(lr.lr_no, M + PAD, y + LH + 10, { font: bold, size: look === "big" ? 12 : 9.8 });
    text(dmy(lr.lr_date), M + third + PAD, y + LH + 10);
  }
  kv("From :", lr.from_location, R, RC, y, lr.from_place);
  hline(R, W - M, y + fromH);
  kv("To :", lr.to_location, R, RC, y + fromH, lr.to_place);
  vline(M + third, y, y + r2);
  vline(R, y, y + r2);
  y += r2;
  hline(M, W - M, y);

  // A party block on the left (name, address, GST No. at the bottom) beside a stack of KV boxes.
  const party = (title, name, address, gstin) => [
    [`${title} :`, { font: bold }],
    [String(name || "").toUpperCase()],
    ...(String(address || "").trim() ? [[String(address).toUpperCase()]] : []),
  ];
  const partyRow = (title, name, address, gstin, stacks) => {
    const ph = block(party(title, name, address, gstin), M, LW) + LH + 8;
    const sh = stacks.map((g) => g.reduce((s, [k, val]) => s + kv(k, val, R, RC), 0));
    const h = Math.max(ph, sh.reduce((a, b) => a + b, 0));
    block(party(title, name, address, gstin), M, LW, y);
    const gw = bold.widthOfTextAtSize("GST No. ", FS);
    text("GST No.", M + PAD, y + h - LH - 2, { font: bold });
    text(String(gstin || "").toUpperCase(), M + PAD + gw, y + h - LH - 2);
    let sy = y;
    stacks.forEach((g, gi) => {
      if (gi) hline(R, W - M, sy);
      for (const [k, val] of g) sy += kv(k, val, R, RC, sy);
    });
    vline(R, y, y + h);
    y += h;
    hline(M, W - M, y);
  };
  partyRow("Consignor", lr.consignor_name, lr.consignor_address, lr.consignor_gstin, [
    [["Vehicle No :", v.vehicle_no]],
    [["Vehicle Type :", v.vehicle_type]],
    ...(named && hiredFrom(lr) ? [[["Transporter :", hiredFrom(lr).toUpperCase()]]] : []),
    [["Driver Name :", lr.driver?.name || v.driver_name], ["Mob No. :", lr.driver?.phone || v.driver_phone]],
    ...(ret ? [] : [[["PO No. :", lr.ref_no]]]),
  ]);
  partyRow("Consignee", lr.consignee_name, lr.consignee_address, lr.consignee_gstin, ret ? [
    [["Returnable Doc No. :", lr.doc_no]],
    [["Doc Date :", dmy(lr.invoice_date)]],
    [["Total Quantity :", pkgs ? `${pkgs.toLocaleString("en-IN")} Nos` : ""]],
  ] : [
    [[`${paperOf(lr)} Dt. :`, dmy(lr.invoice_date)], [`${paperOf(lr)} No. :`, lr.invoice_no], ["Eway Bill No. :", lr.eway_bill_no]],
    [
      ["No. of Packages :", pkgs || ""],
      [`${paperOf(lr)} Value :`, value != null ? rs(value) : ""],
      ...(tax > 0 ? [["incl. GST :", rs(tax)]] : []),
    ],
  ]);

  // Customer | seal
  const ch = Math.max(kv("Customer :", String(lrParty(lr) || "").toUpperCase(), M, LW), kv("Vehicle Seal No. :", lr.seal_no, R, RC));
  kv("Customer :", String(lrParty(lr) || "").toUpperCase(), M, LW, y);
  kv("Vehicle Seal No. :", lr.seal_no, R, RC, y);
  vline(R, y, y + ch);
  y += ch;
  hline(M, W - M, y);

  // Weight + description | packing + GST by. "short": the goods lines below already say what and how much.
  if (short && !ret) {
    const h = Math.max(kv("GST By :", "CONSIGNOR / CONSIGNEE", M, LW), kv("Method of Packing :", lr.packing, R, RC));
    kv("GST By :", "CONSIGNOR / CONSIGNEE", M, LW, y);
    kv("Method of Packing :", lr.packing, R, RC, y);
    vline(R, y, y + h);
    y += h;
    hline(M, W - M, y);
  } else if (!ret) {
  const wcol = LW * 0.42;
  const wrow = LH + 6;
  const desc = [["DESCRIPTION (Said to Contain)", { font: bold }], [what]];
  const pack = [["Method of Packing", { font: bold }], [lr.packing || ""]];
  const gstBy = kv("GST By", "CONSIGNOR / CONSIGNEE", R, RC);
  const dh = Math.max(wrow + Math.max(block(desc, M, LW), 48), block(pack, R, RC) + gstBy);
  text("Weight as per Invoice", M + PAD, y + 4, { font: bold });
  if (kg) text(`${(kg / 1000).toFixed(3)} Ton`, M + wcol + PAD, y + 4);
  vline(M + wcol, y, y + wrow);
  hline(M, R, y + wrow);
  block(desc, M, LW, y + wrow);
  block(pack, R, RC, y);
  hline(R, W - M, y + dh - gstBy);
  kv("GST By", "CONSIGNOR / CONSIGNEE", R, RC, y + dh - gstBy);
  vline(R, y, y + dh);
  y += dh;
  hline(M, W - M, y);
  }

  // Goods, line by line
  if (items.length) {
    const cols = ret ? [["Sr", 30], ["Returnable Material", 0], ["Quantity (Nos)", RC]] : [
      ["Sr", 18], ["Said to Contain", 0], ["Pkgs", 32], ["Weight (Kg)", 50], [`${paperOf(lr)} No.`, 62],
      [`${paperOf(lr)} Value`, 66], ["Rate/Kg", 38], ["Freight", 58], ["Remarks", 66],
    ];
    cols[1][1] = CW - cols.reduce((s, c) => s + c[1], 0);
    const xs = cols.reduce((a, c) => (a.push(a[a.length - 1] + c[1]), a), [M]);
    const ts = ret ? FS : 8;
    const right = (i) => ret && i === 2; // quantities stand on the right
    const cell = (l, i, j, font) => text(l, right(i) ? xs[i + 1] - 5 - font.widthOfTextAtSize(l, ts) : xs[i] + 3, y + 3 + j * (ts + 2), { font, size: ts });
    const cellLines = (vals) => vals.map((c, i) => wrap(c ?? "", reg, ts, cols[i][1] - 6));
    const head = cols.map(([h], i) => wrap(h, bold, ts, cols[i][1] - 6));
    const rowH = (ls) => Math.max(...ls.map((l) => l.length)) * (ts + 2) + 6;
    const t0 = y;
    const hh2 = rowH(head);
    head.forEach((ls, i) => ls.forEach((l, j) => cell(l, i, j, bold)));
    y += hh2;
    hline(M, W - M, y);
    items.forEach((it, n) => {
      const ls = cellLines(ret ? [n + 1, it.said_to_contain, it.no_of_pkgs] : [
        n + 1, it.said_to_contain, it.no_of_pkgs, it.weight_kg, it.invoice_no,
        it.invoice_value ? rs(it.invoice_value) : "", it.rate_per_kg, it.freight_amount ? rs(it.freight_amount) : "", it.remarks,
      ]);
      ls.forEach((cl, i) => cl.forEach((l, j) => cell(l, i, j, reg)));
      y += rowH(ls);
      hline(M, W - M, y, n === items.length - 1 ? 0.8 : 0.4);
    });
    if (ret) {
      const tot = cellLines(["", "", ""]);
      cell("TOTAL", 1, 0, bold);
      cell(pkgs.toLocaleString("en-IN"), 2, 0, bold);
      y += rowH(tot);
      hline(M, W - M, y);
    }
    xs.slice(1, -1).forEach((x) => vline(x, t0, y));
  }

  if (String(lr.remarks || "").trim()) {
    y += kv("Remarks :", lr.remarks, M, CW, y);
    hline(M, W - M, y);
  }
  center("SUBJECT TO PUNE JURISDICTION ONLY", W / 2, y + 4, { font: bold });
  y += LH + 6;
  hline(M, W - M, y);

  // Signature
  const sh = 96;
  vline(R, y, y + sh);
  text(`For ${COMPANY.name}`, R + PAD, y + 6, { font: bold });
  center("Authorised Signatory", R + RC / 2, y + sh - 16);
  y += sh;

  page.drawRectangle({ x: M, y: H - y, width: CW, height: y - top, borderColor: INK, borderWidth: 1.5 });
  if (mark === "CANCELLED") {
    page.drawText("CANCELLED", { x: 110, y: 290, size: 90, font: bold, color: RED, opacity: 0.18, rotate: degrees(35) });
  }
  // Many goods lines: shrink the whole form so it still fits on its one page.
  if (y > H - M) {
    const f = (H - 2 * M) / (y - M);
    page.scaleContent(f, f);
    page.translateContent((W * (1 - f)) / 2, (H - M) * (1 - f));
  } else if (look === "centred") page.translateContent(0, -(H - M - y) / 2); // the form in the middle of the page, top to bottom
}

/** lr = the LR as getFull() returns it. mark = "" | "REVISED" | "CANCELLED". All 3 copies, one page each. */
export const lrPdf = (lr, { mark = "" } = {}) => lrsPdf([lr], { mark, title: `LR ${lr.lr_no}` });

/** Many LRs in one PDF (History → Download): each LR's copies one after another. A cancelled LR says CANCELLED. */
export async function lrsPdf(list, { copies = COPIES, mark, title }) {
  const pdf = await PDFDocument.create();
  pdf.setTitle(clean(`${title} - ${COMPANY.name}`));
  pdf.setAuthor(COMPANY.name);
  const [reg, bold] = await Promise.all([pdf.embedFont(StandardFonts.Helvetica), pdf.embedFont(StandardFonts.HelveticaBold)]);
  for (const lr of list) {
    for (const c of copies) drawCopy(pdf.addPage([W, H]), reg, bold, lr, c, mark ?? (lr.status === "Cancelled" ? "CANCELLED" : ""));
  }
  return pdf.save();
}
