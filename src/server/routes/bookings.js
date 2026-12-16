import { after } from "next/server";
import { db, withTransaction, NOW } from "../db.js";
import { route } from "../auth.js";
import { truckFree } from "../../lib/lrFields.js";

// Truck Booking (see truck_bookings in db.js): the client gets our LR no., truck and driver first, then
// sends the invoice + e-way bill; New LR finds the booking by the truck and uses its number and driver.
// Changes are allowed until "Truck left" (or until the LR stops being In Transit), each emailed as
// BEFORE → AFTER. Emails go after the answer (bookingMail.js, loaded only then).

const mail = (fn, ...a) => after(() => import("./bookingMail.js").then((m) => m[fn](...a)));
const who = { roles: ["owner", "dispatcher", "creator"] };
const SERIES = "booking_series";
const FIRST = 90001; // until the owner sets another start in Settings

const seriesStart = async () => Number((await db.prepare("SELECT value FROM app_meta WHERE key = ?").get(SERIES))?.value) || FIRST;
// Lowest free numbers of the series: never used by an LR or a booking (a cancelled booking's number comes back).
async function freeNumbers(count) {
  const start = await seriesStart();
  return (
    await db
      .prepare(
        `SELECT n::text AS no FROM generate_series(?::bigint, ?::bigint + 5000) n
          WHERE NOT EXISTS (SELECT 1 FROM lrs WHERE lr_no = n::text)
            AND NOT EXISTS (SELECT 1 FROM truck_bookings WHERE lr_no = n::text)
          ORDER BY n LIMIT ?`
      )
      .all(start, start, count)
  ).map((r) => r.no);
}

const phoneOf = (s) => String(s || "").replace(/\D/g, "").replace(/^(91|0)(?=\d{10}$)/, "");

// The truck must be ours, not sold, not on a trip (local trucks may be) and not booked already (except by this booking).
export async function truckProblem(vehicleId, bookingId = null) {
  const v = await db
    .prepare(
      `SELECT v.vehicle_no, v.status, v.category, v.transporter_id,
              (SELECT b.lr_no FROM truck_bookings b WHERE b.vehicle_id = v.id AND b.status = 'booked' AND b.id IS DISTINCT FROM ?::int LIMIT 1) AS booked
         FROM vehicles v WHERE v.id = ?`
    )
    .get(bookingId, Number(vehicleId) || -1);
  if (!v || v.transporter_id) return "Pick one of our trucks.";
  if (!truckFree(v)) return `${v.vehicle_no} is ${String(v.status).toLowerCase()} right now.`;
  if (v.booked) return `${v.vehicle_no} is already booked (LR ${v.booked}).`;
  return null;
}

// Who drives: name + mobile always; driverId = who is paid (picked driver, else the truck's own driver).
export async function driverOf(vehicleId, b) {
  let driverId = Number(b.driverId) || null;
  if (driverId) {
    const p = await db.prepare("SELECT id FROM payees WHERE id = ? AND active AND kind <> 'staff'").get(driverId);
    if (!p) return [null, "That driver is not in the drivers list."];
  } else {
    // Typed by hand: the truck's own driver is paid (he sent a replacement), but not while he drives another truck.
    driverId =
      (
        await db
          .prepare(
            `SELECT q.id FROM (SELECT * FROM payees p WHERE p.vehicle_id = ? AND p.active AND p.kind <> 'staff' ORDER BY p.id LIMIT 1) q
              WHERE COALESCE((${OUT_WITH("q")} ->> 'vehicle_id')::int, ?::int) = ?::int`
          )
          .get(vehicleId, vehicleId, vehicleId)
      )?.id ?? null;
  }
  const name = String(b.driverName || "").trim().slice(0, 60);
  const phone = phoneOf(b.driverPhone);
  if (!name) return [null, "Type the driver's name."];
  if (phone.length !== 10) return [null, `Type ${name}'s 10-digit mobile number.`];
  return [{ driver_id: driverId, driver_name: name, driver_phone: phone }];
}

// Own trucks with their driver, every driver, and names typed before. A driver who is out on ANOTHER truck's running LR is
// "away": his own LINE truck has no driver until that LR is delivered (nothing is stored, so it comes back by itself).
// Local trucks always keep their driver: local drivers make many trips a day.
// Phone = the driver's own, else the last one typed for him on an LR.
const LAST_PHONE = (p) => `COALESCE(NULLIF(${p}.phone, ''), (SELECT l.driver_phone FROM lrs l WHERE l.driver_id = ${p}.id AND l.driver_phone IS NOT NULL
  AND lower(trim(l.driver_name)) = lower(trim(${p}.name)) ORDER BY l.id DESC LIMIT 1))`;
