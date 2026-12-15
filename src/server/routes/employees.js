import { db, withTransaction } from "../db.js";
import { dropSession, route } from "../auth.js";
import { isDate } from "../../lib/papers.js";
import { KINDS } from "../../lib/payroll.js";
import { cleanPhoto } from "../photo.js";
import { passwordProblem, setPassword } from "../passwords.js";

// Employees = the people in `payees` (office staff, local and line drivers) with their personal
// details, driving licence, document photos and a login in `users`.
const office = { roles: ["owner", "dispatcher"] };
const DOC_KINDS = ["licence", "aadhaar", "other"];
const DETAIL_COLS = ["name", "phone", "dob", "father_name", "address", "blood_group", "aadhaar_no", "dl_no", "dl_valid_nt", "dl_valid_tr"];
const DATE_COLS = new Set(["dob", "dl_valid_nt", "dl_valid_tr"]);

// One query for the whole list; photos are left out (big), only which kinds exist.
const LIST_SQL = `
  SELECT p.id, p.kind, p.active, p.vehicle_id, v.vehicle_no, u.employee_id AS login_id, u.role AS login_role, p.avatar,
         ${DETAIL_COLS.map((c) => `p.${c}`).join(", ")},
         COALESCE((SELECT json_agg(json_build_object('id', d.id, 'kind', d.kind) ORDER BY d.id)
                     FROM payee_docs d WHERE d.payee_id = p.id), '[]') AS docs
    FROM payees p
    LEFT JOIN vehicles v ON v.id = p.vehicle_id
    LEFT JOIN users u ON u.id = p.user_id`;

const one = (id) => db.prepare(`${LIST_SQL} WHERE p.id = ?`).get(id);

function cleanDetails(b = {}) {
  const out = {};
  for (const k of DETAIL_COLS) {
    const v = String(b[k] ?? "").trim().slice(0, k === "address" ? 300 : 80) || null;
    if (v && DATE_COLS.has(k) && !isDate(v)) return [null, `${k.replace(/_/g, " ")}: use a valid date`];
    out[k] = v;
  }
  if (!out.name) return [null, "Name is required"];
  if (out.aadhaar_no) {
    out.aadhaar_no = out.aadhaar_no.replace(/\D/g, "");
    if (out.aadhaar_no.length !== 12) return [null, "Aadhaar number must have 12 digits"];
  }
  if (out.dl_no) out.dl_no = out.dl_no.toUpperCase();
  return [out, null];
}

export const list = route(office, async (req, res) => {
  res.json(await db.prepare(`${LIST_SQL} ORDER BY p.active DESC, p.kind, p.name`).all());
});

export const create = route(office, async (req, res) => {
  const [v, error] = cleanDetails(req.body);
  if (error) return res.status(400).json({ error });
  const kind = req.body?.kind;
  if (!KINDS.some((k) => k.key === kind)) return res.status(400).json({ error: "Pick a role" });
  const r = await db
    .prepare(`INSERT INTO payees (kind, ${DETAIL_COLS}) VALUES (?, ${DETAIL_COLS.map(() => "?")})`)
    .run(kind, ...DETAIL_COLS.map((k) => v[k]));
  res.status(201).json(await one(r.lastInsertRowid));
});

export const update = route(office, async (req, res) => {
  const [v, error] = cleanDetails(req.body);
  if (error) return res.status(400).json({ error });
  const r = await db
    .prepare(`UPDATE payees SET ${DETAIL_COLS.map((k) => `${k} = ?`)} WHERE id = ?`)
    .run(...DETAIL_COLS.map((k) => v[k]), req.params.id);
  if (!r.changes) return res.status(404).json({ error: "Employee not found" });
  // Keep the login's display name in step with the employee's name.
  await db.prepare("UPDATE users SET name = ? WHERE id = (SELECT user_id FROM payees WHERE id = ?)").run(v.name, req.params.id);
  res.json(await one(req.params.id));
});

// ---------- Photo ----------
// body: { photo, avatar } (both data URLs) to set, or { photo: null } to remove.

const MAX_AVATAR = 40_000; // chars; the browser makes it ~160 px (≈5 KB)

export const getPhoto = route(office, async (req, res) => {
  const p = await db.prepare("SELECT photo FROM payees WHERE id = ?").get(req.params.id);
  if (!p) return res.status(404).json({ error: "Employee not found" });
  res.json({ photo: p.photo });
});

export const setPhoto = route(office, async (req, res) => {
  const [photo, error] = cleanPhoto(req.body?.photo);
  if (error) return res.status(400).json({ error });
  let avatar = null;
  if (photo) {
    const [a, aError] = cleanPhoto(req.body?.avatar);
    if (aError || !a) return res.status(400).json({ error: aError || "Thumbnail missing" });
    if (a.length > MAX_AVATAR) return res.status(400).json({ error: "Thumbnail is too big" });
    avatar = a;
  }
  const r = await db.prepare("UPDATE payees SET photo = ?, avatar = ? WHERE id = ?").run(photo ?? null, avatar, req.params.id);
  if (!r.changes) return res.status(404).json({ error: "Employee not found" });
  res.json(await one(req.params.id));
});

