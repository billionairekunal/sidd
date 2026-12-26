import { db, withTransaction } from "../db.js";
import { route } from "../auth.js";
import { cleanPhoto } from "../photo.js";
import { isDate, todayIST } from "../../lib/papers.js";
import { DIESEL_START, MAX_LITRES, dieselTrips, savingAmount, tripForReceipt, withReceipts } from "../../lib/diesel.js";
import { isMonth } from "../../lib/payroll.js";
import { LR_SQL } from "./payroll.js";

const office = { roles: ["owner", "dispatcher"] };
const text = (v, max = 80) => String(v ?? "").trim().slice(0, max) || null;
const daysAgo = (n) => new Date(Date.now() - n * 864e5).toISOString().slice(0, 10);
// No photos in lists (big): they load when tapped.
const FUEL_COLS = "f.id, f.vehicle_id, f.lr_id, f.litres, f.amount, f.station_name, f.fuel_type, f.logged_date, f.receipt_photo IS NOT NULL AS has_photo";

// Every round trip with its diesel, oldest first. driverId narrows it to one driver.
// ponytail: reads 180 days of line LRs each time; store the trips if that gets slow.
export async function load(driverId) {
  const from = daysAgo(180) > DIESEL_START ? daysAgo(180) : DIESEL_START;
  const [lrs, norms, rows, sheets, receipts, people] = await Promise.all([
    db.prepare(`${LR_SQL} AND l.vehicle_id IS NOT NULL AND (l.category = 'line' OR EXISTS (SELECT 1 FROM diesel_trips d WHERE d.lr_id = l.id)) ORDER BY l.lr_date, l.id`).all(from, "2999-12-31"),
    db.prepare("SELECT * FROM trip_norms ORDER BY sort, id").all(),
    db.prepare("SELECT * FROM diesel_trips").all(),
    db.prepare("SELECT lr_id, diesel_litres FROM trip_sheets").all(),
    db.prepare(`SELECT ${FUEL_COLS} FROM driver_fuel_log f WHERE f.lr_id IS NOT NULL ORDER BY f.logged_date, f.id`).all(),
    db.prepare("SELECT id, name FROM payees").all(),
  ]);
  const trips = dieselTrips(lrs, norms, rows, sheets)
    .map((t) => ({ ...withReceipts(t, receipts), driver_id: t.row?.payee_id ?? t.driver_id }))
    .filter((t) => !driverId || t.driver_id === driverId)
    .map((t) => ({ ...t, driver: people.find((p) => p.id === t.driver_id)?.name || null }));
  return { lrs, trips };
}

// ---------- Driver ----------

// GET /api/driver/diesel → his trips still running, and finished ones of the last 60 days (unpaid always).
export const myDiesel = route({ roles: ["driver"] }, async (req, res) => {
  const p = await db.prepare("SELECT id FROM payees WHERE user_id = ? AND active AND kind <> 'staff'").get(req.user.id);
  if (!p) return res.json([]);
  const { trips } = await load(p.id);
  res.json(
    trips
      .filter((t) => !t.closed || t.row.closed_on >= daysAgo(60) || (t.row.amount > 0 && !t.row.paid_on))
      .map(({ id, lr_no, lr_date, to_location, litres, used, left, closed, receipts, row }) => ({
        id, lr_no, lr_date, to_location, litres, used, left, closed, receipts,
        rate: row?.rate ?? null, amount: row?.amount ?? null, paid_on: row?.paid_on ?? null,
      }))
  );
});

// Puts a new receipt on the truck's running trip and fixes that trip's litres, so a later change of the
// trip list doesn't move a trip already running. Returns the trip's lr id or null.
export async function linkTrip(vehicleId, date) {
  const { trips } = await load();
  const t = tripForReceipt(trips.filter((x) => x.vehicle_id === vehicleId), date);
  if (!t) return null;
  await fixLitres(t);
  return t.id;
}
const fixLitres = (t) =>
  db.prepare(
    `INSERT INTO diesel_trips (lr_id, payee_id, litres) VALUES (?, ?, ?)
     ON CONFLICT (lr_id) DO UPDATE SET litres = COALESCE(diesel_trips.litres, EXCLUDED.litres), payee_id = COALESCE(diesel_trips.payee_id, EXCLUDED.payee_id)`
  ).run(t.id, t.driver_id ?? null, t.litres);

// ---------- Office ----------

