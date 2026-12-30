import { randomBytes } from "node:crypto";
import webpush from "web-push";
import { db } from "../db.js";
import { route } from "../auth.js";
import { cleanPhoto } from "../photo.js";

// Phone alerts (standard web push: Chrome on Android goes through Google's push service, no Firebase SDK needed)
// and "Send to my phone": the computer asks for a payment screenshot, the phone of the same login sends it.
const office = { roles: ["owner", "dispatcher"] };
const KEY_ROW = "vapid_keys"; // app_meta row, made once by the server; the private key never leaves it

async function keys() {
  const row = await db.prepare("SELECT value FROM app_meta WHERE key = ?").get(KEY_ROW);
  if (row) return JSON.parse(row.value);
  const k = webpush.generateVAPIDKeys();
  // Two first calls at once: the first one wins, both use it.
  await db.prepare("INSERT INTO app_meta (key, value) VALUES (?, ?) ON CONFLICT (key) DO NOTHING RETURNING key").run(KEY_ROW, JSON.stringify(k));
  return JSON.parse((await db.prepare("SELECT value FROM app_meta WHERE key = ?").get(KEY_ROW)).value);
}

// Sends to every phone of this login; drops phones that unsubscribed. Returns how many got it.
export async function notifyPhones(userId, payload) {
  const k = await keys();
  const subs = await db.prepare("SELECT * FROM push_subs WHERE user_id = ? AND phone").all(userId);
  const sent = await Promise.all(
    subs.map((s) =>
      webpush
        .sendNotification({ endpoint: s.endpoint, keys: { p256dh: s.p256dh, auth: s.auth } }, JSON.stringify(payload), {
          vapidDetails: { subject: "mailto:office@siddheshwer.invalid", publicKey: k.publicKey, privateKey: k.privateKey },
          TTL: 3600,
          timeout: 8000,
          urgency: "high",
        })
        .then(() => true)
        .catch(async (e) => {
          if (e.statusCode === 404 || e.statusCode === 410) await db.prepare("DELETE FROM push_subs WHERE id = ?").run(s.id);
          return false;
        })
    )
  );
  return sent.filter(Boolean).length;
}

// ---------- Driver payment requests ----------
// Who gets a phone alert when a driver asks to be paid: office logins the owner picked (app_meta row). Nobody until picked.
const ALERT_ROW = "claim_alerts";
const alertIds = async () => {
  const row = await db.prepare("SELECT value FROM app_meta WHERE key = ?").get(ALERT_ROW);
  try {
    return row ? JSON.parse(row.value).filter(Number.isInteger) : [];
  } catch {
    return [];
  }
};

// Called after a driver's spend is saved. Never throws: the driver's request is saved whatever happens here.
export async function notifyClaim(c) {
  try {
    const ids = await alertIds();
    const label = { grease: "Grease", puncture: "Puncture", emergency: "Emergency" }[c.kind] || c.kind;
    const payload = {
      title: `${c.driver} asks ₹${Number(c.amount).toLocaleString("en-IN")} · ${label}`,
      body: [c.vehicle_no, c.lr_no && `${c.lr_no} to ${c.to_location}`, c.note && `“${c.note}”`].filter(Boolean).join(" · ") || "Tap to approve",
      url: "/in-transit",
      tag: `claim-${c.id}`,
      action: "Open to approve",
    };
    await Promise.all(ids.map((id) => notifyPhones(id, payload)));
  } catch (e) {
    console.error("driver request alert", e);
  }
}

// Office logins and how many of their phones have alerts on.
export const officePeople = () =>
  db.prepare(
    `SELECT u.id, u.name, u.employee_id, u.role, (SELECT COUNT(*) FROM push_subs s WHERE s.user_id = u.id AND s.phone) AS phones
       FROM users u WHERE u.role IN ('owner', 'dispatcher') ORDER BY u.name`
  ).all();

// GET /api/push/alerts → office logins, which get driver request alerts, and their phones with alerts on.
export const alertsList = route(office, async (_req, res) => {
  const [ids, people] = await Promise.all([alertIds(), officePeople()]);
  res.json(people.map((p) => ({ ...p, on: ids.includes(p.id) })));
});

