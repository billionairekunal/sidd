import bcrypt from "bcryptjs";
import jwt from "jsonwebtoken";
import { db } from "../db.js";
import { JWT_SECRET, route } from "../auth.js";


export const login = route({ auth: false }, async (req, res) => {
  const { employeeId, password } = req.body || {};
  if (!employeeId || !password) {
    return res.status(400).json({ error: "Employee ID and password are required" });
  }

  const user = await db
    .prepare("SELECT * FROM users WHERE lower(employee_id) = lower(?)")
    .get(employeeId.trim());

  if (!user || !bcrypt.compareSync(password, user.password_hash)) {
    return res.status(401).json({ error: "Invalid employee ID or password" });
  }

  // The gate-out step (and its Security role) was removed; old Security
  // accounts stay in the DB only because past status history references them.
  if (user.role === "transporter" && !(await db.prepare("SELECT active FROM transporters WHERE id = ?").get(user.transporter_id))?.active) {
    return res.status(403).json({ error: "This transporter login is switched off. Please call the office." });
  }
  // A driver login belongs to an active driver in Employees (this also refuses the old public demo one).
  if (user.role === "driver" && !(await db.prepare("SELECT 1 FROM payees WHERE user_id = ? AND active AND kind <> 'staff'").get(user.id))) {
    return res.status(403).json({ error: "This driver login is switched off. Please call the office." });
  }
  // An attendance-only login belongs to active office staff.
  if (user.role === "staff" && !(await db.prepare("SELECT 1 FROM payees WHERE user_id = ? AND active AND kind = 'staff'").get(user.id))) {
    return res.status(403).json({ error: "This login is switched off. Please tell the office." });
  }
  if (user.role === "security") {
    return res.status(403).json({ error: "Security logins are no longer used — gate-out has been removed." });
  }

  const token = jwt.sign(
    { id: user.id, employeeId: user.employee_id, name: user.name, role: user.role, transporterId: user.transporter_id ?? undefined },
    JWT_SECRET,
    // LR Creator, transporter and attendance logins sit on people's phones: log in once, stay logged in.
    // ponytail: a 1-year token can't be revoked early; switching a transporter off still blocks new LRs.
    { expiresIn: ["creator", "transporter", "staff"].includes(user.role) ? "365d" : "12h" }
  );

  res.json({
    token,
    user: { id: user.id, employeeId: user.employee_id, name: user.name, role: user.role },
  });
});

