import { randomBytes } from "node:crypto";
import { db } from "../db.js";
import { route } from "../auth.js";
import { findArrival, gpsReady, km, matchGps, placeKey, readGps, townOfLr, whereIs } from "../gps.js";

// Client tracking link: /track/<code> shows ONE LR's truck to anyone who has the link. Only what the client may see leaves here.
const DAYS = 15;
const OFFICE = { roles: ["owner", "dispatcher"] };
const nowSec = () => Math.floor(Date.now() / 1000);

// moved_on: the truck has a newer LR, so where it is now is another client's trip. A local truck makes several trips a day.
const TRIP = `
  SELECT l.id, l.lr_no, l.status, l.from_location, l.to_location, l.to_place, l.consignee_name, l.consignee_address, l.om_trip, l.vehicle_id, v.vehicle_no,
         extract(epoch FROM l.created_at::timestamp AT TIME ZONE 'utc')::int AS made, s.code, s.made AS shared,
         -- a replacement driver is named on the LR with their own phone; never show another person's number for them
         COALESCE(l.driver_name, d.name, q.name, v.driver_name) AS driver,
         CASE WHEN l.driver_name IS NOT NULL THEN l.driver_phone WHEN d.id IS NOT NULL THEN d.phone WHEN q.name IS NOT NULL THEN q.phone ELSE v.driver_phone END AS phone,
         EXISTS (SELECT 1 FROM lrs n WHERE n.vehicle_id = l.vehicle_id AND n.id > l.id AND n.status NOT IN ('Draft', 'Cancelled')
                    AND (n.lr_date > l.lr_date OR (v.category = 'local' AND (n.consignee_name, n.to_location, n.to_place) IS DISTINCT FROM (l.consignee_name, l.to_location, l.to_place)))) AS moved_on,
         (SELECT row_to_json(g) FROM (SELECT p.till AS at, p.lat, p.lng FROM gps_points p WHERE p.vehicle_id = l.vehicle_id ORDER BY p.at DESC LIMIT 1) g) AS last
    FROM lrs l JOIN vehicles v ON v.id = l.vehicle_id
    LEFT JOIN lr_shares s ON s.lr_id = l.id
    LEFT JOIN payees d ON d.id = l.driver_id
    LEFT JOIN LATERAL (SELECT e.name, e.phone FROM payees e WHERE e.vehicle_id = v.id AND e.active AND e.kind <> 'staff' ORDER BY e.id LIMIT 1) q ON TRUE`;

const live = (t) => !!t?.code && t.shared > nowSec() - DAYS * 86400;
const forOffice = (t) => {
  const on = !!t && t.status === "In Transit" && !t.moved_on;
  return { can: on && t.last?.at > nowSec() - 86400, code: on && live(t) ? t.code : null, until: on && live(t) ? t.shared + DAYS * 86400 : null, phone: !!t?.phone };
};
const trip = (id) => db.prepare(`${TRIP} WHERE l.id = ?`).get(Number(id) || 0);

// GET /api/lrs/:id/share → { can: the truck's GPS works and the trip is on, code: the link that is on, or null, phone: the driver's number is saved }
export const share = route(OFFICE, async (req, res) => res.json(forOffice(await trip(req.params.id))));

// POST → a link (the one that is on, else a new one).
export const startShare = route(OFFICE, async (req, res) => {
  const t = await trip(req.params.id);
  const now = forOffice(t);
  if (now.code) return res.json(now);
  if (!now.can) return res.status(400).json({ error: "This truck can't be tracked now: its GPS is not working, or the trip is over." });
  await db.prepare(
    `INSERT INTO lr_shares (lr_id, code, made, by_id) VALUES (?, ?, ?, ?)
     ON CONFLICT (lr_id) DO UPDATE SET code = EXCLUDED.code, made = EXCLUDED.made, by_id = EXCLUDED.by_id WHERE lr_shares.made <= EXCLUDED.made - ${DAYS * 86400} RETURNING lr_id`
  ).all(t.id, randomBytes(16).toString("base64url"), nowSec(), req.user.id);
  res.json(forOffice(await trip(t.id)));
});

// DELETE → the link stops working at once.
export const stopShare = route(OFFICE, async (req, res) => {
  await db.prepare("DELETE FROM lr_shares WHERE lr_id = ? RETURNING lr_id").all(Number(req.params.id) || 0);
  res.json(forOffice(await trip(req.params.id)));
});

// GET /api/track/:code → for the client, no login.
export const track = route({ auth: false }, async (req, res) => {
  const code = String(req.params.code || "");
  const t = /^[\w-]{22}$/.test(code) ? await db.prepare(`${TRIP} WHERE s.code = ?`).get(code) : null;
  const done = ["Delivered", "Paid"].includes(t?.status);
  if (!live(t) || (!done && (t.status !== "In Transit" || t.moved_on))) return res.status(404).json({ error: "This tracking link is closed." });
  const out = { lr_no: t.lr_no, vehicle_no: t.vehicle_no, from: t.from_location, to: t.to_location, state: done ? "delivered" : "way" };
  if (done) return res.json(out);

  const [cars, list, place, stops] = await Promise.all([
    db.prepare("SELECT id, vehicle_no FROM vehicles WHERE status <> 'Sold'").all(),
    gpsReady() ? readGps().catch(() => []) : [], // WheelsEye is not answering: the last saved place
    db.prepare("SELECT lat, lng FROM gps_places WHERE key = ?").get(placeKey(t)),
    db.prepare("SELECT at, till, lat, lng FROM gps_points WHERE vehicle_id = ? AND at > ? AND (speed < 5 OR till - at >= 900) ORDER BY at").all(t.vehicle_id, t.made),
  ]);
  Object.assign(out, { driver: t.driver, phone: t.phone });
  const there = place && findArrival(stops, { from: t.made, place });
  // Reached: the truck stays at the plant here. Where it goes after that is not this client's trip.
  if (there) return res.json({ ...out, state: "reached", at: there.at, lat: there.lat, lng: there.lng });
  const g = matchGps(list, cars).get(t.vehicle_id);
  const p = g && !(t.last?.at > g.at) ? g : t.last;
  if (!p || p.at < nowSec() - 86400) return res.json(out); // too old to be true
  const goal = place || townOfLr(t);
  // ponytail: straight line + 25% for the road's bends; a road-distance service if clients need it exact
  const left = goal && Math.max(10, Math.round((km(p.lat, p.lng, goal.lat, goal.lng) * 1.25) / 10) * 10);
  res.json({ ...out, at: p.at, lat: p.lat, lng: p.lng, left: left || null, ...whereIs(p.lat, p.lng) });
});
