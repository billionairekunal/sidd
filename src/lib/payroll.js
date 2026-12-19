// Company payments: monthly pay of drivers and office staff, and standard line-trip issue.
// Shared by the API and the Payments screen. Check: node src/lib/payroll.check.mjs
import { placeScore, matchRoute } from "./billing.js";

export const KINDS = [
  { key: "local_driver", label: "Local driver" },
  { key: "line_driver", label: "Line driver" },
  { key: "staff", label: "Office staff" },
];
export const kindLabel = (k) => KINDS.find((x) => x.key === k)?.label || k;

const r2 = (n) => Math.round((Number(n) || 0) * 100) / 100;

// Per-trip pay of a local driver for one LR: the driver's rate whose company / place best matches the
// LR's To or consignee; several equally good matches count only if they pay the same. Otherwise the
// driver's default rate ("same rate for other companies"), else 0 and flagged.
// A Returnable LR (empties coming back) pays only by the driver's own "… Return" rates ("Nashik Returnable"), found by
// the From place; without one it is flagged for the office, never paid at a full trip's or the default rate.
export function tripRate(lr, payee, rates) {
  if (lr.category === "returnable") {
    const back = rates.filter((r) => /return/i.test(r.place)).map((r) => ({ ...r, place: r.place.replace(/return\w*/i, "").trim() }));
    const got = tripRate({ to_location: lr.from_location }, {}, back);
    return got.place ? { ...got, place: `${got.place} Return` } : got;
  }
  let best = 0;
  let hits = [];
  for (const r of rates) {
    const s = Math.max(placeScore(lr.to_location, r.place), placeScore(lr.consignee_name, r.place));
    if (s > best) {
      best = s;
      hits = [r];
    } else if (s > 0 && s === best) hits.push(r);
  }
  if (hits.length && hits.every((r) => r.rate === hits[0].rate)) return { rate: hits[0].rate, place: hits[0].place, how: "rate" };
  const unclear = hits.length > 1 ? hits.map((r) => r.place) : null;
  if (payee.default_rate != null) return { rate: payee.default_rate, place: null, how: "default", unclear };
  return { rate: 0, place: null, how: "none", unclear };
}

// One person's pay for a month. Local drivers earn per trip; line drivers get their pay as the trip
// advance (given on each trip), so trips add nothing here. Bhatta is per month.
export function payrollRow(payee, trips, rates, saved = {}) {
  const priced = trips.map((t) => ({ ...t, pay: payee.kind === "local_driver" ? tripRate(t, payee, rates) : null }));
  const tripPay = r2(priced.reduce((s, t) => s + (t.pay?.rate || 0), 0));
  const fixed = Number(payee.fixed_salary) || 0;
  const bhatta = Number(payee.bhatta) || 0;
  const advance = Number(saved.advance_taken) || 0;
  const adjustment = Number(saved.adjustment) || 0;
  return {
    fixed,
    bhatta,
    trips: priced,
    tripCount: priced.length,
    tripPay,
    unpriced: priced.filter((t) => t.pay && t.pay.how !== "rate" && t.pay.how !== "default").length,
    advance,
    adjustment,
    net: r2(fixed + bhatta + tripPay - advance + adjustment),
  };
}

// Standard issue for a line trip: the norm whose destination matches the LR's To, then the truck's
// axle (SXL = single, MXL = multi). Null when none or unclear.
export function normFor(lr, norms) {
  const asRoutes = norms.map((n) => ({ ...n, from_location: "", to_location: n.destination }));
  return matchRoute({ from_location: "", to_location: lr.to_location, vehicle_type: lr.vehicle_type }, asRoutes);
}

export const isMonth = (s) => typeof s === "string" && /^\d{4}-(0[1-9]|1[0-2])$/.test(s);
export function monthRange(month) {
  const [y, m] = month.split("-").map(Number);
  return [`${month}-01`, `${month}-${String(new Date(Date.UTC(y, m, 0)).getUTCDate()).padStart(2, "0")}`];
}
export const monthLabel = (month) =>
  new Date(`${month}-01T00:00:00Z`).toLocaleString("en-IN", { month: "long", year: "numeric", timeZone: "UTC" });
