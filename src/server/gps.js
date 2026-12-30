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
