// Hired trucks of other transporters: the client pays us, we pay the transporter, we keep the rest.
// Rates are per ton (coil trips: weight in kg ÷ 1000) or per trip. GST is added only for
// transporters that charge it (gst_pct), on top of what we pay them.
const r2 = (n) => Math.round(n * 100) / 100;
const num = (v) => Number.parseFloat(String(v ?? "").replace(/,/g, "")) || 0;

export const UNIT_LABEL = { ton: "per ton", trip: "per trip" };

// { unit, clientRate, payRate, gstPct, weightKg } → money of one trip. A rate that is null is not known
// yet: its side (get, or pay / gst / payTotal) and the profit are null then.
export function tripMoney({ unit, clientRate, payRate, gstPct, weightKg }) {
  const qty = unit === "ton" ? num(weightKg) / 1000 : 1;
  const has = (v) => v != null && v !== "";
  const get = has(clientRate) ? r2(qty * num(clientRate)) : null;
  const pay = has(payRate) ? r2(qty * num(payRate)) : null;
  const gst = pay == null ? null : r2((pay * num(gstPct)) / 100);
  return {
    qty: r2(qty * 1000) / 1000,
    get,
    pay,
    gst,
    payTotal: pay == null ? null : r2(pay + gst),
    profit: get == null || pay == null ? null : r2(get - pay),
  };
}

// The rates a trip row gives for this goods weight. Rows linked to a client rate-card route (Line trips)
// take the client rate from that route; others use their own client_rate (0 = not known). Goods heavier
// than slab_kg use the "above" pay rate and route (e.g. up to 15 t / above 15 t).
export function tripRates(r, weightKg) {
  const above = r.slab_kg != null && num(weightKg) > Number(r.slab_kg);
  const useAbove = (a, b) => (above && a != null ? a : b);
  const clientRate = r.route_id != null ? useAbove(r.route_id_above != null ? r.route_rate_above : null, r.route_rate) ?? null : num(r.client_rate) > 0 ? num(r.client_rate) : null;
  return {
    above,
    clientRate,
    // 0 = what we pay isn't set yet (a trip added before its rate is known).
    payRate: num(useAbove(r.pay_rate_above, r.pay_rate)) > 0 ? num(useAbove(r.pay_rate_above, r.pay_rate)) : null,
    routeId: useAbove(r.route_id_above, r.route_id) ?? null,
    needsWeight: r.unit === "ton" || r.slab_kg != null,
  };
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
  // Unknown client rate: no profit yet.
  assert.deepEqual(tripMoney({ unit: "trip", clientRate: null, payRate: 1900, gstPct: 0 }),
    { qty: 1, get: null, pay: 1900, gst: 0, payTotal: 1900, profit: null });
  // Weight slab (made-up): up to 10 t → 500 / route 1, above → 600 / route 2. Exactly 10 t is "up to".
  const slab = { unit: "trip", route_id: 1, route_rate: 550, route_id_above: 2, route_rate_above: 700, pay_rate: 500, pay_rate_above: 600, slab_kg: 10000 };
  assert.deepEqual(tripRates(slab, 10000), { above: false, clientRate: 550, payRate: 500, routeId: 1, needsWeight: true });
  assert.deepEqual(tripRates(slab, "10,001"), { above: true, clientRate: 700, payRate: 600, routeId: 2, needsWeight: true });
  // Linked route but no rate shown (non-office): unknown. Own client rate 0: unknown. Own rate: used.
  assert.equal(tripRates({ unit: "trip", route_id: 1, pay_rate: 5 }).clientRate, null);
  assert.equal(tripRates({ unit: "trip", client_rate: 0, pay_rate: 5 }).clientRate, null);
  // Our pay not set yet (0): pay and profit unknown, client side still counted.
  assert.equal(tripRates({ unit: "trip", client_rate: 100, pay_rate: 0 }).payRate, null);
  assert.deepEqual(tripMoney({ unit: "trip", clientRate: 100, payRate: null, gstPct: 5 }),
    { qty: 1, get: 100, pay: null, gst: null, payTotal: null, profit: null });
  assert.deepEqual(tripRates({ unit: "ton", client_rate: 110, pay_rate: 100 }, 0), { above: false, clientRate: 110, payRate: 100, routeId: null, needsWeight: true });
  assert.equal(sumWeightKg([{ weight_kg: "12000" }, { weight_kg: "" }, { weightKg: "500" }]), 12500);
  console.log("transporters.js: all checks pass");
}
