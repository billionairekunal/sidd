import nodemailer from "nodemailer";
import { db } from "../db.js";
import { route } from "../auth.js";
import { clientKey, norm } from "../../lib/billing.js";
import { lrPdf, clean } from "../lrPdf.js";
import { getFull } from "./lrs.js";

// LR email: each new LR of a chosen client (e.g. Kalyani Maxion) is mailed as a PDF to that client's
// list, from the company Gmail. An important edit mails a REVISED copy, a cancel a CANCELLED one —
// only for LRs that were mailed before. Settings → LR email (owner) holds the switch, the list and the
// Gmail app password (never sent back to the browser). Every try is kept in lr_emails.
// Sending runs after the answer (next/server after()), so an LR is never slowed or lost by email.

const CFG_ROW = "lr_mail";
const PASS_ROW = "lr_mail_pass";
const EMAIL = /^[^\s@<>,;"]+@[^\s@<>,;"]+\.[a-z]{2,}$/i;

// Fields the client cares about: a change in one of these mails a REVISED LR.
// Money (freight, terms), remarks and our ref no. are left out on purpose.
const MAIL_FIELDS = [
  "lr_date", "consignor_name", "consignor_address", "consignor_gstin", "consignee_name", "consignee_address",
  "consignee_gstin", "vehicle_id", "from_location", "to_location", "invoice_no", "invoice_value", "invoice_tax",
  "invoice_total", "invoice_date", "eway_bill_no", "seal_no", "packing",
];
const same = (a, b) => String(a ?? "").trim() === String(b ?? "").trim() || (a != null && b != null && a !== "" && b !== "" && Number(a) === Number(b));
export const mailChanged = (before, after) => MAIL_FIELDS.filter((f) => !same(before?.[f], after?.[f]));

async function config() {
  const rows = await db.prepare("SELECT key, value FROM app_meta WHERE key IN (?, ?)").all(CFG_ROW, PASS_ROW);
  const get = (k) => rows.find((r) => r.key === k)?.value;
  let c = {};
  try {
    c = JSON.parse(get(CFG_ROW) || "{}");
  } catch {}
  return { on: !!c.on, from: c.from || "", to: c.to || [], clientIds: c.clientIds || [], pass: get(PASS_ROW) || "" };
}

// Ticked clients; an LR belongs to one when the consignor starts with the client's first word (same rule as Billing).
const ticked = (cfg) =>
  cfg.clientIds.length ? db.prepare("SELECT id, name FROM clients WHERE id = ANY(?::int[])").all(cfg.clientIds) : [];
const belongs = (lr, clients) => clients.some((c) => clientKey(c.name) && norm(lr.consignor_name).startsWith(clientKey(c.name)));
const clientOf = async (lr, cfg) => belongs(lr, await ticked(cfg));

// MAIL_SMTP_URL (e.g. smtp://127.0.0.1:2525) is only for local tests; live mail goes through Gmail.
const transport = (from, pass) =>
  nodemailer.createTransport(
    process.env.MAIL_SMTP_URL ||
      { service: "gmail", auth: { user: from, pass }, connectionTimeout: 10_000, greetingTimeout: 10_000, socketTimeout: 20_000 }
  );

const WORD = { new: "", revised: "Revised ", cancelled: "Cancelled " };
const NOTE = {
  new: "Please find attached the LR (way bill) for the consignment below.",
  revised: "This LR has been revised. Please use the attached copy and discard the earlier one.",
  cancelled: "This LR has been CANCELLED. Please disregard the earlier copy.",
};
const esc = (s) => String(s ?? "").replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);

function message(lr, kind) {
  const route = [lr.from_location, lr.to_location].filter(Boolean).join(" to ");
  const subject = clean(
    `${WORD[kind]}LR ${lr.lr_no} | ${[lr.vehicle?.vehicle_no, route, lr.invoice_no && `Inv ${lr.invoice_no}`].filter(Boolean).join(" | ")}`
  );
  const rows = [
    ["LR No.", lr.lr_no],
    ["LR Date", lr.lr_date],
    ["Truck", lr.vehicle?.vehicle_no],
    ["Driver", [lr.driver?.name || lr.vehicle?.driver_name, lr.driver?.phone || lr.vehicle?.driver_phone].filter(Boolean).join(" · ")],
    ["From", lr.from_location],
    ["To", lr.to_location],
    ["Consignor", lr.consignor_name],
    ["Consignee", lr.consignee_name],
    ["Invoice No.", lr.invoice_no],
    ["E-way Bill No.", lr.eway_bill_no],
  ].filter(([, v]) => v);
  const text = `Dear Sir,\n\n${NOTE[kind]}\n\n${rows.map(([k, v]) => `${k}: ${v}`).join("\n")}\n\nRegards,\nSiddheshwer Transport`;
  const html = `<div style="font-family:Arial,sans-serif;font-size:14px;color:#111827">
<p>Dear Sir,</p><p${kind === "cancelled" ? ' style="color:#b91c1c;font-weight:bold"' : ""}>${NOTE[kind]}</p>
<table cellpadding="6" style="border-collapse:collapse;border:1px solid #d1d5db">${rows
    .map(([k, v]) => `<tr><td style="border:1px solid #d1d5db;color:#6b7280">${esc(k)}</td><td style="border:1px solid #d1d5db;font-weight:bold">${esc(v)}</td></tr>`)
    .join("")}</table><p>Regards,<br>Siddheshwer Transport</p></div>`;
  return { subject, text, html };
}

