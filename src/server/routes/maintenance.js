import { db, withTransaction } from "../db.js";
import { requireRole, route } from "../auth.js";
import { isDate, todayIST } from "../../lib/papers.js";
import { isMonth } from "../../lib/payroll.js";
import { claimPhoto } from "./claims.js";
import { loadMonth } from "./payroll.js";
import { linkTrip } from "./diesel.js";
import { cleanPhoto } from "../photo.js";
import { FUELS, MAX_LITRES, isCng } from "../../lib/diesel.js";

const office = requireRole(["owner", "dispatcher"]);

// A driver's truck = the one set for them in Employees / Salaries & Trips. Read each time, so a change
// by the office works at once.
const truckOf = async (user) =>
  (await db.prepare("SELECT vehicle_id FROM payees WHERE user_id = ? AND active AND kind <> 'staff'").get(user.id))?.vehicle_id ?? null;
// Drivers can only save for their own truck, whatever the request says; Office picks one.
const truckFor = (req) => (req.user.role === "driver" ? truckOf(req.user) : req.body?.vehicle_id);

// Photos are big (~300 KB each): lists leave them out (Vercel refuses answers over 4.5 MB) and load one when tapped.
const KM_COLS = "id, vehicle_id, km_reading, reading_date, submitted_at, photo IS NOT NULL AS has_photo";
const lastKm = (vid) =>
  db.prepare(`SELECT ${KM_COLS} FROM driver_vehicle_km WHERE vehicle_id=? ORDER BY reading_date DESC, id DESC LIMIT 1`).get(vid);

// Parts list (shared — drivers also read these)
export const listParts = route(requireRole(["owner", "dispatcher", "driver"]), async (_req, res) => {
  res.json(await db.prepare("SELECT * FROM maintenance_parts ORDER BY sort_order").all());
});

export const upsertPart = route(office, async (req, res) => {
  const { id, name, change_km, requires_tyre_no, requires_photo } = req.body || {};
  if (!name || !change_km || !Number(change_km) > 0) return res.status(400).json({ error: "Name and valid change_km required" });
  if (id) {
    await db.prepare("UPDATE maintenance_parts SET name=?, change_km=?, requires_tyre_no=?, requires_photo=? WHERE id=?")
      .run(name.trim(), Number(change_km), !!requires_tyre_no, !!requires_photo, id);
    res.json(await db.prepare("SELECT * FROM maintenance_parts WHERE id=?").get(id));
  } else {
    const r = await db.prepare("INSERT INTO maintenance_parts (name, change_km, sort_order) VALUES (?, ?, COALESCE((SELECT MAX(sort_order)+1 FROM maintenance_parts), 0))")
      .run(name.trim(), Number(change_km));
    res.status(201).json(await db.prepare("SELECT * FROM maintenance_parts WHERE id=?").get(r.lastInsertRowid));
  }
});

export const removePart = route(office, async (req, res) => {
  await db.prepare("DELETE FROM maintenance_parts WHERE id=?").run(req.params.id);
  res.status(204).end();
});

// Overview: every vehicle with latest km + parts due.
export const overview = route(office, async (_req, res) => {
  const vehicles = await db.prepare("SELECT * FROM vehicles WHERE status <> 'Sold' ORDER BY vehicle_no").all();
  const parts = await db.prepare("SELECT * FROM maintenance_parts ORDER BY sort_order").all();
  // Latest km per vehicle.
  const kmRows = await db.prepare(`
    SELECT DISTINCT ON (vehicle_id) vehicle_id, km_reading, reading_date
    FROM driver_vehicle_km ORDER BY vehicle_id, reading_date DESC, id DESC
  `).all();
  const latestKm = Object.fromEntries(kmRows.map((r) => [r.vehicle_id, r]));
  // Latest change per part per vehicle.
  const changeRows = await db.prepare(`
    SELECT DISTINCT ON (vehicle_id, part_id) vehicle_id, part_id, km_at_change, changed_date, tyre_no
    FROM driver_maintenance_log ORDER BY vehicle_id, part_id, changed_date DESC, id DESC
  `).all();
  const latestChange = {};
  for (const r of changeRows) {
    const key = `${r.vehicle_id}_${r.part_id}`;
    if (!latestChange[key]) latestChange[key] = r;
  }
  const out = vehicles.map((v) => {
    const km = latestKm[v.id]?.km_reading || 0;
    const partsStatus = parts.map((p) => {
      const last = latestChange[`${v.id}_${p.id}`];
      const sinceLast = last ? Math.max(0, km - last.km_at_change) : null;
      const dueAt = last ? last.km_at_change + p.change_km : null;
      const remaining = dueAt != null ? dueAt - km : null;
      const status = remaining == null ? "unknown" : remaining <= 0 ? "due" : remaining <= p.change_km * 0.2 ? "soon" : "ok";
      return { ...p, km, sinceLast, dueAt, remaining, status, lastChange: last || null };
    });
    const worst = partsStatus.filter((p) => p.status === "due").sort((a, b) => a.remaining - b.remaining);
    const soon = partsStatus.filter((p) => p.status === "soon");
    return { id: v.id, vehicle_no: v.vehicle_no, category: v.category, driver_name: v.driver_name, km, parts: partsStatus, worst, soon, unknown: partsStatus.filter((p) => p.status === "unknown").length };
  });
  res.json(out);
});

