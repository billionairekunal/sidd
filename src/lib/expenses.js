// Expense categories and the keyword rules that guess one from "paid to" + "reason".
// First match wins, so the order matters (e.g. "vinsum mathadi" → Mathadi, "fastag recharge" → FASTag).
// Words come from the real expense sheet (English, short forms and Marathi).
export const CATEGORIES = [
  { key: "RTO & Papers", words: ["rto", "insurance", "permit", "puc", "fitness", "passing", "road tax", "transport commi"] },
  { key: "FASTag & Toll", words: ["fastag", "toll"] },
  { key: "Maintenance & Repairs", words: ["maint", "repair", "tyre", "tire", "grees", "grease", "washing", "puncture", "battery", "service", "automobile", "auto pvt", "auto parts", "parts", "spare", "gabriel", "oil change", "fait", "welding", "engine", "fabrication", "camera", "garage", "mechanic", "clutch", "brake", "denting", "cng work"] },
  { key: "Diesel & Fuel", words: ["diesel", "disel", "deisel", "डिझेल", "petrol", "bpcl", "bharat petroleum", "hpcl", "indian oil", "fuel", "dattaguru", "add blue", "adblue", "add blu"] },
  { key: "Mathadi & Loading", words: ["mathadi", "mathdi", "mathad", "माथाडी", "vinsum", "unloading", "loading", "hamali", "forklift", "operator", "oprator"] },
  { key: "Personal & Owner", words: ["self", "bhishi", "sweets", "mango", "uria", "urea", "construct", "consruction"] },
  { key: "Trip Payment", words: ["bix", "blx", "bslx", "pod", "trip", "bhada", "bhade", "freight", "logistics", "transport", "payment"] },
  { key: "Driver Payment", words: ["advance", "adv", "आडवांस", "ऍडव्हान्स", "अॅडव्हान्स", "driver"] },
  { key: "Salary", words: ["salary", "pagar", "wages", "cleaner"] },
  { key: "GPS & Office", words: ["office", "curior", "courier", "stationery", "light bill", "electricity", "rent", "recharge", "gps", "vltd", "wheelseye", "tea"] },
  { key: "Other", words: [] },
];
export const CATEGORY_KEYS = CATEGORIES.map((c) => c.key);

const hasWord = (text, w) => new RegExp(`(^|[^a-z])${w.replace(/ /g, "\\s*")}`).test(text);

export function guessCategory(paidTo = "", reason = "") {
  const text = `${paidTo} ${reason}`.toLowerCase();
  const hit = CATEGORIES.find((c) => c.words.some((w) => hasWord(text, w)))?.key;
  if (hit) return hit;
  // "vishal 1238", "5189 kedar": a person named with a truck number is that truck's driver.
  return /(^|\D)\d{3,4}(\D|$)/.test(paidTo) ? "Driver Payment" : "Other";
}

// "1238", "kq 851", "0851" in the text → the one vehicle whose number ends with those 4 digits.
// No guess when two trucks share the digits (e.g. EM-0752 and KQ-0752).
export function guessVehicle(text = "", vehicles = []) {
  for (const m of text.matchAll(/(?<!\d)(\d{3,4})(?!\d)/g)) {
    const digits = m[1].padStart(4, "0");
    const hits = vehicles.filter((v) => v.vehicle_no.replace(/\D/g, "").endsWith(digits));
    if (hits.length === 1) return hits[0];
  }
  return null;
}

export const rupees = (n) =>
  `₹${Number(n || 0).toLocaleString("en-IN", { maximumFractionDigits: 2 })}`;

// One colour per category (chips, bars, truck split).
export const CAT_COLOR = {
  "Diesel & Fuel": "#ea580c",
  "Mathadi & Loading": "#7c3aed",
  "Driver Payment": "#2563eb",
  "Trip Payment": "#0d9488",
  "Maintenance & Repairs": "#0891b2",
  "FASTag & Toll": "#16a34a",
  "RTO & Papers": "#db2777",
  Salary: "#ca8a04",
  "GPS & Office": "#475569",
  "Personal & Owner": "#9333ea",
  Other: "#94a3b8",
};
export const catColor = (c) => CAT_COLOR[c] || CAT_COLOR.Other;

export const sumAmount = (list) => list.reduce((s, r) => s + r.amount, 0);
export const groupSum = (rows, keyOf) => {
  const map = new Map();
  for (const r of rows) {
    const k = keyOf(r);
    const g = map.get(k) || { key: k, total: 0, count: 0, last: "", cats: {} };
    g.total += r.amount;
    g.count += 1;
    if (r.exp_date > g.last) g.last = r.exp_date;
    g.cats[r.category] = (g.cats[r.category] || 0) + r.amount;
    map.set(k, g);
  }
  return [...map.values()].sort((a, b) => b.total - a.total);
};

// Payments the owner should ask about: [{ key, title, why, rows }], only the kinds that have some.
// They are hints, not proof. Bills are asked for from BILL_FROM rupees.
const BILL_FROM = 2000;
const plain = (s) => (s || "").toLowerCase().replace(/[^\p{L}\p{M}\p{N}]+/gu, " ").trim();
const VAGUE = /^(|(other )?(exp|expense|expenses|expences)|others?|misc|payment|cash|maint[a-z]*( bill)?)$/;

