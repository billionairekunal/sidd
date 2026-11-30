// Self-check for the billing rules: node src/lib/billing.check.mjs
import assert from "node:assert/strict";
import { fortnight, previousFortnight, clientKey, norm, matchRoute, axleOf, billTotals, returnable } from "./billing.js";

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

assert.deepEqual(returnable(9, 0), { counted: 9, paid: 2, carryOut: 1 });
assert.deepEqual(returnable(3, 1), { counted: 4, paid: 1, carryOut: 0 });
assert.deepEqual(returnable(2, 0), { counted: 2, paid: 0, carryOut: 2 });

console.log("billing rules ok");
