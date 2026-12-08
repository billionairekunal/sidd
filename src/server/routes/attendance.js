import { db, istDate } from "../db.js";
import { route } from "../auth.js";
import { cleanPhoto } from "../photo.js";
import { isDate, todayIST } from "../../lib/papers.js";
import { isMonth, monthRange } from "../../lib/payroll.js";
import { MATCH, TWIN, cleanFace, faceDistance, matchFace } from "../../lib/face.js";
import { DEFAULTS, MARKS, hhmmIST, judge } from "../../lib/attendance.js";

const office = { roles: ["owner", "dispatcher"] };
const staff = { roles: ["staff", "dispatcher"] };
const text = (v, max = 120) => String(v ?? "").trim().slice(0, max);
const isTime = (s) => /^([01]\d|2[0-3]):[0-5]\d$/.test(s);
const MAX_TRIES = 10; // wrong faces a day
const utcNow = () => new Date().toISOString().slice(0, 19).replace("T", " ");
const now = () => ({ today: todayIST(), time: hhmmIST() });

async function getRules() {
  const r = await db.prepare("SELECT data FROM attendance_rules WHERE id = 1").get();
  return { ...DEFAULTS, ...(r && JSON.parse(r.data)) };
}

const PEOPLE_SQL = `SELECT p.id, p.name, p.avatar, p.active, u.id IS NOT NULL AS has_login, ${istDate("u.created_at")}::text AS login_on,
  f.saved_on AS face_on FROM payees p LEFT JOIN users u ON u.id = p.user_id LEFT JOIN attendance_faces f ON f.payee_id = p.id WHERE p.kind = 'staff'`;
// No photos in lists (big): they load when tapped.
const ROW_SQL = `SELECT a.id, a.payee_id, a.day, a.in_at, a.out_at, a.late, a.in_place, a.out_place, a.in_metres, a.out_metres, a.in_face, a.out_face,
  a.mark, a.note, m.name AS marked_by FROM attendance a LEFT JOIN users m ON m.id = a.marked_by`;

// Counted from the day the office set its location, or the day the person got a login.
const withFrom = (p, rules) => ({ ...p, from: p.active && p.has_login && rules.from ? (p.login_on > rules.from ? p.login_on : rules.from) : null });
const me = (user) => db.prepare(`${PEOPLE_SQL} AND p.active AND p.user_id = ?`).get(user.id);

// ---------- Staff: own attendance ----------

export const mine = route(staff, async (req, res) => {
  if (!isMonth(req.query.month)) return res.status(400).json({ error: "month (YYYY-MM) is required" });
  const p = await me(req.user);
  if (!p) return res.status(404).json({ error: "You are not in the office staff list. Please tell the office." });
  const [from, to] = monthRange(req.query.month);
  const [rules, rows, today] = await Promise.all([
    getRules(),
    db.prepare(`${ROW_SQL} WHERE a.payee_id = ? AND a.day BETWEEN ? AND ?`).all(p.id, from, to),
    db.prepare(`${ROW_SQL} WHERE a.payee_id = ? AND a.day = ?`).get(p.id, todayIST()),
  ]);
  res.json({ person: withFrom(p, rules), rows, todayRow: today || null, rules, now: now() });
});

