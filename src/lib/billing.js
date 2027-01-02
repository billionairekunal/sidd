// Fortnightly client billing — pure rules shared by the API, the Billing screen and the print page.
// Check: node src/lib/billing.check.mjs

export const OUR_STATE = "27"; // Maharashtra: first two digits of our GSTIN
export const RETURNABLE_EVERY = 4; // every 4 returnable trips are paid as 1 trip

// Fortnight of a month: half 1 = 1st–15th, half 2 = 16th–month end. month = "YYYY-MM".
export function fortnight(month, half) {
  const [y, m] = month.split("-").map(Number);
  const last = new Date(Date.UTC(y, m, 0)).getUTCDate();
  const start = half === 1 ? 1 : 16;
  const end = half === 1 ? 15 : last;
  const d = (n) => `${month}-${String(n).padStart(2, "0")}`;
  const mon = new Date(Date.UTC(y, m - 1, 1)).toLocaleString("en-IN", { month: "short", timeZone: "UTC" });
  return { month, half, start: d(start), end: d(end), label: `${start}–${end} ${mon} ${y}` };
}

export const isMonth = (s) => typeof s === "string" && /^\d{4}-(0[1-9]|1[0-2])$/.test(s);

// The fortnight just before (for carrying returnable trips forward).
export function previousFortnight(month, half) {
  if (half === 2) return fortnight(month, 1);
  const [y, m] = month.split("-").map(Number);
  const prev = m === 1 ? `${y - 1}-12` : `${y}-${String(m - 1).padStart(2, "0")}`;
  return fortnight(prev, 2);
}

export const norm = (s) => String(s || "").toLowerCase().replace(/[^a-z0-9]/g, "");

// LR consignor ↔ client: same first word ("KALYANI MAXION WHEELS PVT LTD", "Kalyani Marion Wheels" → Kalyani).
export const clientKey = (name) => norm(String(name || "").trim().split(/\s+/)[0]);

// Place words, with the spellings field staff use folded together.
const SYNONYMS = [
  [/mahindra\s*(?:and|&)\s*mahindra|m\s*&\s*m|m\s*and\s*m|mahindra/g, " mm "],
  [/pithampur|pitampur/g, "pritampur"],
  [/multi\s*ax[le]+|single\s*ax[le]+/g, " "],
];
const words = (s) => {
  let t = String(s || "").toLowerCase();
  for (const [re, to] of SYNONYMS) t = t.replace(re, to);
  // "Motors" = "Motor", "Logistics" = "Logistic" (plurals written both ways).
  return new Set(t.split(/[^a-z0-9]+/).filter(Boolean).map((w) => (w.length > 3 && w.endsWith("s") ? w.slice(0, -1) : w)));
};

// How well two place names match, 0 = not at all. One name's words must all appear in the other
// ("Mahindra Nashik" ⊂ "M & M Chakan Nashik"). More shared words wins, and an exact match gets +1
// ("M&M Chakan" → "M & M Chakan", not "M & M Chakan Nashik"). Partial ties stay ties.
export function placeScore(a, b) {
  const x = words(a);
  const y = words(b);
  const shared = [...x].filter((w) => y.has(w)).length;
  if (!shared || (shared !== x.size && shared !== y.size)) return 0;
  return shared + (x.size === y.size ? 1 : 0);
}

// Truck size from the vehicle type: MXL = multi axle, SXL = single axle.
export const axleOf = (vehicleType) =>
  /mxl|multi/i.test(vehicleType || "") ? "multi" : /sxl|single/i.test(vehicleType || "") ? "single" : null;

// Route from the client's rate card for an LR: the destination must match; best destination + origin
// match wins; a tie is settled by the truck's axle. Returns the route only when exactly one fits —
// otherwise office picks it.
export function matchRoute(lr, routes) {
  const scored = routes
    .map((r) => {
      const to = placeScore(lr.to_location, r.to_location);
      return [r, to && to + placeScore(lr.from_location, r.from_location)];
    })
    .filter(([, s]) => s > 0);
  const best = Math.max(0, ...scored.map(([, s]) => s));
  let c = scored.filter(([, s]) => s === best).map(([r]) => r);
  const axle = axleOf(lr.vehicle_type);
  if (c.length > 1 && axle && c.some((r) => r.axle === axle)) c = c.filter((r) => r.axle === axle);
  return c.length === 1 ? c[0] : null;
}

// Returnable LR: it can only be one of the client's return loads (routes that end at the client: "Chennai → Kalyani"),
// found by where the truck loads. Never a normal outward rate.
export const backRoutes = (routes, client) => routes.filter((r) => clientKey(client) && norm(r.to_location).startsWith(clientKey(client)));
// New LR's route list. Local LRs: only the routes ticked "Local" on the rate card. Line LRs: the rest, without the return
// loads ("Chennai → Acme"; a route inside one company, "Acme Chennai → Acme Pune", is a normal one): those are for Returnable LRs.
export const routesFor = (routes, local, client) =>
  routes.filter((r) => (local ? r.is_local : !r.is_local && !(backRoutes([r], client).length && !norm(r.from_location).startsWith(clientKey(client)))));
// Return trips of our local trucks ("Mumbai → Acme"): the Local routes that are ticked Returnable, turned round. Only
// From / To for the LR: Billing already pays them by the 1-in-4 rule.
export const localReturns = (routes) =>
  routes.filter((r) => r.is_local && r.returnable).map((r) => ({ id: r.id, from_location: r.to_location, to_location: r.from_location }));
