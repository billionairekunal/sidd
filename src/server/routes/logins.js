import bcrypt from "bcryptjs";
import { db, withTransaction, FIRST_LOGINS } from "../db.js";
import { route, signToken } from "../auth.js";
import { passwordProblem, setPassword, unlock } from "../passwords.js";
import { isLocked } from "./auth.js";

// Logins & Passwords (/logins): everyone who can have a login, new people included, with or without one.
// The owner changes everybody's; office staff only drivers', transporters' and coil trucks'. Only the owner opens a saved password.
const office = { roles: ["owner", "dispatcher"] };
const STAFF_CAN = ["driver", "transporter", "coil"];
const mayTouch = (me, role) => me.role === "owner" || STAFF_CAN.includes(role);

const USER_COLS = `u.id AS user_id, u.employee_id AS login_id, u.role, u.last_login, u.fails, u.fail_at, u.password_saved IS NOT NULL AS saved,
  EXISTS (SELECT 1 FROM login_changes c WHERE c.user_id = u.id AND c.what NOT LIKE 'id:%') AS changed,
  -- The login ID it was made with (login_changes.what = "id:OLD>NEW").
  COALESCE((SELECT split_part(substr(c.what, 4), '>', 1) FROM login_changes c WHERE c.user_id = u.id AND c.what LIKE 'id:%' ORDER BY c.id LIMIT 1), u.employee_id) AS first_id`;

export const list = route(office, async (req, res) => {
  const owner = req.user.role === "owner";
  const [people, transporters, others] = await Promise.all([
    db.prepare(`SELECT p.id, p.kind, p.name, p.phone, p.active, p.avatar, p.vehicle_id, v.vehicle_no, ${USER_COLS}
                  FROM payees p LEFT JOIN users u ON u.id = p.user_id LEFT JOIN vehicles v ON v.id = p.vehicle_id
                 WHERE (p.active OR p.user_id IS NOT NULL) ${owner ? "" : "AND p.kind <> 'staff' AND (u.id IS NULL OR u.role = 'driver')"} ORDER BY p.name`).all(),
    db.prepare(`SELECT t.id, 'transporter' AS kind, t.name, t.phone, t.active, ${USER_COLS}
                  FROM transporters t LEFT JOIN LATERAL (SELECT * FROM users x WHERE x.transporter_id = t.id ORDER BY x.id LIMIT 1) u ON true
                 WHERE t.active OR u.id IS NOT NULL ORDER BY t.name`).all(),
    // The shared logins that belong to no employee.
    db.prepare(`SELECT u.id, 'shared' AS kind, u.name, true AS active, ${USER_COLS} FROM users u
                 WHERE u.role IN (${owner ? "'owner', 'creator', 'om', 'receiver', " : ""}'coil') AND NOT EXISTS (SELECT 1 FROM payees p WHERE p.user_id = u.id) ORDER BY u.id`).all(),
  ]);
  res.json(
    [...others, ...people, ...transporters].map(({ fails, fail_at, saved, changed, first_id, ...r }) => ({
      ...r,
      locked: !!r.user_id && isLocked({ fails, fail_at }),
      saved: owner && saved === true,
      // Still the password from the first setup (it was public): must be changed, also after a new login ID.
      starting: !!r.user_id && !changed && FIRST_LOGINS.includes(first_id),
    }))
  );
});

async function target(req, res) {
  const u = await db.prepare("SELECT * FROM users WHERE id = ?").get(Number(req.params.id) || 0);
  if (!u) return void res.status(404).json({ error: "Login not found" });
  if (!mayTouch(req.user, u.role)) return void res.status(403).json({ error: "Only the owner can change this login" });
  return u;
}

export const history = route(office, async (req, res) => {
  const u = await target(req, res);
  if (!u) return;
  res.json(await db.prepare("SELECT id, by_name, what, created_at FROM login_changes WHERE user_id = ? ORDER BY id DESC LIMIT 10").all(u.id));
});

// body: { loginId?, password?, current? }: a new login ID, a new password or both (current = my present password, when I change my own)
export const change = route(office, async (req, res) => {
  const u = await target(req, res);
  if (!u) return;
  const mine = u.id === req.user.id;
  if (mine && !bcrypt.compareSync(String(req.body?.current ?? ""), u.password_hash)) return res.status(400).json({ error: "Your present password is wrong" });
  const { password } = req.body || {};
  const id = String(req.body?.loginId ?? u.employee_id).trim();
  const newId = id !== u.employee_id;
  if (!newId && !password) return res.status(400).json({ error: "Nothing was changed" });
  if (newId) {
    if (!/^[a-z0-9._-]{3,30}$/i.test(id)) return res.status(400).json({ error: "Login ID: 3–30 letters or numbers, no spaces" });
    if (await db.prepare("SELECT 1 FROM users WHERE lower(employee_id) = lower(?) AND id <> ?").get(id, u.id)) return res.status(409).json({ error: `Login ID "${id}" is already used` });
    if (!password && [id, id.toLowerCase()].some((x) => bcrypt.compareSync(x, u.password_hash))) return res.status(400).json({ error: "This is the same as the password. Pick another login ID." });
  }
  const problem = password && passwordProblem(password, { ...u, employee_id: id });
  if (problem) return res.status(400).json({ error: problem });
  await withTransaction(async () => {
    if (newId) {
      await db.prepare("UPDATE users SET employee_id = ? WHERE id = ?").run(id, u.id);
      await db.prepare("INSERT INTO login_changes (user_id, by_id, by_name, what) VALUES (?, ?, ?, ?)").run(u.id, req.user.id, req.user.name, `id:${u.employee_id}>${id}`);
    }
    if (password) await setPassword(u, password, req.user);
  });
  // A new password logs out every phone with the old one (a new ID alone doesn't); the one changing its own stays in with a new token.
  res.json({ ok: true, loginId: id, token: mine ? signToken({ ...u, employee_id: id, pw_version: u.pw_version + (password ? 1 : 0) }) : undefined });
});

export const see = route({ roles: ["owner"] }, async (req, res) => {
  const u = await target(req, res);
  if (!u) return;
  const password = u.password_saved && unlock(u.password_saved, u.id);
  if (!password) return res.status(404).json({ error: "This password can't be shown. Set a new one." });
  res.json({ password });
});