// POST { action: "in" | "out", photo, lat, lng, accuracy }. The time is always the server's.
// A second check-in changes nothing; a later check-out replaces the earlier one (went for lunch and came back).
export const check = route(staff, async (req, res) => {
  const b = req.body || {};
  const bad = (error) => res.status(400).json({ error });
  const p = await me(req.user);
  if (!p) return bad("You are not in the office staff list. Please tell the office.");
  if (b.action !== "in" && b.action !== "out") return bad("Please try again");
  const { lat, lng, accuracy } = b;
  if (![lat, lng, accuracy].every(Number.isFinite) || Math.abs(lat) > 90 || Math.abs(lng) > 180 || accuracy < 0) return bad("Location is needed. Turn on GPS and try again");
  const rules = await getRules();
  const spot = judge({ lat, lng, accuracy }, rules.places);
  if (!spot.ok) return bad(spot.text);
  const [photo, photoError] = cleanPhoto(b.photo);
  if (photoError || !photo) return bad(photoError || "Take a selfie");

  const { today, time } = now();
  // Once the office has saved someone's face, only that face can check them in or out.
  let face = null;
  const saved = await db.prepare("SELECT data FROM attendance_faces WHERE payee_id = ?").get(p.id);
  if (saved) {
    const shown = cleanFace(b.face);
    if (!shown) return bad("Face check is needed. Close the app, open it again and try");
    const { n } = await db.prepare("SELECT COUNT(*) AS n FROM attendance_tries WHERE payee_id = ? AND day = ?").get(p.id, today);
    if (n >= MAX_TRIES) return bad("Too many tries today. Please tell the office");
    face = matchFace(shown, JSON.parse(saved.data));
    if (face > MATCH) {
      await db.prepare("INSERT INTO attendance_tries (payee_id, day, at, photo, distance) VALUES (?, ?, ?, ?, ?)").run(p.id, today, utcNow(), photo, face);
      return bad("Your face did not match. Stand in good light and try again, or tell the office");
    }
  }
  const cols = [utcNow(), photo, lat, lng, spot.place, spot.metres, face];
  if (b.action === "in") {
    await db.prepare(
      `INSERT INTO attendance (payee_id, day, in_at, in_photo, in_lat, in_lng, in_place, in_metres, in_face, late) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT (payee_id, day) DO UPDATE SET in_at = EXCLUDED.in_at, in_photo = EXCLUDED.in_photo, in_lat = EXCLUDED.in_lat,
         in_lng = EXCLUDED.in_lng, in_place = EXCLUDED.in_place, in_metres = EXCLUDED.in_metres, in_face = EXCLUDED.in_face, late = EXCLUDED.late
       WHERE attendance.in_at IS NULL`
    ).run(p.id, today, ...cols, time > rules.late);
  } else {
    const r = await db.prepare(
      `UPDATE attendance SET out_at = ?, out_photo = ?, out_lat = ?, out_lng = ?, out_place = ?, out_metres = ?, out_face = ?
        WHERE payee_id = ? AND day = ? AND in_at IS NOT NULL`
    ).run(...cols, p.id, today);
    if (!r.changes) return bad("Check in first");
  }
  res.json(await db.prepare(`${ROW_SQL} WHERE a.payee_id = ? AND a.day = ?`).get(p.id, today));
});

// ---------- Office ----------

export const list = route(office, async (req, res) => {
  if (!isMonth(req.query.month)) return res.status(400).json({ error: "month (YYYY-MM) is required" });
  const [from, to] = monthRange(req.query.month);
  const [rules, people, rows, tries] = await Promise.all([
    getRules(),
    db.prepare(`${PEOPLE_SQL} ORDER BY p.name`).all(),
    db.prepare(`${ROW_SQL} WHERE a.day BETWEEN ? AND ?`).all(from, to),
    db.prepare("SELECT id, payee_id, day, at FROM attendance_tries WHERE day BETWEEN ? AND ? ORDER BY id").all(from, to),
  ]);
  // People who left show only in months they came.
  const shown = people.filter((p) => p.active || rows.some((r) => r.payee_id === p.id));
  res.json({ people: shown.map((p) => withFrom(p, rules)), rows, tries, rules, now: now() });
});

// Office sets a day by hand: { payee_id, day, mark: present|half|absent|leave|null, note }. null = back to automatic.
export const mark = route(office, async (req, res) => {
  const b = req.body || {};
  const bad = (error, code = 400) => res.status(code).json({ error });
  const p = await db.prepare("SELECT id, user_id FROM payees WHERE id = ? AND kind = 'staff'").get(Number(b.payee_id) || 0);
  if (!p) return bad("Person not found", 404);
  if (req.user.role !== "owner" && p.user_id === req.user.id) return bad("You can't change your own attendance. Ask the Office Admin.", 403);
  if (!isDate(b.day)) return bad("Pick the day");
  if (b.mark !== null && !MARKS.includes(b.mark)) return bad("Pick Present, Half day, Absent or Leave");
  if (b.day > todayIST() && b.mark && b.mark !== "leave") return bad("Only leave can be marked for a coming day");
  const note = text(b.note);
  if (b.mark && !note) return bad("Write the reason");
  await db.prepare(
    `INSERT INTO attendance (payee_id, day, mark, note, marked_by) VALUES (?, ?, ?, ?, ?)
     ON CONFLICT (payee_id, day) DO UPDATE SET mark = EXCLUDED.mark, note = EXCLUDED.note, marked_by = EXCLUDED.marked_by`
  ).run(p.id, b.day, b.mark, b.mark ? note : null, req.user.id);
  res.json({ ok: true });
});

export const photo = route(office, async (req, res) => {
  const sql = {
    in: "SELECT in_photo AS photo FROM attendance WHERE id = ?",
    out: "SELECT out_photo AS photo FROM attendance WHERE id = ?",
    face: "SELECT photo FROM attendance_faces WHERE payee_id = ?",
    try: "SELECT photo FROM attendance_tries WHERE id = ?",
  };
  const r = await db.prepare(sql[req.query.which] || sql.in).get(Number(req.query.id) || 0);
  if (!r?.photo) return res.status(404).json({ error: "No photo" });
  res.json({ photo: r.photo });
});

