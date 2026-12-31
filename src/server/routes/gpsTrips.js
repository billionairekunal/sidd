import { db } from "../db.js";
import { route } from "../auth.js";
import { placeKey, townOfLr } from "../gps.js";
import { tripsOf } from "../gpsTrips.js";
import { load as dieselLoad } from "./diesel.js";

// Trip Report (rules in ../gpsTrips.js). A trip that ended is kept in gps_trips and never worked out again, so the page reads only the
// points of trips still on, and reports outlive the points (6 months).
const V = 1; // rules changed: raise it and every trip is worked out again
const DAYS = 60;
const OFFICE = { roles: ["owner", "dispatcher"] };

const LRS = `
  SELECT l.id, l.lr_no, l.lr_date, l.category, l.vehicle_id, v.vehicle_no, l.from_location, l.to_location, l.to_place, l.consignee_name, l.consignee_address,
         extract(epoch FROM l.created_at::timestamp AT TIME ZONE 'utc')::int AS made, COALESCE(l.driver_name, d.name) AS driver
    FROM lrs l JOIN vehicles v ON v.id = l.vehicle_id LEFT JOIN payees d ON d.id = l.driver_id
   WHERE v.category = 'line' AND v.transporter_id IS NULL AND l.category IN ('line', 'returnable') AND l.om_trip IS NULL AND l.other_vehicle_no IS NULL
     AND l.status NOT IN ('Draft', 'Cancelled') AND l.created_at::timestamp > now() AT TIME ZONE 'utc' - ${DAYS} * interval '1 day'`;

// Every trip of the last 60 days (or one truck's, then with its stops), newest first.
async function trips(vehicleId) {
  const one = vehicleId ? [vehicleId] : [];
  const [lrs, places, nos, kept] = await Promise.all([
    db.prepare(`${LRS} ${vehicleId ? "AND l.vehicle_id = ?" : ""} ORDER BY l.created_at, l.id`).all(...one),
    db.prepare("SELECT key, lat, lng FROM gps_places").all(),
    db.prepare("SELECT lr_id, at FROM gps_nos").all(),
    db.prepare(
      `SELECT lr_id, sig, data ${vehicleId ? "" : "- 'stops' - 'holes'"} AS data FROM gps_trips
        WHERE made > extract(epoch FROM now())::int - ${DAYS + 20} * 86400 ${vehicleId ? "AND vehicle_id = ?" : ""}`
    ).all(...one),
  ]);
  const placeOf = new Map(places.map((p) => [p.key, p])), keptOf = new Map(kept.map((k) => [k.lr_id, k])), byId = new Map(lrs.map((l) => [l.id, l]));
  for (const l of lrs) Object.assign(l, { to: l.to_location, from: l.from_location, place: placeOf.get(placeKey(l)) || null, town: townOfLr(l) });
  // Anything that changes a report: LR changed or cancelled, its plant set on the map, "not reached" said.
  const sig = (ids) => JSON.stringify([V, ids.map((id) => {
    const l = byId.get(id);
    return l && [l.vehicle_id, l.lr_no, l.lr_date, l.category, l.driver, l.to, l.from, l.place && [l.place.lat, l.place.lng], l.town && l.town.lat, nos.filter((n) => n.lr_id === id).map((n) => n.at)];
  })]);

  // A trip whose first LR is just over 60 days old is over: its other LRs must not start a trip of their own.
  const edge = Date.now() / 1000 - DAYS * 86400;
  const gone = new Set(kept.filter((k) => k.data.made <= edge).flatMap((k) => k.data.ids));

  const out = [], work = [];
  for (const id of new Set(lrs.map((l) => l.vehicle_id))) {
    const mine = lrs.filter((l) => l.vehicle_id === id && !gone.has(l.id)), done = new Set(), good = [];
    // Kept trips count from the oldest one until the first LR that is new or changed.
    let i = 0;
    for (; i < mine.length; i++) {
      if (done.has(mine[i].id)) continue;
      const k = keptOf.get(mine[i].id);
      if (!k || k.sig !== sig(k.data.ids)) break;
      good.push(k.data);
      k.data.ids.forEach((x) => done.add(x));
    }
    // A return LR made late belongs to the trip before it.
    if (mine[i]?.category === "returnable" && good.length) i = mine.findIndex((l) => l.id === good.at(-1).id), good.pop();
    out.push(...good);
    const from = mine.slice(i).filter((l) => !good.some((t) => t.ids.includes(l.id)));
    if (from.length) work.push({ id, lrs: from, since: from[0].made - 86400 });
  }
  if (work.length) {
    const points = await db.prepare(
      `SELECT p.vehicle_id, p.at, p.till, p.lat, p.lng, p.speed FROM json_to_recordset(?::text::json) AS x(id int, since int)
         JOIN gps_points p ON p.vehicle_id = x.id AND p.till >= x.since ORDER BY p.vehicle_id, p.at`
    ).all(JSON.stringify(work.map(({ id, since }) => ({ id, since }))));
    const fresh = work.flatMap((w) => tripsOf(w.lrs, points.filter((p) => p.vehicle_id === w.id), nos));
    const keep = fresh.filter((t) => t.ended).map((t) => ({ lr_id: t.id, vehicle_id: byId.get(t.id).vehicle_id, made: t.made, sig: sig(t.ids), data: t }));
    if (keep.length)
      await db.prepare(
        `INSERT INTO gps_trips (lr_id, vehicle_id, made, sig, data) SELECT lr_id, vehicle_id, made, sig, data FROM json_to_recordset(?::text::json) AS x(lr_id int, vehicle_id int, made int, sig text, data jsonb)
         ON CONFLICT (lr_id) DO UPDATE SET vehicle_id = EXCLUDED.vehicle_id, made = EXCLUDED.made, sig = EXCLUDED.sig, data = EXCLUDED.data RETURNING lr_id`
      ).all(JSON.stringify(keep));
    out.push(...fresh);
  }
  return out.map((t) => ({ ...t, truck: byId.get(t.id).vehicle_no })).sort((a, b) => b.made - a.made);
}

