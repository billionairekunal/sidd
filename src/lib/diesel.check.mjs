import assert from "node:assert/strict";
import { fuelQty, dieselTrips, withReceipts, savingAmount, tripForReceipt, oddPrice } from "./diesel.js";

const norms = [
  { id: 1, trip: "Pune to Chennai", destination: "Chennai", axle: "single", diesel_litres: 500 },
  { id: 2, trip: "Pune to Chennai", destination: "Chennai", axle: "multi", diesel_litres: 600 },
];
const lr = (id, d, to, x = {}) => ({ id, lr_date: d, to_location: to, vehicle_id: 1, driver_id: 1, vehicle_type: "MXL", ...x });
const make = (lrs, rows = [], sheets = []) => dieselTrips(lrs, norms, rows, sheets);

const trips = make([lr(1, "2026-12-01", "Chennai"), lr(2, "2026-12-01", "Chennai"), lr(3, "2026-12-04", "Kalyani"), lr(4, "2026-12-08", "Chennai")]);
assert.deepEqual(trips.map((t) => [t.id, t.lr_ids, t.litres]), [[1, [1, 2], 600], [4, [4], 600]], "one allotment per round trip, none for the return load");
assert.equal(make([lr(1, "2026-12-01", "Chennai", { vehicle_type: "SXL" })])[0].litres, 500);
assert.equal(make([lr(1, "2026-12-01", "Chennai")], [], [{ lr_id: 1, diesel_litres: 550 }])[0].litres, 550, "trip sheet wins");
assert.equal(make([lr(1, "2026-12-01", "Chennai")], [{ lr_id: 1, litres: 620 }], [{ lr_id: 1, diesel_litres: 550 }])[0].litres, 620, "office's own number wins");
assert.equal(make([lr(1, "2026-12-01", "Chennai")], [{ lr_id: 1, litres: 0 }]).length, 0, "0 = no diesel trip");

const rec = [{ lr_id: 1, litres: 300.5, fuel_type: "Diesel" }, { lr_id: 2, litres: 199.5, fuel_type: "Diesel" }, { lr_id: 1, litres: 9, fuel_type: "Petrol" }, { lr_id: 4, litres: 10, fuel_type: "Diesel" }];
const t = withReceipts(trips[0], rec);
assert.deepEqual([t.used, t.left, savingAmount(t.left, 90)], [500, 100, 9000]);
assert.equal(savingAmount(-20, 90), 0);
assert.equal(withReceipts({ ...trips[0], row: { closed_on: "x", used: 480 } }, rec).left, 120, "finished trip stays as finished");

assert.equal(tripForReceipt(trips, "2026-12-05").id, 1);
assert.equal(tripForReceipt(trips, "2026-12-09").id, 4);
assert.equal(tripForReceipt(trips, "2026-11-30").id, 1);
assert.equal(tripForReceipt([{ ...trips[0], row: { closed_on: "x" } }, trips[1]], "2026-12-05").id, 4, "never into a finished trip");
assert.equal(tripForReceipt([], "2026-12-05"), null);
assert.deepEqual([oddPrice({ litres: 10, amount: 900 }), oddPrice({ litres: 10, amount: 9000 })], [false, true]);
assert.deepEqual([oddPrice({ litres: 10, amount: 650, fuel_type: "CNG" }), oddPrice({ litres: 10, amount: 650 })], [false, true]);
assert.deepEqual([fuelQty({ litres: 8.456, fuel_type: "CNG" }), fuelQty({ litres: 60 })], ["8.46 kg", "60 L"]);
console.log("diesel: ok");
