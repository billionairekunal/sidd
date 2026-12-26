import { randomUUID } from "node:crypto";
import { db, withTransaction } from "../db.js";
import { route } from "../auth.js";
import { after } from "next/server";
import { cleanPhoto } from "../photo.js";
import { r2Delete, r2Head, r2Ready, r2Url } from "../r2.js";
import { notifyClaim } from "./push.js";
import { isDate, todayIST } from "../../lib/papers.js";
import { CLAIM_KINDS, MAX_ACCURACY, MAX_CLAIM, VIDEO_BYTES, VIDEO_DAYS, claimLabel, tripDone } from "../../lib/claims.js";

const office = { roles: ["owner", "dispatcher"] };
const driver = { roles: ["driver"] };
const text = (v, max = 120) => String(v ?? "").trim().slice(0, max) || null;

const me = (user) => db.prepare("SELECT id, vehicle_id FROM payees WHERE user_id = ? AND active AND kind <> 'staff'").get(user.id);

// No photos in lists (big): they load when tapped.
const CLAIM_SQL = `
  SELECT c.id, c.payee_id, c.lr_id, c.kind, c.amount, c.approved_amount, c.note, c.status, c.office_note, c.spent_on, c.created_at,
         c.paid_on, c.paid_by, c.mode, c.lat, c.lng, c.accuracy, c.receipt IS NOT NULL AS has_receipt, c.qr IS NOT NULL AS has_qr,
         c.video IS NOT NULL AS has_video, c.video IS NULL AND c.video_info = 'coming' AS video_coming,
         p.name AS driver, v.vehicle_no, l.lr_no, l.from_location, l.to_location, l.status AS trip_status,
         CASE WHEN s.given_on IS NOT NULL THEN s.maintenance ELSE 0 END AS maintenance_given,
         e.payment_photo IS NOT NULL AS has_pay_proof, e.txn_id
    FROM driver_claims c JOIN payees p ON p.id = c.payee_id LEFT JOIN vehicles v ON v.id = c.vehicle_id
    LEFT JOIN lrs l ON l.id = c.lr_id LEFT JOIN trip_sheets s ON s.lr_id = c.lr_id LEFT JOIN expenses e ON e.id = c.expense_id`;

// Trips a driver can put a spend on: his own (or his truck's, when the LR has no driver) of the last 30 days.
const recentTrips = (p) =>
  db.prepare(
    `SELECT id, lr_no, lr_date, from_location, to_location, status FROM lrs
      WHERE (driver_id = ? OR (driver_id IS NULL AND driver_name IS NULL AND vehicle_id = ?)) AND status NOT IN ('Draft', 'Cancelled')
        AND lr_date >= ? ORDER BY lr_date DESC, id DESC LIMIT 8`
  ).all(p.id, p.vehicle_id, new Date(Date.now() - 30 * 864e5).toISOString().slice(0, 10));

// ---------- Driver ----------

// GET /api/driver/claims → his spends and the trips he can choose.
export const myClaims = route(driver, async (req, res) => {
  const p = await me(req.user);
  if (!p) return res.json({ claims: [], trips: [], vehicle_no: null, video: false });
  const [claims, trips, v] = await Promise.all([
    // Unpaid ones always show, however old.
    db.prepare(`${CLAIM_SQL} WHERE c.payee_id = ? ORDER BY (c.paid_on IS NULL AND c.status <> 'rejected') DESC, c.id DESC LIMIT 100`).all(p.id),
    recentTrips(p),
    db.prepare("SELECT vehicle_no FROM vehicles WHERE id = ?").get(p.vehicle_id),
  ]);
  res.json({ claims, trips, vehicle_no: v?.vehicle_no || null, video: r2Ready() });
});

