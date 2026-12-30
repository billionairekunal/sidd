// node src/server/gps.check.mjs
import assert from "node:assert/strict";
import { findArrival, km, matchGps, placeKey, savePlan, stateOf, townOf, whereIs } from "./gps.js";
const now = 1_800_000_000, g = (x) => ({ lat: 18.76, lng: 73.86, speed: 0, engine: false, at: now - 60, ...x });
assert.equal(Math.round(km(18.52, 73.85, 13.08, 80.27)), 915); // Pune to Chennai, straight line
assert.deepEqual([stateOf(g({ speed: 40 }), now), stateOf(g(), now), stateOf(g({ speed: 40, at: now - 7200 }), now)], ["running", "stopped", "off"]);
const prev = { at: now - 900, till: now - 180, lat: 18.76, lng: 73.86 };
assert.equal(savePlan(null, g(), now), "add");
assert.equal(savePlan(prev, g({ at: prev.till }), now), "skip"); // the same position again
assert.equal(savePlan(prev, g({ lat: 18.7605 }), now), "stay");
assert.equal(savePlan(prev, g({ lat: 18.77 }), now), "add");
assert.equal(savePlan(null, g({ at: now - 200 * 86400 }), now), "skip"); // a dead GPS must not look like a visit
assert.equal(whereIs(18.76, 73.86).near, "Near Chakan");
assert.match(whereIs(23.133, 77.551).city, /km from Bhopal/);

const lr = { consignee_name: "Demo Wheels Pvt Ltd", consignee_address: "Plot 1234567, Tandalam 602105", to_location: "Chennai" };
assert.equal(placeKey(lr), placeKey({ ...lr, consignee_name: "DEMO WHEELS PRIVATE LIMITED", to_location: "Sriperumbudur" }));
assert.notEqual(placeKey({ ...lr, om_trip: "out" }), placeKey({ ...lr, om_trip: "back", to_location: "Kalyani" }));
assert.ok(townOf("sriperumbudur") && !townOf("Nowhere Plant") && !townOf(""));
const place = { lat: 13.02, lng: 80.02 }, stop = (at, min, x = {}) => ({ at, till: at + min * 60, ...place, ...x }), from = 1000;
const hit = (stops, o = {}) => findArrival(stops, { from, place, ...o });
assert.equal(hit([stop(2000, 5)]), null); // only passed the gate
assert.equal(hit([stop(900, 60)]), null); // stood there before the LR was made
assert.equal(hit([stop(2000, 60, { lat: 13.05 })]), null); // 3 km away
assert.deepEqual([hit([stop(2000, 12), stop(3000, 12, { lat: 13.023 })])].map((h) => [h.at, h.till, h.sure]), [[2000, 3720, true]]); // moved in the yard
assert.equal(hit([stop(2000, 60), stop(90000, 60)], { no: [2000] }).at, 90000);
assert.equal(findArrival([stop(2000, 60)], { from, town: townOf("Sriperumbudur") }).sure, false);
assert.equal(findArrival([stop(2000, 30)], { from, town: townOf("Sriperumbudur") }), null);
assert.equal(findArrival([stop(2000, 60)], { from }), null);
const cars = [{ id: 1, vehicle_no: "MH-14-HU-5234" }, { id: 2, vehicle_no: "MH-14-AB-1" }, { id: 3, vehicle_no: "MH-14-BA-1" }];
const m = matchGps([{ plate: "MH14UH5234", at: 9 }, { plate: "MH14HU5234", at: 2 }, { plate: "MH14AB1", at: 5 }, { plate: "MH14BA1", at: 7 }, { plate: "MH14ZZ9", at: 7 }], cars);
assert.deepEqual([...m].map(([id, g]) => [id, g.at]), [[1, 9], [2, 5], [3, 7]]); // newest device wins; AB and BA stay two trucks
console.log("gps ok");
