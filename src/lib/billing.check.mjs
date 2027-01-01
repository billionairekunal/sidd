// Self-check for the billing rules: node src/lib/billing.check.mjs
import assert from "node:assert/strict";
import { matchBack, routesFor, localReturns, fortnight, previousFortnight, clientKey, norm, matchRoute, axleOf, billTotals, groupLines, returnLines, returnTrips, onCard, routeOfLr, tripMoney } from "./billing.js";

assert.deepEqual([fortnight("2026-11", 1).start, fortnight("2026-11", 1).end], ["2026-11-01", "2026-11-15"]);
assert.equal(fortnight("2026-11", 2).end, "2026-11-30");
assert.equal(fortnight("2028-02", 2).end, "2028-02-29"); // leap year
assert.equal(fortnight("2026-12", 2).end, "2026-12-31");
assert.equal(previousFortnight("2026-01", 1).start, "2025-12-16");
assert.equal(previousFortnight("2026-11", 2).start, "2026-11-01");

assert.ok(norm("KALYANI MAXION WHEELS PVT LTD").startsWith(clientKey("Kalyani Maxion Wheels")));
assert.ok(norm("Kalyani Marion Wheels").startsWith(clientKey("Kalyani Maxion Wheels")));

// Kalyani's real rate card (names as on the rate sheet).
const R = (id, from_location, to_location, axle = null) => ({ id, from_location, to_location, axle });
const routes = [
  R(1, "Kalyani", "M & M Mumbai"), R(2, "Kalyani", "M & M Chakan"), R(3, "Kalyani", "M & M Chakan Nashik"),
  R(4, "Kalyani", "Tata Motors INDICA"), R(5, "Kalyani", "Pritampur"), R(6, "Pritampur", "Kalyani"),
  R(7, "Bhopal", "Kalyani"), R(8, "Kalyani", "Kia", "multi"), R(9, "Kalyani", "Kia", "single"),
  R(10, "Kia", "Kalyani (Returnable 32 FT)"), R(11, "Kalyani", "Om Logistics multi truck plant"), R(12, "Kalyani", "Om Logistics ODC"),
];
const m = (from_location, to_location, vehicle_type) => matchRoute({ from_location, to_location, vehicle_type }, routes)?.id ?? null;
assert.equal(m("chakan", "Mahindra Mumbai"), 1);
assert.equal(m("Kalyani", "M&M Mumbai"), 1);
assert.equal(m("chakan", "mahindra nashik"), 3); // ⊂ "M & M Chakan Nashik"
assert.equal(m("chakan", "M&M Chakan Nashik plant"), 3); // best match beats "M & M Chakan"
assert.equal(m("chakan", "M & M Chakan"), 2);
assert.equal(m("chakan", "Mahindra"), null); // which plant? office picks
assert.equal(m("Kalyani", "Pithampur"), 5); // spelling folded
assert.equal(m("Pithampur", "Kalyani"), 6); // back to Kalyani: origin decides
assert.equal(m("Bhopal", "kalyani"), 7);
assert.equal(m("Kalyani", "Kia Motors", "MXL"), 8); // axle from the truck type
assert.equal(m("Kalyani", "Kia", "SXL"), 9);
assert.equal(m("Kalyani", "Kia", ""), null); // unknown truck → office picks
assert.equal(m("Kia", "Kalyani", "SXL"), 10);
assert.equal(m("chakan", "Om Logistics"), null); // two Om Logistics rates
assert.equal(m("chakan", "Tata Motors Pimpri"), null); // "Pimpri" isn't on the rate card name
assert.equal(m("chakan", "Tata Motors"), 4);
assert.equal(m("chakan", "Delhi"), null);
assert.equal(axleOf("MXL"), "multi");
assert.equal(axleOf("SXL"), "single");

// The paper bill: 4 trips × 47,500, IGST 18% (Tamil Nadu client) = 2,24,200.
assert.deepEqual(billTotals([{ qty: 4, rate: 47500 }], 18, "33AACCG5453E1ZY"), {
  subtotal: 190000, cgst: 0, sgst: 0, igst: 34200, inter: true, total: 224200,
});
const mh = billTotals([{ qty: 1, rate: 1001 }], 18, null); // no GSTIN → Maharashtra → CGST + SGST
assert.equal(mh.cgst + mh.sgst, 180.18);
assert.equal(mh.total, 1181.18);

// Kalyani's real bills (Excel, Nov / Oct 2026) rebuilt from trips — totals must match to the rupee.
const KGST = null; // Kalyani GSTIN 27… = Maharashtra → CGST 9% + SGST 9%
const rt = (id, to, rate, extra = {}) => ({ id, from_location: "Kalyani", to_location: to, rate, mathadi: 0, ...extra });
const mumbai = rt(1, "M & M Mumbai", 13550, { returnable: true, return_rate: 13550 });
const nashik = rt(3, "M & M Chakan Nashik", 13500, { returnable: true, return_rate: 13500, mathadi: 2800 });
const tata = rt(4, "Tata Motors INDICA", 3500, { mathadi: 1500, mathadi_label: "Unloading" });
const kiaM = rt(14, "Kia", 62000, { axle: "multi" });
const kiaS = rt(15, "Kia", 46000, { axle: "single" });
const kiaR = { id: 16, from_location: "Kia", to_location: "Kalyani (Returnable 32 FT)", rate: 32600, mathadi: 0 };
const trips = (route, n) => Array.from({ length: n }, () => ({ route }));
const total = (lines) => billTotals(lines, 18, KGST);