const OUT_WITH = (p) => `(SELECT json_build_object('vehicle_id', l.vehicle_id, 'vehicle_no', x.vehicle_no, 'lr_no', l.lr_no) FROM lrs l JOIN vehicles x ON x.id = l.vehicle_id
  WHERE l.status = 'In Transit' AND l.driver_id = ${p}.id AND (l.driver_name IS NULL OR lower(trim(l.driver_name)) = lower(trim(${p}.name))) ORDER BY l.id DESC LIMIT 1)`;
export async function crew() {
  const [trucks, drivers, typed] = await Promise.all([
    db
      .prepare(
        `SELECT v.id, v.vehicle_no, v.vehicle_type, v.category, v.status, v.driver_name, v.driver_phone,
                (SELECT b.lr_no FROM truck_bookings b WHERE b.vehicle_id = v.id AND b.status = 'booked' LIMIT 1) AS booked,
                (SELECT json_agg(l.lr_no ORDER BY l.id DESC) FROM lrs l WHERE l.vehicle_id = v.id AND l.status = 'In Transit') AS trips,
                (SELECT p.id FROM payees p WHERE p.vehicle_id = v.id AND p.active AND p.kind <> 'staff' ORDER BY p.id LIMIT 1) AS driver_id
           FROM vehicles v WHERE v.transporter_id IS NULL AND v.status <> 'Sold' ORDER BY v.vehicle_no`
      )
      .all(),
    db.prepare(`SELECT p.id, p.name, ${LAST_PHONE("p")} AS phone, p.vehicle_id, p.kind, ${OUT_WITH("p")} AS out_with FROM payees p WHERE p.active AND p.kind <> 'staff' ORDER BY p.name`).all(),
    // Drivers typed by hand on LRs (not in the drivers list), newest phone first.
    db
      .prepare(
        `SELECT DISTINCT ON (lower(trim(l.driver_name))) trim(l.driver_name) AS name, l.driver_phone AS phone FROM lrs l
          WHERE l.driver_name IS NOT NULL AND l.driver_phone IS NOT NULL
            AND NOT EXISTS (SELECT 1 FROM payees p WHERE lower(trim(p.name)) = lower(trim(l.driver_name)))
          ORDER BY lower(trim(l.driver_name)), l.id DESC LIMIT 200`
      )
      .all(),
  ]);
  for (const t of trucks) {
    const out = drivers.find((d) => d.id === t.driver_id)?.out_with;
    if (t.category !== "local" && out && out.vehicle_id !== t.id) t.away = out;
  }
  return { trucks, drivers, typed };
}

const LIST_SQL = `
  SELECT b.*, v.vehicle_no, v.category, l.status AS lr_status,
         COALESCE((SELECT json_agg(c ORDER BY c.id DESC) FROM truck_booking_changes c WHERE c.booking_id = b.id), '[]') AS changes
    FROM truck_bookings b JOIN vehicles v ON v.id = b.vehicle_id LEFT JOIN lrs l ON l.id = b.lr_id`;
const canChange = (b) => b.status === "booked" || (b.status === "lr" && b.lr_status === "In Transit");

// Screen data: open bookings (and those that left in the last 3 days), trucks, drivers, next numbers.
export const list = route(who, async (req, res) => {
  const [bookings, { trucks, drivers, typed }, next, start, cfg] = await Promise.all([
    db
      .prepare(
        `${LIST_SQL} WHERE b.status <> 'left' OR b.left_at >= to_char(now() at time zone 'utc' - interval '3 days', 'YYYY-MM-DD HH24:MI:SS')
          ORDER BY b.id DESC LIMIT 200`
      )
      .all(),
    crew(),
    freeNumbers(30),
    seriesStart(),
    db.prepare("SELECT value FROM app_meta WHERE key = 'lr_mail'").get(),
  ]);
  let mailOn = false;
  try {
    mailOn = !!JSON.parse(cfg?.value || "{}").on;
  } catch {}
  res.json({ bookings: bookings.map((b) => ({ ...b, canChange: canChange(b) })), trucks, drivers, typed, next, start, mailOn });
});

