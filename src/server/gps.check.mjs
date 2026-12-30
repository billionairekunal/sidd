// node src/server/gps.check.mjs
import assert from "node:assert/strict";
import { alertSettings, alertsOf, atNight, findArrival, km, matchGps, placeKey, savePlan, stateOf, townOf, whereIs } from "./gps.js";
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
const cars = [{ id: 1, vehicle_no: "MH-14-AB-0001" }, { id: 2, vehicle_no: "MH-14-CD-1" }, { id: 3, vehicle_no: "MH-14-DC-1" }];
const m = matchGps([{ plate: "MH14BA0001", at: 9 }, { plate: "MH14AB0001", at: 2 }, { plate: "MH14CD1", at: 5 }, { plate: "MH14DC1", at: 7 }, { plate: "MH14ZZ9", at: 7 }], cars);
assert.deepEqual([...m].map(([id, g]) => [id, g.at]), [[1, 9], [2, 5], [3, 7]]); // newest device wins; AB and BA stay two trucks

// Alerts. noon = 12:00 in India.
const noon = Math.floor((now + 19800) / 86400) * 86400 - 19800 + 43200, H = 3600, set = alertSettings({});
assert.deepEqual(set, { ids: [], off: [], hours: 4, speed: 80 });
assert.deepEqual(alertSettings({ hours: 0, speed: "90", off: ["stop", "x"], ids: [1, "2"] }), { ids: [1], off: ["stop"], hours: 4, speed: 80 });
assert.deepEqual([atNight(noon, noon + 10 * H), atNight(noon, noon + 11 * H), atNight(noon - 11 * H, noon), atNight(noon - 6 * H, noon)], [false, true, true, false]);
const road = { lat: 21.04, lng: 74.78 }, job = { id: 7, made: noon - 99 * H, place, town: () => null };
const kinds = (x, o = {}, at = noon) => alertsOf({ at: at - 60, till: at - 60, since: at - 60, speed: 0, ...road, lrs: [job], made: {}, told: new Set(), ...x }, { ...set, ...o }, at).map((a) => a.kind);
const five = { since: noon - 5 * H };
assert.deepEqual(kinds(five), ["stop"]);
assert.deepEqual(kinds({ since: noon - 3 * H }), []);
assert.deepEqual(kinds({ since: noon - 3 * H }, { hours: 2 }), ["stop"]);
assert.deepEqual(kinds({ since: noon - 7 * H - 120 }), []); // from 5 am: 1 hour of night, so 8 hours
assert.deepEqual(kinds({ since: noon - 9 * H }), ["stop"]);
assert.deepEqual(kinds({ ...five, made: { stop: noon - H } }), []); // told already
assert.deepEqual(kinds({ ...five, made: { stop: noon - 6 * H } }), ["stop"]); // that was another stop
assert.deepEqual(kinds({ ...five, lrs: [] }), []);
assert.deepEqual(kinds({ ...five, lat: 18.72, lng: 73.85 }), []); // home
assert.deepEqual(kinds(five, { off: ["stop"] }), []);
assert.deepEqual(kinds({ ...five, lrs: [{ ...job, place: null, town: () => ({ lat: 21.1, lng: 74.8 }) }] }), []); // near the town of a plant we don't know
assert.deepEqual(kinds({ ...five, ...place }), ["reached"]);
assert.deepEqual(kinds({ ...five, ...place, told: new Set([7]) }), []);
assert.deepEqual(kinds({ since: noon - 600, ...place }), []); // only passing
assert.deepEqual(kinds({ till: noon - 3 * H, since: noon - 9 * H }), ["gps"]);
assert.deepEqual(kinds({ till: noon - 3 * H, made: { gps: noon - H } }), []);
assert.deepEqual(kinds({ till: noon - 30 * H }), []); // dead for long
const fast = { speed: 84, prev: { till: noon - 360, speed: 80 } };
assert.deepEqual(kinds(fast), ["speed"]);
assert.deepEqual(kinds({ ...fast, prev: { till: noon - 360, speed: 70 } }), []);
assert.deepEqual(kinds({ ...fast, made: { speed: noon - H } }), []);
assert.deepEqual(kinds(fast, { speed: 85 }), []);
console.log("gps ok");