// Litres of the round trip: what was really filled once the office finished it, else what was given.
async function withDiesel(list) {
  const { trips: all } = await dieselLoad();
  return list.map((t) => {
    const d = all.find((x) => t.ids.some((id) => x.lr_ids.includes(id)));
    const litres = d && (d.closed ? d.used : d.litres);
    // Only a whole round trip can be divided: Chakan to Chakan, no part missing.
    const whole = t.home && !t.part && !(t.silent > 2 * 3600);
    return litres > 0 ? { ...t, diesel: { litres, filled: d.closed, kmpl: whole ? Math.round((t.km / litres) * 100) / 100 : null } } : t;
  });
}

// GET /api/gps/trips → the list
export const list = route(OFFICE, async (_req, res) => {
  const all = await withDiesel(await trips());
  res.json(all.map(({ stops, holes, ...t }) => t));
});

// GET /api/gps/trips/:id (any LR of the trip) → { trip, path: [[lat, lng], …] }
export const one = route(OFFICE, async (req, res) => {
  const id = Number(req.params.id) || 0;
  const lr = await db.prepare("SELECT l.vehicle_id, v.vehicle_no FROM lrs l JOIN vehicles v ON v.id = l.vehicle_id WHERE l.id = ?").get(id);
  let trip = lr && (await trips(lr.vehicle_id)).find((t) => t.ids.includes(id));
  if (lr && !trip) {
    const old = await db.prepare("SELECT data FROM gps_trips WHERE vehicle_id = ? AND data->'ids' @> to_jsonb(?::int)").get(lr.vehicle_id, id);
    if (old) trip = { ...old.data, truck: lr.vehicle_no };
  }
  if (!trip) return res.status(404).json({ error: "There is no trip report for this LR." });
  const path = trip.first
    ? await db.prepare("SELECT lat, lng FROM gps_points WHERE vehicle_id = ? AND till >= ? AND at <= ? ORDER BY at").all(lr.vehicle_id, trip.first, trip.last.at)
    : [];
  const [full] = await withDiesel([trip]);
  res.json({ trip: full, path: path.map((p) => [p.lat, p.lng]) });
});