// Only open bookings (for New LR: the scanned truck finds its booking).
export const open = route(who, async (req, res) => {
  res.json(await db.prepare(`${LIST_SQL} WHERE b.status = 'booked' ORDER BY b.lr_no`).all());
});

// POST { items: [{ vehicleId, driverId, driverName, driverPhone }] } → numbers given, one email.
export const create = route(who, async (req, res) => {
  const items = Array.isArray(req.body?.items) ? req.body.items : [];
  if (!items.length || items.length > 30) return res.status(400).json({ error: "Book 1 to 30 trucks." });
  const ids = items.map((i) => Number(i.vehicleId));
  if (new Set(ids).size !== ids.length) return res.status(400).json({ error: "The same truck is picked twice." });
  const rows = [];
  for (const [n, it] of items.entries()) {
    if (!it.vehicleId) return res.status(400).json({ error: `Truck ${n + 1}: pick the truck.` });
    const [d, err] = await driverOf(it.vehicleId, it);
    if (err) return res.status(400).json({ error: `Truck ${n + 1}: ${err}` });
    rows.push({ vehicle_id: Number(it.vehicleId), ...d });
  }
  let out;
  try {
    out = await withTransaction(async () => {
      await db.prepare("SELECT pg_advisory_xact_lock(34441)").get(); // same lock as LR numbers
      for (const [n, r] of rows.entries()) {
        const bad = await truckProblem(r.vehicle_id);
        if (bad) throw Object.assign(new Error(`Truck ${n + 1}: ${bad}`), { status: 409 });
      }
      const nos = await freeNumbers(rows.length);
      const made = [];
      for (const [n, r] of rows.entries()) {
        const { lastInsertRowid } = await db
          .prepare("INSERT INTO truck_bookings (lr_no, vehicle_id, driver_id, driver_name, driver_phone, created_by) VALUES (?, ?, ?, ?, ?, ?)")
          .run(nos[n], r.vehicle_id, r.driver_id, r.driver_name, r.driver_phone, req.user?.id || null);
        made.push(lastInsertRowid);
      }
      return made;
    });
  } catch (e) {
    if (e.status) return res.status(e.status).json({ error: e.message });
    throw e;
  }
  mail("mailBooked", out);
  res.status(201).json(await db.prepare(`${LIST_SQL} WHERE b.id = ANY(?::int[]) ORDER BY b.lr_no`).all(out));
});

const one = (id) => db.prepare(`${LIST_SQL} WHERE b.id = ?`).get(Number(id) || -1);
const snap = (b) => ({ vehicle_id: b.vehicle_id, vehicle_no: b.vehicle_no, driver_id: b.driver_id, driver_name: b.driver_name, driver_phone: b.driver_phone });

