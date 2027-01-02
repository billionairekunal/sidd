import nodemailer from "nodemailer";
import { db } from "../db.js";
import { route } from "../auth.js";
import { clientKey, norm } from "../../lib/billing.js";
import { lrPdf, clean } from "../lrPdf.js";
import { footerHtml, footerText, truckPicture } from "../mailFooter.js";
import { getFull } from "./lrs.js";
import { lrParty, paperOf } from "../../lib/lrFields.js";
export { mailChanged } from "../../lib/lrFields.js";

// LR email: each new LR is mailed as a PDF to the people who chose it, from the company Gmail: every person on the
// list has "all LRs" or some clients, and / or Truck Booking emails. An important edit mails a REVISED copy, a cancel a CANCELLED one —
// only for LRs that were mailed before. Settings → LR email (owner) holds the switch, the people and the
// Gmail app password (never sent back to the browser). Every try is kept in lr_emails.
// Sending runs after the answer (next/server after()), so an LR is never slowed or lost by email.

const CFG_ROW = "lr_mail";
const PASS_ROW = "lr_mail_pass";
const EMAIL = /^[^\s@<>,;"]+@[^\s@<>,;"]+\.[a-z]{2,}$/i;


export async function config() {
  const rows = await db.prepare("SELECT key, value FROM app_meta WHERE key IN (?, ?)").all(CFG_ROW, PASS_ROW);
  const get = (k) => rows.find((r) => r.key === k)?.value;
  let c = {};
  try {
    c = JSON.parse(get(CFG_ROW) || "{}");
  } catch {}
  // Before 15 Dec 2026: one list (to) for the same ticked clients (clientIds) and all booking emails.
  const people = c.people || (c.to || []).map((email) => ({ email, all: false, clientIds: c.clientIds || [], books: true }));
  return { on: !!c.on, from: c.from || "", people, pass: get(PASS_ROW) || "" };
}
const ready = (cfg) => cfg.on && !!cfg.pass && !!cfg.from;

// Who gets this LR: "all" people + those who ticked its client; an Om Logistic LR (T number) goes only to "all" and "om" people, not to those who ticked its client; a coil LR (C number) only to those with "coil", not even to "all". An LR belongs to a client when the consignor starts
// with the client's first word (same rule as Billing; Returnable LR: the consignee, see lrParty).
async function peopleFor(lr, cfg) {
  const ids = [...new Set(cfg.people.flatMap((p) => p.clientIds))];
  const clients = ids.length ? await db.prepare("SELECT id, name FROM clients WHERE id = ANY(?::int[])").all(ids) : [];
  const mine = clients.filter((c) => clientKey(c.name) && norm(lrParty(lr)).startsWith(clientKey(c.name))).map((c) => c.id);
  return cfg.people.filter((p) => lr.category === "coil" ? p.coil : p.all || (lr.om_trip ? p.om : p.clientIds.some((id) => mine.includes(id)))).map((p) => p.email);
}

// MAIL_SMTP_URL (e.g. smtp://127.0.0.1:2525) is only for local tests; live mail goes through Gmail.
export const transport = (from, pass) =>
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
export const esc = (s) => String(s ?? "").replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);

// BEFORE (red, crossed out) → AFTER (green) table; lines that stayed the same in grey. lines: [[label, before, after]]
export function changeTable(lines) {
  const cell = "padding:10px 12px;border-bottom:1px solid #e5e7eb;font-size:14px";
  const rows = lines
    .map(([k, was, now]) =>
      (was || "") === (now || "")
        ? `<tr><td style="${cell};color:#6b7280">${esc(k)}</td><td colspan="2" style="${cell};color:#6b7280;text-align:center">${esc(now || "-")} <span style="font-size:12px">(no change)</span></td></tr>`
        : `<tr><td style="${cell};color:#374151;font-weight:bold">${esc(k)}</td>
<td style="${cell};background:#fef2f2;color:#b91c1c;text-decoration:line-through">${esc(was || "-")}</td>
<td style="${cell};background:#ecfdf5;color:#047857;font-weight:bold;font-size:15px">&#10132; ${esc(now || "-")}</td></tr>`)
    .join("");
  return `<table cellpadding="0" cellspacing="0" style="border-collapse:collapse;width:100%;border:1px solid #e5e7eb">
<tr><th style="padding:9px 12px;background:#f3f4f6;text-align:left"></th>
<th style="padding:9px 12px;background:#dc2626;color:#fff;text-align:left">BEFORE</th>
<th style="padding:9px 12px;background:#059669;color:#fff;text-align:left">AFTER (use this)</th></tr>${rows}</table>`;
}
export const changeText = (lines) =>
  lines.map(([k, was, now]) => ((was || "") === (now || "") ? `${k}: ${now || "-"} (no change)` : `${k}: BEFORE ${was || "-"}  ->  AFTER ${now || "-"}`)).join("\n");