async function sendOne(lr, kind, to, cfg) {
  const { subject, text, html } = message(lr, kind);
  const pdf = await lrPdf(lr, { mark: kind === "new" ? "" : kind.toUpperCase() });
  await transport(cfg.from, cfg.pass).sendMail({
    from: { name: "Siddheshwer Transport", address: cfg.from },
    to,
    subject,
    text,
    html,
    attachments: [{ filename: `LR-${clean(lr.lr_no).replace(/[^\w-]/g, "")}${kind === "new" ? "" : `-${kind}`}.pdf`, content: Buffer.from(pdf) }],
  });
}

const sentBefore = async (lrId) =>
  !!(await db.prepare("SELECT 1 AS x FROM lr_emails WHERE lr_id = ? AND ok LIMIT 1").get(lrId));

/**
 * Mail an LR if it should go. kind: "new" | "revised" | "cancelled". Never throws.
 * Revised / cancelled go only when this LR was mailed before. Returns the log row or null.
 */
export async function mailLr(lrOrId, kind, { userId = null, manual = false } = {}) {
  try {
    const cfg = await config();
    if (!cfg.on || !cfg.pass || !cfg.from || !cfg.to.length) return null;
    const lr = typeof lrOrId === "object" ? lrOrId : await getFull(lrOrId);
    if (!lr || !(await clientOf(lr, cfg))) return null;
    if (kind !== "new" && !manual && !(await sentBefore(lr.id))) return null;
    let error = null;
    try {
      await sendOne(lr, kind, cfg.to, cfg);
    } catch (e) {
      console.error("lr mail", lr.lr_no, e?.code, e?.message);
      error =
        e?.code === "EAUTH" ? "Gmail refused the login. Owner: put a new app password in Settings → LR email."
        : /ETIMEDOUT|ECONNECTION|ESOCKET|EDNS/.test(e?.code || "") ? "Could not reach Gmail. Tap Send again."
        : String(e?.message || "Email failed").slice(0, 200);
    }
    return await db
      .prepare("INSERT INTO lr_emails (lr_id, kind, recipients, ok, error, sent_by) VALUES (?, ?, ?, ?, ?, ?) RETURNING id, kind, recipients, ok, error, created_at")
      .get(lr.id, kind, cfg.to.join(", "), !error, error, userId);
  } catch (e) {
    console.error("lr mail", e);
    return null;
  }
}

// ---- LR page: the send log + Send again (office) ----
const office = { roles: ["owner", "dispatcher"] };
const LOG_SQL = "SELECT id, kind, recipients, ok, error, created_at FROM lr_emails WHERE lr_id = ? ORDER BY id DESC LIMIT 20";

export const lrEmails = route(office, async (req, res) => {
  const lr = await db.prepare("SELECT id, consignor_name FROM lrs WHERE id = ?").get(req.params.id);
  if (!lr) return res.status(404).json({ error: "LR not found" });
  const cfg = await config();
  const ready = cfg.on && !!cfg.pass && !!cfg.from && cfg.to.length > 0;
  res.json({ logs: await db.prepare(LOG_SQL).all(lr.id), canSend: ready && !!(await clientOf(lr, cfg)) });
});

// POST = Send again: the same kind as the last try (a cancelled LR always sends the cancel).
export const lrEmailAgain = route(office, async (req, res) => {
  const lr = await getFull(req.params.id);
  if (!lr) return res.status(404).json({ error: "LR not found" });
  const last = await db.prepare("SELECT kind FROM lr_emails WHERE lr_id = ? ORDER BY id DESC LIMIT 1").get(lr.id);
  const kind = lr.status === "Cancelled" ? "cancelled" : last?.kind || "new";
  const row = await mailLr(lr, kind, { userId: req.user?.id, manual: true });
  if (!row) return res.status(409).json({ error: "LR email is off, not set up, or this client is not on the list (Settings → LR email)." });
  res.status(row.ok ? 200 : 502).json(row.ok ? row : { error: row.error });
});