// GET /api/diesel → { trips, loose: receipts on no trip, lrs: LRs without diesel, rate: last rate used }
export const list = route(office, async (_req, res) => {
  const [{ lrs, trips }, recent, last] = await Promise.all([
    load(),
    db.prepare(
      `SELECT ${FUEL_COLS}, v.vehicle_no FROM driver_fuel_log f JOIN vehicles v ON v.id = f.vehicle_id
        WHERE f.fuel_type = 'Diesel' AND f.logged_date >= ? ORDER BY f.logged_date DESC, f.id DESC`
    ).all(daysAgo(30)),
    db.prepare("SELECT rate FROM diesel_trips WHERE rate IS NOT NULL ORDER BY closed_on DESC, lr_id DESC LIMIT 1").get(),
  ]);
  const on = new Set(trips.flatMap((t) => t.lr_ids));
  res.json({
    trips: trips.filter((t) => !t.closed || t.row.closed_on >= daysAgo(60) || (t.row.amount > 0 && !t.row.paid_on)),
    loose: recent.filter((f) => !on.has(f.lr_id)),
    lrs: lrs.filter((l) => !on.has(l.id) && l.lr_date >= daysAgo(45)).reverse(),
    rate: last?.rate ?? null,
  });
});

// GET /api/diesel/cng?month=2026-12 → the month's CNG receipts, newest first (litres = kg).
export const cng = route(office, async (req, res) => {
  if (!isMonth(req.query.month)) return res.status(400).json({ error: "month (YYYY-MM) is required" });
  res.json(await db.prepare(
    `SELECT ${FUEL_COLS}, f.km_reading, v.vehicle_no, (SELECT p.name FROM payees p WHERE p.user_id = f.submitted_by ORDER BY p.id LIMIT 1) AS driver
       FROM driver_fuel_log f JOIN vehicles v ON v.id = f.vehicle_id
      WHERE f.fuel_type = 'CNG' AND f.logged_date LIKE ? ORDER BY f.logged_date DESC, f.id DESC`
  ).all(`${req.query.month}-%`));
});

// POST /api/diesel { lr_id, action, … }
//   set { litres }        litres for this trip (0 = not a diesel trip)
//   finish { rate, used } round trip is over; used = what the office saw, so a receipt added meanwhile isn't missed
//   reopen                undo finish (not once paid)
//   pay { paid_on, paid_by, mode } → one entry in the expense book;  undo removes it
export const act = route(office, async (req, res) => {
  const b = req.body || {};
  const lr = await db.prepare(`${LR_SQL} AND l.id = ?`).get("1900-01-01", "2999-12-31", Number(b.lr_id) || 0);
  if (!lr) return res.status(404).json({ error: "Trip not found" });
  const error = await withTransaction(async () => {
    await db.prepare("INSERT INTO diesel_trips (lr_id, payee_id) VALUES (?, ?) ON CONFLICT (lr_id) DO NOTHING").run(lr.id, lr.driver_id ?? null);
    // Locked, so two people pressing the same button can't pay twice.
    const d = await db.prepare("SELECT * FROM diesel_trips WHERE lr_id = ? FOR UPDATE").get(lr.id);
    if (b.action === "set") {
      if (d.closed_on) return "This trip is finished. Open it again to change it";
      const litres = Number(b.litres);
      if (b.litres === "" || b.litres == null || !(litres >= 0 && litres <= MAX_LITRES)) return "Enter the litres";
      await db.prepare("UPDATE diesel_trips SET litres = ? WHERE lr_id = ?").run(litres, lr.id);
      return null;
    }
    if (b.action === "finish") {
      if (d.closed_on) return "This trip is already finished";
      const t = (await load()).trips.find((x) => x.id === lr.id);
      if (!t) return "This trip has no diesel set";
      if (Number(b.used) !== t.used || Number(b.litres) !== t.litres) return "The diesel of this trip has changed. Open the page again";
      if (!(t.used > 0)) return "Add the diesel receipts first";
      const rate = Number(b.rate) || 0;
      if (t.left > 0 && !(rate > 0 && rate <= 200)) return "Enter the rate per litre";
      const amount = savingAmount(t.left, rate);
      if (amount > 0 && !t.driver_id) return "This trip has no driver. Set the truck's driver first";
      await db.prepare("UPDATE diesel_trips SET litres = ?, payee_id = ?, used = ?, rate = ?, amount = ?, closed_on = ? WHERE lr_id = ?")
        .run(t.litres, t.driver_id ?? null, t.used, t.left > 0 ? rate : null, amount, todayIST(), lr.id);
      return null;
    }
    if (b.action === "reopen") {
      if (d.paid_on) return "Already paid. Undo the payment first";
      await db.prepare("UPDATE diesel_trips SET used = NULL, rate = NULL, amount = NULL, closed_on = NULL WHERE lr_id = ?").run(lr.id);
      return null;
    }
    if (b.action === "pay") {
      if (d.paid_on || !d.closed_on || !(d.amount > 0)) return "Already paid or changed. Open the page again";
      if (!isDate(b.paid_on)) return "Paid date is required";
      if (!text(b.paid_by)) return "Paid by is required";
      const who = await db.prepare("SELECT name FROM payees WHERE id = ?").get(d.payee_id);
      const e = await db.prepare(
        "INSERT INTO expenses (exp_date, paid_by, paid_to, reason, amount, category, vehicle_id, created_by) VALUES (?, ?, ?, ?, ?, 'Driver Payment', ?, ?)"
      ).run(b.paid_on, text(b.paid_by), who?.name || lr.vehicle_no, `Diesel saved ${Math.round((d.litres - d.used) * 100) / 100} L x ${d.rate}, LR ${lr.lr_no} to ${lr.to_location}`, d.amount, lr.vehicle_id, req.user.id);
      await db.prepare("UPDATE diesel_trips SET paid_on = ?, paid_by = ?, mode = ?, expense_id = ? WHERE lr_id = ?").run(b.paid_on, text(b.paid_by), text(b.mode, 30), e.lastInsertRowid, lr.id);
      return null;
    }
    if (b.action === "undo") {
      await db.prepare("UPDATE diesel_trips SET paid_on = NULL, paid_by = NULL, mode = NULL, expense_id = NULL WHERE lr_id = ?").run(lr.id);
      if (d.expense_id) await db.prepare("DELETE FROM expenses WHERE id = ?").run(d.expense_id);
      return null;
    }
    return "Unknown action";
  });
  if (error) return res.status(409).json({ error });
  res.json({ ok: true });
});