// 3152: Mumbai 16 × 13,550 + Nashik 1 × 13,500 + Mathadi 1 × 2,800 = 2,33,100 → 2,75,058
const b3152 = groupLines([...trips(mumbai, 16), ...trips(nashik, 1)]);
assert.deepEqual(b3152.map((l) => [l.qty, l.rate]), [[16, 13550], [1, 13500], [1, 2800]]);
assert.deepEqual([total(b3152).subtotal, total(b3152).cgst, total(b3152).total], [233100, 20979, 275058]);
// 3153: return trips Mumbai 16 ÷ 4 = 4, Nashik 1 ÷ 4 = 0.25 → 57,575 → 67,938.50
const b3153 = returnLines([...trips(mumbai, 16), ...trips(nashik, 1)]);
assert.deepEqual(b3153.map((l) => [l.qty, l.rate]), [[4, 13550], [0.25, 13500]]);
assert.deepEqual([total(b3153).subtotal, total(b3153).total], [57575, 67938.5]);
// 3141 (Oct): 15 Mumbai trips → 3.75 return trips → 50,812.50 → 59,958.75
assert.deepEqual([returnTrips(15), total(returnLines(trips(mumbai, 15))).total], [3.75, 59958.75]);
// 3155: Tata Indica 20 × 3,500 + Unloading 20 × 1,500 = 1,00,000 → 1,18,000
const b3155 = groupLines(trips(tata, 20));
assert.equal(b3155[1].particulars.startsWith("Unloading"), true);
assert.deepEqual([total(b3155).subtotal, total(b3155).total], [100000, 118000]);
// 3159: Kia Multi 12 × 62,000 + Single 9 × 46,000 + Kia→Kalyani 8 × 32,600 = 14,18,800 → 16,74,184
const b3159 = groupLines([...trips(kiaS, 9), ...trips(kiaR, 8), ...trips(kiaM, 12)]);
assert.deepEqual(b3159.map((l) => l.qty), [12, 9, 8]); // route order, not trip order
assert.deepEqual([total(b3159).subtotal, total(b3159).cgst, total(b3159).total], [1418800, 127692, 1674184]);

// Returnable LR: only routes that come back to the client, found by the From place.
const rr = [
  { id: 1, from_location: "Acme", to_location: "Chennai", axle: "multi" },
  { id: 2, from_location: "Chennai", to_location: "Acme (Returnable)" },
  { id: 3, from_location: "Acme", to_location: "X Chakan" },
];
const back = (from, to) => matchBack({ from_location: from, to_location: to }, rr, "Acme Wheels")?.id ?? null;
assert.deepEqual([back("Chennai", "Chakan"), back("Nashik", "Chakan"), back("Chakan", "Chennai")], [2, null, null]);


// Local LRs list the Local routes, Line LRs the rest without the return loads.
const all = [...rr, { id: 4, from_location: "Acme", to_location: "Mumbai", is_local: true, returnable: true }, { id: 5, from_location: "Acme Chennai", to_location: "Acme Pune" }];
const ids = (l) => l.map((r) => r.id);
assert.deepEqual([ids(routesFor(all, true, "Acme Wheels")), ids(routesFor(all, false, "Acme Wheels"))], [[4], [1, 3, 5]]);
assert.deepEqual(localReturns(all), [{ id: 4, from_location: "Mumbai", to_location: "Acme" }]);

// From / To = the card's names, the real place stays small; card names standing there before are not places.
const card = { from_location: "Acme", to_location: "Chennai" };
const f1 = { fromLocation: "Pune", toLocation: "Sriperumbudur", fromPlace: "", toPlace: "" };
const on1 = onCard(f1, card);
assert.deepEqual(on1, { fromLocation: "Acme", toLocation: "Chennai", fromPlace: "Pune", toPlace: "Sriperumbudur" });
assert.deepEqual(onCard(on1, { from_location: "Acme", to_location: "Kia (Returnable 32 FT)" }, on1), { fromLocation: "Acme", toLocation: "Kia", fromPlace: "Pune", toPlace: "Sriperumbudur" });
assert.deepEqual(onCard({ fromLocation: "ACME", toLocation: "Chennai" }, card), { fromLocation: "Acme", toLocation: "Chennai", fromPlace: "", toPlace: "" });

// Trip revenue: LR by LR it makes the same money as the bills.
{
  const A = { id: 1, from_location: "Acme", to_location: "North", rate: 1000, mathadi: 150, returnable: true, return_rate: 900 };
  const B = { id: 2, from_location: "Acme", to_location: "South", rate: 500.5, mathadi: 0, returnable: false };
  const trips = [A, B, A, A, B].map((route) => ({ route }));
  const bills = billTotals(groupLines(trips), 0).subtotal + billTotals(returnLines(trips), 0).subtotal;
  assert.equal(trips.reduce((n, t) => n + tripMoney(t.route).total, 0), bills);
  assert.equal(routeOfLr({ route_id: 2, to_location: "North" }, [A, B], "Acme"), B);
  assert.equal(routeOfLr({ route_id: 9, from_location: "Acme", to_location: "North" }, [A, B], "Acme"), A);
}
console.log("billing rules ok");
