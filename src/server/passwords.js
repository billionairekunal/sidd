import { createCipheriv, createDecipheriv, hkdfSync, randomBytes } from "node:crypto";
import bcrypt from "bcryptjs";
import { db } from "./db.js";
import { dropSession, JWT_SECRET } from "./auth.js";

// Every password in the app is set here, so each change is logged, logs out the old phones and keeps a
// locked copy the owner can open (Logins & Passwords). Logging in only ever uses the bcrypt hash.

// The locked copy: AES-256-GCM, key made from JWT_SECRET (never in the database or the code), tied to its user.
// If JWT_SECRET changes the old copies can't be opened any more: just set a new password.
const key = () => Buffer.from(hkdfSync("sha256", JWT_SECRET, "", "saved-passwords", 32));
function lock(text, userId) {
  const iv = randomBytes(12);
  const c = createCipheriv("aes-256-gcm", key(), iv).setAAD(Buffer.from(String(userId)));
  const data = Buffer.concat([c.update(text, "utf8"), c.final()]);
  return Buffer.concat([iv, c.getAuthTag(), data]).toString("base64");
}
export function unlock(saved, userId) {
  try {
    const b = Buffer.from(saved, "base64");
    const d = createDecipheriv("aes-256-gcm", key(), b.subarray(0, 12)).setAAD(Buffer.from(String(userId))).setAuthTag(b.subarray(12, 28));
    return Buffer.concat([d.update(b.subarray(28)), d.final()]).toString("utf8");
  } catch {
    return null;
  }
}

const EASY = /^(.)\1+$|^(password|qwerty|admin|driver|abc)\d*$/i;
const tooEasy = (p) => EASY.test(p) || "012345678901234567890".includes(p) || "98765432109876543210".includes(p);
const isOffice = (role) => role === "owner" || role === "dispatcher";

// Returns what is wrong with a new password, or null. user: { role, employee_id, password_hash? }
export function passwordProblem(password, user) {
  const min = isOffice(user.role) ? 8 : 6; // office logins open the money screens
  if (typeof password !== "string" || password.length < min) return `Password: at least ${min} characters`;
  if (password.length > 40) return "Password: at most 40 characters";
  if (password !== password.trim()) return "Password: remove the space at the start or end";
  if (tooEasy(password) || password.toLowerCase() === String(user.employee_id).toLowerCase()) return "This password is too easy to guess. Pick another one.";
  if (user.password_hash && bcrypt.compareSync(password, user.password_hash)) return "This is already the password. Pick a new one.";
  return null;
}

// by = the logged-in user who does it; what = "password" | "created". The owner's own password is never kept.
export async function setPassword(user, password, by, what = "password") {
  await db
    .prepare("UPDATE users SET password_hash = ?, password_saved = ?, pw_version = pw_version + 1, fails = 0, fail_at = NULL WHERE id = ?")
    .run(bcrypt.hashSync(password, 10), user.role === "owner" ? null : lock(password, user.id), user.id);
  await db.prepare("INSERT INTO login_changes (user_id, by_id, by_name, what) VALUES (?, ?, ?, ?)").run(user.id, by.id, by.name, what);
  dropSession(user.id);
}