export function expenseChecks(rows) {
  // Same day, amount and reason: to the same name, or (big sums only) to two names.
  const same = new Map();
  for (const r of rows) {
    const keys = [`${r.exp_date}|${r.amount}|${plain(r.reason)}|${plain(r.paid_to)}`];
    if (r.amount >= BILL_FROM && plain(r.reason)) keys.push(`${r.exp_date}|${r.amount}|${plain(r.reason)}`);
    for (const k of keys) same.set(k, [...(same.get(k) || []), r]);
  }
  const twice = new Set([...same.values()].filter((l) => l.length > 1).flat());
  const first = (s) => plain(s).split(" ")[0];
  return [
    { key: "twice", title: "May be written twice", why: "Same day, same amount, same reason", rows: rows.filter((r) => twice.has(r)) },
    { key: "self", title: "Paid to themselves?", why: "The payer and the receiver have the same first name", rows: rows.filter((r) => first(r.paid_to) && first(r.paid_to) === first(r.paid_by)) },
    { key: "vague", title: "No clear reason", why: "The reason is empty or does not say what it was for", rows: rows.filter((r) => VAGUE.test(plain(r.reason))) },
    { key: "truck", title: "Which truck?", why: "Fuel, repair or toll with no truck chosen", rows: rows.filter((r) => !r.vehicle_id && ["Diesel & Fuel", "Maintenance & Repairs", "FASTag & Toll"].includes(r.category)) },
    { key: "bill", title: "No bill or screenshot", why: `${rupees(BILL_FROM)} or more, with no photo saved`, rows: rows.filter((r) => r.amount >= BILL_FROM && !r.has_photo && !r.has_payment_photo) },
  ]
    .map((c) => ({ ...c, rows: [...c.rows].sort((a, b) => (c.key === "twice" ? b.amount - a.amount || a.exp_date.localeCompare(b.exp_date) : b.amount - a.amount)) }))
    .filter((c) => c.rows.length);
}

// Self-check: node src/lib/expenses.js
if (typeof process !== "undefined" && process.argv?.[1]?.endsWith("expenses.js")) {
  const assert = (c, m) => { if (!c) throw new Error(m); };
  assert(guessCategory("MS Vinsum Axpress", "vinsum mathadi") === "Mathadi & Loading", "mathadi");
  assert(guessCategory("IDFC First Bank", "5189 fastag recharge") === "FASTag & Toll", "fastag");
  assert(guessCategory("Bharat Petroleum", "") === "Diesel & Fuel", "fuel");
  assert(guessCategory("Swapnil", "Advance") === "Driver Payment", "advance");
  assert(guessCategory("vishal 1238", "") === "Driver Payment", "driver by truck no");
  assert(guessCategory("Gaikwad", "1238/2102/6311 bix") === "Trip Payment", "bix trip");
  assert(guessCategory("Pintu Ghuge", "नाशिक माथाडी") === "Mathadi & Loading", "marathi mathadi");
  assert(guessCategory("Jaishwal Ganesh", "0851 engine work") === "Maintenance & Repairs", "engine");
  assert(guessCategory("Wheelseye Technologies", "wheelseye recharge") === "GPS & Office", "gps");
  assert(guessCategory("Sunil Khose", "9596/0752 Rto") === "RTO & Papers", "rto");
  assert(guessCategory("Raju shet", "") === "Other", "other");
  assert(guessCategory("Rahi", "cnh") === "Other", "no false match");
  const vs = [{ vehicle_no: "MH-14-KQ-0851" }, { vehicle_no: "MH-14-EM-0752" }, { vehicle_no: "MH-14-KQ-0752" }, { vehicle_no: "MH-14-LX-1238" }];
  assert(guessVehicle("kq 851 diesel", vs)?.vehicle_no === "MH-14-KQ-0851", "851");
  assert(guessVehicle("vishal 1238", vs)?.vehicle_no === "MH-14-LX-1238", "1238");
  assert(guessVehicle("0752 rto", vs) === null, "ambiguous");
  assert(guessVehicle("paid 50000", vs) === null, "5 digits ignored");
  const row = (id, paid_by, paid_to, reason, amount, o) => ({ id, exp_date: "2026-11-24", paid_by, paid_to, reason, amount, category: "Other", vehicle_id: null, has_photo: true, ...o });
  const found = Object.fromEntries(expenseChecks([
    row(1, "A Mam", "B", "Driver payment", 12666), row(2, "C Mam", "D", "driver payment", 12666), // two names, big
    row(3, "A Mam", "E", "mathadi", 550), row(4, "A Mam", "E", "Mathadi", 550), // same name
    row(5, "A Mam", "F", "tea", 100), row(6, "A Mam", "G", "tea", 100), // two names, small: fine
    row(7, "Rohini Mam", "rohini nehre", "office work", 15000, { has_photo: false }),
    row(8, "A Mam", "H", "other exp", 900), row(9, "A Mam", "I", "माथाडी", 50),
    row(10, "A Mam", "J", "5189 fastag", 500, { category: "FASTag & Toll" }), row(11, "A Mam", "J", "5189 fastag x", 500, { category: "FASTag & Toll", vehicle_id: 2 }),
  ]).map((c) => [c.key, c.rows.map((r) => r.id).sort((a, b) => a - b).join()]));
  assert(JSON.stringify(found) === JSON.stringify({ twice: "1,2,3,4", self: "7", vague: "8", truck: "10", bill: "7" }), "checks " + JSON.stringify(found));
  assert(expenseChecks([]).length === 0, "no checks");
  console.log("expenses.js ok");
}

// Bill photos one payment can hold (form + API).
export const MAX_BILLS = 10;