export const reasonChip = (r) =>
  r ? `<p><span style="display:inline-block;background:#fef3c7;color:#92400e;border:1px solid #fcd34d;border-radius:999px;padding:4px 12px;font-weight:bold">Reason: ${esc(r)}</span></p>` : "";

const withPlace = (name, place) => (place ? `${name} (${place})` : name);
// Plain, personal-looking mail: spam filters dislike symbols-heavy subjects and bare template text.
function message(lr, kind, change) {
  const route = [lr.from_location, lr.to_location].filter(Boolean).join(" to ");
  const subject = clean(
    `${WORD[kind]}LR No. ${lr.lr_no} - ${[lr.vehicle?.vehicle_no, route, lr.invoice_no && `${paperOf(lr)} ${lr.invoice_no}`, lr.doc_no && `Returnable Doc ${lr.doc_no}`].filter(Boolean).join(" - ")}`
  );
  const rows = [
    ["LR No.", lr.lr_no],
    ["LR Date", lr.lr_date ? String(lr.lr_date).slice(0, 10).split("-").reverse().join("/") : ""],
    ["Truck", lr.vehicle?.vehicle_no],
    ["Driver", [lr.driver?.name || lr.vehicle?.driver_name, lr.driver?.phone || lr.vehicle?.driver_phone].filter(Boolean).join(", ")],
    ["From", withPlace(lr.from_location, lr.from_place)],
    ["To", withPlace(lr.to_location, lr.to_place)],
    ["Consignor", lr.consignor_name],
    ["Consignee", lr.consignee_name],
    [`${paperOf(lr)} No.`, lr.invoice_no],
    ["Returnable Doc No.", lr.doc_no],
    ["E-way Bill No.", lr.eway_bill_no],
  ].filter(([, v]) => v);
  // "Change LR": what changed, on top of the full details.
  const what = change ? `${NOTE[kind]} The changes are below.` : NOTE[kind];
  const text = `Dear Sir,\n\n${what} The PDF has all three copies (consignee, truck and consignor).\n\n${change ? `WHAT CHANGED${change.reason ? ` (reason: ${change.reason})` : ""}\n${changeText(change.lines)}\n\nLR DETAILS NOW\n` : ""}${rows
    .map(([k, v]) => `${k}: ${v}`)
    .join("\n")}\n\n${footerText}`;
  const html = `<div style="font-family:Arial,sans-serif;font-size:14px;color:#111827">
<p>Dear Sir,</p><p${kind === "cancelled" ? ' style="color:#b91c1c;font-weight:bold"' : ""}>${what} The PDF has all three copies (consignee, truck and consignor).</p>
${change ? `${reasonChip(change.reason)}${changeTable(change.lines)}<p style="margin-top:18px"><b>LR details now</b></p>` : ""}
<table cellpadding="6" style="border-collapse:collapse;border:1px solid #d1d5db">${rows
    .map(([k, v]) => `<tr><td style="border:1px solid #d1d5db;color:#6b7280">${esc(k)}</td><td style="border:1px solid #d1d5db;font-weight:bold">${esc(v)}</td></tr>`)
    .join("")}</table>${footerHtml}</div>`;
  return { subject, text, html };
}

async function sendOne(lr, kind, to, cfg, change) {
  const { subject, text, html } = message(lr, kind, change);
  const pdf = await lrPdf(lr, { mark: kind === "new" ? "" : kind.toUpperCase() });
  await transport(cfg.from, cfg.pass).sendMail({
    from: { name: "Siddheshwar Transport", address: cfg.from },
    replyTo: cfg.from,
    to,
    subject,
    text,
    html,
    attachments: [{ filename: `LR-${clean(lr.lr_no).replace(/[^\w-]/g, "")}${kind === "new" ? "" : `-${kind}`}.pdf`, content: Buffer.from(pdf), contentType: "application/pdf" }, await truckPicture()],
  });
}