// ---- Settings → LR email (owner only) ----
const owner = { roles: ["owner"] };

async function settingsView(cfg) {
  const [clients, logs] = await Promise.all([
    db.prepare("SELECT id, name FROM clients ORDER BY name").all(),
    db.prepare(
      `SELECT e.id, e.kind, e.ok, e.error, e.created_at, l.lr_no, l.id AS lr_id
         FROM lr_emails e JOIN lrs l ON l.id = e.lr_id ORDER BY e.id DESC LIMIT 15`
    ).all(),
  ]);
  return { on: cfg.on, from: cfg.from, to: cfg.to, clientIds: cfg.clientIds, passSet: !!cfg.pass, clients, logs };
}

export const mailSettings = route(owner, async (req, res) => res.json(await settingsView(await config())));

export const saveMailSettings = route(owner, async (req, res) => {
  const b = req.body || {};
  const cur = await config();
  const from = String(b.from ?? cur.from).trim().toLowerCase();
  const to = [...new Set((Array.isArray(b.to) ? b.to : cur.to).map((e) => String(e).trim()).filter(Boolean))];
  const bad = [from, ...to].filter((e) => e && !EMAIL.test(e));
  if (bad.length) return res.status(400).json({ error: `Not an email address: ${bad.join(", ")}` });
  if (to.length > 20) return res.status(400).json({ error: "At most 20 addresses." });
  const clientIds = (Array.isArray(b.clientIds) ? b.clientIds : cur.clientIds).map(Number).filter(Number.isInteger);
  const pass = b.pass == null ? null : String(b.pass).replace(/\s+/g, "");
  if (pass != null) {
    if (!/^[a-z]{16}$/i.test(pass)) return res.status(400).json({ error: "A Gmail app password is 16 letters (spaces don't matter)." });
    if (!from) return res.status(400).json({ error: "Type the Gmail address first." });
    // Ask Gmail now, so a wrong password shows here and not on the first LR.
    try {
      await transport(from, pass).verify();
    } catch (e) {
      return res.status(400).json({
        error: e?.code === "EAUTH" ? "Gmail says this address or app password is wrong." : "Could not reach Gmail to check the password. Try again.",
      });
    }
  }
  const on = b.on == null ? cur.on : !!b.on;
  if (on && !(pass || cur.pass)) return res.status(400).json({ error: "Save the Gmail app password before switching on." });
  if (on && !to.length) return res.status(400).json({ error: "Add at least one email in Send to before switching on." });
  if (on && !clientIds.length) return res.status(400).json({ error: "Tick at least one client before switching on." });
  const cfg = { on, from, to, clientIds };
  const up = "INSERT INTO app_meta (key, value) VALUES (?, ?) ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value RETURNING key";
  await db.prepare(up).run(CFG_ROW, JSON.stringify(cfg));
  if (pass) await db.prepare(up).run(PASS_ROW, pass);
  res.json(await settingsView({ ...cfg, pass: pass || cur.pass }));
});

export const removeMailPass = route(owner, async (req, res) => {
  const cur = await config();
  await db.prepare("DELETE FROM app_meta WHERE key = ?").run(PASS_ROW);
  await db
    .prepare("INSERT INTO app_meta (key, value) VALUES (?, ?) ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value RETURNING key")
    .run(CFG_ROW, JSON.stringify({ on: false, from: cur.from, to: cur.to, clientIds: cur.clientIds }));
  res.json(await settingsView({ ...cur, on: false, pass: "" }));
});

// POST = test: the latest LR of a ticked client (or the latest LR) as a PDF to OUR Gmail only.
export const testMail = route(owner, async (req, res) => {
  const cfg = await config();
  if (!cfg.from || !cfg.pass) return res.status(400).json({ error: "Save the Gmail address and app password first." });
  const recent = await db.prepare("SELECT id, consignor_name FROM lrs ORDER BY id DESC LIMIT 200").all();
  const clients = await ticked(cfg);
  const pick = recent.find((r) => belongs(r, clients)) || recent[0];
  if (!pick) return res.status(400).json({ error: "Make one LR first." });
  const lr = await getFull(pick.id);
  try {
    await sendOne(lr, "new", [cfg.from], cfg);
    res.json({ ok: true, sentTo: cfg.from, lr_no: lr.lr_no });
  } catch (e) {
    res.status(502).json({ error: e?.code === "EAUTH" ? "Gmail refused the login: check the app password." : `Email failed: ${e?.message || e}` });
  }
});
