import { db } from "../db.js";
import { config, transport, esc, mailError } from "./lrmail.js";
import { lrPdf, clean } from "../lrPdf.js";
import { footerHtml, footerText, truckPicture } from "../mailFooter.js";
import { getFull } from "./lrs.js";

// Truck Booking emails, to the people ticked for them (Settings → LR email, same ON/OFF switch as the LR email):
// "booked" = LR no. + truck + driver for each booked truck, "change" = a colourful BEFORE → AFTER card
// (with the revised LR PDF when the LR is already made), "cancelled" = that truck is not coming.
// Loaded only after the answer (bookings.js imports it lazily), so booking stays fast. Never throws.

const OFF = "LR email is OFF or not set up (Settings → LR email), so this was not emailed.";
const NOBODY = "Nobody is chosen for Truck Booking emails (Settings → LR email), so this was not emailed.";
const bookTo = (cfg) => cfg.people.filter((p) => p.books).map((p) => p.email);
const day = (d = new Date()) => d.toLocaleDateString("en-GB", { timeZone: "Asia/Kolkata" });
const page = (title, color, inner) => `<div style="font-family:Arial,sans-serif;font-size:14px;color:#111827;max-width:640px">
<div style="background:${color};color:#fff;padding:14px 18px;border-radius:10px 10px 0 0;font-size:18px;font-weight:bold">${esc(title)}</div>
<div style="border:1px solid #e5e7eb;border-top:0;border-radius:0 0 10px 10px;padding:18px">${inner}
${footerHtml}</div></div>`;

async function send(subject, html, text, attachments = []) {
  const cfg = await config();
  const to = bookTo(cfg);
  if (!cfg.on || !cfg.pass || !cfg.from) return { ok: null, error: OFF };
  if (!to.length) return { ok: null, error: NOBODY };
  try {
    await transport(cfg.from, cfg.pass).sendMail({
      from: { name: "Siddheshwar Transport", address: cfg.from },
      replyTo: cfg.from,
      to,
      subject: clean(subject),
      text: `${text}\n\n${footerText}`,
      html,
      attachments: [...attachments, await truckPicture()],
    });
    return { ok: true, error: null };
  } catch (e) {
    console.error("booking mail", e?.code, e?.message);
    return { ok: false, error: mailError(e) };
  }
}

const B_SQL = `SELECT b.*, v.vehicle_no FROM truck_bookings b JOIN vehicles v ON v.id = b.vehicle_id`;

// New bookings: one email with all the trucks in a table.
export async function mailBooked(ids) {
  try {
    const list = await db.prepare(`${B_SQL} WHERE b.id = ANY(?::int[]) ORDER BY b.lr_no`).all(ids);
    if (!list.length) return;
    const n = list.length;
    const subject = `Truck details - ${n} truck${n === 1 ? "" : "s"} - LR No. ${list.map((b) => b.lr_no).join(", ")} - ${day()}`;
    const th = "padding:8px 7px;background:#1e3a8a;color:#fff;text-align:left;font-size:12px;white-space:nowrap";
    const td = (i) => `padding:8px 7px;font-size:13px;border-bottom:1px solid #e5e7eb;${i % 2 ? "background:#f8fafc;" : ""}`;
    const rows = list
      .map((b, i) => `<tr><td style="${td(i)}font-weight:bold;color:#1e3a8a;font-size:15px">${esc(b.lr_no)}</td>
<td style="${td(i)}font-weight:bold;white-space:nowrap">${esc(b.vehicle_no)}</td><td style="${td(i)}">${esc(b.driver_name || "-")}</td>
<td style="${td(i)}font-weight:bold;white-space:nowrap">${esc(b.driver_phone || "-")}</td></tr>`)
      .join("");
    const html = page(`Truck & driver details - ${day()}`, "#1e3a8a", `<p>Dear Sir,</p>
<p>As requested, here ${n === 1 ? "is the truck" : `are the ${n} trucks`} for your loading. Please use these <b>LR numbers</b> on the invoice and e-way bill.</p>
<table cellpadding="0" cellspacing="0" style="border-collapse:collapse;width:100%;border:1px solid #e5e7eb">
<tr><th style="${th}">LR No.</th><th style="${th}">Truck No.</th><th style="${th}">Driver</th><th style="${th}">Mobile</th></tr>${rows}</table>`);
    const text = `Dear Sir,\n\nAs requested, the trucks for your loading. Please use these LR numbers on the invoice and e-way bill.\n\n${list
      .map((b, i) => `${i + 1}. LR No. ${b.lr_no} - Truck ${b.vehicle_no} - Driver ${b.driver_name || "-"} - Mobile ${b.driver_phone || "-"}`)
      .join("\n")}`;
    const r = await send(subject, html, text);
    await db.prepare("UPDATE truck_bookings SET mail_ok = ?, mail_error = ? WHERE id = ANY(?::int[])").run(r.ok, r.error, ids);
  } catch (e) {
    console.error("booking mail", e);
  }
}