// Vehicle detail: km history + maintenance change history.
export const vehicleDetail = route(office, async (req, res) => {
  const vid = Number(req.params.id);
  const vehicle = await db.prepare("SELECT * FROM vehicles WHERE id=?").get(vid);
  if (!vehicle) return res.status(404).json({ error: "Vehicle not found" });
  const kmHistory = await db.prepare(`SELECT ${KM_COLS} FROM driver_vehicle_km WHERE vehicle_id=? ORDER BY reading_date DESC, id DESC LIMIT 50`).all(vid);
  const maintHistory = await db.prepare(`
    SELECT m.*, p.name AS part_name FROM driver_maintenance_log m
    JOIN maintenance_parts p ON p.id = m.part_id
    WHERE m.vehicle_id=? ORDER BY m.changed_date DESC, m.id DESC LIMIT 10
  `).all(vid);
  const parts = await db.prepare("SELECT * FROM maintenance_parts ORDER BY sort_order").all();
  res.json({ vehicle, kmHistory, maintHistory, parts });
});

// Office deletes a wrong reading (a too-high one would block every later reading).
export const removeKm = route(office, async (req, res) => {
  await db.prepare("DELETE FROM driver_vehicle_km WHERE id=?").run(req.params.id);
  res.status(204).end();
});

// Driver km submission: always more than the truck's last reading.
export const submitKm = route(requireRole(["driver"]), async (req, res) => {
  const { km_reading, reading_date, photo } = req.body || {};
  const vehicle_id = await truckFor(req);
  if (!vehicle_id) return res.status(400).json({ error: "No truck assigned. Please call the office." });
  const km = Number(km_reading);
  if (!Number.isFinite(km) || km <= 0) return res.status(400).json({ error: "Enter the KM reading" });
  if (!isDate(reading_date) || reading_date > todayIST()) return res.status(400).json({ error: "Date must be today or earlier" });
  const { error, id } = await withTransaction(async () => {
    // Two readings sent at the same moment wait in turn, so both get checked.
    await db.prepare("SELECT id FROM vehicles WHERE id=? FOR UPDATE").get(vehicle_id);
    const last = await lastKm(vehicle_id);
    if (last && km <= last.km_reading) return { error: `KM must be more than the last reading (${last.km_reading.toLocaleString("en-IN")} km)` };
    if (last && reading_date < last.reading_date) return { error: `Date can't be before the last reading (${last.reading_date})` };
    const r = await db.prepare("INSERT INTO driver_vehicle_km (vehicle_id, km_reading, reading_date, photo, submitted_by) VALUES (?, ?, ?, ?, ?)")
      .run(vehicle_id, km, reading_date, photo || null, req.user.id);
    return { id: r.lastInsertRowid };
  });
  if (error) return res.status(400).json({ error });
  res.status(201).json(await db.prepare(`SELECT ${KM_COLS} FROM driver_vehicle_km WHERE id=?`).get(id));
});

// Driver maintenance change submission.
export const submitMaintenance = route(requireRole(["driver", "owner", "dispatcher"]), async (req, res) => {
  const { part_id, tyre_no, photo, km_at_change, changed_date, driver_note } = req.body || {};
  const vehicle_id = await truckFor(req);
  if (!vehicle_id) return res.status(400).json({ error: "No truck assigned. Please call the office." });
  if (!part_id || !photo || !km_at_change || !changed_date) return res.status(400).json({ error: "All fields except tyre_no and note are required" });
  const part = await db.prepare("SELECT * FROM maintenance_parts WHERE id=?").get(part_id);
  if (!part) return res.status(404).json({ error: "Part not found" });
  if (part.requires_tyre_no && !tyre_no?.trim()) return res.status(400).json({ error: "Tyre number is required for this part" });
  const r = await db.prepare("INSERT INTO driver_maintenance_log (vehicle_id, part_id, tyre_no, photo, km_at_change, changed_date, driver_note, submitted_by) VALUES (?, ?, ?, ?, ?, ?, ?, ?)")
    .run(vehicle_id, part_id, tyre_no?.trim() || null, photo, Number(km_at_change), changed_date, driver_note?.trim() || null, req.user.id);
  res.status(201).json(await db.prepare(`
    SELECT m.*, p.name AS part_name FROM driver_maintenance_log m
    JOIN maintenance_parts p ON p.id = m.part_id WHERE m.id=?
  `).get(r.lastInsertRowid));
});

