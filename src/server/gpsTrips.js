// Trip Report: one truck's LRs + its saved GPS points → round trips (home → plant → home). Only rules here; routes/gpsTrips.js reads and saves.
// Check: node src/server/gps.check.mjs
import { HOME, atNight, findArrival, km, whereIs } from "./gps.js";

const HOUR = 3600, DAY = 86400;
const FAR = 100; // km from home: now it is surely on its trip (a truck may go to a nearby yard and pass home again)
const STOP = 15 * 60; // a stop shorter than this is traffic or tea
const SILENT = 30 * 60; // no position for this long while it moved
// Points are ~5 minutes apart and roads bend: straight lines were 7% short of the trucks' own speeds (31 Dec 2026, 1,200 pieces). A long hole bends more.
const BEND = 1.07, BEND_HOLE = 1.25;

const dist = (p) => km(HOME.lat, HOME.lng, p.lat, p.lng);
const atHome = (p) => dist(p) <= HOME.km;

// From when does an LR's truck work on it? { from } | { from, part: the record starts here, already on the road } | { wait: still coming home from the
// last trip } | { none: no GPS then }
function startOf(made, pts) {
  let i = pts.findIndex((p) => p.till >= made);
  if (i < 0) i = pts.at(-1)?.till > made - 3 * HOUR ? pts.length - 1 : -1; // an LR made just now
  if (i < 0) return { none: true };
  const p = pts[i], before = pts[i - 1];
  const known = p.at <= made + 2 * HOUR || before?.till >= made - DAY;
  if (atHome(p)) return known || p.at - made <= DAY ? { from: made } : { none: true };
  if (!known) return { from: made, part: p.at };
  // On the road already: either the LR was made a little after it left, or it is still coming back from the last trip.
  const left = pts.slice(0, i).findLast((x) => x.till > made - 12 * HOUR && atHome(x));
  if (left) return { from: left.at };
  const home = pts.slice(i).find(atHome);
  return home ? { from: home.at } : { wait: true };
}

// LRs of one truck, oldest first → trips. LRs of one day, or made before the truck left, go together. A return load belongs to the trip that brings it.
function group(lrs, pts) {
  const trips = [];
  for (const l of lrs) {
    const cur = trips.at(-1);
    if (l.category === "returnable") {
      if (cur && !cur.alone && l.made - cur.made < 12 * DAY) cur.back.push(l);
      else trips.push({ made: l.made, out: [], back: [l], alone: true, start: { none: true } });
      continue;
    }
    const start = startOf(l.made, pts), a = cur?.start;
    const waiting = a?.wait ? start.wait : a?.from && !a.part && start.from && !start.part && l.made - cur.made < 4 * DAY && !pts.some((p) => p.at >= a.from && p.at < l.made && dist(p) > FAR);
    if (cur && !cur.alone && (cur.out[0].lr_date === l.lr_date || waiting)) cur.out.push(l);
    else trips.push({ made: l.made, out: [l], back: [], start });
  }
  return trips;
}

export function roadKm(pts, from = -Infinity, to = Infinity) {
  let sum = 0;
  for (let i = 1; i < pts.length; i++) {
    const [a, b] = [pts[i - 1], pts[i]];
    if (b.at <= from || b.at > to) continue;
    const d = km(a.lat, a.lng, b.lat, b.lng);
    sum += d * (b.at - a.till > SILENT ? BEND_HOLE : BEND);
  }
  return Math.round(sum);
}

const standing = (p) => p.speed < 5 || p.till - p.at >= 900;
// Rows of one place → one stop. A parked GPS may sleep for hours, so the same place after a hole is still the same stop.
function stopsOf(pts) {
  const out = [];
  let open = null;
  for (const p of pts) {
    if (open && km(open.lat, open.lng, p.lat, p.lng) <= 0.5) open.till = p.till;
    else out.push((open = { at: p.at, till: p.till, lat: p.lat, lng: p.lng }));
  }
  return out.filter((s) => s.till - s.at >= STOP);
}

