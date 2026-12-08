import assert from "node:assert/strict";
import { cleanFace, faceDistance, matchFace, nextFace, startFace } from "./face.js";

const v = (x) => Array(128).fill(x);
assert.ok(Math.abs(faceDistance(v(0), v(0.05)) - 0.5657) < 0.001);
assert.equal(cleanFace([v(0.1)]), null);
assert.equal(cleanFace([v(0.1), v(0.1).slice(1)]), null);
assert.equal(cleanFace([v(0.1), v("0.1")]), null);
assert.equal(cleanFace([v(0.1), v(NaN)]), null);
assert.equal(cleanFace([v(0.1), v(0.12345678)])[1][0], 0.1235);
assert.ok(matchFace([v(0), v(0.05)], [v(0)]) > 0.5); // one sample of another person spoils it
assert.ok(matchFace([v(0), v(0.05)], [v(0), v(0.05)]) === 0);

const see = (turn, now, x) => ({ faces: 1, size: 0.4, turn, now, ...x });
const run = (side, list) => list.reduce((a, x) => { const s = nextFace(a.s, x); return { s, shots: a.shots + s.shoot }; }, { s: startFace(side), shots: 0 });
let r = run(1, [see(0, 0), see(0, 100), see(0.1, 200), see(0.2, 300), see(0.05, 400), see(0, 500)]);
assert.deepEqual([r.s.stage, r.shots], [3, 2]); // straight, turn, straight = done
r = run(1, [see(0, 0), see(0, 100), see(-0.3, 200), see(0, 300), see(0, 400)]);
assert.deepEqual([r.s.stage, r.shots], [1, 1]); // wrong side
assert.match(r.s.say, /left/);
assert.equal(run(-1, [see(0, 0), see(0, 100), see(-0.3, 200)]).s.stage, 2);
assert.equal(run(1, [see(0, 0), see(0, 100), see(0, 300, { faces: 0 })]).s.stage, 1); // a blink of the detector
assert.equal(run(1, [see(0, 0), see(0, 100), see(0, 1300, { faces: 0 })]).s.stage, 0); // gone: start again
assert.equal(run(1, [see(0, 0), see(0, 100, { faces: 2 }), see(0, 200)]).shots, 0);
assert.equal(run(1, [see(0, 0, { size: 0.1 }), see(0, 100, { size: 0.1 })]).s.say, "Come closer");
console.log("face ok");