// Office saves a person's face: POST { payee_id, face, photo, agreed: true }. DELETE ?payee_id= wipes it.
async function facePerson(req, id) {
  const p = await db.prepare("SELECT id, user_id FROM payees WHERE id = ? AND kind = 'staff' AND active").get(Number(id) || 0);
  if (!p) return [null, 404, "Person not found"];
  if (req.user.role !== "owner" && p.user_id === req.user.id) return [null, 403, "You can't change your own face. Ask the Office Admin."];
  return [p];
}

export const saveFace = route(office, async (req, res) => {
  const b = req.body || {};
  const bad = (error) => res.status(400).json({ error });
  const [p, code, error] = await facePerson(req, b.payee_id);
  if (error) return res.status(code).json({ error });
  if (b.agreed !== true) return bad("The person must agree first");
  const [photo, photoError] = cleanPhoto(b.photo);
  if (photoError || !photo) return bad(photoError || "Photo is needed");
  const face = cleanFace(b.face);
  if (!face || face.some((d) => faceDistance(d, face[0]) > MATCH)) return bad("The face was not clear. Try again in good light");
  const others = await db.prepare("SELECT f.data, p.name FROM attendance_faces f JOIN payees p ON p.id = f.payee_id WHERE f.payee_id <> ?").all(p.id);
  const twin = others.find((o) => matchFace(face, JSON.parse(o.data)) < TWIN);
  if (twin) return bad(`This face is already saved for ${twin.name}`);
  await db.prepare(
    `INSERT INTO attendance_faces (payee_id, data, photo, saved_by, saved_on) VALUES (?, ?, ?, ?, ?)
     ON CONFLICT (payee_id) DO UPDATE SET data = EXCLUDED.data, photo = EXCLUDED.photo, saved_by = EXCLUDED.saved_by, saved_on = EXCLUDED.saved_on`
  ).run(p.id, JSON.stringify(face), photo, req.user.id, todayIST());
  await db.prepare("DELETE FROM attendance_tries WHERE payee_id = ? AND day = ?").run(p.id, todayIST()); // a new face may try again
  res.json({ ok: true });
});

export const removeFace = route(office, async (req, res) => {
  const [p, code, error] = await facePerson(req, req.query.payee_id);
  if (error) return res.status(code).json({ error });
  await db.prepare("DELETE FROM attendance_faces WHERE payee_id = ?").run(p.id);
  res.json({ ok: true });
});

// Only the Office Admin moves the circle or changes the rules: staff with office screens could otherwise put it at home.
function cleanRules(b = {}) {
  const places = (Array.isArray(b.places) ? b.places : []).map((p) => ({ name: text(p?.name, 40), lat: p?.lat, lng: p?.lng, radius: Number(p?.radius) }));
  if (places.length > 10) return [null, "At most 10 offices"];
  for (const p of places) {
    if (!p.name) return [null, "Give each office a name"];
    if (!Number.isFinite(p.lat) || !Number.isFinite(p.lng) || Math.abs(p.lat) > 90 || Math.abs(p.lng) > 180) return [null, `${p.name}: set the location`];
    if (!(p.radius >= 30 && p.radius <= 1000)) return [null, `${p.name}: circle must be 30 to 1000 metres`];
  }
  const { start, late, end } = b;
  if (![start, late, end].every(isTime)) return [null, "Fill the office times"];
  if (late < start) return [null, "Late time must be after the start time"];
  if (end <= late) return [null, "Closing time must be after the late time"];
  const half = Number(b.half);
  if (!(half >= 1 && half <= 12)) return [null, "Half day hours must be 1 to 12"];
  const off = [...new Set(Array.isArray(b.off) ? b.off : [])].filter((d) => Number.isInteger(d) && d >= 0 && d <= 6);
  const holidays = (Array.isArray(b.holidays) ? b.holidays : []).map((h) => ({ date: h?.date, name: text(h?.name, 40) }));
  if (holidays.length > 200 || !holidays.every((h) => isDate(h.date) && h.name)) return [null, "Each holiday needs a date and a name"];
  holidays.sort((a, b2) => a.date.localeCompare(b2.date));
  return [{ places, start, late, end, half, off, holidays }, null];
}

export const saveRules = route({ roles: ["owner"] }, async (req, res) => {
  const [v, error] = cleanRules(req.body);
  if (error) return res.status(400).json({ error });
  v.from = (await getRules()).from || (v.places.length ? todayIST() : null);
  await db.prepare("INSERT INTO attendance_rules (id, data) VALUES (1, ?) ON CONFLICT (id) DO UPDATE SET data = EXCLUDED.data").run(JSON.stringify(v));
  res.json(v);
});