// lrs = one truck's LRs, oldest first: { id, lr_no, lr_date, made, category, to, place, town }; nos = stops the office said "not reached" to.
// → [{ ids, out, back, state, ended, left, turn, home, km, ... }], oldest first. ended = it will not change any more.
export function tripsOf(lrs, rows, nos = []) {
  // A GPS sometimes jumps far away for one position: no truck does 150 km/h there and back.
  const wild = (a, b) => a && b && km(a.lat, a.lng, b.lat, b.lng) > 5 + (150 * Math.max(0, b.at - a.till)) / HOUR;
  const pts = rows.filter((p, i) => !(wild(rows[i - 1], p) && wild(p, rows[i + 1])));
  const trips = group(lrs, pts);
  return trips.map((t, i) => {
    const lead = t.out[0] || t.back[0], lrs = [...t.out, ...t.back];
    const base = {
      id: lead.id, ids: lrs.map((l) => l.id), made: t.made, date: lead.lr_date, driver: lead.driver || null,
      lrs: lrs.map((l) => ({ id: l.id, lr_no: l.lr_no, from: l.from, to: l.to, ret: l.category === "returnable" })),
    };
    const next = trips.slice(i + 1).find((n) => !n.alone);
    const end = !next || next.start.wait ? Infinity : next.start.from ?? next.made;
    const none = { ...base, state: "none", ended: t.alone || end < Infinity };
    if (t.start.wait) return { ...base, state: "home", ended: false };
    if (t.start.none) return none;
    const w = pts.filter((p) => p.till >= t.start.from && p.at <= end);
    if (!w.length) return pts.length && end === Infinity ? { ...base, state: "home", ended: false } : none;

    const { part } = t.start;
    let far = part ? 0 : w.findIndex((p) => dist(p) > FAR);
    if (far < 0 && !atHome(w.at(-1))) far = w.length - 1; // just left
    if (far < 0) return { ...base, state: "home", ended: end < Infinity };
    const was = part ? -1 : w.slice(0, far).findLastIndex(atHome);
    const left = part ? null : was >= 0 ? w[was].till : w[0].at;
    let run = w.slice(Math.max(was, 0));
    const b = run.findIndex((p, j) => j > far - Math.max(was, 0) && atHome(p));
    const home = b < 0 ? null : run[b].at;
    if (b >= 0) run = run.slice(0, b + 1);
    const last = run.at(-1), first = left ?? run[0].at;

    const still = run.filter((p) => standing(p) && p.at > (left ?? 0));
    const reach = (l) => {
      const no = nos.filter((n) => n.lr_id === l.id).map((n) => n.at);
      if (l.place) return findArrival(still, { from: (left ?? t.start.from) - 1, place: l.place, no });
      // Plant not on the map yet: the longest stop near its town (or near the far end of the trip). A tea or night stop on the way in must not
      // count, so only once the truck has turned back, or while it stands there.
      if (!l.town && part) return null;
      const goal = l.town || run.reduce((m, p) => (dist(p) > dist(m) ? p : m));
      const s = stopsOf(still).filter((x) => km(x.lat, x.lng, goal.lat, goal.lng) <= 25 && x.till - x.at >= 45 * 60 && !no.includes(x.at)).sort((x, y) => y.till - y.at - (x.till - x.at))[0];
      return s && (dist(goal) - dist(last) >= 80 || (l.town && last.till <= s.till)) ? { ...s, sure: false } : null;
    };
    const out = t.out.map((l) => {
      const a = reach(l);
      return { id: l.id, lr_no: l.lr_no, to: l.to, at: a?.at ?? null, till: a?.till ?? null, sure: a?.sure ?? null, lat: a?.lat, lng: a?.lng };
    });
    const got = out.filter((l) => l.at), turn = got.length ? got.reduce((m, l) => (l.at > m.at ? l : m)) : null;
    const place = (s) => ({ ...s, near: whereIs(s.lat, s.lng).near });
    const road = run.filter((p) => p.at >= first && p.at !== home);
    const stops = stopsOf(road).filter((s) => !got.some((l) => s.at <= l.till && s.till >= l.at)).map((s) => ({ ...place(s), night: atNight(s.at, s.till) }));
    const holes = [];
    for (let j = 1; j < run.length; j++) {
      const [a, c] = [run[j - 1], run[j]];
      if (c.at - a.till > SILENT && km(a.lat, a.lng, c.lat, c.lng) > 0.5) holes.push({ ...place({ at: a.till, till: c.at, lat: a.lat, lng: a.lng }), km: roadKm([a, c]) });
    }
    const top = road.reduce((m, p) => (p.speed > (m?.speed || 0) ? p : m), null);
    const sum = (list) => list.reduce((s, x) => s + x.till - x.at, 0);
    return {
      ...base,
      state: home || end < Infinity ? "done" : turn ? (last.till <= turn.till ? "plant" : "back") : part ? "road" : "going",
      ended: !!home || end < Infinity,
      part: part || null, left, home, out,
      turn: turn && { id: turn.id, at: turn.at, till: turn.till, sure: turn.sure },
      km: roadKm(run), km_out: turn && !part ? roadKm(run, -Infinity, turn.at) : null, km_back: turn && home ? roadKm(run, turn.till) : null,
      stood: sum(stops), silent: sum(holes), top: top && { speed: top.speed, at: top.at, near: whereIs(top.lat, top.lng).near },
      first, last: { at: last.till, near: whereIs(last.lat, last.lng).near }, stops, holes,
    };
  });
}
