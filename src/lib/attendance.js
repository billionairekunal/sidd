// Office staff attendance rules, shared by the API, the staff phone screen and the office.
// Check: node src/lib/attendance.check.mjs
// Attendance is only shown; it never changes anyone's salary.
import { monthRange } from "./payroll.js";

// from = the day the office first saved its location; nobody is absent before it.
export const DEFAULTS = { places: [], start: "09:30", late: "09:45", end: "18:30", half: 5, off: [0], holidays: [], from: null };

export const MAX_ACCURACY = 100; // metres; a vaguer location can't show if someone is in the office
const SLACK = 50; // GPS is off by some metres indoors: up to this much is allowed over the circle

export const STATUS = {
  present: { label: "Present", short: "P", tone: "bg-emerald-100 text-emerald-800" },
  in: { label: "In office", short: "P", tone: "bg-emerald-100 text-emerald-800" },
  late: { label: "Late", short: "L", tone: "bg-amber-100 text-amber-900" },
  half: { label: "Half day", short: "H", tone: "bg-orange-100 text-orange-900" },
  absent: { label: "Absent", short: "A", tone: "bg-red-100 text-red-800" },
  leave: { label: "Leave", short: "Lv", tone: "bg-sky-100 text-sky-900" },
  fix: { label: "No check-out", short: "?", tone: "bg-violet-100 text-violet-900" },
  wait: { label: "Not yet", short: "", tone: "bg-slate-100 text-slate-700" },
  off: { label: "Weekly off", short: "Off", tone: "bg-slate-100 text-slate-600" },
  holiday: { label: "Holiday", short: "Hol", tone: "bg-slate-100 text-slate-600" },
  none: { label: "—", short: "", tone: "bg-white text-slate-400" },
};
export const MARKS = ["present", "half", "absent", "leave"]; // what the office can set by hand

// Metres between two points on the map.
export function metresBetween(a, b) {
  const rad = (d) => (d * Math.PI) / 180;
  const h = Math.sin(rad(b.lat - a.lat) / 2) ** 2 + Math.cos(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.sin(rad(b.lng - a.lng) / 2) ** 2;
  return 2 * 6371000 * Math.asin(Math.sqrt(Math.min(1, h)));
}
export const metresText = (m) => (m < 1000 ? `${Math.round(m)} metres` : `${(m / 1000).toFixed(1)} km`);

// Is this spot { lat, lng, accuracy } inside any office circle? → { ok, text, place, metres, wait }
export function judge(spot, places) {
  if (!places.length) return { ok: false, text: "The office location is not set yet" };
  if (spot.accuracy > MAX_ACCURACY) return { ok: false, wait: true, text: "Location is weak. Go near a window" };
  const [near] = places
    .map((place) => ({ place, metres: Math.round(metresBetween(spot, place)) }))
    .sort((a, b) => a.metres - a.place.radius - (b.metres - b.place.radius));
  const ok = near.metres - Math.min(spot.accuracy, SLACK) <= near.place.radius;
  return { ok, place: near.place.name, metres: near.metres, text: ok ? `You are at ${near.place.name}` : `You are ${metresText(near.metres)} from ${near.place.name}` };
}

// ---------- Time (stored as UTC text, shown in India time) ----------
const toDate = (utc) => new Date(`${utc.replace(" ", "T")}Z`);
export const hhmmIST = (d = new Date()) => d.toLocaleTimeString("en-GB", { timeZone: "Asia/Kolkata", hour: "2-digit", minute: "2-digit" });
export const clock = (utc) => toDate(utc).toLocaleTimeString("en-US", { timeZone: "Asia/Kolkata", hour: "numeric", minute: "2-digit" });
export const clock12 = (hhmm) => {
  const [h, m] = hhmm.split(":").map(Number);
  return `${h % 12 || 12}:${String(m).padStart(2, "0")} ${h < 12 ? "AM" : "PM"}`;
};
export const minutesIn = (r) => (r?.in_at && r?.out_at ? Math.max(0, Math.round((toDate(r.out_at) - toDate(r.in_at)) / 60000)) : null);
export const hoursText = (min) => `${Math.floor(min / 60)}h ${min % 60}m`;

// ---------- One person's day ----------
// row = the day's attendance (or nothing); from = first day this person is counted; now = { today, time "HH:MM" }
// ponytail: half day / weekly off follow today's rules for old days too; only "late" is saved on the day.
export function dayStatus(row, day, { rules, from, now }) {
  if (row?.mark) return row.mark;
  if (row?.in_at) {
    if (!row.out_at) return day === now.today ? "in" : "fix";
    // Today's check-out may not be the last one, but hours already show what it would be.
    return minutesIn(row) < rules.half * 60 ? "half" : row.late ? "late" : "present";
  }
  if (rules.holidays.some((h) => h.date === day)) return "holiday";
  if (rules.off.includes(new Date(`${day}T00:00:00Z`).getUTCDay())) return "off";
  if (!from || day < from || day > now.today) return "none";
  return day === now.today && now.time < rules.end ? "wait" : "absent";
}

// Every day of a month for one person, with totals.
export function monthOf(person, rows, month, rules, now) {
  const byDay = Object.fromEntries(rows.filter((r) => r.payee_id === person.id).map((r) => [r.day, r]));
  const last = Number(monthRange(month)[1].slice(8));
  const total = { present: 0, late: 0, half: 0, absent: 0, leave: 0, fix: 0 };
  const days = Array.from({ length: last }, (_, i) => {
    const day = `${month}-${String(i + 1).padStart(2, "0")}`;
    const row = byDay[day];
    const status = dayStatus(row, day, { rules, from: person.from, now });
    // Late people and people now in the office are present too.
    if (status === "late" || status === "in") total.present++;
    if (status === "late" || (status === "in" && row.late)) total.late++;
    else if (status in total) total[status]++;
    return { day, row, status };
  });
  return { days, total };
}