// POST /api/diesel/receipt
//   { lr_id, litres, amount, logged_date, station_name, photo, client_id } → office adds diesel (pump bill on credit, …)
//   { id, litres, amount? } → correct them;  { id, lr_id } → move to a trip (null = take off the trip)
export const receipt = route(office, async (req, res) => {
  const b = req.body || {};
  const bad = (error) => res.status(400).json({ error });
  const { trips } = await load();
  const open = (lrId) => trips.find((t) => t.lr_ids.includes(Number(lrId)) && !t.closed);
  const litres = Number(b.litres);
  if (b.litres !== undefined && !(litres > 0 && litres <= MAX_LITRES)) return bad("Enter the litres");
  if (b.lr_id && !open(b.lr_id)) return bad("That trip is finished. Open it again to change it");

  if (b.id) {
    const f = await db.prepare("SELECT id, lr_id, vehicle_id FROM driver_fuel_log WHERE id = ?").get(b.id);
    if (!f) return bad("Receipt not found");
    if (trips.some((t) => t.lr_ids.includes(f.lr_id) && t.closed)) return bad("That trip is finished. Open it again to change it");
    if (b.lr_id && open(b.lr_id).vehicle_id !== f.vehicle_id) return bad("That trip is of another truck");
    if (b.litres !== undefined) await db.prepare("UPDATE driver_fuel_log SET litres = ? WHERE id = ?").run(litres, f.id);
    if (Number(b.amount) > 0) await db.prepare("UPDATE driver_fuel_log SET amount = ? WHERE id = ?").run(Number(b.amount), f.id);
    if (b.lr_id !== undefined) {
      if (b.lr_id) await fixLitres(open(b.lr_id));
      await db.prepare("UPDATE driver_fuel_log SET lr_id = ? WHERE id = ?").run(b.lr_id ? open(b.lr_id).id : null, f.id);
    }
    return res.json({ ok: true });
  }

  const t = open(b.lr_id);
  if (!t || b.litres === undefined) return bad("Enter the litres");
  if (!isDate(b.logged_date) || b.logged_date > todayIST()) return bad("Date must be today or earlier");
  const [photo, photoError] = cleanPhoto(b.photo);
  if (photoError) return bad(photoError);
  if (!/^[\w-]{8,64}$/.test(b.client_id || "")) return bad("Please open the page again");
  const amount = Number(b.amount) || 0;
  if (amount < 0) return bad("Amount must be 0 or more");
  await fixLitres(t);
  await db.prepare(
    `INSERT INTO driver_fuel_log (client_id, vehicle_id, lr_id, receipt_photo, litres, amount, station_name, logged_date, submitted_by)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?) ON CONFLICT (client_id) DO NOTHING`
  ).run(b.client_id, t.vehicle_id, t.id, photo ?? null, litres, amount || null, text(b.station_name) || "Added by office", b.logged_date, req.user.id);
  res.status(201).json({ ok: true });
});

export const photo = route(office, async (req, res) => {
  const r = await db.prepare("SELECT receipt_photo AS photo FROM driver_fuel_log WHERE id = ?").get(Number(req.query.id) || 0);
  if (!r?.photo) return res.status(404).json({ error: "Photo not found" });
  res.json({ photo: r.photo });
});
