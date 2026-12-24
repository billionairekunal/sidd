import { db } from "../db.js";
import { route } from "../auth.js";
import { axleOf, clientKey, matchRoute, norm, routesFor } from "../../lib/billing.js";
import { isOm } from "../../lib/lrFields.js";
import { tripRates } from "../../lib/transporters.js";
import { crew } from "./bookings.js";
import { readExtras } from "./lrs.js"; // lrs.js uses this file too: only called later, never while loading
import { RATE_SQL } from "./transporters.js";

// Om Logistic desk (login role "om"): one client's goods between its plant and the Om Logistics warehouse, and from there to
// the line places. The login only reaches routes that name it: this screen data, its own LRs (lrs.om_trip), scan. No money.
export const OM_PLACE = "Om Logistics";

// The client whose rate card has a route to Om Logistics, that plant's place name, and its long routes.
async function desk() {
  const all = await db.prepare("SELECT id, client_name, from_location, to_location, axle, is_local, returnable FROM rate_routes ORDER BY id").all();
  const hit = all.find((r) => isOm(r.to_location) && !isOm(r.from_location));
  if (!hit) return null;
  const routes = all.filter((r) => r.client_name === hit.client_name);
  const plant = hit.from_location;
  return {
    client: hit.client_name,
    plant,
    om: routes.filter((r) => isOm(r.to_location)),
    lines: routesFor(routes, false, hit.client_name).filter((r) => norm(r.from_location) === norm(plant)), // from Om at the plant's rates
  };
}

// GET /api/om → what the New LR screen needs.
export const omScreen = route({ roles: ["om"] }, async (_req, res) => {
  const d = await desk();
  if (!d) return res.status(409).json({ error: "No Om Logistics route is on the rate card yet. Please call the Siddheshwar office." });
  const [home, own, transporters, last, extras] = await Promise.all([
    db.prepare("SELECT name, address, gstin FROM clients WHERE name = ?").get(d.client),
    crew(),
    db.prepare(
      `SELECT t.id, t.name, t.kind, COALESCE((SELECT json_agg(json_build_object('id', v.id, 'vehicle_no', v.vehicle_no, 'vehicle_type', v.vehicle_type) ORDER BY v.vehicle_no)
                FROM vehicles v WHERE v.transporter_id = t.id AND v.status <> 'Sold'), '[]') AS vehicles
         FROM transporters t WHERE t.active ORDER BY t.name`
    ).all(),
    // The two companies of the last challan LR each way: filled in until a photo brings its own.
    db.prepare(
      `SELECT DISTINCT ON (om_trip) om_trip, consignor_name, consignor_address, consignor_gstin, consignee_name, consignee_address, consignee_gstin
         FROM lrs WHERE om_trip IN ('out', 'back') AND status <> 'Cancelled' ORDER BY om_trip, id DESC`
    ).all(),
    readExtras(),
  ]);
  res.json({
    plant: d.plant,
    webcam: extras.webcam,
    om: OM_PLACE,
    places: [...new Set(d.lines.map((r) => r.to_location))],
    home: home || { name: d.client, address: "", gstin: "" },
    crew: own,
    transporters: transporters.filter((t) => t.vehicles.length),
    last: Object.fromEntries(last.map(({ om_trip, ...x }) => [om_trip, x])),
  });
});

// What the Om login sends for a new LR → [{ trip, body, hired }] or [null, what is wrong].
export async function omLr(b = {}) {
  const trip = b?.omTrip;
  if (!["out", "back", "line"].includes(trip)) return [null, "Pick the trip first"];
  if (!["local", "line", "transporter"].includes(b.category)) return [null, "Pick the truck type"];
  if (!Number(b.vehicleId)) return [null, "Pick the truck"];
  const d = await desk();
  if (!d) return [null, "No Om Logistics route is on the rate card yet. Please call the Siddheshwar office."];
  if (!norm(b.consignorName).startsWith(clientKey(d.client))) return [null, `The sending company must be ${d.client}`];
  const to = trip === "line" ? String(b.toLocation || "").trim().slice(0, 80) : trip === "out" ? OM_PLACE : d.plant;
  if (!to) return [null, "Pick where the truck goes"];
  if (trip === "line" && (isOm(to) || norm(to) === norm(d.plant))) return [null, `For ${to} go back and pick that trip`];

  const v = await db
    .prepare("SELECT v.vehicle_type, t.id AS transporter_id, t.kind, t.gst_pct, t.active FROM vehicles v LEFT JOIN transporters t ON t.id = v.transporter_id WHERE v.id = ?")
    .get(Number(b.vehicleId));
  let hired = null;
  if (b.category === "transporter") {
    if (!v?.transporter_id || !v.active) return [null, "Pick the transporter's truck"];
    // Its own agreed trip, the same both ways. None yet: the LR is still made, Office sees the rate is missing.
    const rates = (await db.prepare(`${RATE_SQL} WHERE r.transporter_id = ? OR (r.transporter_id IS NULL AND ? = 'line') ORDER BY r.id`).all(v.transporter_id, v.kind)).filter((r) => !r.axle || r.axle === axleOf(v.vehicle_type));
    const r = trip === "line" ? matchRoute({ from_location: d.plant, to_location: to, vehicle_type: v.vehicle_type }, rates) : rates.find((x) => isOm(x.to_location) || isOm(x.from_location));
    hired = {
      transporterId: v.transporter_id,
      gstPct: v.gst_pct,
      rate: r || { id: null, place: trip === "line" ? to : OM_PLACE, unit: "trip" },
      rates: r ? tripRates(r, 0) : { clientRate: null, payRate: null, routeId: null },
    };
  }
  // Billing: the same rate both ways, and from Om the plant's rate. Two Om routes: the local transporters' small (20 feet)
  // trucks go on the one that isn't "multi", every other truck on the "multi" one. Office can change it in Billing.
  const small = v?.kind === "local";
  const route = trip === "line"
    ? matchRoute({ from_location: d.plant, to_location: to, vehicle_type: v?.vehicle_type }, d.lines)
    : d.om.length === 1 ? d.om[0] : d.om.find((r) => /multi/i.test(r.to_location) !== small);
  const items = (Array.isArray(b.items) ? b.items : []).map((i) => ({ noOfPkgs: i?.noOfPkgs, saidToContain: i?.saidToContain, weightKg: i?.weightKg, invoiceNo: i?.invoiceNo, invoiceValue: i?.invoiceValue }));
  return [{
    trip,
    hired,
    body: { ...b, fromLocation: trip === "out" ? d.plant : OM_PLACE, toLocation: to, routeId: route?.id ?? null, items, amount: 0, bookingId: null, freightTerms: undefined, otherKind: undefined, transporterRateId: undefined },
  }];
}
