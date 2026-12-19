// Self-check for the pay rules: node src/lib/payroll.check.mjs
import assert from "node:assert/strict";
import { tripRate, payrollRow, normFor, monthRange } from "./payroll.js";

// Shivshyam (from the staff sheet): 8,000 + bhatta 2,000 + per-trip rates.
const shiv = { kind: "local_driver", fixed_salary: 8000, bhatta: 2000, default_rate: null };
const shivRates = [
  ["Tata Motor", 500], ["Renault", 400], ["Meriton", 500], ["Tata Autocomp", 400], ["Tata SPD", 400],
  ["Maruti Suzuki", 400], ["Fine Double", 400], ["Fine Single", 200],
].map(([place, rate], i) => ({ id: i + 1, place, rate }));
const lr = (to_location, consignee_name = "") => ({ to_location, consignee_name });

assert.equal(tripRate(lr("Tata Motors, Pimpri"), shiv, shivRates).rate, 500); // "Motors" = "Motor"
assert.equal(tripRate(lr("Chakan", "TATA AUTOCOMP SYSTEMS"), shiv, shivRates).rate, 400); // by consignee
assert.equal(tripRate(lr("Maruti Suzuki Manesar"), shiv, shivRates).rate, 400);
assert.equal(tripRate(lr("Fine single"), shiv, shivRates).rate, 200);
const tata = tripRate(lr("Tata"), shiv, shivRates); // Tata Motor 500 vs Tata Autocomp 400 → unclear
assert.equal(tata.how, "none");
assert.equal(tata.unclear.length, 3);
assert.equal(tripRate(lr("Bhosari"), shiv, shivRates).how, "none");

// Suresh Pandey: "same rate for other companies" → default 400.
const suresh = { kind: "local_driver", fixed_salary: 8000, bhatta: 2000, default_rate: 400 };
const sRates = [{ id: 1, place: "RIPL", rate: 500 }, { id: 2, place: "Isuzu", rate: 400 }];
assert.deepEqual([tripRate(lr("RIPL Chakan"), suresh, sRates).rate, tripRate(lr("Bosch"), suresh, sRates).how], [500, "default"]);

// Returnable LR: only a "… Return" rate of the From place; no default, no full trip rate.
const retRates = [{ id: 1, place: "Nashik Returnable", rate: 200 }, { id: 2, place: "Tata Motor", rate: 500 }];
const ret = (from) => tripRate({ category: "returnable", from_location: from, to_location: "Tata Motor", consignee_name: "Tata" }, suresh, retRates);
assert.deepEqual([ret("Nashik").rate, ret("Nashik").how, ret("Mumbai").rate, ret("Mumbai").how], [200, "rate", 0, "none"]);

// Month: 8,000 + 2,000 + (3 Tata Motors × 500 + 1 Renault × 400) − 1,500 advance + 300 bonus = 10,700
const row = payrollRow(shiv, [lr("Tata Motors"), lr("Tata Motors"), lr("Tata Motors"), lr("Renault")], shivRates, { advance_taken: 1500, adjustment: 300 });
assert.deepEqual([row.tripCount, row.tripPay, row.net], [4, 1900, 10700]);
// Office staff: fixed only. Line driver: trips don't add pay (paid as trip advance).
assert.equal(payrollRow({ kind: "staff", fixed_salary: 25000, bhatta: 0 }, [], []).net, 25000);
assert.equal(payrollRow({ kind: "line_driver", fixed_salary: 0, bhatta: 0 }, [lr("Chennai")], []).net, 0);

// Line trip norms (the yellow sheet): destination + truck axle.
const norms = [
  { id: 1, destination: "Chennai", axle: "single", advance: 8000 },
  { id: 2, destination: "Chennai", axle: "multi", advance: 7000 },
  { id: 3, destination: "Kia", axle: "single", advance: 8000 },
  { id: 4, destination: "Kia", axle: "multi", advance: 7000 },
  { id: 5, destination: "Lucknow", axle: "multi", advance: 11500 },
  { id: 7, destination: "Pithampur", axle: "multi", advance: 8000 },
];
const t = (to_location, vehicle_type) => normFor({ to_location, vehicle_type }, norms)?.advance ?? null;
assert.deepEqual([t("Chennai", "SXL"), t("Chennai", "MXL"), t("Kia Motors", "MXL"), t("Pritampur", "MXL"), t("Lucknow", "MXL"), t("Chennai", ""), t("Nagpur", "MXL")], [8000, 7000, 7000, 8000, 11500, null, null]);

assert.deepEqual(monthRange("2026-02"), ["2026-02-01", "2026-02-28"]);
console.log("payroll rules ok");