// POST /api/driver/claims { client_id, kind, amount, photo, lat, lng, accuracy, receipt, lr_id, note, has_video }
// client_id: made by the app for each form, so a retry on a bad network never counts the money twice.
export const submitClaim = route(driver, async (req, res) => {
  const b = req.body || {};
  const bad = (error) => res.status(400).json({ error });
  const p = await me(req.user);
  if (!p?.vehicle_id) return bad("No truck assigned. Please call the office.");
  if (!/^[\w-]{8,64}$/.test(b.client_id || "")) return bad("Please close the app and try again");
  if (!CLAIM_KINDS.some((k) => k.key === b.kind)) return bad("Choose what it was for");
  const amount = Math.round(Number(b.amount) * 100) / 100;
  if (!(amount >= 1 && amount <= MAX_CLAIM)) return bad("Enter the amount you paid");
  const [photo, photoError] = cleanPhoto(b.photo);
  if (photoError || !photo) return bad(photoError || "Click a live photo");
  const [receipt, receiptError] = cleanPhoto(b.receipt);
  if (receiptError) return bad(`Receipt: ${receiptError}`);
  const [qr, qrError] = cleanPhoto(b.qr);
  if (qrError) return bad(`Shop QR: ${qrError}`);
  const { lat, lng, accuracy } = b;
  if (![lat, lng, accuracy].every(Number.isFinite) || Math.abs(lat) > 90 || Math.abs(lng) > 180 || accuracy < 0) return bad("Location is needed. Turn on GPS and click the photo again");
  if (accuracy > MAX_ACCURACY) return bad("Location is not exact. Turn on precise location and click the photo again");
  const note = text(b.note, 200);
  if (b.kind === "emergency" && !note) return bad("Write what happened");
  const lrId = b.lr_id ? Number(b.lr_id) : null;
  if (lrId && !(await recentTrips(p)).some((t) => t.id === lrId)) return bad("That trip isn't yours. Choose the trip again");
  const added = await db.prepare(
    `INSERT INTO driver_claims (client_id, payee_id, vehicle_id, lr_id, kind, amount, note, photo, receipt, qr, lat, lng, accuracy, spent_on, video_info)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?) ON CONFLICT (client_id) DO NOTHING`
  ).run(b.client_id, p.id, p.vehicle_id, lrId, b.kind, amount, note, photo, receipt ?? null, qr ?? null, lat, lng, accuracy, todayIST(), b.has_video === true ? "coming" : null);
  const row = await db.prepare(`${CLAIM_SQL} WHERE c.client_id = ? AND c.payee_id = ?`).get(b.client_id, p.id);
  if (!row) return bad("Please close the app and try again");
  // Phone alert to the office people chosen for it, after the answer (a retry of the same form sends none).
  if (added.changes) after(() => notifyClaim(row));
  res.status(201).json(row);
});

// A driver can take back a spend until the office has checked it.
export const cancelClaim = route(driver, async (req, res) => {
  const p = await me(req.user);
  const r = await db.prepare("DELETE FROM driver_claims WHERE id = ? AND payee_id = ? AND status = 'pending' RETURNING video").get(req.params.id, p?.id ?? 0);
  if (!r) return res.status(400).json({ error: "The office has already checked this one" });
  if (r.video) after(() => r2Delete(r.video));
  res.status(204).end();
});

// The spend's video, after the spend itself (one per spend, never changed).
// POST /api/driver/claims/:id/video { type, size } → { key, url }: the phone PUTs the file there; then { key, at, lat, lng, accuracy, secs } → saved.
// { done: true } = nothing left to send (already here, or he cancelled the spend).
// ponytail: a file sent but never confirmed stays in R2; the phone keeps retrying, so that is rare.
export const sendVideo = route(driver, async (req, res) => {
  const b = req.body || {};
  const bad = (error) => res.status(400).json({ error });
  if (!r2Ready()) return res.status(503).json({ error: "Videos are not set up yet" });
  const p = await me(req.user);
  const c = await db.prepare("SELECT id, video FROM driver_claims WHERE id = ? AND payee_id = ?").get(Number(req.params.id) || 0, p?.id ?? 0);
  if (!c || c.video) return res.json({ done: true });
  if (!b.key) {
    const ext = { "video/mp4": "mp4", "video/webm": "webm" }[b.type];
    if (!ext || !Number.isInteger(b.size) || b.size < 1 || b.size > VIDEO_BYTES) return bad("The video is not right. Record it again");
    const key = `claims/${c.id}-${randomUUID()}.${ext}`;
    return res.json({ key, url: r2Url("PUT", key, { headers: { "content-type": b.type, "content-length": b.size } }) });
  }
  if (!new RegExp(`^claims/${c.id}-[0-9a-f-]{36}\\.(mp4|webm)$`).test(b.key) || !(await r2Head(b.key))) return bad("The video did not arrive. Send it again");
  const num = (v) => (Number.isFinite(v) ? v : null);
  const info = JSON.stringify({ at: num(b.at), lat: num(b.lat), lng: num(b.lng), accuracy: num(b.accuracy), secs: num(b.secs) });
  await db.prepare("UPDATE driver_claims SET video = ?, video_info = ? WHERE id = ? AND video IS NULL").run(b.key, info, c.id);
  after(dropOldVideos);
  res.json({ done: true });
});

