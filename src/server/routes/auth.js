import bcrypt from "bcryptjs";
import { db, NOW } from "../db.js";
import { route, signToken } from "../auth.js";

// Wrong tries: after 8 in a row the login waits 5 minutes (each login on its own). A new password clears it.
const TRIES = 8;
const WAIT_MIN = 5;
const SINCE = `to_char((now() - interval '${WAIT_MIN} minutes') at time zone 'utc', 'YYYY-MM-DD HH24:MI:SS')`;
export const isLocked = (u) => u.fails >= TRIES && Date.now() - Date.parse(`${u.fail_at?.replace(" ", "T")}Z`) < WAIT_MIN * 60_000;

export const login = route({ auth: false }, async (req, res) => {
  const { employeeId, password } = req.body || {};
  if (!employeeId || !password) {
    return res.status(400).json({ error: "Employee ID and password are required" });
  }

  const user = await db
    // a coil truck's login ID is its number: any spaces or dashes in it are fine
    .prepare("SELECT * FROM users WHERE lower(employee_id) = lower(?) OR (role = 'coil' AND employee_id = ?) ORDER BY (lower(employee_id) = lower(?)) DESC LIMIT 1")
    .get(employeeId.trim(), employeeId.toLowerCase().replace(/[^a-z0-9]/g, ""), employeeId.trim());

  const wrong = () => res.status(401).json({ error: "Invalid employee ID or password" });
  if (!user) return wrong();
  // Counted before looking, so many tries at the same moment can't slip through.
  const counted = await db
    .prepare(
      `UPDATE users SET fails = CASE WHEN fail_at > ${SINCE} THEN fails + 1 ELSE 1 END, fail_at = ${NOW}
        WHERE id = ? AND NOT (fails >= ${TRIES} AND fail_at > ${SINCE}) RETURNING fails`
    )
    .get(user.id);
  if (!counted) return res.status(429).json({ error: `Too many wrong tries. Please wait ${WAIT_MIN} minutes, or ask the office for a new password.` });
  if (!bcrypt.compareSync(String(password), user.password_hash)) return wrong();

  // The gate-out step (and its Security role) was removed; old Security
  // accounts stay in the DB only because past status history references them.
  if (user.role === "transporter" && !(await db.prepare("SELECT active FROM transporters WHERE id = ?").get(user.transporter_id))?.active) {
    return res.status(403).json({ error: "This transporter login is switched off. Please call the office." });
  }
  // A driver login belongs to an active driver in Employees (this also refuses the old public demo one).
  if (user.role === "driver" && !(await db.prepare("SELECT 1 FROM payees WHERE user_id = ? AND active AND kind <> 'staff'").get(user.id))) {
    return res.status(403).json({ error: "This driver login is switched off. Please call the office." });
  }
  // Office and attendance logins belong to active office staff (somebody who left can't come in).
  if (["staff", "dispatcher"].includes(user.role) && !(await db.prepare("SELECT 1 FROM payees WHERE user_id = ? AND active AND kind = 'staff'").get(user.id))) {
    return res.status(403).json({ error: "This login is switched off. Please tell the office." });
  }
  if (user.role === "security") {
    return res.status(403).json({ error: "Security logins are no longer used — gate-out has been removed." });
  }

  await db.prepare(`UPDATE users SET fails = 0, fail_at = NULL, last_login = ${NOW} WHERE id = ?`).run(user.id);
  const token = signToken(user);

  res.json({
    token,
    user: { id: user.id, employeeId: user.employee_id, name: user.name, role: user.role },
  });
});