// PUT { vehicleId, driverId, driverName, driverPhone, reason } — the emergency change, emailed before → after.
export const change = route(who, async (req, res) => {
  const b = await one(req.params.id);
  if (!b) return res.status(404).json({ error: "Booking not found" });
  if (!canChange(b)) return res.status(400).json({ error: "This truck has left — it can't be changed any more." });
  const body = req.body || {};
  const vehicleId = Number(body.vehicleId) || b.vehicle_id;
  const [d, err] = await driverOf(vehicleId, body);
  if (err) return res.status(400).json({ error: err });
  const reason = String(body.reason || "").trim().slice(0, 120);
  if (!reason) return res.status(400).json({ error: "Pick or type the reason for the change." });
  const nv = vehicleId === b.vehicle_id ? b : await db.prepare("SELECT vehicle_no, category FROM vehicles WHERE id = ?").get(vehicleId);
  if (vehicleId === b.vehicle_id && d.driver_name === b.driver_name && d.driver_phone === b.driver_phone && d.driver_id === b.driver_id) {
    return res.status(400).json({ error: "Nothing changed." });
  }
  if (b.lr_id && nv?.category !== b.category) {
    return res.status(400).json({ error: `The LR is a ${b.category} LR — pick a ${b.category} truck.` });
  }
  let changeId;
  try {
    changeId = await withTransaction(async () => {
      await db.prepare("SELECT pg_advisory_xact_lock(34441)").get();
      if (vehicleId !== b.vehicle_id) {
        const bad = await truckProblem(vehicleId, b.id);
        if (bad) throw Object.assign(new Error(bad), { status: 409 });
      }
      await db
        .prepare("UPDATE truck_bookings SET vehicle_id = ?, driver_id = ?, driver_name = ?, driver_phone = ? WHERE id = ?")
        .run(vehicleId, d.driver_id, d.driver_name, d.driver_phone, b.id);
      if (b.lr_id) {
        await db
          .prepare(`UPDATE lrs SET vehicle_id = ?, driver_id = ?, driver_name = ?, driver_phone = ?, updated_at = ${NOW} WHERE id = ?`)
          .run(vehicleId, d.driver_id, d.driver_name, d.driver_phone, b.lr_id);
        if (vehicleId !== b.vehicle_id) {
          await db.prepare("UPDATE vehicles SET status = 'Available' WHERE id = ? AND NOT EXISTS (SELECT 1 FROM lrs x WHERE x.vehicle_id = vehicles.id AND x.status = 'In Transit')").run(b.vehicle_id);
          await db.prepare("UPDATE vehicles SET status = 'In Transit' WHERE id = ?").run(vehicleId);
        }
        await db
          .prepare("INSERT INTO lr_status_log (lr_id, status, note, changed_by) VALUES (?, 'In Transit', ?, ?)")
          .run(b.lr_id, `Changed ${vehicleId !== b.vehicle_id ? `truck ${b.vehicle_no} → ${nv.vehicle_no}` : `driver ${b.driver_name} → ${d.driver_name}`}: ${reason}`, req.user?.id || null);
      }
      const { lastInsertRowid } = await db
        .prepare("INSERT INTO truck_booking_changes (booking_id, before, after, reason, changed_by) VALUES (?, ?, ?, ?, ?)")
        .run(b.id, JSON.stringify(snap(b)), JSON.stringify({ vehicle_id: vehicleId, vehicle_no: nv.vehicle_no, ...d }), reason, req.user?.id || null);
      return lastInsertRowid;
    });
  } catch (e) {
    if (e.status) return res.status(e.status).json({ error: e.message });
    throw e;
  }
  mail("mailChange", changeId);
  res.json(await one(b.id));
});

// POST { action: "left" } locks the booking; { action: "mail" } sends its last email again.
export const act = route(who, async (req, res) => {
  const b = await one(req.params.id);
  if (!b) return res.status(404).json({ error: "Booking not found" });
  const action = req.body?.action;
  if (action === "left") {
    if (b.status !== "lr") return res.status(400).json({ error: "Make the LR first — then mark the truck as left." });
    await db.prepare(`UPDATE truck_bookings SET status = 'left', left_at = ${NOW} WHERE id = ?`).run(b.id);
  } else if (action === "mail") {
    const last = b.changes[0];
    const m = await import("./bookingMail.js");
    await (last ? m.mailChange(last.id) : m.mailBooked([b.id]));
  } else {
    return res.status(400).json({ error: "Unknown action" });
  }
  res.json(await one(b.id));
});

// DELETE: cancel a booking that has no LR yet. Its number is free again; if it was emailed, a cancel email goes.
export const remove = route(who, async (req, res) => {
  const b = await one(req.params.id);
  if (!b) return res.status(404).json({ error: "Booking not found" });
  if (b.status !== "booked") return res.status(400).json({ error: "This booking already has an LR — cancel the LR instead." });
  await db.prepare("DELETE FROM truck_bookings WHERE id = ? AND status = 'booked'").run(b.id);
  if (b.mail_ok) mail("mailCancelled", b);
  res.status(204).end();
});

// Settings: where the booking series starts (owner). It must stay above the LR book numbers.
export const series = route(who, async (req, res) => res.json({ start: await seriesStart() }));
export const saveSeries = route({ roles: ["owner"] }, async (req, res) => {
  const start = Number(req.body?.start);
  if (!Number.isInteger(start) || start < 1 || start > 999999999) return res.status(400).json({ error: "Type a whole number." });
  const book = await db
    .prepare("SELECT MAX(lr_no::bigint) AS n FROM lrs l WHERE lr_no ~ '^[0-9]+$' AND NOT EXISTS (SELECT 1 FROM truck_bookings b WHERE b.lr_no = l.lr_no)")
    .get();
  if (book?.n && start <= Number(book.n) + 1000) {
    return res.status(400).json({ error: `Start above ${Number(book.n) + 1000} so it never meets the LR book numbers (now at ${book.n}).` });
  }
  await db
    .prepare("INSERT INTO app_meta (key, value) VALUES (?, ?) ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value RETURNING key")
    .run(SERIES, String(start));
  res.json({ start });
});