// Runs after each new video, so no timer is needed.
async function dropOldVideos() {
  const old = await db.prepare(
    `SELECT id, video FROM driver_claims WHERE video IS NOT NULL AND created_at < ? AND (paid_on IS NOT NULL OR status = 'rejected') ORDER BY id LIMIT 20`
  ).all(new Date(Date.now() - VIDEO_DAYS * 864e5).toISOString().slice(0, 10));
  for (const c of old) if (await r2Delete(c.video)) await db.prepare("UPDATE driver_claims SET video = NULL WHERE id = ?").run(c.id);
}

// One of his own photos (kind: claim | claim_receipt | claim_qr), for /api/driver/photo.
export async function claimPhoto(user, kind, id) {
  const p = await me(user);
  return db.prepare(`SELECT ${{ claim: "photo", claim_qr: "qr" }[kind] || "receipt"} AS photo FROM driver_claims WHERE id = ? AND payee_id = ?`).get(id, p?.id ?? 0);
}

// ---------- Office ----------

// GET /api/claims → everything still open, plus the last 60 days.
export const openClaims = () =>
  db.prepare(`${CLAIM_SQL} WHERE c.status = 'pending' OR (c.status = 'approved' AND c.paid_on IS NULL) OR c.spent_on >= ? ORDER BY c.id DESC`)
    .all(new Date(Date.now() - 60 * 864e5).toISOString().slice(0, 10));
export const list = route(office, async (_req, res) => res.json(await openClaims()));

export const photos = route(office, async (req, res) => {
  // pay_proof: our own UPI screenshot, kept on the expense the payment made.
  const r = await db.prepare("SELECT c.photo, c.receipt, c.qr, e.payment_photo AS pay_proof FROM driver_claims c LEFT JOIN expenses e ON e.id = c.expense_id WHERE c.id = ?").get(req.params.id);
  if (!r) return res.status(404).json({ error: "Not found" });
  res.json(r);
});

// GET /api/claims/:id/video → { url, at, lat, lng, accuracy, secs }; the link works for an hour.
export const video = route(office, async (req, res) => {
  const c = await db.prepare("SELECT video, video_info FROM driver_claims WHERE id = ?").get(req.params.id);
  if (!c?.video) return res.status(404).json({ error: "No video here" });
  res.json({ ...JSON.parse(c.video_info), url: r2Url("GET", c.video, { seconds: 3600 }) });
});

// PATCH /api/claims/:id { action: "approve", amount, office_note } | { action: "reject", office_note } | { action: "reopen" }
export const decide = route(office, async (req, res) => {
  const { action } = req.body || {};
  const c = await db.prepare("SELECT amount FROM driver_claims WHERE id = ?").get(req.params.id);
  if (!c) return res.status(404).json({ error: "The driver has taken this one back" });
  const note = text(req.body.office_note, 200);
  let r;
  if (action === "reopen") {
    r = await db.prepare("UPDATE driver_claims SET status = 'pending', approved_amount = NULL, office_note = NULL, decided_by = NULL WHERE id = ? AND paid_on IS NULL").run(req.params.id);
  } else if (action === "approve" || action === "reject") {
    const amount = action === "reject" ? null : Math.round(Number(req.body.amount) * 100) / 100;
    if (action === "approve" && !(amount >= 1 && amount <= c.amount)) return res.status(400).json({ error: `Amount must be between ₹1 and ₹${c.amount}` });
    if ((action === "reject" || amount < c.amount) && !note) return res.status(400).json({ error: "Write the reason. The driver will see it" });
    r = await db.prepare("UPDATE driver_claims SET status = ?, approved_amount = ?, office_note = ?, decided_by = ? WHERE id = ? AND status = 'pending'")
      .run(action === "approve" ? "approved" : "rejected", amount, note, req.user.id, req.params.id);
  } else return res.status(400).json({ error: "Unknown action" });
  if (!r.changes) return res.status(409).json({ error: "Someone has already done this one. Open the page again" });
  res.json(await db.prepare(`${CLAIM_SQL} WHERE c.id = ?`).get(req.params.id));
});