// Driver fuel log submission. Diesel is taken off the truck's running round trip (src/lib/diesel.js).
export const submitFuel = route(requireRole(["driver", "owner", "dispatcher"]), async (req, res) => {
  const { receipt_photo, litres, amount, station_name, fuel_type, km_reading, logged_date, scanned_data, client_id } = req.body || {};
  const vehicle_id = await truckFor(req);
  if (!vehicle_id) return res.status(400).json({ error: "No truck assigned. Please call the office." });
  const [photo, photoError] = cleanPhoto(receipt_photo);
  if (photoError || !photo) return res.status(400).json({ error: photoError || "Receipt photo is required" });
  if (!isDate(logged_date) || logged_date > todayIST()) return res.status(400).json({ error: "Date must be today or earlier" });
  const truck = await db.prepare("SELECT fuel_type FROM vehicles WHERE id = ?").get(vehicle_id);
  const fuel = fuel_type || (isCng(truck) ? "CNG" : "Diesel");
  if (!FUELS.includes(fuel)) return res.status(400).json({ error: "Choose the fuel" });
  const diesel = fuel === "Diesel";
  if (diesel && isCng(truck)) return res.status(400).json({ error: "This is a CNG truck. Choose CNG" });
  if (fuel !== "Petrol" && !(Number(litres) > 0 && Number(litres) <= MAX_LITRES)) return res.status(400).json({ error: diesel ? "Enter the litres" : "Enter the kg" });
  const clientId = /^[\w-]{8,64}$/.test(client_id || "") ? client_id : null;
  const COLS = "id, vehicle_id, lr_id, litres, amount, logged_date, fuel_type";
  const sent = clientId && (await db.prepare(`SELECT ${COLS} FROM driver_fuel_log WHERE client_id = ? AND vehicle_id = ?`).get(clientId, vehicle_id));
  if (sent) return res.status(201).json(sent); // a retry: already saved
  const lrId = diesel ? await linkTrip(vehicle_id, logged_date) : null;
  const r = await db.prepare("INSERT INTO driver_fuel_log (vehicle_id, receipt_photo, litres, amount, station_name, fuel_type, scanned_data, km_reading, logged_date, submitted_by, lr_id, client_id) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)")
    .run(vehicle_id, photo, litres ? Number(litres) : null, amount ? Number(amount) : null, station_name?.trim() || null, fuel, scanned_data || null, km_reading ? Number(km_reading) : null, logged_date, req.user.id, lrId, clientId);
  res.status(201).json(await db.prepare(`SELECT ${COLS} FROM driver_fuel_log WHERE id=?`).get(r.lastInsertRowid));
});

// Driver's own logs.
export const myLogs = route(requireRole(["driver"]), async (req, res) => {
  const vid = await truckOf(req.user);
  if (!vid) return res.json({ fuel: [], maintenance: [], km: [] });
  const [fuel, maintenance, km] = await Promise.all([
    db.prepare("SELECT id, litres, amount, fuel_type, logged_date, receipt_photo IS NOT NULL AS has_photo FROM driver_fuel_log WHERE vehicle_id=? ORDER BY logged_date DESC, id DESC LIMIT 30").all(vid),
    db.prepare(`
      SELECT m.id, m.tyre_no, m.km_at_change, m.changed_date, m.driver_note, true AS has_photo, p.name AS part_name
      FROM driver_maintenance_log m
      JOIN maintenance_parts p ON p.id = m.part_id WHERE m.vehicle_id=? ORDER BY m.changed_date DESC, m.id DESC LIMIT 30
    `).all(vid),
    db.prepare(`SELECT ${KM_COLS} FROM driver_vehicle_km WHERE vehicle_id=? ORDER BY reading_date DESC, id DESC LIMIT 30`).all(vid),
  ]);
  res.json({ fuel, maintenance, km });
});

