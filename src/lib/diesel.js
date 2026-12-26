// Diesel given per round trip: every diesel receipt is taken off it, and what the driver saves is paid to him.
// Shared by the API, the driver app and the office. Check: node src/lib/diesel.check.mjs
import { normFor } from "./payroll.js";

const r2 = (n) => Math.round((Number(n) || 0) * 100) / 100;

export const DIESEL_START = "2026-12-01"; // trips before this were settled by hand
export const MAX_LITRES = 2000;

// LRs (oldest first) → round trips with their litres: what the office set for the trip, else its trip sheet,
// else the trip list. LRs of one truck on one day share one allotment (the biggest), so it's never given twice.
// Return loads have no row in the trip list, so they add nothing.
// rows = diesel_trips, sheets = trip_sheets.
export function dieselTrips(lrs, norms, rows, sheets) {
  const out = [];
  for (const lr of lrs) {
    const row = rows.find((r) => r.lr_id === lr.id) || null;
    const sheet = sheets.find((s) => s.lr_id === lr.id);
    const litres = row?.litres ?? (sheet?.diesel_litres > 0 ? sheet.diesel_litres : normFor(lr, norms)?.diesel_litres || 0);
    if (!(litres > 0)) continue;
    const same = !row && out.find((t) => t.vehicle_id === lr.vehicle_id && t.driver_id === lr.driver_id && t.lr_date === lr.lr_date);
    if (same) {
      same.lr_ids.push(lr.id);
      if (!same.row) same.litres = Math.max(same.litres, litres);
      continue;
    }
    out.push({ ...lr, lr_ids: [lr.id], litres, row });
  }
  return out;
}

// Adds the receipts to a trip. A finished trip keeps the numbers it was finished with.
export function withReceipts(trip, receipts) {
  const list = receipts.filter((r) => trip.lr_ids.includes(r.lr_id));
  const closed = !!trip.row?.closed_on;
  const used = closed ? trip.row.used : r2(list.reduce((s, r) => s + (r.fuel_type === "Diesel" ? r.litres || 0 : 0), 0));
  return { ...trip, closed, receipts: list, used, left: r2(trip.litres - used) };
}

// Money for the diesel saved. Using more than given costs the driver nothing here.
export const savingAmount = (left, rate) => Math.max(0, Math.round(left * (Number(rate) || 0)));

// The trip a new receipt belongs to: the newest open one already started that day, else the oldest open one
// (tank filled before leaving). A driver can't pick, so a receipt can't be hidden in an old trip.
export const tripForReceipt = (trips, date) => {
  const open = trips.filter((t) => !t.row?.closed_on);
  return open.filter((t) => t.lr_date <= date).at(-1) || open[0] || null;
};

// Price per litre (CNG: per kg) far from any real price: litres or amount was typed wrong.
export const oddPrice = (r) => r.litres > 0 && r.amount > 0 && (r.amount / r.litres < (r.fuel_type === "CNG" ? 60 : 70) || r.amount / r.litres > 130);

// CNG is sold by weight: a CNG receipt's `litres` are kg.
export const FUELS = ["Diesel", "Petrol", "CNG"];
export const isCng = (r) => r?.fuel_type === "CNG";
export const fuelQty = (r) => `${Number(r.litres || 0).toLocaleString("en-IN", { maximumFractionDigits: 2 })} ${isCng(r) ? "kg" : "L"}`;