// POST /api/claims/pay { ids, paid_on, paid_by, mode, early } → pays one driver and writes each spend into the
// expense book. Trips still running are refused unless early. { undo: id } takes one payment back.
export const pay = route(office, async (req, res) => {
  const b = req.body || {};
  if (b.undo) {
    await withTransaction(async () => {
      const c = await db.prepare("SELECT expense_id FROM driver_claims WHERE id = ? FOR UPDATE").get(b.undo);
      if (!c) return;
      await db.prepare("UPDATE driver_claims SET paid_on = NULL, paid_by = NULL, mode = NULL, expense_id = NULL WHERE id = ?").run(b.undo);
      if (c.expense_id) await db.prepare("DELETE FROM expenses WHERE id = ?").run(c.expense_id);
    });
    return res.json({ ok: true });
  }
  const ids = [...new Set((Array.isArray(b.ids) ? b.ids : []).map(Number).filter(Number.isInteger))];
  if (!ids.length) return res.status(400).json({ error: "Nothing to pay" });
  if (!isDate(b.paid_on)) return res.status(400).json({ error: "Paid date is required" });
  if (!text(b.paid_by, 80)) return res.status(400).json({ error: "Paid by is required" });
  // proof: our own payment screenshot (UPI / bank), optional; kept on the expense entry.
  const [proof, proofError] = cleanPhoto(b.proof);
  if (proofError) return res.status(400).json({ error: `Payment screenshot: ${proofError}` });
  // From a shared GPay / PhonePe screenshot: its transaction id, time and app go on the expense, and one
  // payment can't be saved twice (same check as Add Expense).
  const txn = text(b.txn_id, 60);
  if (txn) {
    const dup = await db.prepare("SELECT exp_date, paid_to, amount FROM expenses WHERE txn_id = ? LIMIT 1").get(txn);
    if (dup) return res.status(409).json({ error: `This payment is already saved: ₹${dup.amount} to ${dup.paid_to} on ${dup.exp_date}` });
  }
  const error = await withTransaction(async () => {
    const marks = ids.map(() => "?").join(",");
    // Locked first, so two people pressing Pay together can't pay twice.
    const locked = await db.prepare(`SELECT id, status, paid_on FROM driver_claims WHERE id IN (${marks}) ORDER BY id FOR UPDATE`).all(...ids);
    if (locked.length !== ids.length || locked.some((c) => c.status !== "approved" || c.paid_on)) return "Some of these are already paid or changed. Open the page again";
    const rows = await db.prepare(`${CLAIM_SQL} WHERE c.id IN (${marks})`).all(...ids);
    if (new Set(rows.map((c) => c.payee_id)).size > 1) return "Pay one driver at a time";
    if (!b.early && rows.some((c) => c.lr_id && !tripDone(c.trip_status))) return "The trip is not finished yet";
    for (const c of rows) {
      const e = await db.prepare(
        `INSERT INTO expenses (exp_date, paid_by, paid_to, reason, amount, category, vehicle_id, photo, payment_photo, txn_id, txn_time, pay_app, created_by)
         SELECT ?, ?, ?, ?, approved_amount, 'Maintenance & Repairs', vehicle_id, COALESCE(receipt, photo), ?, ?, ?, ?, ? FROM driver_claims WHERE id = ?`
      ).run(b.paid_on, text(b.paid_by, 80), c.driver,
        [`${claimLabel(c.kind)} paid by driver`, c.lr_no && `LR ${c.lr_no}`, c.note].filter(Boolean).join(", "), proof ?? null, txn, text(b.txn_time, 10), text(b.pay_app, 30), req.user.id, c.id);
      await db.prepare("UPDATE driver_claims SET paid_on = ?, paid_by = ?, mode = ?, expense_id = ? WHERE id = ?")
        .run(b.paid_on, text(b.paid_by, 80), text(b.mode, 30), e.lastInsertRowid, c.id);
    }
    return null;
  });
  if (error) return res.status(409).json({ error });
  res.json({ ok: true });
});
