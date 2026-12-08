import { db } from "../db.js";
import { route } from "../auth.js";
import { isDate, todayIST } from "../../lib/papers.js";
import { CATEGORY_KEYS, MAX_BILLS } from "../../lib/expenses.js";
import { cleanPhoto } from "../photo.js";
import { askGemini, badImage } from "./scan.js";

const office = { roles: ["owner", "dispatcher"] };

// All bills of one save. Vercel refuses requests and answers over 4.5 MB; this leaves room for the screenshot.
const MAX_BILLS_CHARS = 3_500_000;

// Every column except the photos (big); has_photo / has_payment_photo tell the list to show the buttons.
const ROW_SQL = `SELECT e.id, e.exp_date, e.paid_by, e.paid_to, e.reason, e.amount, e.category, e.vehicle_id, e.txn_id, e.txn_time, e.pay_app, e.created_by, e.created_at,
  (e.photo IS NOT NULL) AS has_photo, (e.photo IS NOT NULL)::int + e.more_bills_n AS bill_count, (e.payment_photo IS NOT NULL) AS has_payment_photo, v.vehicle_no FROM expenses e LEFT JOIN vehicles v ON v.id = e.vehicle_id`;

// Validates the body. Returns [values, error].
function clean(b = {}) {
  const s = (v) => (typeof v === "string" ? v.trim() : "");
  const out = {
    exp_date: s(b.exp_date),
    paid_by: s(b.paid_by),
    paid_to: s(b.paid_to),
    reason: s(b.reason) || null,
    amount: Number(b.amount),
    category: CATEGORY_KEYS.includes(b.category) ? b.category : "Other",
    vehicle_id: Number(b.vehicle_id) || null,
  };
  if (!isDate(out.exp_date)) return [null, "Date is required"];
  if (!out.paid_by) return [null, "Paid by is required"];
  if (!out.paid_to) return [null, "Paid to is required"];
  if (!(out.amount > 0)) return [null, "Amount must be more than 0"];
  const [photo, photoError] = cleanPhoto(b.photo);
  if (photoError) return [null, `Bill photo: ${photoError}`];
  const [payment_photo, payError] = cleanPhoto(b.payment_photo);
  if (payError) return [null, `Payment screenshot: ${payError}`];
  // Payment details from the screenshot: left out of the body = unchanged (edits keep them).
  for (const k of ["txn_id", "txn_time", "pay_app"]) if (b[k] !== undefined) out[k] = s(b[k]) || null;
  if (out.txn_time && !/^\d{2}:\d{2}$/.test(out.txn_time)) out.txn_time = null;
  out.photo = photo;
  // bills: every bill of this payment, replacing the saved ones (left out = unchanged). 1st → photo, rest → more_bills.
  if (b.bills !== undefined) {
    if (!Array.isArray(b.bills)) return [null, "Bills must be a list"];
    if (b.bills.length > MAX_BILLS) return [null, `At most ${MAX_BILLS} bills for one payment`];
    for (const [i, p] of b.bills.entries()) {
      const [ok, err] = cleanPhoto(p);
      if (err || !ok) return [null, `Bill ${i + 1}: ${err || "Photo is missing"}`];
    }
    if (b.bills.join("").length > MAX_BILLS_CHARS) return [null, "The bills are too big together. Remove one and save again."];
    const [firstBill = null, ...more] = b.bills;
    out.photo = firstBill;
    out.more_bills = more.length ? JSON.stringify(more) : null;
    out.more_bills_n = more.length;
  }
  out.payment_photo = payment_photo;
  return [out, null];
}

// Each payee with what they were last paid for, so a known name fills category + vehicle.
const PAYEES_SQL = `SELECT p.name, p.n, l.category, l.vehicle_id FROM
    (SELECT paid_to AS name, COUNT(*) AS n, MAX(id) AS last_id FROM expenses GROUP BY paid_to ORDER BY n DESC LIMIT 400) p
  JOIN expenses l ON l.id = p.last_id ORDER BY p.n DESC`;

const monthRange = (m) => {
  const [y, mo] = m.split("-").map(Number);
  return [`${m}-01`, new Date(Date.UTC(y, mo, 0)).toISOString().slice(0, 10)];
};

