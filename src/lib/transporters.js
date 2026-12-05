// Hired trucks of other transporters: the client pays us, we pay the transporter, we keep the rest.
// Rates are per ton (coil trips: weight in kg ÷ 1000) or per trip. GST is added only for
// transporters that charge it (gst_pct), on top of what we pay them.
const r2 = (n) => Math.round(n * 100) / 100;
const num = (v) => Number.parseFloat(String(v ?? "").replace(/,/g, "")) || 0;

export const UNIT_LABEL = { ton: "per ton", trip: "per trip" };

// { unit, clientRate, payRate, gstPct, weightKg } → money of one trip.
export function tripMoney({ unit, clientRate, payRate, gstPct, weightKg }) {
  const qty = unit === "ton" ? num(weightKg) / 1000 : 1;
  const get = r2(qty * num(clientRate));
  const pay = r2(qty * num(payRate));
  const gst = r2((pay * num(gstPct)) / 100);
  return { qty: r2(qty * 1000) / 1000, get, pay, gst, payTotal: r2(pay + gst), profit: r2(get - pay) };
}

// Money of a saved LR (rates were copied onto it when it was made). weightKg = sum of its goods lines.
export const lrTripMoney = (lr, weightKg) =>
  tripMoney({ unit: lr.t_unit, clientRate: lr.t_client_rate, payRate: lr.t_pay_rate, gstPct: lr.t_gst_pct, weightKg });

export const sumWeightKg = (items = []) => items.reduce((s, i) => s + num(i.weight_kg ?? i.weightKg), 0);

export const rupees = (n) => {
  const v = Math.round(Number(n || 0) * 100) / 100;
  return `₹${v.toLocaleString("en-IN", { minimumFractionDigits: v % 1 ? 2 : 0, maximumFractionDigits: 2 })}`;
};

// "Plant A → Client"; the trip name only when it isn't one of the places.
export const tripLabel = (r) =>
  [r.from_location, r.to_location].includes(r.place) ? `${r.from_location} → ${r.to_location}` : `${r.place}: ${r.from_location} → ${r.to_location}`;

// Self-check: node src/lib/transporters.js
if (typeof process !== "undefined" && process.argv?.[1]?.endsWith("transporters.js")) {
  const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
  const assert = { deepEqual: (a, b) => { if (!same(a, b)) throw new Error(`${JSON.stringify(a)} ≠ ${JSON.stringify(b)}`); }, equal: (a, b) => assert.deepEqual(a, b) };
  // (Made-up rates.) Per ton, 20 t, transporter charges 5% GST: we get 2000, pay 1800 + 90 GST, keep 200.
  assert.deepEqual(tripMoney({ unit: "ton", clientRate: 100, payRate: 90, gstPct: 5, weightKg: "20,000" }),
    { qty: 20, get: 2000, pay: 1800, gst: 90, payTotal: 1890, profit: 200 });
  // Per ton, 18.5 t, no GST.
  assert.deepEqual(tripMoney({ unit: "ton", clientRate: 110, payRate: 100, gstPct: 0, weightKg: 18500 }),
    { qty: 18.5, get: 2035, pay: 1850, gst: 0, payTotal: 1850, profit: 185 });
  // Per trip: weight doesn't matter.
  assert.deepEqual(tripMoney({ unit: "trip", clientRate: 2000, payRate: 1900, gstPct: 0, weightKg: 9000 }),
    { qty: 1, get: 2000, pay: 1900, gst: 0, payTotal: 1900, profit: 100 });
  assert.equal(sumWeightKg([{ weight_kg: "12000" }, { weight_kg: "" }, { weightKg: "500" }]), 12500);
  console.log("transporters.js: all checks pass");
}
