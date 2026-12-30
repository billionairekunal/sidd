// node src/server/gps.check.mjs
import assert from "node:assert/strict";
import { km, savePlan, stateOf, whereIs } from "./gps.js";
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
console.log("gps ok");
