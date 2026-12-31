import towns from "./towns.js";

// WheelsEye GPS: where our trucks are right now. The key never leaves the server, and never goes in a log (it is part of the link).
// The API only knows "now": no old route, km or diesel. So positions are saved here (gps_points) for stops, arrivals and trip reports.

// People paste the whole link from WheelsEye instead of the key: take the key out of it.
const key = () => {
  const v = String(process.env.WHEELSEYE_API_KEY || "").trim();
  return v.match(/accessToken=([^&\s]+)/)?.[1] || v;
};
export const gpsReady = () => !!key();
export const plate = (s) => String(s || "").toUpperCase().replace(/[^A-Z0-9]/g, "");

// WheelsEye writes some plates with the two letters swapped (MH14BA0001 for MH-14-AB-0001), and keeps a truck's old dead device next to
// the new one. → vehicle id → its newest position. The exact number is matched first; swapped only if no truck of ours has that number.
export function matchGps(list, vehicles) {
  const idOf = new Map(vehicles.map((v) => [plate(v.vehicle_no), v.id]));
  const swap = (p) => p.replace(/^([A-Z]{2}\d{1,2})([A-Z])([A-Z])(\d+)$/, "$1$3$2$4");
  const out = new Map();
  for (const g of list) {
    const id = idOf.get(g.plate) ?? idOf.get(swap(g.plate));
    if (id != null && !(out.get(id)?.at >= g.at)) out.set(id, g);
  }
  return out;
}

let last = { at: 0, list: null };
// Every truck WheelsEye has: [{ plate, no, lat, lng, speed, engine, at (seconds), angle }]. Many screens open = still one call in 8 s.
export function readGps() {
  if (last.list && Date.now() - last.at < 8000) return last.list;
  const list = fetchGps();
  last = { at: Date.now(), list };
  list.catch(() => (last = { at: 0, list: null }));
  return list;
}

async function fetchGps() {
  const base = process.env.WHEELSEYE_URL || "https://api.wheelseye.com/currentLoc"; // WHEELSEYE_URL: tests only
  const out = [];
  for (let page = 0, pages = 1; page < pages && page < 10; page++) {
    let j;
    try {
      const r = await fetch(`${base}?accessToken=${encodeURIComponent(key())}&isLocationReq=false&pageNo=${page}&size=100`, { cache: "no-store", signal: AbortSignal.timeout(12000) });
      if (r.status === 401 || r.status === 403) throw Object.assign(new Error("WheelsEye did not accept the key. Please check WHEELSEYE_API_KEY."), { gps: true });
      j = await r.json();
    } catch (e) {
      throw e.gps ? e : Object.assign(new Error("WheelsEye is not answering right now. Trying again."), { gps: true });
    }
    if (!j?.success || !Array.isArray(j.data?.list)) throw Object.assign(new Error("WheelsEye did not send the trucks. Trying again."), { gps: true });
    pages = Number(j.data.totalPages) || 1;
    for (const g of j.data.list) {
      const [lat, lng, at] = [Number(g.latitude), Number(g.longitude), Number(g.createdDate)];
      if (!(lat > 5 && lat < 38 && lng > 67 && lng < 98 && at > 0)) continue; // 0,0 = the device has no position
      out.push({ plate: plate(g.vehicleNumber), no: g.vehicleNumber, lat, lng, at, speed: Math.max(0, Math.round(Number(g.speed) || 0)), engine: !!g.ignition, angle: Number(g.angle) || 0 });
    }
  }
  return out;
}

export function km(aLat, aLng, bLat, bLng) {
  const r = Math.PI / 180;
  const h = Math.sin(((bLat - aLat) * r) / 2) ** 2 + Math.cos(aLat * r) * Math.cos(bLat * r) * Math.sin(((bLng - aLng) * r) / 2) ** 2;
  return 12742 * Math.asin(Math.sqrt(h));
}

let places;
// "Near Mandideep", "21 km from Bhopal"
export function whereIs(lat, lng) {
  places ||= towns.split(";").map((t) => {
    const [n, a, b] = t.split("|");
    return { name: n.replace("*", ""), big: n.endsWith("*"), lat: +a, lng: +b };
  });
  let near = null, city = null;
  for (const p of places) {
    const d = km(lat, lng, p.lat, p.lng);
    if (!near || d < near.d) near = { name: p.name, d };
    if (p.big && (!city || d < city.d)) city = { name: p.name, d };
  }
  const say = (x) => (x.d < 5 ? `Near ${x.name}` : `${Math.round(x.d)} km from ${x.name}`);
  return { near: say(near), city: city && city.name !== near.name && city.d < 200 ? say(city) : "" };
}

// running / stopped / off. A position older than an hour is not "now", whatever speed it had.
export const OFF_AFTER = 3600;
export const stateOf = (g, now = Date.now() / 1000) => (now - g.at > OFF_AFTER ? "off" : g.speed >= 3 ? "running" : "stopped");

// What to do with a new position, given the truck's last saved row { at, till (seconds), lat, lng }:
// "skip" (nothing new), "stay" (same place: only its end time moves on), "add".
const SAME_KM = 0.15; // a parked GPS wanders up to ~100 m
export function savePlan(prev, g, now = Date.now() / 1000) {
  if (now - g.at > 86400 || g.at > now + 600) return "skip";
  if (!prev) return "add";
  if (g.at <= prev.till) return "skip";
  return km(prev.lat, prev.lng, g.lat, g.lng) < SAME_KM ? "stay" : "add";
}

// ---- Arrivals: did this truck reach the LR's plant? ----
export const PLACE_KM = 1; // how near the plant's pin counts as "there"
const STAND = 20 * 60; // passing the gate is not an arrival
const TOWN_KM = 25, TOWN_STAND = 45 * 60; // plant not known yet: a long stop near the town, only as a question

