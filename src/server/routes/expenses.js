import { db } from "../db.js";
import { route } from "../auth.js";
import { isDate, todayIST } from "../../lib/papers.js";
import { CATEGORY_KEYS } from "../../lib/expenses.js";

const office = { roles: ["owner", "dispatcher"] };

// Every column except the two photos (big); has_photo / has_payment_photo tell the list to show the buttons.
const ROW_SQL = `SELECT e.id, e.exp_date, e.paid_by, e.paid_to, e.reason, e.amount, e.category, e.vehicle_id, e.created_by, e.created_at,
  (e.photo IS NOT NULL) AS has_photo, (e.payment_photo IS NOT NULL) AS has_payment_photo, v.vehicle_no FROM expenses e LEFT JOIN vehicles v ON v.id = e.vehicle_id`;
const MAX_PHOTO = 700_000; // chars of base64 ≈ 500 KB; the browser shrinks photos to ~180 KB (src/lib/image.js)

// body.photo: undefined = leave as is, null/"" = remove, "data:image/jpeg;base64,..." = set.
export function cleanPhoto(p) {
  if (p === undefined) return [undefined, null];
  if (!p) return [null, null];
  if (typeof p !== "string" || !/^data:image\/(jpeg|png|webp);base64,[A-Za-z0-9+/=]+$/.test(p)) return [undefined, "Photo must be a JPG or PNG image"];
  if (p.length > MAX_PHOTO) return [undefined, "Photo is too big"];
  return [p, null];
}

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
  out.photo = photo;
  out.payment_photo = payment_photo;
  return [out, null];
}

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
  const [rows, prev, months, payers, payees] = await Promise.all([
    db.prepare(`${ROW_SQL} WHERE e.exp_date BETWEEN ? AND ? ORDER BY e.exp_date DESC, e.id DESC`).all(from, to),
    hasPrev
      ? db.prepare("SELECT COALESCE(SUM(amount), 0) AS total, COUNT(*) AS count FROM expenses WHERE exp_date BETWEEN ? AND ?").get(prev_from, prev_to)
      : null,
    db.prepare("SELECT substr(exp_date, 1, 7) AS month, SUM(amount) AS total, COUNT(*) AS count FROM expenses GROUP BY 1 ORDER BY 1").all(),
    db.prepare("SELECT paid_by AS name FROM expenses GROUP BY paid_by ORDER BY COUNT(*) DESC").all(),
    // Each payee with what they were last paid for, so a known name fills category + vehicle.
    db.prepare(
      `SELECT p.name, p.n, l.category, l.vehicle_id FROM
         (SELECT paid_to AS name, COUNT(*) AS n, MAX(id) AS last_id FROM expenses GROUP BY paid_to ORDER BY n DESC LIMIT 400) p
       JOIN expenses l ON l.id = p.last_id ORDER BY p.n DESC`
    ).all(),
  ]);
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

export const create = route(office, async (req, res) => {
  const [v, error] = clean(req.body);
  if (error) return res.status(400).json({ error });
  const r = await db
    .prepare(
      "INSERT INTO expenses (exp_date, paid_by, paid_to, reason, amount, category, vehicle_id, photo, payment_photo, created_by) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)"
    )
    .run(v.exp_date, v.paid_by, v.paid_to, v.reason, v.amount, v.category, v.vehicle_id, v.photo ?? null, v.payment_photo ?? null, req.user.id);
  res.status(201).json(await db.prepare(`${ROW_SQL} WHERE e.id = ?`).get(r.lastInsertRowid));
});

export const update = route(office, async (req, res) => {
  const [v, error] = clean(req.body);
  if (error) return res.status(400).json({ error });
  // A photo left out of the body stays as it is.
  const photos = ["photo", "payment_photo"].filter((k) => v[k] !== undefined);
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

// GET /api/expenses/:id/photo → { photo, payment_photo } (data URLs or null), loaded only when someone opens them.
export const photo = route(office, async (req, res) => {
  const r = await db.prepare("SELECT photo, payment_photo FROM expenses WHERE id = ?").get(req.params.id);
  if (!r?.photo && !r?.payment_photo) return res.status(404).json({ error: "No photos for this expense" });
  res.json({ photo: r.photo, payment_photo: r.payment_photo });
});