// All KM readings of the driver's truck, newest first; added = km since the reading before.
export const myKmHistory = route(requireRole(["driver"]), async (req, res) => {
  const vid = await truckOf(req.user);
  if (!vid) return res.json([]);
  res.json(await db.prepare(`
    SELECT ${KM_COLS}, km_reading - LAG(km_reading) OVER (ORDER BY reading_date, id) AS added
    FROM driver_vehicle_km WHERE vehicle_id=? ORDER BY reading_date DESC, id DESC LIMIT 200
  `).all(vid));
});

// One photo of the driver's truck: ?kind=km|fuel|maintenance&id= (or of his own spend: claim|claim_receipt)
const PHOTO_OF = { km: ["driver_vehicle_km", "photo"], fuel: ["driver_fuel_log", "receipt_photo"], maintenance: ["driver_maintenance_log", "photo"] };
export const myPhoto = route(requireRole(["driver"]), async (req, res) => {
  if (["claim", "claim_receipt", "claim_qr"].includes(req.query.kind)) {
    const c = await claimPhoto(req.user, req.query.kind, Number(req.query.id) || 0);
    return c?.photo ? res.json({ photo: c.photo }) : res.status(404).json({ error: "Photo not found" });
  }
  const [table, col] = Object.hasOwn(PHOTO_OF, req.query.kind) ? PHOTO_OF[req.query.kind] : [];
  const row = table && (await db.prepare(`SELECT ${col} AS photo FROM ${table} WHERE id=? AND vehicle_id=?`).get(Number(req.query.id) || 0, await truckOf(req.user)));
  if (!row?.photo) return res.status(404).json({ error: "Photo not found" });
  res.json({ photo: row.photo });
});

// Driver's own truck info + parts due.
export const myTruck = route(requireRole(["driver"]), async (req, res) => {
  const vid = await truckOf(req.user);
  if (!vid) return res.json({ vehicle: null, km: null, parts: [] });
  const vehicle = await db.prepare("SELECT * FROM vehicles WHERE id=?").get(vid);
  const kmRow = await lastKm(vid);
  const parts = await db.prepare("SELECT * FROM maintenance_parts ORDER BY sort_order").all();
  // Latest change per part for this vehicle.
  const changeRows = await db.prepare(`
    SELECT DISTINCT ON (part_id) part_id, km_at_change, changed_date, tyre_no FROM driver_maintenance_log WHERE vehicle_id=? ORDER BY part_id, changed_date DESC, id DESC
  `).all(vid);
  const lastChange = Object.fromEntries(changeRows.map((r) => [r.part_id, r]));
  const partsOut = parts.map((p) => {
    const last = lastChange[p.id];
    const km = kmRow?.km_reading || 0;
    const dueAt = last ? last.km_at_change + p.change_km : null;
    const remaining = dueAt != null ? dueAt - km : null;
    const status = remaining == null ? "unknown" : remaining <= 0 ? "due" : remaining <= p.change_km * 0.2 ? "soon" : "ok";
    return { ...p, km, dueAt, remaining, status, lastChange: last || null };
  });
  res.json({ vehicle, km: kmRow || null, parts: partsOut });
});

// Driver's trips this month (from lrs where vehicle_id = their truck), with their own money on each:
// pay = per-trip pay that comes with the salary (local drivers), given = trip money already handed over (line).
export const myTrips = route(requireRole(["driver"]), async (req, res) => {
  const vid = await truckOf(req.user);
  if (!vid) return res.json([]);
  const month = isMonth(req.query.month) ? req.query.month : todayIST().slice(0, 7);
  const [y, m] = month.split("-").map(Number);
  const from = `${month}-01`;
  const to = `${y}-${String(m).padStart(2, "0")}-${new Date(y, m, 0).getDate()}`;
  const [trips, { rows }] = await Promise.all([
    db.prepare(`
      SELECT l.id, l.lr_no, l.lr_date, l.from_location, l.to_location, l.status,
             (SELECT s.advance + s.maintenance FROM trip_sheets s JOIN payees p ON p.id = s.payee_id
               WHERE s.lr_id = l.id AND s.given_on IS NOT NULL AND p.user_id = ?) AS given
      FROM lrs l WHERE l.vehicle_id = ? AND l.lr_date BETWEEN ? AND ?
      ORDER BY l.lr_date DESC, l.id DESC
    `).all(req.user.id, vid, from, to),
    loadMonth(month, "p.user_id = ? AND p.active AND p.kind <> 'staff'", req.user.id),
  ]);
  const pay = new Map((rows[0]?.trips || []).map((t) => [t.id, t.pay?.rate || 0]));
  res.json(trips.map((t) => ({ ...t, given: t.given || 0, pay: pay.get(t.id) || 0 })));
});