export const mailError = (e) =>
  e?.code === "EAUTH" ? "Gmail refused the login. Owner: put a new app password in Settings → LR email."
  : /ETIMEDOUT|ECONNECTION|ESOCKET|EDNS/.test(e?.code || "") ? "Could not reach Gmail. Tap Send again."
  : String(e?.message || "Email failed").slice(0, 200);

const sentBefore = async (lrId) =>
  !!(await db.prepare("SELECT 1 AS x FROM lr_emails WHERE lr_id = ? AND ok LIMIT 1").get(lrId));

/**
 * Mail an LR if it should go. kind: "new" | "revised" | "cancelled". Never throws.
 * Revised / cancelled go only when this LR was mailed before. Returns the log row or null.
 */
export async function mailLr(lrOrId, kind, { userId = null, manual = false, changeId = null } = {}) {
  try {
    const cfg = await config();
    if (!ready(cfg)) return null;
    const lr = typeof lrOrId === "object" ? lrOrId : await getFull(lrOrId);
    if (!lr) return null;
    let change = null;
    if (kind === "revised") {
      const c = changeId
        ? await db.prepare("SELECT * FROM lr_changes WHERE id = ?").get(changeId)
        : manual && (await db.prepare("SELECT * FROM lr_changes WHERE lr_id = ? AND created_at >= ? ORDER BY id DESC LIMIT 1").get(lr.id, lr.updated_at)); // Send again: the last change, if still the newest
      const lines = JSON.parse(c?.changes || "[]");
      if (lines.length) change = { lines, reason: c.reason };
    }
    // A booked truck's LR: the people of the Truck Booking emails must know the new truck / driver too.
    const books = change && lr.booking_id ? cfg.people.filter((p) => p.books).map((p) => p.email) : [];
    const to = [...new Set([...(await peopleFor(lr, cfg)), ...books])];
    if (!to.length) return null;
    if (kind !== "new" && !manual && !(await sentBefore(lr.id))) return null;
    let error = null;
    try {
      await sendOne(lr, kind, to, cfg, change).catch(async (e) => {
        // Gmail not reached at all: try once more. (After connecting a retry could send it twice.)
        if (e?.command !== "CONN" || e.code === "EAUTH") throw e;
        await new Promise((r) => setTimeout(r, 3000));
        return sendOne(lr, kind, to, cfg, change);
      });
    } catch (e) {
      console.error("lr mail", lr.lr_no, e?.code, e?.message);
      error = mailError(e);
    }
    // Truck Booking screen: that change's email went (or failed) with this one.
    if (changeId && lr.booking_id) await db.prepare("UPDATE truck_booking_changes SET mail_ok = ?, mail_error = ? WHERE booking_id = ? AND mail_ok IS NULL AND mail_error IS NULL").run(!error, error, lr.booking_id);
    return await db
      .prepare("INSERT INTO lr_emails (lr_id, kind, recipients, ok, error, sent_by) VALUES (?, ?, ?, ?, ?, ?) RETURNING id, kind, recipients, ok, error, created_at")
      .get(lr.id, kind, to.join(", "), !error, error, userId);
  } catch (e) {
    console.error("lr mail", e);
    return null;
  }
}

// ---- LR page: the send log + Send again (office) ----
const office = { roles: ["owner", "dispatcher"] };
const LOG_SQL = "SELECT id, kind, recipients, ok, error, created_at FROM lr_emails WHERE lr_id = ? ORDER BY id DESC LIMIT 20";

export const lrEmails = route(office, async (req, res) => {
  const lr = await db.prepare("SELECT id, category, consignor_name, om_trip, created_at FROM lrs WHERE id = ?").get(req.params.id);
  if (!lr) return res.status(404).json({ error: "LR not found" });
  const cfg = await config();
  res.json({
    logs: await db.prepare(LOG_SQL).all(lr.id),
    canSend: ready(cfg) && (await peopleFor(lr, cfg)).length > 0,
    justMade: Date.now() - new Date(`${lr.created_at.replace(" ", "T")}Z`) < 60_000, // its email may still be on the way
  });
});