// ---------- Documents ----------

export const docs = route(office, async (req, res) => {
  res.json(await db.prepare("SELECT id, kind, photo, created_at FROM payee_docs WHERE payee_id = ? ORDER BY id").all(req.params.id));
});

export const addDoc = route(office, async (req, res) => {
  const kind = req.body?.kind;
  if (!DOC_KINDS.includes(kind)) return res.status(400).json({ error: "Pick the document type" });
  const [photo, error] = cleanPhoto(req.body?.photo);
  if (error || !photo) return res.status(400).json({ error: error || "Add a photo" });
  const p = await db.prepare("SELECT 1 FROM payees WHERE id = ?").get(req.params.id);
  if (!p) return res.status(404).json({ error: "Employee not found" });
  const r = await db.prepare("INSERT INTO payee_docs (payee_id, kind, photo) VALUES (?, ?, ?)").run(req.params.id, kind, photo);
  res.status(201).json({ id: r.lastInsertRowid, kind });
});

export const removeDoc = route(office, async (req, res) => {
  await db.prepare("DELETE FROM payee_docs WHERE id = ? AND payee_id = ?").run(req.params.docId, req.params.id);
  res.json({ ok: true });
});

// ---------- Login ----------
// Creates the login, or changes the ID / password of the existing one. Office staff get the office
// screens, or with access "staff" only their own attendance; drivers get the driver app for their truck (vehicleId).

export const setLogin = route(office, async (req, res) => {
  const loginId = String(req.body?.loginId ?? "").trim().toLowerCase();
  const password = String(req.body?.password ?? "");
  if (!/^[a-z0-9._-]{3,30}$/.test(loginId)) return res.status(400).json({ error: "Login ID: 3–30 letters or numbers, no spaces" });
  const p = await db.prepare("SELECT id, kind, name, user_id FROM payees WHERE id = ?").get(req.params.id);
  if (!p) return res.status(404).json({ error: "Employee not found" });
  const isDriver = p.kind !== "staff";
  const user = p.user_id ? await db.prepare("SELECT * FROM users WHERE id = ?").get(p.user_id) : null;
  if (req.user.role !== "owner" && (!isDriver || (user && user.role !== "driver")))
    return res.status(403).json({ error: "Only the owner can make or change office staff logins" });
  const access = req.body?.access === "staff" ? "staff" : req.body?.access === "dispatcher" ? "dispatcher" : null;
  const vehicleId = Number(req.body?.vehicleId) || null;
  if (isDriver && !vehicleId) return res.status(400).json({ error: "Pick the driver's truck" });
  if (isDriver && !(await db.prepare("SELECT 1 FROM vehicles WHERE id = ? AND transporter_id IS NULL").get(vehicleId)))
    return res.status(400).json({ error: "Truck not found" });
  const changeable = ["driver", "dispatcher", "staff"].includes(user?.role);
  const role = isDriver ? "driver" : user && !changeable ? user.role : access || (user?.role === "staff" ? "staff" : "dispatcher");
  const problem = (!user || password) && passwordProblem(password, { role, employee_id: loginId, password_hash: user?.password_hash });
  if (problem) return res.status(400).json({ error: problem });
  const taken = await db
    .prepare("SELECT id FROM users WHERE lower(employee_id) = ? AND id IS DISTINCT FROM ?")
    .get(loginId, p.user_id ?? null);
  if (taken) return res.status(409).json({ error: `Login ID "${loginId}" is already used` });

  await withTransaction(async () => {
    if (isDriver) await db.prepare("UPDATE payees SET vehicle_id = ? WHERE id = ?").run(vehicleId, p.id);
    if (p.user_id) {
      // Follows the person's kind, so a driver never keeps office access (and the other way round). Other access = log in again.
      if (role !== user.role) {
        await db.prepare("UPDATE users SET role = ?, pw_version = pw_version + 1 WHERE id = ?").run(role, p.user_id);
        dropSession(p.user_id);
      }
      await db.prepare("UPDATE users SET employee_id = ?, name = ? WHERE id = ?").run(loginId, p.name, p.user_id);
      if (password) await setPassword({ id: p.user_id, role }, password, req.user);
    } else {
      const u = await db
        .prepare("INSERT INTO users (employee_id, name, role, password_hash) VALUES (?, ?, ?, '')")
        .run(loginId, p.name, role);
      await setPassword({ id: u.lastInsertRowid, role }, password, req.user, "created");
      await db.prepare("UPDATE payees SET user_id = ? WHERE id = ?").run(u.lastInsertRowid, p.id);
    }
  });
  res.json(await one(p.id));
});
