import bcrypt from "bcryptjs";
import { db, withTransaction, FIRST_LOGINS } from "../db.js";
import { route, signToken } from "../auth.js";
import { passwordProblem, setPassword, unlock } from "../passwords.js";
import { isLocked } from "./auth.js";

// Logins & Passwords (/logins): everyone who can have a login, new people included, with or without one.
// The owner changes everybody's; office staff only drivers' and transporters'. Only the owner opens a saved password.
const office = { roles: ["owner", "dispatcher"] };
const STAFF_CAN = ["driver", "transporter"];
const mayTouch = (me, role) => me.role === "owner" || STAFF_CAN.includes(role);

const USER_COLS = `u.id AS user_id, u.employee_id AS login_id, u.role, u.last_login, u.fails, u.fail_at, u.password_saved IS NOT NULL AS saved,
  (SELECT json_build_object('at', c.created_at, 'by', c.by_name) FROM login_changes c WHERE c.user_id = u.id ORDER BY c.id DESC LIMIT 1) AS changed`;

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
    owner
      ? db.prepare(`SELECT u.id, 'shared' AS kind, u.name, true AS active, ${USER_COLS} FROM users u
                     WHERE u.role IN ('owner', 'creator', 'om', 'receiver') AND NOT EXISTS (SELECT 1 FROM payees p WHERE p.user_id = u.id) ORDER BY u.id`).all()
      : [],
  ]);
  res.json(
    [...others, ...people, ...transporters].map(({ fails, fail_at, saved, ...r }) => ({
      ...r,
      locked: !!r.user_id && isLocked({ fails, fail_at }),
      saved: owner && saved === true,
      // Still the password from the first setup (it was public): must be changed.
      starting: !!r.user_id && !r.changed && FIRST_LOGINS.includes(r.login_id),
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

// body: { password, current? } (current = my present password, when I change my own)
export const change = route(office, async (req, res) => {
  const u = await target(req, res);
  if (!u) return;
  const mine = u.id === req.user.id;
  if (mine && !bcrypt.compareSync(String(req.body?.current ?? ""), u.password_hash)) return res.status(400).json({ error: "Your present password is wrong" });
  const problem = passwordProblem(req.body?.password, u);
  if (problem) return res.status(400).json({ error: problem });
  await withTransaction(() => setPassword(u, req.body.password, req.user));
  // Every phone with the old password is logged out; the one changing its own stays in with a new token.
  res.json({ ok: true, token: mine ? signToken({ ...u, pw_version: u.pw_version + 1 }) : undefined });
});

export const see = route({ roles: ["owner"] }, async (req, res) => {
  const u = await target(req, res);
  if (!u) return;
  const password = u.password_saved && unlock(u.password_saved, u.id);
  if (!password) return res.status(404).json({ error: "This password can't be shown. Set a new one." });
  res.json({ password });
});