// GET /api/expenses?from=&to=[&prev_from=&prev_to=] (or ?month=YYYY-MM)
// → rows in the range, the previous period's total, month totals and name suggestions.
export const list = route(office, async (req, res) => {
  let { from, to, prev_from, prev_to, month } = req.query;
  if (!isDate(from) || !isDate(to)) {
    [from, to] = monthRange(/^\d{4}-\d{2}$/.test(month || "") ? month : todayIST().slice(0, 7));
  }
  const hasPrev = isDate(prev_from) && isDate(prev_to);
  const [rows, prevCats, months, payers, payees] = await Promise.all([
    db.prepare(`${ROW_SQL} WHERE e.exp_date BETWEEN ? AND ? ORDER BY e.exp_date DESC, e.id DESC`).all(from, to),
    hasPrev
      ? db.prepare("SELECT category, SUM(amount) AS total, COUNT(*) AS count FROM expenses WHERE exp_date BETWEEN ? AND ? GROUP BY category").all(prev_from, prev_to)
      : null,
    db.prepare("SELECT substr(exp_date, 1, 7) AS month, SUM(amount) AS total, COUNT(*) AS count FROM expenses GROUP BY 1 ORDER BY 1").all(),
    db.prepare("SELECT paid_by AS name FROM expenses GROUP BY paid_by ORDER BY COUNT(*) DESC").all(),
    db.prepare(PAYEES_SQL).all(),
  ]);
  const add = (k) => prevCats.reduce((s, c) => s + c[k], 0);
  const prev = prevCats && { total: add("total"), count: add("count"), cats: prevCats };
  res.json({ from, to, rows, prev, months, payers: payers.map((p) => p.name), payees });
});

// POST /api/expenses/bulk { ids: [..], category } → set one category on many rows.
export const bulk = route(office, async (req, res) => {
  const ids = (Array.isArray(req.body?.ids) ? req.body.ids : []).map(Number).filter(Number.isInteger).slice(0, 2000);
  const { category } = req.body || {};
  if (!ids.length) return res.status(400).json({ error: "Pick some expenses first" });
  if (!CATEGORY_KEYS.includes(category)) return res.status(400).json({ error: "Unknown category" });
  const r = await db.prepare(`UPDATE expenses SET category = ? WHERE id IN (${ids.map(() => "?").join(",")})`).run(category, ...ids);
  res.json({ updated: r.changes });
});

// The expense already saved with this transaction id, if any.
const sameTxn = (txn) =>
  txn ? db.prepare("SELECT id, exp_date, paid_to, amount FROM expenses WHERE txn_id = ? LIMIT 1").get(txn) : null;
const dupError = (d) => `This payment is already in Expenses: ${d.exp_date}, ${d.paid_to}, ₹${d.amount}`;

export const create = route(office, async (req, res) => {
  const [v, error] = clean(req.body);
  if (error) return res.status(400).json({ error });
  const dup = await sameTxn(v.txn_id);
  if (dup) return res.status(409).json({ error: dupError(dup) });
  const r = await db
    .prepare(
      "INSERT INTO expenses (exp_date, paid_by, paid_to, reason, amount, category, vehicle_id, photo, more_bills, more_bills_n, payment_photo, txn_id, txn_time, pay_app, created_by) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)"
    )
    .run(v.exp_date, v.paid_by, v.paid_to, v.reason, v.amount, v.category, v.vehicle_id, v.photo ?? null, v.more_bills ?? null, v.more_bills_n ?? 0, v.payment_photo ?? null, v.txn_id ?? null, v.txn_time ?? null, v.pay_app ?? null, req.user.id);
  res.status(201).json(await db.prepare(`${ROW_SQL} WHERE e.id = ?`).get(r.lastInsertRowid));
});

export const update = route(office, async (req, res) => {
  const [v, error] = clean(req.body);
  if (error) return res.status(400).json({ error });
  // A photo left out of the body stays as it is.
  const photos = ["photo", "more_bills", "more_bills_n", "payment_photo", "txn_id", "txn_time", "pay_app"].filter((k) => v[k] !== undefined);
  const r = await db
    .prepare(
      `UPDATE expenses SET exp_date = ?, paid_by = ?, paid_to = ?, reason = ?, amount = ?, category = ?, vehicle_id = ?${photos.map((k) => `, ${k} = ?`).join("")} WHERE id = ?`
    )
    .run(v.exp_date, v.paid_by, v.paid_to, v.reason, v.amount, v.category, v.vehicle_id, ...photos.map((k) => v[k]), req.params.id);
  if (!r.changes) return res.status(404).json({ error: "Expense not found" });
  res.json(await db.prepare(`${ROW_SQL} WHERE e.id = ?`).get(req.params.id));
});

export const remove = route(office, async (req, res) => {
  await db.prepare("DELETE FROM expenses WHERE id = ?").run(req.params.id);
  res.status(204).end();
});

// GET /api/expenses/:id/photo → { bills: [data URLs], payment_photo: data URL or null }, loaded only when someone opens them.
export const photo = route(office, async (req, res) => {
  const r = await db.prepare("SELECT photo, more_bills, payment_photo FROM expenses WHERE id = ?").get(req.params.id);
  const bills = r ? [r.photo, ...JSON.parse(r.more_bills || "[]")].filter(Boolean) : [];
  if (!bills.length && !r?.payment_photo) return res.status(404).json({ error: "No photos for this expense" });
  res.json({ bills, payment_photo: r.payment_photo });
});