// One plant is written in many ways (Sriperumbudur / Chennai, Indore / Bajarangpura): same consignee + same PIN code = same plant.
export function placeKey(lr) {
  const to = plate(lr.to_place || lr.to_location); // the real place; To is the rate card's name
  if (lr.om_trip) return `OM|${to}`; // both ends are in one PIN code
  const pin = String(lr.consignee_address || "").match(/(?<!\d)[1-9]\d{5}(?!\d)/g)?.at(-1);
  const who = plate(String(lr.consignee_name || "").replace(/\b(private|pvt|limited|ltd)\b/gi, ""));
  return `${who.slice(0, 12)}|${pin || to}`;
}

export const townOfLr = (lr) => townOf(lr.to_place) || townOf(lr.to_location);
export function townOf(name) {
  const n = plate(name);
  const t = n && towns.split(";").map((x) => x.split("|")).find((x) => plate(x[0]) === n);
  return t ? { lat: +t[1], lng: +t[2] } : null;
}

// stops = this truck's standing rows { at, till, lat, lng }, oldest first; from = when the LR was made (seconds).
// → the first real stop at the plant { at, till, lat, lng, sure } or null. no = stops the office said No to.
export function findArrival(stops, { from, place, town, no = [] }) {
  const target = place || town;
  if (!target) return null;
  const groups = [];
  for (const p of stops) {
    if (km(target.lat, target.lng, p.lat, p.lng) > (place ? PLACE_KM : TOWN_KM)) continue;
    const g = groups.at(-1);
    // Moved a little in the same yard (or the GPS slept) = still the same stop. A town is big: only the very same spot there.
    if (g && p.at - g.till < 7200 && km(g.lat, g.lng, p.lat, p.lng) <= (place ? 2 * PLACE_KM : SAME_KM)) {
      g.till = p.till;
      if (p.till - p.at > g.longest) Object.assign(g, { longest: p.till - p.at, lat: p.lat, lng: p.lng });
    } else groups.push({ at: p.at, till: p.till, lat: p.lat, lng: p.lng, longest: p.till - p.at });
  }
  const g = groups.find((x) => x.at > from && x.till - x.at >= (place ? STAND : TOWN_STAND) && !no.includes(x.at));
  return g ? { at: g.at, till: g.till, lat: g.lat, lng: g.lng, sure: !!place } : null;
}

// ---- Alerts: what the office should hear about one truck, right after a save ----
export const ALERT_KINDS = ["reached", "stop", "gps", "speed"];
export const HOME = { lat: 18.76, lng: 73.86, km: 15 }; // Chakan yards: parked here is normal, and a parked GPS sleeps
const SILENT = 2 * 3600, SPEED_AGAIN = 2 * 3600;

// Settings as saved by the owner, made safe. hours = how long a truck may stand (twice that at night), speed = km/h.
export function alertSettings(s) {
  const num = (v, min, max, usual) => (Number.isInteger(v) && v >= min && v <= max ? v : usual);
  return {
    ids: Array.isArray(s?.ids) ? s.ids.filter(Number.isInteger) : [],
    off: Array.isArray(s?.off) ? ALERT_KINDS.filter((k) => s.off.includes(k)) : [],
    hours: num(s?.hours, 1, 24, 4),
    speed: num(s?.speed, 40, 120, 80),
  };
}

// Did this stop go into the night (10 pm to 6 am, India) for an hour or more? Then the driver may be sleeping.
export function atNight(from, till) {
  for (let day = Math.floor((from + 19800) / 86400) - 1; day * 86400 - 19800 < till; day++) {
    const start = day * 86400 - 19800 + 22 * 3600;
    if (Math.min(till, start + 8 * 3600) - Math.max(from, start) >= 3600) return true;
  }
  return false;
}

// t = { at, till, lat, lng, speed: the last saved row; since: standing in this place from; prev: { till, speed } the row before;
//   lrs: open LRs, newest first [{ id, made, place, town() }]; made: { kind: when its last alert was made }; told: ids of LRs already told as reached }
// → [{ kind, at: when the problem began, lrs }]. One problem = one alert: nothing if this kind was told after the problem began.
export function alertsOf(t, set, now = Date.now() / 1000) {
  const out = [], fresh = now - t.till < OFF_AFTER, near = (p, d) => !!p && km(p.lat, p.lng, t.lat, t.lng) <= d;
  const add = (kind, at, lrs = t.lrs.slice(0, 1)) => !set.off.includes(kind) && !(t.made[kind] > at) && out.push({ kind, at, lrs });
  const here = [{ at: t.since, till: t.till, lat: t.lat, lng: t.lng }];
  const there = fresh ? t.lrs.filter((l) => l.place && !t.told.has(l.id) && findArrival(here, { from: l.made, place: l.place })) : [];
  if (there.length && !set.off.includes("reached")) out.push({ kind: "reached", at: t.since, lrs: there });
  if (t.lrs.length && !near(HOME, HOME.km)) {
    const stood = t.till - t.since;
    // Trucks wait for their turn outside the gate too. Plant not on the map yet: anywhere near its town may be the plant.
    if (fresh && stood >= set.hours * 3600 * (atNight(t.since, t.till) ? 2 : 1) && !t.lrs.some((l) => (l.place ? near(l.place, 3) : near(l.town(), TOWN_KM)))) add("stop", t.since);
    if (now - t.till >= SILENT && now - t.till < 86400) add("gps", t.till);
  }
  if (now - t.at < 900 && t.speed >= set.speed && t.prev?.speed >= set.speed && t.at - t.prev.till < 900) add("speed", now - SPEED_AGAIN);
  return out;
}