// POST = Send again: the same kind as the last try (a cancelled LR always sends the cancel).
export const lrEmailAgain = route(office, async (req, res) => {
  const lr = await getFull(req.params.id);
  if (!lr) return res.status(404).json({ error: "LR not found" });
  const last = await db.prepare("SELECT kind FROM lr_emails WHERE lr_id = ? ORDER BY id DESC LIMIT 1").get(lr.id);
  const kind = lr.status === "Cancelled" ? "cancelled" : last?.kind || "new";
  const row = await mailLr(lr, kind, { userId: req.user?.id, manual: true });
  if (!row) return res.status(409).json({ error: "LR email is off, not set up, or nobody is chosen for this LR (Settings → LR email)." });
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
  // to / clientIds: for a phone that still shows the previous version of this screen.
  const to = cfg.people.map((p) => p.email);
  const clientIds = [...new Set(cfg.people.flatMap((p) => p.clientIds))];
  return { on: cfg.on, from: cfg.from, people: cfg.people, to, clientIds, passSet: !!cfg.pass, clients, logs };
}

export const mailSettings = route(owner, async (req, res) => res.json(await settingsView(await config())));

export const saveMailSettings = route(owner, async (req, res) => {
  const b = req.body || {};
  const cur = await config();
  const from = String(b.from ?? cur.from).trim().toLowerCase();
  const ints = (a) => [...new Set((Array.isArray(a) ? a : []).map(Number).filter(Number.isInteger))];
  let people = cur.people;
  if (Array.isArray(b.people)) {
    people = b.people.map((p) => ({ email: String(p?.email ?? "").trim(), all: !!p?.all, clientIds: p?.all ? [] : ints(p?.clientIds), books: !!p?.books,
      coil: !!(p?.coil ?? cur.people.find((x) => x.email === String(p?.email ?? "").trim())?.coil),
      om: !p?.all && !!(p?.om ?? cur.people.find((x) => x.email === String(p?.email ?? "").trim())?.om) })); // a screen from before "om" doesn't send it: stays
  } else if (Array.isArray(b.to)) {
    // previous version of the screen: people already here keep their own choice
    people = b.to.map((e) => String(e).trim()).filter(Boolean).map((email) => cur.people.find((p) => p.email === email) || { email, all: false, clientIds: ints(b.clientIds), books: true });
  }
  people = people.filter((p, i) => people.findIndex((x) => x.email.toLowerCase() === p.email.toLowerCase()) === i);
  const bad = [from && !EMAIL.test(from) && from, ...people.map((p) => !EMAIL.test(p.email) && (p.email || "(empty)"))].filter(Boolean);
  if (bad.length) return res.status(400).json({ error: `Not an email address: ${bad.join(", ")}` });
  if (people.length > 20) return res.status(400).json({ error: "At most 20 addresses." });
  const idle = people.find((p) => !p.all && !p.clientIds.length && !p.books && !p.om && !p.coil);
  if (idle && Array.isArray(b.people)) return res.status(400).json({ error: `Choose what ${idle.email} should get.` });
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
  if (on && !cur.on && !people.length) return res.status(400).json({ error: "Add at least one person before switching on." });
  const cfg = { on, from, people };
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
    .run(CFG_ROW, JSON.stringify({ on: false, from: cur.from, people: cur.people }));
  res.json(await settingsView({ ...cur, on: false, pass: "" }));
});

// POST = test: the latest LR as a PDF to OUR Gmail only.
export const testMail = route(owner, async (req, res) => {
  const cfg = await config();
  if (!cfg.from || !cfg.pass) return res.status(400).json({ error: "Save the Gmail address and app password first." });
  const pick = await db.prepare("SELECT id FROM lrs ORDER BY id DESC LIMIT 1").get();
  if (!pick) return res.status(400).json({ error: "Make one LR first." });
  const lr = await getFull(pick.id);
  try {
    await sendOne(lr, "new", [cfg.from], cfg);
    res.json({ ok: true, sentTo: cfg.from, lr_no: lr.lr_no });
  } catch (e) {
    res.status(502).json({ error: e?.code === "EAUTH" ? "Gmail refused the login: check the app password." : `Email failed: ${e?.message || e}` });
  }
});