// ---- Payment screenshot scan (Add Expense) ----
const PAY_PROMPT = `This is a screenshot or photo of an Indian payment: UPI app (PhonePe, Google Pay, Paytm,
BHIM), bank app / NEFT / IMPS receipt, or a printed receipt. Extract:
- amount: the money paid, digits only (no ₹, no commas).
- date: YYYY-MM-DD. Indian dates are day/month/year. time: 24-hour HH:MM ("10:32 pm" → "22:32").
- txnId: the UPI transaction ID / UTR / reference number (prefer "UPI transaction ID" or UTR).
- paidTo: the name of the person or business who RECEIVED the money, in English letters.
- paidToId: their UPI ID, phone or account number as shown.
- app: the payment app or bank (e.g. "PhonePe", "Google Pay", "Paytm", "HDFC Bank").
- status: exactly "success", "pending" or "failed".
- fromAccount: the payer's bank / account shown (e.g. "HDFC Bank ••1234").
- note: any message or note written on the payment.
Only report what is written; use "" when missing or unsure. legible: false only if you can't read the amount.`;

const S = { type: "STRING" };
const PAY_SCHEMA = {
  type: "OBJECT",
  properties: { legible: { type: "BOOLEAN" }, amount: S, date: S, time: S, txnId: S, paidTo: S, paidToId: S, app: S, status: S, fromAccount: S, note: S },
  required: ["legible", "amount", "date", "txnId", "paidTo", "status"],
};

// Tidies Gemini's answer about a payment screenshot.
export function cleanPayment(raw = {}) {
  const s = (v) => (typeof v === "string" ? v.trim() : "");
  const amount = s(raw.amount).replace(/[^\d.]/g, "");
  const status = s(raw.status).toLowerCase();
  return {
    legible: raw.legible !== false,
    amount: Number(amount) > 0 ? amount : "",
    date: isDate(s(raw.date)) ? s(raw.date) : "",
    time: /^\d{2}:\d{2}$/.test(s(raw.time)) ? s(raw.time) : "",
    txnId: s(raw.txnId).replace(/\s/g, ""),
    paidTo: s(raw.paidTo),
    paidToId: s(raw.paidToId),
    app: s(raw.app),
    status: ["success", "pending", "failed"].includes(status) ? status : "",
    fromAccount: s(raw.fromAccount),
    note: s(raw.note),
  };
}

// POST /api/expenses/scan { image, mimeType } → the payment's details + a warning if that id is already saved.
export const scanPayment = route(office, async (req, res) => {
  const bad = badImage(req.body);
  if (bad) return res.status(bad.includes("large") ? 413 : 400).json({ error: bad });
  const parts = [{ inline_data: { mime_type: req.body.mimeType, data: req.body.image } }, { text: PAY_PROMPT }];
  const { result, status, error } = await askGemini(parts, PAY_SCHEMA, cleanPayment, (r) => r.amount);
  if (error) return res.status(status).json({ error });
  const dup = await sameTxn(result.txnId);
  res.json({ ...result, duplicate: dup ? dupError(dup) : null });
});

// GET /api/expenses/suggest → what Add Expense offers as you type: past names, the most used reasons
// (with their usual category) and each name's own top 4 reasons.
export const suggest = route(office, async (req, res) => {
  const HAS_REASON = "btrim(coalesce(reason, '')) <> ''";
  const [payees, reasons, payeeReasons] = await Promise.all([
    db.prepare(PAYEES_SQL).all(),
    db.prepare(
      `SELECT mode() WITHIN GROUP (ORDER BY btrim(reason)) AS reason, mode() WITHIN GROUP (ORDER BY category) AS category, COUNT(*) AS n
       FROM expenses WHERE ${HAS_REASON} GROUP BY lower(btrim(reason)) ORDER BY n DESC LIMIT 80`
    ).all(),
    db.prepare(
      `SELECT name, reason, category FROM (
         SELECT lower(btrim(paid_to)) AS name, mode() WITHIN GROUP (ORDER BY btrim(reason)) AS reason,
                mode() WITHIN GROUP (ORDER BY category) AS category,
                ROW_NUMBER() OVER (PARTITION BY lower(btrim(paid_to)) ORDER BY COUNT(*) DESC, MAX(id) DESC) AS rk
         FROM expenses WHERE ${HAS_REASON} GROUP BY lower(btrim(paid_to)), lower(btrim(reason))
       ) t WHERE rk <= 4 ORDER BY name, rk`
    ).all(),
  ]);
  res.json({ payees, reasons, payeeReasons });
});