export function matchBack(lr, routes, client) {
  const back = backRoutes(routes, client);
  const m = matchRoute({ to_location: lr.from_location, vehicle_type: lr.vehicle_type }, back.map((r) => ({ ...r, from_location: "", to_location: r.from_location })));
  return m ? back.find((r) => r.id === m.id) : null;
}

export const axleLabel = (axle) => (axle === "multi" ? "Multi Axle" : axle === "single" ? "Single Axle" : "");
// Rate of a paid returnable trip.
export const returnRate = (r) => (r.return_rate ?? r.rate);

const r2 = (n) => Math.round((Number(n) || 0) * 100) / 100;

// GST: same state as us (or no GSTIN) → CGST + SGST halves; other state → IGST.
export function billTotals(lines, gstRate, clientGstin) {
  const subtotal = r2(lines.reduce((s, l) => s + (Number(l.qty) || 0) * (Number(l.rate) || 0), 0));
  const tax = r2((subtotal * (Number(gstRate) || 0)) / 100);
  const inter = !!clientGstin && String(clientGstin).slice(0, 2) !== OUR_STATE;
  const cgst = inter ? 0 : r2(tax / 2);
  const sgst = inter ? 0 : r2(tax - cgst);
  const igst = inter ? tax : 0;
  return { subtotal, cgst, sgst, igst, inter, total: r2(subtotal + cgst + sgst + igst) };
}

// Returnable empties: trips this fortnight + trips carried in → paid trips (every 4 = 1) and the rest carried out.
// Paid return trips for the returnable bill: trips ÷ 4, fractions kept (as on Kalyani's bills:
// 16 trips → 4, 15 → 3.75, 1 → 0.25). Nothing carries to the next fortnight.
export const returnTrips = (trips) => r2((Number(trips) || 0) / RETURNABLE_EVERY);

const sortById = (a, b) => a.id - b.id;

// Lines of one tax invoice for a bill group: per route, qty = number of trips at the route rate,
// plus the route's mathadi / unloading charge per trip as its own line.
export function groupLines(trips) {
  const byRoute = new Map();
  for (const t of trips) {
    if (!byRoute.has(t.route.id)) byRoute.set(t.route.id, { route: t.route, n: 0 });
    byRoute.get(t.route.id).n++;
  }
  const lines = [];
  for (const { route: r, n } of [...byRoute.values()].sort((a, b) => sortById(a.route, b.route))) {
    lines.push({ route_id: r.id, particulars: `${routeLabel(r)} · Total trips = ${n}`, qty: n, rate: r.rate });
    if (r.mathadi > 0) {
      lines.push({ route_id: r.id, particulars: `${r.mathadi_label || "Mathadi"} · ${r.to_location}`, qty: n, rate: r.mathadi });
    }
  }
  return lines;
}

// Lines of the returnable bill: per returnable route, trips ÷ 4 at the return-trip rate.
export function returnLines(trips) {
  const byRoute = new Map();
  for (const t of trips) if (t.route.returnable) byRoute.set(t.route.id, { route: t.route, n: (byRoute.get(t.route.id)?.n || 0) + 1 });
  return [...byRoute.values()]
    .sort((a, b) => sortById(a.route, b.route))
    .map(({ route: r, n }) => ({
      route_id: r.id,
      particulars: `${routeLabel(r)} · Total trips = ${n} · Return trips = ${returnTrips(n)} (1 per ${RETURNABLE_EVERY})`,
      qty: returnTrips(n),
      rate: returnRate(r),
      trips: n,
    }));
}

// The rate-card route an LR is billed at: the one picked for it, else found by its places. routes = that client's rate card.
export const routeOfLr = (lr, routes, client) =>
  (lr.route_id && routes.find((r) => r.id === lr.route_id)) || (lr.category === "returnable" ? matchBack(lr, routes, client) : matchRoute(lr, routes));

// What one trip on a route brings before GST, the same money as groupLines + returnLines make for it.
export function tripMoney(r) {
  const rate = r2(r.rate), extra = r2(r.mathadi), back = r.returnable ? returnRate(r) / RETURNABLE_EVERY : 0;
  return { rate, extra, back, total: rate + extra + back };
}

// Heading printed on a bill: its own title, else "Tax Invoice" (as on the client's bills).
export const billTitle = (bill) => bill.title || "Tax Invoice";

// From / To of an LR = the rate card's names ("Kalyani (Returnable)" is just "Kalyani" on the LR). The real place that stood
// there (typed, or read from the photo) stays as the small place name (lrs.from_place / to_place), printed small beside it.
// last = card or trip names already standing in From / To: those are not real places.
export const cardNames = (r) => {
  const name = (s) => String(s || "").replace(/\s*\(return[^)]*\)/i, "").trim();
  return { fromLocation: name(r.from_location), toLocation: name(r.to_location) };
};
export function onCard(f, r, last = null) {
  const card = cardNames(r);
  const small = (key, place) => {
    const now = String(f[key] || "").trim();
    const real = now && now !== last?.[key] && norm(now) !== norm(card[key]) ? now : String(f[place] || "").trim();
    return norm(real) === norm(card[key]) ? "" : real.slice(0, 60);
  };
  return { ...card, fromPlace: small("fromLocation", "fromPlace"), toPlace: small("toLocation", "toPlace") };
}

export const routeLabel = (r) => (r ? `${r.from_location} → ${r.to_location}${r.axle ? ` (${axleLabel(r.axle)})` : ""}` : "");

// A coil LR's money: its tons × the rate per ton, to the paisa.
export const coilMoney = (kg, perTon) => Math.round((Number(kg) * Number(perTon)) / 10) / 100;
