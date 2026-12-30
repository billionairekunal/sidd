import { db } from "../db.js";
import { route } from "../auth.js";
import { OFF_AFTER, gpsReady, plate, readGps, savePlan, stateOf, whereIs } from "../gps.js";

const OWN = "v.transporter_id IS NULL AND v.status <> 'Sold'";
const LAST = "SELECT DISTINCT ON (vehicle_id) vehicle_id, at, till, lat, lng FROM gps_points ORDER BY vehicle_id, at DESC";

// Keep where every truck was: about one row per 5 minutes while it moves, one row for a whole stop. However many ask, one save in ~5 minutes.
async function savePoints() {
  const turn = await db.prepare(
    `INSERT INTO app_meta (key, value) VALUES ('gps_saved', extract(epoch FROM now())::bigint::text)
     ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value WHERE app_meta.value::bigint <= EXCLUDED.value::bigint - 280 RETURNING key`
  ).get();
  if (!turn) return;
  const [list, cars, lasts] = await Promise.all([readGps(), db.prepare(`SELECT v.id, v.vehicle_no FROM vehicles v WHERE ${OWN}`).all(), db.prepare(LAST).all()]);
  const idOf = new Map(cars.map((v) => [plate(v.vehicle_no), v.id]));
  const lastOf = new Map(lasts.map((p) => [p.vehicle_id, p]));
  const add = [], stay = [];
  for (const g of list) {
    const id = idOf.get(g.plate);
    if (!id) continue;
    const prev = lastOf.get(id);
    const plan = savePlan(prev, g);
    if (plan === "add") add.push({ v: id, at: g.at, lat: g.lat, lng: g.lng, speed: g.speed });
    if (plan === "stay") stay.push({ v: id, at: prev.at, till: g.at });
  }
  if (add.length)
    await db.prepare(
      `INSERT INTO gps_points (vehicle_id, at, till, lat, lng, speed)
       SELECT v, at, at, lat, lng, speed FROM json_to_recordset(?::text::json) AS x(v int, at int, lat float8, lng float8, speed int) ON CONFLICT DO NOTHING RETURNING vehicle_id`
    ).all(JSON.stringify(add));
  if (stay.length)
    await db.prepare(
      `UPDATE gps_points p SET till = x.till FROM json_to_recordset(?::text::json) AS x(v int, at int, till int) WHERE p.vehicle_id = x.v AND p.at = x.at RETURNING p.vehicle_id`
    ).all(JSON.stringify(stay));
  // ponytail: 6 months kept, so the database stays small (~0.3 MB a day)
  await db.prepare("DELETE FROM gps_points WHERE till < extract(epoch FROM now())::int - 180 * 86400 RETURNING vehicle_id").all();
}
const trySave = () => savePoints().catch((e) => console.error("[gps] save:", e.message));

// GET /api/gps → every own truck: where it is now, its open LRs and its driver.
export const live = route({ roles: ["owner", "dispatcher"] }, async (_req, res) => {
  if (!gpsReady()) return res.json({ ready: false });
  let list;
  try {
    list = await readGps();
  } catch (e) {
    return res.status(502).json({ error: e.gps ? e.message : "The GPS is not answering right now. Trying again." });
  }
  await trySave();
  const [cars, lrs, lasts] = await Promise.all([
    db.prepare(
      `SELECT v.id, v.vehicle_no, v.category, COALESCE(p.name, v.driver_name) AS driver, COALESCE(p.phone, v.driver_phone) AS phone
         FROM vehicles v
         LEFT JOIN LATERAL (SELECT q.name, q.phone FROM payees q WHERE q.vehicle_id = v.id AND q.active AND q.kind <> 'staff' ORDER BY q.id LIMIT 1) p ON TRUE
        WHERE ${OWN} ORDER BY v.vehicle_no`
    ).all(),
    db.prepare(
      `SELECT l.id, l.lr_no, l.lr_date, l.from_location, l.to_location, l.vehicle_id, COALESCE(l.driver_name, p.name) AS driver, COALESCE(l.driver_phone, CASE WHEN l.driver_name IS NULL THEN p.phone END) AS phone
         FROM lrs l JOIN vehicles v ON v.id = l.vehicle_id LEFT JOIN payees p ON p.id = l.driver_id
        WHERE l.status = 'In Transit' AND ${OWN} ORDER BY l.id DESC`
    ).all(),
    db.prepare(LAST).all(),
  ]);
  const gpsOf = new Map(list.map((g) => [g.plate, g]));
  const lastOf = new Map(lasts.map((p) => [p.vehicle_id, p]));
  const now = Math.floor(Date.now() / 1000);
  const trucks = [], noGps = [];
  for (const v of cars) {
    const g = gpsOf.get(plate(v.vehicle_no));
    if (!g) {
      noGps.push(v.vehicle_no);
      continue;
    }
    const open = lrs.filter((l) => l.vehicle_id === v.id);
    const state = stateOf(g, now);
    const p = lastOf.get(v.id);
    trucks.push({
      id: v.id, no: v.vehicle_no, category: v.category, state, lat: g.lat, lng: g.lng, speed: state === "running" ? g.speed : 0, engine: state !== "off" && g.engine, angle: g.angle, at: g.at,
      since: state === "stopped" && p && g.at - p.till <= OFF_AFTER && savePlan({ ...p, till: 0 }, g, now) === "stay" ? p.at : null,
      ...whereIs(g.lat, g.lng),
      // A replacement driver is named on the LR with their own phone; never show another person's number for them.
      driver: open[0]?.driver || v.driver, phone: open[0]?.driver ? open[0].phone : v.phone,
      lrs: open.map(({ id, lr_no, lr_date, from_location, to_location }) => ({ id, lr_no, lr_date, from_location, to_location })),
    });
  }
  res.json({ ready: true, now, trucks, noGps });
});

// GET /api/gps/save → called by the database's own timer every 5 minutes, day and night, so the trail has no holes when no one has
// the map open. No login: it tells nothing, and savePoints() does nothing if the last save is under 5 minutes old.
export const save = route({ auth: false }, async (_req, res) => {
  if (gpsReady()) await trySave();
  res.json({ ok: true });
});