// A truck / driver change: BEFORE (red, crossed out) → AFTER (green), unchanged lines in grey.
export async function mailChange(changeId) {
  try {
    const c = await db.prepare("SELECT * FROM truck_booking_changes WHERE id = ?").get(changeId);
    if (!c) return;
    const b = await db.prepare(`${B_SQL} WHERE b.id = ?`).get(c.booking_id);
    const before = JSON.parse(c.before);
    const after = JSON.parse(c.after);
    const lines = [
      ["Truck No.", before.vehicle_no, after.vehicle_no],
      ["Driver", before.driver_name, after.driver_name],
      ["Driver Mobile", before.driver_phone, after.driver_phone],
    ];
    const truckChanged = before.vehicle_no !== after.vehicle_no;
    const what = truckChanged && before.driver_name !== after.driver_name ? "Truck and driver" : truckChanged ? "Truck" : "Driver";
    const subject = `Change of ${what.toLowerCase()} - LR No. ${b.lr_no} - ${truckChanged ? `${before.vehicle_no} to ${after.vehicle_no}` : after.vehicle_no}`;
    const cell = "padding:10px 12px;border-bottom:1px solid #e5e7eb;font-size:14px";
    const rows = lines
      .map(([k, was, now]) =>
        (was || "") === (now || "")
          ? `<tr><td style="${cell};color:#6b7280">${esc(k)}</td><td colspan="2" style="${cell};color:#6b7280;text-align:center">${esc(now || "-")} <span style="font-size:12px">(no change)</span></td></tr>`
          : `<tr><td style="${cell};color:#374151;font-weight:bold">${esc(k)}</td>
<td style="${cell};background:#fef2f2;color:#b91c1c;text-decoration:line-through">${esc(was || "-")}</td>
<td style="${cell};background:#ecfdf5;color:#047857;font-weight:bold;font-size:15px">&#10132; ${esc(now || "-")}</td></tr>`)
      .join("");
    const lr = b.lr_id ? await getFull(b.lr_id) : null;
    const html = page(`${what} changed - LR No. ${b.lr_no}`, "#c2410c", `<p>Dear Sir,</p>
<p>For <b>LR No. ${esc(b.lr_no)}</b> we had to change the ${esc(what.toLowerCase())}. Please note the new details below.</p>
${c.reason ? `<p><span style="display:inline-block;background:#fef3c7;color:#92400e;border:1px solid #fcd34d;border-radius:999px;padding:4px 12px;font-weight:bold">Reason: ${esc(c.reason)}</span></p>` : ""}
<table cellpadding="0" cellspacing="0" style="border-collapse:collapse;width:100%;border:1px solid #e5e7eb">
<tr><th style="padding:9px 12px;background:#f3f4f6;text-align:left"></th>
<th style="padding:9px 12px;background:#dc2626;color:#fff;text-align:left">BEFORE</th>
<th style="padding:9px 12px;background:#059669;color:#fff;text-align:left">AFTER (use this)</th></tr>${rows}</table>
${lr ? "<p>The revised LR (all three copies) is attached.</p>" : ""}`);
    const text = `Dear Sir,\n\nFor LR No. ${b.lr_no} we had to change the ${what.toLowerCase()}.${c.reason ? ` Reason: ${c.reason}.` : ""}\n\n${lines
      .map(([k, was, now]) => ((was || "") === (now || "") ? `${k}: ${now || "-"} (no change)` : `${k}: BEFORE ${was || "-"}  ->  AFTER ${now || "-"}`))
      .join("\n")}`;
    const files = lr
      ? [{ filename: `LR-${clean(lr.lr_no).replace(/[^\w-]/g, "")}-revised.pdf`, content: Buffer.from(await lrPdf(lr, { mark: "REVISED" })), contentType: "application/pdf" }]
      : [];
    const r = await send(subject, html, text, files);
    await db.prepare("UPDATE truck_booking_changes SET mail_ok = ?, mail_error = ? WHERE id = ?").run(r.ok, r.error, c.id);
    // The LR page's email list shows the revised copy too.
    if (lr && r.ok != null) {
      const cfg = await config();
      await db
        .prepare("INSERT INTO lr_emails (lr_id, kind, recipients, ok, error, sent_by) VALUES (?, 'revised', ?, ?, ?, ?) RETURNING id")
        .run(lr.id, bookTo(cfg).join(", "), r.ok, r.error, c.changed_by);
    }
  } catch (e) {
    console.error("booking mail", e);
  }
}

// A booking that was emailed and then cancelled: tell them that truck is not coming.
export async function mailCancelled(b) {
  try {
    const subject = `Cancelled - LR No. ${b.lr_no} - truck ${b.vehicle_no} not coming`;
    const html = page(`LR No. ${b.lr_no} cancelled`, "#b91c1c", `<p>Dear Sir,</p>
<p>Please <b>cancel LR No. ${esc(b.lr_no)}</b> (truck <b>${esc(b.vehicle_no)}</b>, driver ${esc(b.driver_name || "-")}). This truck is not coming for this loading.</p>`);
    await send(subject, html, `Dear Sir,\n\nPlease cancel LR No. ${b.lr_no} (truck ${b.vehicle_no}, driver ${b.driver_name || "-"}). This truck is not coming for this loading.`);
  } catch (e) {
    console.error("booking mail", e);
  }
}
