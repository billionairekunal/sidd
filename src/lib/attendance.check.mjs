import assert from "node:assert/strict";
import { DEFAULTS, clock, clock12, dayStatus, hhmmIST, judge, metresBetween, monthOf } from "./attendance.js";

const office = { name: "Office", lat: 18.7, lng: 73.85, radius: 100 };
const at = (m, accuracy = 10) => ({ lat: 18.7 + m / 111195, lng: 73.85, accuracy });
assert.ok(Math.abs(metresBetween(office, at(450)) - 450) < 1);
assert.equal(judge(at(90), [office]).ok, true);
assert.equal(judge(at(140, 10), [office]).ok, false);
assert.equal(judge(at(140, 60), [office]).ok, true); // 50 m of GPS error allowed
assert.equal(judge(at(160, 100), [office]).ok, false); // never more than 50
assert.equal(judge(at(0, 101), [office]).ok, false); // too vague
assert.equal(judge(at(0), []).ok, false);
assert.equal(judge(at(450), [office, { ...office, name: "Yard", lat: at(450).lat }]).place, "Yard");

assert.equal(clock("2026-12-08 04:02:00"), "9:32 AM");
assert.equal(hhmmIST(new Date("2026-12-08T18:31:00Z")), "00:01");
assert.deepEqual([clock12("00:05"), clock12("12:00"), clock12("18:30")], ["12:05 AM", "12:00 PM", "6:30 PM"]);

const rules = { ...DEFAULTS, holidays: [{ date: "2026-12-25", name: "Christmas" }] };
const st = (row, day, time = "12:00", from = "2026-12-01") => dayStatus(row, day, { rules, from, now: { today: "2026-12-08", time } });
const inn = { in_at: "2026-12-08 04:00:00" };
const full = { ...inn, out_at: "2026-12-08 13:00:00" };
assert.equal(st(full, "2026-12-07"), "present");
assert.equal(st({ ...full, late: true }, "2026-12-07"), "late");
assert.equal(st({ ...full, out_at: "2026-12-08 08:59:00", late: true }, "2026-12-07"), "half");
assert.equal(st({ ...full, out_at: "2026-12-08 09:00:00" }, "2026-12-07"), "present"); // exactly 5 hours
assert.equal(st(inn, "2026-12-08"), "in");
assert.equal(st(inn, "2026-12-07"), "fix"); // forgot to check out: never absent
assert.equal(st({ ...inn, mark: "leave" }, "2026-12-07"), "leave"); // the office's word wins
assert.equal(st(null, "2026-12-07"), "absent");
assert.equal(st(null, "2026-12-08"), "wait");
assert.equal(st(null, "2026-12-08", "18:30"), "absent");
assert.equal(st(null, "2026-12-09"), "none");
assert.equal(st(null, "2026-12-06"), "off"); // Sunday
assert.equal(st(full, "2026-12-06"), "present"); // worked on Sunday
assert.equal(st(null, "2026-12-25"), "holiday");
assert.equal(st(null, "2026-12-07", "12:00", "2026-12-08"), "none"); // before the person started
assert.equal(st(null, "2026-12-07", "12:00", null), "none"); // no login

const m = monthOf({ id: 1, from: "2026-12-01" }, [{ ...full, payee_id: 1, day: "2026-12-01", late: true }, { ...full, payee_id: 1, day: "2026-12-02" }, { ...inn, late: true, payee_id: 1, day: "2026-12-08" }, { ...full, payee_id: 2, day: "2026-12-03" }], "2026-12", rules, { today: "2026-12-08", time: "12:00" });
assert.deepEqual(m.total, { present: 3, late: 2, half: 0, absent: 4, leave: 0, fix: 0 });
assert.equal(m.days.length, 31);
console.log("attendance ok");