// POST /api/push/alerts { ids } → only the owner chooses.
export const alertsSet = route({ roles: ["owner"] }, async (req, res) => {
  const want = Array.isArray(req.body?.ids) ? req.body.ids.map(Number).filter(Number.isInteger) : [];
  const ok = (await db.prepare("SELECT id FROM users WHERE role IN ('owner', 'dispatcher')").all()).map((u) => u.id);
  const ids = [...new Set(want.filter((id) => ok.includes(id)))];
  await db.prepare("INSERT INTO app_meta (key, value) VALUES (?, ?) ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value RETURNING key").run(ALERT_ROW, JSON.stringify(ids));
  res.json({ ids });
});

// GET /api/push → { publicKey, phones: this login's phones }
export const info = route(office, async (req, res) => {
  const [k, n] = await Promise.all([keys(), db.prepare("SELECT COUNT(*) AS n FROM push_subs WHERE user_id = ? AND phone").get(req.user.id)]);
  res.json({ publicKey: k.publicKey, phones: n.n });
});

// POST /api/push { subscription, phone } → this device gets alerts.  DELETE { endpoint } → stops.
export const subscribe = route(office, async (req, res) => {
  const s = req.body?.subscription;
  if (typeof s?.endpoint !== "string" || !/^https:\/\//.test(s.endpoint) || !s.keys?.p256dh || !s.keys?.auth) return res.status(400).json({ error: "This phone can't take alerts" });
  await db.prepare(
    `INSERT INTO push_subs (user_id, endpoint, p256dh, auth, phone) VALUES (?, ?, ?, ?, ?)
     ON CONFLICT (endpoint) DO UPDATE SET user_id = EXCLUDED.user_id, p256dh = EXCLUDED.p256dh, auth = EXCLUDED.auth, phone = EXCLUDED.phone`
  ).run(req.user.id, s.endpoint.slice(0, 1000), String(s.keys.p256dh).slice(0, 200), String(s.keys.auth).slice(0, 100), req.body.phone !== false);
  res.json({ ok: true });
});
export const unsubscribe = route(office, async (req, res) => {
  await db.prepare("DELETE FROM push_subs WHERE endpoint = ? AND user_id = ?").run(String(req.body?.endpoint || ""), req.user.id);
  res.json({ ok: true });
});

// POST /api/proof { label, amount } → asks this login's phones for the payment screenshot. → { id, phones }
export const ask = route(office, async (req, res) => {
  const label = String(req.body?.label || "").trim().slice(0, 120);
  if (!label) return res.status(400).json({ error: "What is the payment for?" });
  const amount = Number(req.body.amount) || null;
  const id = randomBytes(12).toString("base64url");
  await db.prepare("DELETE FROM proof_requests WHERE created_at < ?").run(new Date(Date.now() - 2 * 864e5).toISOString().replace("T", " ").slice(0, 19));
  await db.prepare("INSERT INTO proof_requests (id, user_id, label, amount) VALUES (?, ?, ?, ?)").run(id, req.user.id, label, amount);
  const phones = await notifyPhones(req.user.id, {
    title: amount ? `Add UPI screenshot · ₹${amount.toLocaleString("en-IN")}` : "Add UPI screenshot",
    body: `${label}. Tap, paste the screenshot, send.`,
    url: `/proof/${id}`,
    tag: `proof-${id}`,
  });
  res.status(201).json({ id, phones });
});

const load = (id, userId) => db.prepare("SELECT id, label, amount, photo, done_at FROM proof_requests WHERE id = ? AND user_id = ?").get(String(id), userId);

// GET /api/proof/:id → the request (the computer checks it every 2 s; the phone opens it).
export const get = route(office, async (req, res) => {
  const r = await load(req.params.id, req.user.id);
  if (!r) return res.status(404).json({ error: "This request is old or was made by another login" });
  res.json(r);
});

// POST /api/proof/:id { photo } → the phone sends the screenshot.
export const answer = route(office, async (req, res) => {
  const [photo, error] = cleanPhoto(req.body?.photo);
  if (error || !photo) return res.status(400).json({ error: error || "Add the screenshot" });
  const r = await db.prepare("UPDATE proof_requests SET photo = ?, done_at = to_char(now() at time zone 'utc', 'YYYY-MM-DD HH24:MI:SS') WHERE id = ? AND user_id = ? RETURNING id")
    .run(photo, String(req.params.id), req.user.id);
  if (!r.changes) return res.status(404).json({ error: "This request is old or was made by another login" });
  res.json({ ok: true });
});
