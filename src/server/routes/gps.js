import { db } from "../db.js";
import { route } from "../auth.js";
import { notifyPhones, officePeople } from "./push.js";
import { OFF_AFTER, PLACE_KM, alertSettings, alertsOf, findArrival, gpsReady, km, matchGps, placeKey, readGps, savePlan, stateOf, townOfLr, whereIs } from "../gps.js";

const OWN = "v.transporter_id IS NULL AND v.status <> 'Sold'";
const LAST = "SELECT DISTINCT ON (vehicle_id) vehicle_id, at, till, lat, lng FROM gps_points ORDER BY vehicle_id, at DESC";

// Keep where every truck was: about one row per 5 minutes while it moves, one row for a whole stop. However many ask, one save in ~5 minutes.
async function savePoints() {
  const turn = await db.prepare(
    `INSERT INTO app_meta (key, value) VALUES ('gps_saved', extract(epoch FROM now())::bigint::text)
     ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value WHERE app_meta.value::bigint <= EXCLUDED.value::bigint - 280 RETURNING key`
  ).get();
  if (!turn) return;
  const [list, cars, lasts] = await Promise.all([readGps(), db.prepare("SELECT id, vehicle_no FROM vehicles WHERE status <> 'Sold'").all(), db.prepare(LAST).all()]);
  const lastOf = new Map(lasts.map((p) => [p.vehicle_id, p]));
  const add = [], stay = [];
  for (const [id, g] of matchGps(list, cars)) {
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
  await makeAlerts().catch((e) => console.error("[gps] alerts:", e.message)); // the trail is saved whatever happens here
}
const SET_ROW = "gps_alerts"; // app_meta
const alertSet = async () => {
  const row = await db.prepare("SELECT value FROM app_meta WHERE key = ?").get(SET_ROW);
  try {
    return alertSettings(JSON.parse(row.value));
  } catch {
    return alertSettings(); // never set: nobody's phone, the usual limits
  }
};
const clock = (sec) => new Date(sec * 1000).toLocaleTimeString("en-US", { timeZone: "Asia/Kolkata", hour: "numeric", minute: "2-digit" });

// After a save: tell the office about own line trucks that reached, stand too long, went silent or drive too fast.
async function makeAlerts() {
  const now = Math.floor(Date.now() / 1000);
  const [set, trucks, lrs, places, past] = await Promise.all([
    alertSet(),
    // since: from when the truck is within ~500 m of where it is now (a truck moves a little in a yard).
    db.prepare(
      `SELECT v.id, v.vehicle_no, COALESCE(d.name, v.driver_name) AS driver, p.at, p.till, p.lat, p.lng, p.speed, q.till AS prev_till, q.speed AS prev_speed,
              (SELECT min(x.at) FROM gps_points x WHERE x.vehicle_id = v.id AND x.at > COALESCE((SELECT max(y.at) FROM gps_points y
                WHERE y.vehicle_id = v.id AND (abs(y.lat - p.lat) > 0.005 OR abs(y.lng - p.lng) > 0.005)), 0)) AS since
         FROM vehicles v
         JOIN LATERAL (SELECT * FROM gps_points g WHERE g.vehicle_id = v.id ORDER BY g.at DESC LIMIT 1) p ON TRUE
         LEFT JOIN LATERAL (SELECT * FROM gps_points g WHERE g.vehicle_id = v.id ORDER BY g.at DESC LIMIT 1 OFFSET 1) q ON TRUE
         LEFT JOIN LATERAL (SELECT e.name FROM payees e WHERE e.vehicle_id = v.id AND e.active AND e.kind <> 'staff' ORDER BY e.id LIMIT 1) d ON TRUE
        WHERE v.category = 'line' AND ${OWN}`
    ).all(),
    db.prepare(
      `SELECT l.id, l.lr_no, l.to_location, l.to_place, l.consignee_name, l.consignee_address, l.om_trip, l.vehicle_id, COALESCE(l.driver_name, p.name) AS driver,
              extract(epoch FROM l.created_at::timestamp AT TIME ZONE 'utc')::int AS made
         FROM lrs l JOIN vehicles v ON v.id = l.vehicle_id LEFT JOIN payees p ON p.id = l.driver_id
        WHERE l.status = 'In Transit' AND v.category = 'line' AND ${OWN} ORDER BY l.id DESC`
    ).all(),
    db.prepare("SELECT key, lat, lng FROM gps_places").all(),
    db.prepare("SELECT vehicle_id, kind, made, lrs FROM gps_alerts ORDER BY made").all(),
  ]);
  // Every truck silent = WheelsEye has a problem, not the trucks.
  if (!trucks.some((t) => now - t.till < 1800)) return;
  const placeOf = new Map(places.map((p) => [p.key, p]));
  const made = [];
  for (const t of trucks) {
    const mine = past.filter((a) => a.vehicle_id === t.id);
    const open = lrs.filter((l) => l.vehicle_id === t.id).map((l) => ({ ...l, place: placeOf.get(placeKey(l)), town: () => townOfLr(l) }));
    const found = alertsOf(
      { ...t, prev: t.prev_till && { till: t.prev_till, speed: t.prev_speed }, lrs: open, made: Object.fromEntries(mine.map((a) => [a.kind, a.made])), told: new Set(mine.filter((a) => a.kind === "reached").flatMap((a) => a.lrs.split(",").map(Number))) },
      set, now
    );
    for (const a of found) {
      const [l] = a.lrs, near = whereIs(t.lat, t.lng).near, hours = Math.floor((t.till - t.since) / 3600);
      const lr = l && `LR ${a.lrs.map((x) => x.lr_no).join(", ")} to ${l.to_location}`;
      const [title, first] = {
        reached: [`${t.vehicle_no} reached ${l?.to_location}`, `At ${clock(a.at)}`],
        stop: [`${t.vehicle_no} standing for ${hours} hour${hours > 1 ? "s" : ""}`, near],
        gps: [`${t.vehicle_no} GPS stopped`, `Last seen ${clock(t.till)}, ${near}`],
        speed: [`${t.vehicle_no} at ${t.speed} km/h`, near],
      }[a.kind];
      made.push({ v: t.id, kind: a.kind, at: Math.floor(a.at), lrs: a.lrs.map((x) => x.id).join(), title, body: [first, lr, l?.driver || t.driver].filter(Boolean).join(" · ") });
    }
  }
  await db.prepare("DELETE FROM gps_alerts WHERE made < ? RETURNING id").all(now - 30 * 86400);
  if (!made.length) return;
  await db.prepare(
    `INSERT INTO gps_alerts (vehicle_id, kind, at, made, lrs, title, body)
     SELECT v, kind, at, ?::int, lrs, title, body FROM json_to_recordset(?::text::json) AS x(v int, kind text, at int, lrs text, title text, body text) RETURNING id`
  ).all(now, JSON.stringify(made));
  const dot = { reached: "🟢", stop: "🟠", gps: "⚪", speed: "🔴" };
  await Promise.all(
    made.flatMap((a) => set.ids.map((id) => notifyPhones(id, { title: `${dot[a.kind]} ${a.title}`, body: a.body, url: `/live-map?truck=${a.v}`, tag: `gps-${a.kind}-${a.v}`, action: "See the truck" })))
  );
}
const trySave = () => savePoints().catch((e) => console.error("[gps] save:", e.message));

// GET /api/gps → every own truck, and a transporter's truck if its GPS is in our WheelsEye (hired = the transporter's name): where it is now, its open LRs and its driver.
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
      `SELECT v.id, v.vehicle_no, v.category, t.name AS hired, COALESCE(p.name, v.driver_name) AS driver, COALESCE(p.phone, v.driver_phone) AS phone
         FROM vehicles v LEFT JOIN transporters t ON t.id = v.transporter_id
         LEFT JOIN LATERAL (SELECT q.name, q.phone FROM payees q WHERE q.vehicle_id = v.id AND q.active AND q.kind <> 'staff' ORDER BY q.id LIMIT 1) p ON TRUE
        WHERE v.status <> 'Sold' ORDER BY v.vehicle_no`
    ).all(),
    db.prepare(
      `SELECT l.id, l.lr_no, l.lr_date, l.from_location, l.to_location, l.vehicle_id, COALESCE(l.driver_name, p.name) AS driver, COALESCE(l.driver_phone, CASE WHEN l.driver_name IS NULL THEN p.phone END) AS phone
         FROM lrs l JOIN vehicles v ON v.id = l.vehicle_id LEFT JOIN payees p ON p.id = l.driver_id
        WHERE l.status = 'In Transit' ORDER BY l.id DESC`
    ).all(),
    db.prepare(LAST).all(),
  ]);
  const gpsOf = matchGps(list, cars);
  const lastOf = new Map(lasts.map((p) => [p.vehicle_id, p]));
  const now = Math.floor(Date.now() / 1000);
  const trucks = [], noGps = [];
  for (const v of cars) {
    const g = gpsOf.get(v.id);
    if (!g) {
      if (!v.hired) noGps.push(v.vehicle_no);
      continue;
    }
    const open = lrs.filter((l) => l.vehicle_id === v.id);
    const state = stateOf(g, now);
    const p = lastOf.get(v.id);
    trucks.push({
      id: v.id, no: v.vehicle_no, category: v.category, hired: v.hired, state, lat: g.lat, lng: g.lng, speed: state === "running" ? g.speed : 0, engine: state !== "off" && g.engine, angle: g.angle, at: g.at,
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

const OFFICE = { roles: ["owner", "dispatcher"] };

// GET /api/gps/arrivals → open LRs of own line trucks whose truck reached the plant (by the saved GPS), old LRs that are surely
// finished (the same truck has a newer LR), and plants we don't know on the map yet. Nothing is marked here: the office does it.
export const arrivals = route(OFFICE, async (_req, res) => {
  const [lrs, places, nos, stops, lasts] = await Promise.all([
    db.prepare(
      `SELECT l.id, l.lr_no, l.lr_date, l.to_location, l.to_place, l.consignee_name, l.consignee_address, l.om_trip, l.vehicle_id, v.vehicle_no,
              extract(epoch FROM l.created_at::timestamp AT TIME ZONE 'utc')::int AS made,
              EXISTS (SELECT 1 FROM lrs n WHERE n.vehicle_id = l.vehicle_id AND n.id > l.id AND n.lr_date > l.lr_date AND n.status NOT IN ('Draft', 'Cancelled')) AS old
         FROM lrs l JOIN vehicles v ON v.id = l.vehicle_id
        WHERE l.status = 'In Transit' AND v.category = 'line' AND ${OWN} ORDER BY l.id`
    ).all(),
    db.prepare("SELECT key, name, lat, lng FROM gps_places ORDER BY name").all(),
    db.prepare("SELECT lr_id, at FROM gps_nos").all(),
    db.prepare(
      `SELECT p.vehicle_id, p.at, p.till, p.lat, p.lng FROM gps_points p
        WHERE (p.speed < 5 OR p.till - p.at >= 900) AND EXISTS (SELECT 1 FROM lrs l WHERE l.vehicle_id = p.vehicle_id AND l.status = 'In Transit') ORDER BY p.vehicle_id, p.at`
    ).all(),
    db.prepare(LAST).all(),
  ]);
  const placeOf = new Map(places.map((p) => [p.key, p]));
  const lastOf = new Map(lasts.map((p) => [p.vehicle_id, p]));
  const reached = [], old = [], unknown = new Map();
  for (const l of lrs) {
    const key = placeKey(l), place = placeOf.get(key), last = lastOf.get(l.vehicle_id);
    const town = place ? null : townOfLr(l);
    const row = { id: l.id, lr_no: l.lr_no, lr_date: l.lr_date, to: l.to_location, vehicle_no: l.vehicle_no, key };
    const a = findArrival(stops.filter((s) => s.vehicle_id === l.vehicle_id), { from: l.made, place, town, no: nos.filter((n) => n.lr_id === l.id).map((n) => n.at) });
    if (a) reached.push({ ...row, ...a, left: !!last && last.at > a.till && km(a.lat, a.lng, last.lat, last.lng) > PLACE_KM, near: whereIs(a.lat, a.lng).near });
    else if (l.old) old.push(row);
    if (!place && last && !unknown.has(key)) unknown.set(key, { key, name: l.to_place || l.to_location, consignee: l.consignee_name, address: l.consignee_address, start: town || { lat: last.lat, lng: last.lng } });
  }
  res.json({ reached: reached.sort((a, b) => b.at - a.at), old, unknown: [...unknown.values()], places });
});

// POST /api/gps/arrivals { lrId, at } → "No, not reached": this stop is never asked again for this LR.
export const notReached = route(OFFICE, async (req, res) => {
  const { lrId, at } = req.body || {};
  if (!Number.isInteger(lrId) || !Number.isInteger(at)) return res.status(400).json({ error: "Which stop?" });
  await db.prepare("INSERT INTO gps_nos (lr_id, at) SELECT id, ?::int FROM lrs WHERE id = ? ON CONFLICT DO NOTHING RETURNING lr_id").all(at, lrId);
  res.json({ ok: true });
});

// PUT /api/gps/places { key, name, lat, lng } → where this plant is.
export const savePlace = route(OFFICE, async (req, res) => {
  const { key, name } = req.body || {};
  const [lat, lng] = [Number(req.body?.lat), Number(req.body?.lng)];
  if (typeof key !== "string" || !/^[A-Z0-9]*\|[A-Z0-9]+$/.test(key) || key.length > 80) return res.status(400).json({ error: "Which plant?" });
  if (!(lat > 5 && lat < 38 && lng > 67 && lng < 98)) return res.status(400).json({ error: "This place is not in India." });
  await db.prepare(
    `INSERT INTO gps_places (key, name, lat, lng, set_by) VALUES (?, ?, ?, ?, ?)
     ON CONFLICT (key) DO UPDATE SET name = EXCLUDED.name, lat = EXCLUDED.lat, lng = EXCLUDED.lng, set_by = EXCLUDED.set_by RETURNING key`
  ).all(key, String(name || "").slice(0, 80), lat, lng, req.user.id);
  res.json({ ok: true });
});

// GET /api/gps/alerts → the last 7 days, and who gets them on the phone.
export const alerts = route(OFFICE, async (_req, res) => {
  const [list, set, people] = await Promise.all([
    db.prepare("SELECT id, vehicle_id, kind, made, title, body FROM gps_alerts WHERE made > extract(epoch FROM now())::int - 7 * 86400 ORDER BY id DESC LIMIT 200").all(),
    alertSet(),
    officePeople(),
  ]);
  res.json({ list, off: set.off, hours: set.hours, speed: set.speed, people: people.map((p) => ({ ...p, on: set.ids.includes(p.id) })) });
});

// PUT /api/gps/alerts { ids, off, hours, speed } → only the owner chooses.
export const saveAlerts = route({ roles: ["owner"] }, async (req, res) => {
  const set = alertSettings(req.body);
  if (set.hours !== req.body?.hours) return res.status(400).json({ error: "Hours must be 1 to 24." });
  if (set.speed !== req.body?.speed) return res.status(400).json({ error: "Speed must be 40 to 120 km/h." });
  const ok = (await officePeople()).map((p) => p.id);
  set.ids = [...new Set(set.ids)].filter((id) => ok.includes(id));
  await db.prepare("INSERT INTO app_meta (key, value) VALUES (?, ?) ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value RETURNING key").run(SET_ROW, JSON.stringify(set));
  res.json({ ok: true });
});
