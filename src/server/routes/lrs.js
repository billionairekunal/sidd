import { db, withTransaction, NOW, TODAY_IST, istDate } from "../db.js";
import { requireRole, route } from "../auth.js";
import { clientForConsignor } from "./billing.js";
import { isOffice, RATE_SQL } from "./transporters.js";
import { sumWeightKg, tripRates } from "../../lib/transporters.js";
import { axleOf, onCard } from "../../lib/billing.js";
import { isDate, todayIST } from "../../lib/papers.js";
import { after } from "next/server";
import { mailChanged, reasonOk, is12, coilInvoiceOk, goodsProblem, MAX_LR_PHOTOS, isChallan, challanOk, challansOf } from "../../lib/lrFields.js";
import { omLr } from "./om.js";
import { coilLr } from "./coil.js";
import { cleanPhoto } from "../photo.js";
import { freeNumbers, driverOf } from "./bookings.js";
import { lrsPdf } from "../lrPdf.js";
import { lrsExcel } from "../lrExcel.js";

// The email code (Gmail + PDF) loads only when an LR is mailed, after the answer, so saving an LR stays fast.
const mailLr = (...a) => import("./lrmail.js").then((m) => m.mailLr(...a));

const STATUSES = ["Draft", "In Transit", "Delivered", "Paid", "Disputed", "Cancelled"];

// Every legal state transition is listed explicitly with exactly who may
// perform it. Anything not listed here is not a legal transition at all,
// regardless of role — this is the authoritative check; the frontend's
// per-role button visibility is just a convenience on top of this.
const TRANSITIONS = {
  "Draft->In Transit": ["owner", "dispatcher"],
  "Draft->Cancelled": ["owner", "dispatcher"],
  "In Transit->Delivered": ["receiver", "owner", "dispatcher"], // Office: "Mark Delivered" in LR History
  "In Transit->Disputed": ["receiver"],
  "Delivered->Paid": ["receiver"],
  "Delivered->Disputed": ["owner", "dispatcher"],
  "Disputed->In Transit": ["owner", "dispatcher"],
  "Disputed->Delivered": ["owner", "dispatcher"],
  "Disputed->Cancelled": ["owner", "dispatcher"],
  "In Transit->Cancelled": ["owner", "dispatcher"], // "Cancel LR" at the bottom of the LR page, with a typed reason
  "Delivered->Cancelled": ["owner", "dispatcher"],
};

const VEHICLE_STATUS_BY_LR_STATUS = {
  "In Transit": "In Transit",
  Delivered: "Available",
  Paid: "Available",
  Disputed: "Available",
  Cancelled: "Available",
};

const count = async (text, ...params) => (await db.prepare(text).get(...params)).c;
const getLr = (id) => db.prepare("SELECT * FROM lrs WHERE id = ?").get(id);

// An LR with its goods, status log, vehicle and rate-card route — all in ONE query (the database
// is far away: every round trip costs time). No question marks in this SQL except parameters.
const LR_FULL = `
  SELECT l.*,
         COALESCE((SELECT json_agg(i ORDER BY i.id) FROM lr_items i WHERE i.lr_id = l.id), '[]') AS items,
         COALESCE((SELECT json_agg(s ORDER BY s.changed_at, s.id) FROM lr_status_log s WHERE s.lr_id = l.id), '[]') AS "statusLog",
         COALESCE((SELECT row_to_json(v) FROM vehicles v WHERE v.id = l.vehicle_id),
                  -- an "Other" LR's outside truck, typed on the LR
                  CASE WHEN l.other_vehicle_no IS NOT NULL THEN json_build_object('vehicle_no', l.other_vehicle_no, 'owner_name', l.other_company) END) AS vehicle,
         (SELECT json_build_object('id', r.id, 'from_location', r.from_location, 'to_location', r.to_location, 'axle', r.axle)
            FROM rate_routes r WHERE r.id = l.route_id) AS "rateRoute",
         (SELECT json_build_object('id', t.id, 'name', t.name, 'owner_name', t.owner_name, 'kind', t.kind)
            FROM transporters t WHERE t.id = l.transporter_id) AS transporter,
         -- who drives: a replacement driver's own name / phone (Truck Booking), else the paid driver
         CASE WHEN l.driver_name IS NOT NULL THEN json_build_object('name', l.driver_name, 'phone', l.driver_phone)
              ELSE (SELECT json_build_object('name', p.name, 'phone', p.phone) FROM payees p WHERE p.id = l.driver_id) END AS driver,
         (SELECT b.id FROM truck_bookings b WHERE b.lr_id = l.id) AS booking_id,
         (SELECT COUNT(*)::int FROM lr_photos f WHERE f.lr_id = l.id) AS photo_count
    FROM lrs l`;

// Transporter LRs carry their trip rates. Only Office sees what the client pays us; a transporter
// sees its own pay rate; LR Creator and Receiver see no rates.
function forUser(lr, user) {
  if (!lr || isOffice(user)) return lr;
  const { t_client_rate, t_pay_rate, coil_rate, ...rest } = lr;
  return user?.role === "transporter" ? { ...rest, t_pay_rate } : rest;
}
// Who may read LRs. A transporter gets only its own (mineOnly), the Om Logistic login only its desk's (T numbers), a coil truck's login that truck's coil LRs.
const readers = { roles: ["owner", "dispatcher", "creator", "transporter", "receiver", "om", "coil"] };
// A transporter login works only with its own LRs.
const mineOnly = (user) => (user?.role === "transporter" ? user.transporterId ?? -1 : null);
const maySee = (lr, user) => !!lr && (mineOnly(user) == null || lr.transporter_id === mineOnly(user)) && (user?.role !== "om" || !!lr.om_trip) &&
  (user?.role !== "coil" || (lr.category === "coil" && lr.vehicle_id === user.vehicleId));

// Consignment Note boxes: body key (camelCase) → column. Blank = null; GSTINs uppercased.
const NOTE_COLS = ["doc_no", "ref_no", "invoice_date", "seal_no", "packing", "consignor_gstin", "consignee_gstin"];
const camel = (c) => c.replace(/_(\w)/g, (_, x) => x.toUpperCase());
function noteFields(body = {}) {
  const out = {};
  for (const c of NOTE_COLS) {
    const v = body[camel(c)];
    if (v === undefined) continue;
    const s = String(v ?? "").trim().slice(0, 120);
    out[c] = s ? (c.endsWith("gstin") ? s.toUpperCase() : s) : null;
  }
  if (out.invoice_date && !/^\d{4}-\d{2}-\d{2}$/.test(out.invoice_date)) out.invoice_date = null;
  return out;
}

export const getFull = (id) => db.prepare(`${LR_FULL} WHERE l.id = ?`).get(id);

// Full LRs for some rows, in the same order.
async function serializeMany(rows) {
  if (!rows.length) return [];
  const full = await db.prepare(`${LR_FULL} WHERE l.id = ANY(?::int[])`).all(rows.map((r) => r.id));
  return rows.map((r) => full.find((f) => f.id === r.id));
}


function localDateString(date) {
  const yyyy = date.getFullYear();
  const mm = String(date.getMonth() + 1).padStart(2, "0");
  const dd = String(date.getDate()).padStart(2, "0");
  return `${yyyy}-${mm}-${dd}`;
}

// LR numbers: 01, 02, … 99, 100 (fresh start 16 Dec 2026), for every LR type incl. transporter trucks: the next number no LR and no Truck Booking holds.
// Runs inside the create transaction; the lock makes two LRs saved at the same moment wait in
// turn, so they never get the same number.
async function nextLrNumber(prefix) {
  await db.prepare("SELECT pg_advisory_xact_lock(34441)").get();
  return (await freeNumbers(1, prefix))[0];
}

// An LR's final location = the "to" of its rate card route, not the place typed on the LR (Sriperumbudur is billed as Chennai).
const CARD_PLACE = "COALESCE((SELECT r.to_location FROM rate_routes r WHERE r.id = route_id), 'Not on rate card')";
// Without spaces, dashes and small letters: "M&M chakan" = "M & M Chakan".
const placeKeySql = (col) => `regexp_replace(upper(${col}), '[^A-Z0-9]', '', 'g')`;

// History's filters → SQL WHERE (the list and its PDF / Excel downloads).
// place = the final location on the rate card: "Kia" is that place only, "~chakan" is every place with chakan in its name.
function lrWhere(query, user) {
  const { status, category, dateFrom, dateTo, search, transporterId, place } = query;
  const clauses = [];
  const params = [];
  const mine = mineOnly(user);
  if (mine != null || transporterId) {
    clauses.push("transporter_id = ?");
    params.push(mine ?? Number(transporterId));
  }
  if (user?.role === "om" || category === "om") clauses.push("om_trip IS NOT NULL");
  if (user?.role === "coil") {
    clauses.push("category = 'coil' AND vehicle_id = ?");
    params.push(user.vehicleId ?? -1);
  }
  if (status && status !== "All") {
    clauses.push("status = ?");
    params.push(status);
  }
  // Other = every outside truck, Returnable Other too (it is also under Returnable).
  if (category === "other") clauses.push("(category = 'other' OR other_vehicle_no IS NOT NULL)");
  else if (["line", "local", "transporter", "returnable", "coil"].includes(category)) {
    clauses.push("category = ?");
    params.push(category);
  }
  // Hired trucks by the transporter's kind: transporter-local / transporter-line.
  if (category === "transporter-local" || category === "transporter-line") {
    clauses.push("category = 'transporter' AND transporter_id IN (SELECT id FROM transporters WHERE kind = ?)");
    params.push(category.slice(12));
  }
  const placeKey = String(place || "").toUpperCase().replace(/[^A-Z0-9]/g, "");
  if (placeKey) {
    clauses.push(`${placeKeySql(CARD_PLACE)} LIKE ?`);
    params.push(String(place).startsWith("~") ? `%${placeKey}%` : placeKey);
  }
  if (dateFrom) {
    clauses.push("lr_date >= ?");
    params.push(dateFrom);
  }
  if (dateTo) {
    clauses.push("lr_date <= ?");
    params.push(dateTo);
  }
  if (search) {
    // ILIKE: case-insensitive, like SQLite's LIKE was.
    const any = ["lr_no ILIKE ?", "consignor_name ILIKE ?", "invoice_no ILIKE ?", "doc_no ILIKE ?"];
    params.push(`%${search}%`, `%${search}%`, `%${search}%`, `%${search}%`);
    // Truck number, however it is typed (MH-14-KQ-0851, mh14kq0851, 0851). Up to 3 plain digits is an LR number:
    // "85" must not bring every trip of truck 0851.
    const truck = String(search).replace(/[^A-Za-z0-9]/g, "");
    if (truck.length > 1 && !/^\d{1,3}$/.test(truck)) {
      const plate = (col) => `regexp_replace(${col}, '[^A-Za-z0-9]', '', 'g') ILIKE ?`;
      any.push(plate("other_vehicle_no"), `vehicle_id IN (SELECT id FROM vehicles WHERE ${plate("vehicle_no")})`);
      params.push(`%${truck}%`, `%${truck}%`);
    }
    clauses.push(`(${any.join(" OR ")})`);
  }
  return { where: clauses.length ? `WHERE ${clauses.join(" AND ")}` : "", params };
}

export const list = route(readers, async (req, res) => {
  const { page = "1", pageSize = "10" } = req.query;
  const { where, params } = lrWhere(req.query, req.user);
  const limit = Math.max(1, Math.min(100, parseInt(pageSize, 10) || 10));
  const offset = (Math.max(1, parseInt(page, 10) || 1) - 1) * limit;

  const [total, rows] = await Promise.all([
    count(`SELECT COUNT(*) AS c FROM lrs ${where}`, ...params),
    db.prepare(`${LR_FULL} ${where} ORDER BY id DESC LIMIT ? OFFSET ?`).all(...params, limit, offset),
  ]);

  res.json({
    data: rows.map((r) => forUser(r, req.user)),
    total,
    page: Number(page),
    pageSize: limit,
  });
});

// GET /api/lrs/places?<History filters> → every rate card final location of the LRs the other filters show, busiest first.
export const places = route(readers, async (req, res) => {
  const { where, params } = lrWhere({ ...req.query, place: "" }, req.user);
  res.json(
    await db
      .prepare(
        `SELECT MIN(trim(p)) AS place, COUNT(*)::int AS count FROM (SELECT ${CARD_PLACE} AS p FROM lrs ${where}) x
          GROUP BY ${placeKeySql("p")} ORDER BY MIN(p) = 'Not on rate card', 2 DESC, 1`
      )
      .all(...params)
  );
});

// GET /api/lrs/pdf?<History filters> (Office) → every LR that matches as ONE PDF for the office file: only the Consignor
// Copy (one page an LR), oldest first, in each LR's own Consignment Note design. The LR page still prints all 3 copies.
const PDF_MAX_PAGES = 750; // ~5 KB a page; the live server answers 4.5 MB at most
export const pdfAll = route(requireRole(["owner", "dispatcher"]), async (req, res) => {
  const copies = ["Consignor Copy"];
  const { where, params } = lrWhere(req.query, req.user);
  const n = await count(`SELECT COUNT(*) AS c FROM lrs ${where}`, ...params);
  if (!n) return res.status(404).json({ error: "No LRs match these filters." });
  if (n * copies.length > PDF_MAX_PAGES) {
    return res.status(413).json({ error: `${n} LRs is too many for one PDF (up to ${PDF_MAX_PAGES}). Pick fewer days and download again.` });
  }
  const rows = await db.prepare(`${LR_FULL} ${where} ORDER BY lr_date, id`).all(...params);
  const pdf = await lrsPdf(rows, { copies, title: `${n} LRs` });
  res.out = new Response(pdf, { headers: { "Content-Type": "application/pdf", "Cache-Control": "no-store" } });
});

// GET /api/lrs/excel?<History filters> (Office) → the same LRs as an Excel file with every detail, oldest first.
const EXCEL_MAX = 5000; // rows; the live server answers 4.5 MB at most
const inDay = (d) => String(d).split("-").reverse().join("-");
export const excelAll = route(requireRole(["owner", "dispatcher"]), async (req, res) => {
  const { where, params } = lrWhere(req.query, req.user);
  const n = await count(`SELECT COUNT(*) AS c FROM lrs ${where}`, ...params);
  if (!n) return res.status(404).json({ error: "No LRs match these filters." });
  const tooBig = () => res.status(413).json({ error: `${n} LRs is too many for one Excel file. Pick fewer days and download again.` });
  if (n > EXCEL_MAX) return tooBig();
  const [rows, extra] = await Promise.all([
    db.prepare(`${LR_FULL} ${where} ORDER BY lr_date, id`).all(...params),
    db.prepare(
      `SELECT x.id, (SELECT name FROM users u WHERE u.id = x.created_by) AS made_by,
              (SELECT b.bill_no FROM bills b WHERE b.id = x.bill_id OR b.lr_id = x.id ORDER BY b.id = x.bill_id DESC NULLS LAST LIMIT 1) AS bill_no
         FROM (SELECT * FROM lrs ${where}) x`
    ).all(...params),
  ]);
  const more = new Map(extra.map((x) => [x.id, x]));
  const { status, category, dateFrom: f, dateTo: t, search, transporterId, place } = req.query;
  const type = { line: "Line", local: "Local", other: "Other", returnable: "Returnable", "transporter-local": "Local Transporter", "transporter-line": "Line Transporter", om: "Om Logistic", coil: "Coil" }[category];
  const note = [
    `${n} ${n === 1 ? "LR" : "LRs"}`,
    `Date: ${f && t ? (f === t ? inDay(f) : `${inDay(f)} to ${inDay(t)}`) : f ? `from ${inDay(f)}` : t ? `till ${inDay(t)}` : "all dates"}`,
    `Type: ${type || "all"}`,
    ...(transporterId ? [`Transporter: ${rows[0].transporter?.name}`] : []),
    ...(place ? [`Final location (rate card): ${place.startsWith("~") ? `all with "${place.slice(1)}"` : place}`] : []),
    `Status: ${status && status !== "All" ? status : "all"}`,
    ...(search ? [`Search: ${search}`] : []),
  ].join("   |   ");
  const file = await lrsExcel(rows.map((r) => ({ ...r, ...more.get(r.id) })), { note });
  if (file.length > 4_300_000) return tooBig();
  res.out = new Response(file, { headers: { "Content-Type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", "Cache-Control": "no-store" } });
});

export const summary = route(requireRole(["owner", "dispatcher"]), async (req, res) => {
  const today = localDateString(new Date());
  const thirtyDaysAgo = localDateString(new Date(Date.now() - 30 * 24 * 60 * 60 * 1000));

  // One query for every count (was 10 separate round trips), plus the 5 latest LRs.
  const [c, recent] = await Promise.all([
    db.prepare(
      `SELECT
         (SELECT COUNT(*) FROM lrs WHERE status = 'In Transit') AS active_trips,
         (SELECT COUNT(*) FROM lrs WHERE status = 'In Transit' AND delivery_at IS NOT NULL) AS pending_pods,
         (SELECT COUNT(*) FROM lrs WHERE lr_date = ?) AS total_today,
         (SELECT COUNT(*) FROM lrs WHERE status = 'Draft') AS drafts,
         (SELECT COUNT(*) FROM lrs WHERE status = 'Disputed') AS disputed,
         (SELECT COUNT(*) FROM lrs WHERE status = 'Delivered' AND category <> 'returnable' AND (invoice_no IS NULL OR invoice_no = '')) AS pending_invoices,
         (SELECT COALESCE(SUM(amount), 0) FROM lrs WHERE lr_date >= ? AND status <> 'Cancelled') AS revenue,
         -- "Delayed": still in transit past its own dispatch day (no ETA field yet).
         (SELECT COUNT(*) FROM lrs WHERE status = 'In Transit' AND lr_date < ?) AS delayed,
         (SELECT COUNT(*) FROM lr_status_log WHERE status = 'Delivered' AND ${istDate("changed_at")} = ${TODAY_IST}) AS delivered_today`
    ).get(today, thirtyDaysAgo, today),
    db.prepare(`${LR_FULL} ORDER BY id DESC LIMIT 5`).all(),
  ]);

  res.json({
    activeTrips: c.active_trips,
    pendingPods: c.pending_pods,
    totalToday: c.total_today,
    drafts: c.drafts,
    disputed: c.disputed,
    pendingInvoices: c.pending_invoices,
    revenue30d: Number(c.revenue),
    delayed: c.delayed,
    deliveredToday: c.delivered_today,
    recent,
  });
});

export const reconciliation = route(requireRole(["owner", "dispatcher", "receiver"]), async (req, res) => {
  const [lrs, clients] = await Promise.all([
    db
      .prepare(
        `SELECT id, lr_no, lr_date, consignor_name, amount, status
         FROM lrs
         WHERE status NOT IN ('Draft', 'Cancelled')
         ORDER BY lr_date DESC, id DESC`
      )
      .all(),
    db.prepare("SELECT name, payment_terms_days FROM clients").all(),
  ]);
  const termsByClient = new Map(clients.map((c) => [c.name.toLowerCase(), c.payment_terms_days]));

  const today = new Date();
  const rows = lrs.map((lr) => {
    const termsDays = termsByClient.get(lr.consignor_name?.toLowerCase()) ?? 21;
    const dueDate = new Date(lr.lr_date);
    dueDate.setDate(dueDate.getDate() + termsDays);

    let settlementStatus;
    if (lr.status === "Paid") settlementStatus = "Paid";
    else if (lr.status !== "Delivered") settlementStatus = "Waiting";
    else settlementStatus = today > dueDate ? "Overdue" : "Eligible";

    return {
      id: lr.id,
      lrNo: lr.lr_no,
      lrDate: lr.lr_date,
      consignorName: lr.consignor_name,
      amount: lr.amount,
      dueDate: localDateString(dueDate),
      settlementStatus,
    };
  });

  const totalReceivables = rows
    .filter((r) => r.settlementStatus !== "Paid")
    .reduce((sum, r) => sum + r.amount, 0);
  const pendingRelease = rows
    .filter((r) => r.settlementStatus === "Overdue")
    .reduce((sum, r) => sum + r.amount, 0);
  const activeCount = rows.filter((r) => r.settlementStatus !== "Paid").length;

  res.json({ totalReceivables, pendingRelease, activeCount, rows });
});

export const deliveryPending = route(requireRole(["owner", "dispatcher", "receiver"]), async (req, res) => {
  const rows = await db
    .prepare(
      `SELECT lrs.id, lrs.lr_no, lrs.lr_date, lrs.consignor_name, lrs.from_location, lrs.to_location,
              lrs.updated_at,
              COALESCE(vehicles.vehicle_no, lrs.other_vehicle_no) AS vehicle_no, vehicles.vehicle_type,
              COALESCE(lrs.driver_name, p.name, vehicles.driver_name) AS driver_name, COALESCE(lrs.driver_phone, p.phone, vehicles.driver_phone) AS driver_phone
       FROM lrs
       LEFT JOIN vehicles ON vehicles.id = lrs.vehicle_id LEFT JOIN payees p ON p.id = lrs.driver_id
       WHERE lrs.status = 'In Transit'
       ORDER BY lrs.updated_at ASC`
    )
    .all();
  res.json(rows);
});

export const deliveryLog = route(requireRole(["owner", "dispatcher", "receiver"]), async (req, res) => {
  const { page = "1", pageSize = "10" } = req.query;
  const limit = Math.max(1, Math.min(100, parseInt(pageSize, 10) || 10));
  const offset = (Math.max(1, parseInt(page, 10) || 1) - 1) * limit;

  const [total, todayCount, rows] = await Promise.all([
    count("SELECT COUNT(*) AS c FROM lr_status_log WHERE status IN ('Delivered', 'Disputed')"),
    count(
      `SELECT COUNT(*) AS c FROM lr_status_log
       WHERE status IN ('Delivered', 'Disputed') AND ${istDate("changed_at")} = ${TODAY_IST}`
    ),
    db
      .prepare(
        `SELECT lr_status_log.status, lr_status_log.changed_at, lr_status_log.note,
                lrs.id AS lr_id, lrs.lr_no, lrs.consignor_name, lrs.from_location,
                COALESCE(vehicles.vehicle_no, lrs.other_vehicle_no) AS vehicle_no, COALESCE(lrs.driver_name, p.name, vehicles.driver_name) AS driver_name,
                users.name AS verified_by
         FROM lr_status_log
         JOIN lrs ON lrs.id = lr_status_log.lr_id
         LEFT JOIN vehicles ON vehicles.id = lrs.vehicle_id LEFT JOIN payees p ON p.id = lrs.driver_id
         LEFT JOIN users ON users.id = lr_status_log.changed_by
         WHERE lr_status_log.status IN ('Delivered', 'Disputed')
         ORDER BY lr_status_log.changed_at DESC
         LIMIT ? OFFSET ?`
      )
      .all(limit, offset),
  ]);

  res.json({ data: rows, total, todayCount, page: Number(page), pageSize: limit });
});

export const updateItems = route(requireRole(["receiver"]), async (req, res) => {
  const { id } = req.params;
  const lr = await getLr(id);
  if (!lr) return res.status(404).json({ error: "LR not found" });
  if (lr.status !== "In Transit") {
    return res.status(400).json({ error: "Receiving details can only be recorded while an LR is In Transit" });
  }

  const { items } = req.body || {};
  if (!Array.isArray(items)) {
    return res.status(400).json({ error: "items array is required" });
  }

  await withTransaction(async () => {
    const update = db.prepare(
      `UPDATE lr_items SET received_qty = ?, item_condition = ?, receiving_remarks = ?
       WHERE id = ? AND lr_id = ?`
    );
    for (const item of items) {
      await update.run(
        item.receivedQty ?? null,
        item.itemCondition ?? null,
        item.receivingRemarks ?? null,
        item.id,
        id
      );
    }
  });

  res.json(forUser(await getFull(id), req.user));
});

export const get = route(readers, async (req, res) => {
  const row = await getFull(req.params.id);
  if (!maySee(row, req.user)) return res.status(404).json({ error: "LR not found" });
  res.json(forUser(row, req.user));
});

// GET /api/lrs/:id/photos → { photos: [data URL] }: what was scanned to make this LR. Same logins as the LR itself.
export const photos = route(readers, async (req, res) => {
  const id = Number(req.params.id) || 0;
  const lr = await getLr(id);
  if (!maySee(lr, req.user)) return res.status(404).json({ error: "LR not found" });
  const rows = await db
    .prepare("SELECT 'data:' || mime || ';base64,' || replace(encode(photo, 'base64'), chr(10), '') AS src FROM lr_photos WHERE lr_id = ? ORDER BY id")
    .all(id);
  res.json({ photos: rows.map((r) => r.src) });
});

// Rupee field from the form: blank → null, otherwise a number (commas allowed).
export const money = (v) => {
  if (v == null || String(v).trim() === "") return null;
  const n = Number(String(v).replace(/,/g, ""));
  return Number.isFinite(n) ? n : null;
};

// "Other" LR: the outside-truck companies (saved list app_meta.other_companies + every name used on an LR)
// and the trucks used before with their last driver, so a second trip is one tap.
export const othersList = route({ roles: ["owner", "dispatcher", "creator"] }, async (_req, res) => {
  const [saved, used, trucks] = await Promise.all([
    db.prepare("SELECT value FROM app_meta WHERE key = 'other_companies'").get(),
    db.prepare("SELECT DISTINCT other_company AS name FROM lrs WHERE other_company IS NOT NULL").all(),
    db.prepare(
      `SELECT DISTINCT ON (other_vehicle_no) other_vehicle_no AS vehicle_no, other_company AS company, driver_name, driver_phone
         FROM lrs WHERE other_vehicle_no IS NOT NULL ORDER BY other_vehicle_no, id DESC`
    ).all(),
  ]);
  let list = [];
  try {
    list = JSON.parse(saved?.value || "[]");
  } catch {}
  const companies = [...new Map([...list, ...used.map((u) => u.name)].map((n) => [String(n).trim().toLowerCase(), String(n).trim()])).values()]
    .filter(Boolean)
    .sort((a, b) => a.localeCompare(b));
  res.json({ companies, trucks });
});

// A hired truck and its trip (New LR, Change LR) → [{ transporterId, rate, rates, gstPct }] or [null, what is wrong].
// mine = a transporter login may only use its own trucks.
export async function hiredTrip(vehicleId, rateId, items, mine = null) {
  if (!vehicleId) return [null, "Pick the transporter's truck"];
  const v = await db
    .prepare(
      `SELECT v.vehicle_no, v.status, v.vehicle_type, t.id AS transporter_id, t.gst_pct, t.active, t.kind
         FROM vehicles v JOIN transporters t ON t.id = v.transporter_id WHERE v.id = ?`
    )
    .get(vehicleId);
  if (!v || (mine != null && v.transporter_id !== mine)) return [null, "That truck isn't one of this transporter's trucks"];
  if (!v.active) return [null, "This transporter is switched off in Transporters"];
  // Its own trips, or (Line transporters) the shared Line rate list.
  const r = await db
    .prepare(`${RATE_SQL} WHERE r.id = ? AND (r.transporter_id = ? OR (r.transporter_id IS NULL AND ? = 'line'))`)
    .get(Number(rateId) || -1, v.transporter_id, v.kind);
  if (!r) return [null, "Pick the trip for this truck"];
  if (r.axle && axleOf(v.vehicle_type) !== r.axle) {
    return [null, `${r.place} is for ${r.axle === "multi" ? "MXL" : "SXL"} trucks — ${v.vehicle_no} is ${v.vehicle_type || "not marked SXL / MXL"}`];
  }
  const weightKg = sumWeightKg(items);
  const rates = tripRates(r, weightKg);
  if (rates.needsWeight && !(weightKg > 0)) return [null, `${r.place} is paid by weight — fill the Weight (Kg) in the goods lines`];
  return [{ transporterId: v.transporter_id, rate: r, rates, gstPct: v.gst_pct }];
}

// The rate-card route must belong to this company's client (Billing bills it at that route). → what is wrong, or null
export async function routeProblem(routeId, company, trip = null) {
  const [r, client] = await Promise.all([db.prepare("SELECT client_name FROM rate_routes WHERE id = ?").get(routeId), clientForConsignor(company)]);
  if (r && r.client_name === client?.name) return null;
  if (r && trip?.rates.routeId === routeId) return `This trip is billed to ${r.client_name} — the From company (consignor) must be ${r.client_name}`;
  return "That route isn't on this consignor's rate card";
}

export const create = route(requireRole(["owner", "dispatcher", "creator", "transporter", "om", "coil"]), async (req, res) => {
  const isTransporter = req.user?.role === "transporter";
  // Om Logistic login: places, billing route and hired trip are worked out here, never taken from the screen.
  let om = null;
  if (req.user?.role === "om") {
    const [x, err] = await omLr(req.body);
    if (err) return res.status(400).json({ error: err });
    om = x;
    req.body = om.body;
  }
  // Coil LR: a coil truck's login, or Office for one of those trucks. Places, rate and hired trip are worked out in coil.js.
  let coil = null;
  if (req.user?.role === "coil" || (isOffice(req.user) && req.body?.category === "coil")) {
    const [x, err] = await coilLr(req.body, req.user);
    if (err) return res.status(400).json({ error: err });
    coil = x;
    req.body = coil.body;
  }
  const challan = isChallan({ om_trip: om?.trip });
  const {
    transporterRateId,
    consignorName,
    consignorAddress,
    consigneeName,
    consigneeAddress,
    vehicleId,
    invoiceNo,
    invoiceValue,
    invoiceTax,
    invoiceTotal,
    ewayBillNo,
    freightTerms,
    amount,
    remarks,
    items,
    bookingId,
  } = req.body || {};
  // No date sent = the LR's date is the day it is saved (India), whatever the phone or the photo says.
  const lrDate = req.body?.lrDate || todayIST();
  if (!isDate(lrDate)) return res.status(400).json({ error: "The LR date is not right." });
  // A transporter login only makes transporter LRs, and doesn't use our client rate card.
  const category = isTransporter ? "transporter" : req.body?.category;
  let routeId = isTransporter ? null : req.body?.routeId;
  // The scanned photos (data URLs, shrunk by the browser) are saved with the LR.
  const shots = Array.isArray(req.body?.photos) ? req.body.photos : [];
  if (shots.length > MAX_LR_PHOTOS) return res.status(400).json({ error: `Only ${MAX_LR_PHOTOS} photos can be saved with one LR` });
  for (const p of shots) {
    const err = p ? cleanPhoto(p)[1] : "Photo must be a JPG or PNG image";
    if (err) return res.status(400).json({ error: err });
  }
  const note = noteFields(req.body);

  if (!["line", "local", "transporter", "other", "returnable", ...(coil ? ["coil"] : [])].includes(category)) {
    return res.status(400).json({ error: "Choose Local, Line or Transporter for this LR" });
  }
  // Returnable LR: made against the party's returnable document, so no invoice, e-way bill or value.
  const ret = category === "returnable";
  const retKind = ret && ["returnable", "transporter"].includes(req.body?.otherKind) ? req.body.otherKind : null; // Returnable (Line Transporter) Other
  const outside = category === "other" || !!retKind; // typed outside truck
  if (!ret) delete note.doc_no;
  if (ret) {
    if (!note.doc_no) return res.status(400).json({ error: "Type the Returnable Doc No. of the paper" });
    if (!vehicleId && !outside) return res.status(400).json({ error: "Pick the truck" });
    if (!(Array.isArray(items) && items.some((i) => String(i?.saidToContain || "").trim()))) return res.status(400).json({ error: "Fill the returnable material (name and quantity)" });
    // The same paper scanned twice must not make two LRs.
    const twin = await db
      .prepare("SELECT lr_no FROM lrs WHERE category = 'returnable' AND status <> 'Cancelled' AND lower(doc_no) = lower(?) AND invoice_date IS NOT DISTINCT FROM ?::text AND lower(trim(consignor_name)) = lower(trim(?))")
      .get(note.doc_no, note.invoice_date ?? null, String(consignorName || ""));
    if (twin) return res.status(409).json({ error: `Returnable Doc No. ${note.doc_no} already has an LR: LR ${twin.lr_no}` });
  }
  // Transporter LR: their truck + one of their trips; the trip's rates are copied onto the LR.
  let trip = coil?.hired || null;
  if (category === "transporter") {
    const [t, err] = om ? [om.hired] : await hiredTrip(vehicleId, transporterRateId, Array.isArray(items) ? items : [], isTransporter ? req.user.transporterId ?? -1 : null);
    if (err) return res.status(400).json({ error: err });
    // Rate-card route of the trip (Line trips): Billing bills the client on it.
    if (t.rates.routeId) routeId = t.rates.routeId;
    trip = t;
  }
  if (routeId) {
    const err = await routeProblem(routeId, ret ? consigneeName : consignorName, trip); // lrParty
    if (err) return res.status(400).json({ error: err });
  }
  // From / To are the rate card's names, whatever the screen sent; the real places print small. The Om desk has its own places.
  const { fromLocation: from, toLocation: to, fromPlace, toPlace } = req.body || {};
  const card = routeId && !om ? await db.prepare("SELECT from_location, to_location FROM rate_routes WHERE id = ?").get(routeId) : null;
  const typed = { fromLocation: String(from || "").trim(), toLocation: String(to || "").trim(), fromPlace: om ? "" : fromPlace, toPlace: om ? "" : toPlace };
  // no card route: the same rules, From / To stay as typed
  const places = onCard(typed, card || { from_location: typed.fromLocation, to_location: typed.toLocation }, trip && !coil && { fromLocation: trip.rate.from_location, toLocation: trip.rate.to_location });
  const { fromLocation, toLocation } = card ? places : typed;
  // Truck Booking: the LR takes the booked LR no., truck and driver.
  let booking = null;
  if (bookingId && !isTransporter) {
    booking = await db.prepare("SELECT * FROM truck_bookings WHERE id = ?").get(Number(bookingId));
    if (!booking || booking.status !== "booked") return res.status(409).json({ error: "This truck booking already has an LR (or was cancelled). Reload the page." });
    if (Number(vehicleId) !== booking.vehicle_id) return res.status(400).json({ error: "The truck is not the booked truck. Pick the booked truck or remove the booking." });
  }
  if (vehicleId) {
    const v = await db.prepare("SELECT vehicle_no, category, status FROM vehicles WHERE id = ?").get(vehicleId);
    if (!v) return res.status(400).json({ error: "Vehicle not found" });
    if (v.status === "Sold") return res.status(400).json({ error: `${v.vehicle_no} is sold — pick another vehicle` });
    if (ret) {
      if (!["local", "line"].includes(v.category)) return res.status(400).json({ error: "Pick one of our own trucks" });
    } else if (!coil && v.category !== category && !(booking && [v.category, category].every((x) => ["local", "line"].includes(x)))) { // a booked truck: Local or Line, as picked
      return res.status(400).json({ error: `${v.vehicle_no} is a ${v.category} vehicle — pick a ${category} vehicle for a ${category} LR` });
    }
  }

  // Another driver than the truck's own was picked or typed (a booking brings its own driver).
  let driver = booking || coil?.driver;
  // "Other": an outside truck, typed by hand. Company, truck no., driver and mobile are all needed.
  const other = outside && {
    company: String(req.body?.otherCompany || "").trim().slice(0, 80),
    vehicleNo: String(req.body?.otherVehicleNo || "").trim().toUpperCase().slice(0, 20),
    // Local / Line Other; Returnable Other / Returnable Other Line Transporter
    kind: ret ? retKind : ["local", "line"].includes(req.body?.otherKind) ? req.body.otherKind : null,
  };
  if (other) {
    const name = String(req.body?.driverName || "").trim().slice(0, 60);
    const phone = String(req.body?.driverPhone || "").replace(/\D/g, "").slice(-10);
    if (!other.company || !other.vehicleNo) return res.status(400).json({ error: "Type the truck owner's company and the truck number" });
    if (!name || phone.length < 10) return res.status(400).json({ error: "Type the driver's name and 10-digit mobile number" });
    if (vehicleId) return res.status(400).json({ error: "An Other LR has no truck of ours" });
    driver = { driver_id: null, driver_name: name, driver_phone: phone };
  }
  if (!booking && !coil && vehicleId && String(req.body?.driverName || "").trim()) {
    const [d, err] = await driverOf(Number(vehicleId), req.body);
    if (err) return res.status(400).json({ error: err });
    driver = d;
  }

  if (!consignorName || !consigneeName || !fromLocation || !toLocation) {
    return res.status(400).json({
      error: "consignorName, consigneeName, fromLocation and toLocation are required",
    });
  }

  // No gate-out step: an LR with a vehicle is dispatched (In Transit) as soon as
  // it's created; without a vehicle it waits as Draft until Office marks it In
  // Transit. Delivery and payment stay with the Receiver.
  const lrStatus = vehicleId || other ? "In Transit" : "Draft";

  // Each goods line can carry its own tax invoice. The LR keeps the list of invoice nos. and the
  // summed value, so search, billing and the dashboard keep reading lrs.invoice_no / invoice_value.
  const lines = (Array.isArray(items) ? items : []).map((i) => (ret ? { noOfPkgs: i?.noOfPkgs, saidToContain: i?.saidToContain } : i));
  if (!ret && goodsProblem(lines)) return res.status(400).json({ error: goodsProblem(lines) });
  const lineInvoices = [...new Set(lines.map((i) => String(i.invoiceNo || "").trim()).filter(Boolean))];
  const lineValues = lines.map((i) => money(i.invoiceValue)).filter((v) => v != null);
  // The LR's Invoice No. box plus any per-line invoice nos., each once.
  const lrInvoiceNo = ret ? "" : challan ? challansOf([invoiceNo, ...lineInvoices].join(",")).join(", ") : [...new Set([...String(invoiceNo || "").split(",").map((x) => x.trim()), ...lineInvoices].filter(Boolean))].join(", ");
  if (challan && !challanOk(lrInvoiceNo)) return res.status(400).json({ error: "Type the Challan No. as it is on the paper" });
  if (coil && !coilInvoiceOk(lrInvoiceNo)) return res.status(400).json({ error: "Type the Invoice No. as it is on the paper" });
  if (!ret && !challan && !coil && !is12(lrInvoiceNo)) return res.status(400).json({ error: "Invoice No. must be 12 digits (numbers only)" });
  const noEway = ret || ((challan || coil) && !String(ewayBillNo ?? "").trim()); // a challan trip has an e-way bill only sometimes
  if (!noEway && !is12(ewayBillNo)) return res.status(400).json({ error: "E-way Bill No. must be 12 digits (numbers only)" });
  const lrInvoiceValue = lineValues.length ? lineValues.reduce((a, b) => a + b, 0) : ret ? null : money(invoiceValue);

  let lrId;
  try {
  lrId = await withTransaction(async () => {
    if (booking) {
      // Lock the booking: two LRs made from it at the same moment → only the first gets it.
      const b = await db.prepare("SELECT status FROM truck_bookings WHERE id = ? FOR UPDATE").get(booking.id);
      if (b?.status !== "booked") throw Object.assign(new Error("This truck booking already has an LR. Reload the page."), { status: 409 });
    }
    const lrNo = booking ? booking.lr_no : await nextLrNumber(om ? "T" : coil ? "C" : ""); // every LR type: one series, the Om Logistic desk and the coil trucks their own
    // The same invoice must not make two LRs by mistake; "Make one more" (one invoice on two trucks) sends sameInvoice.
    // 000000000000 and the like stand for "no number".
    const invs = lrInvoiceNo.split(",").map((x) => x.trim()).filter((x) => x && !/^(.)\1*$/.test(x));
    if (invs.length && !om && !isTransporter && !req.body?.sameInvoice) {
      const twin = await db
        .prepare(
          `SELECT l.id, l.lr_no, l.lr_date, l.invoice_no, COALESCE(v.vehicle_no, l.other_vehicle_no) AS vehicle_no FROM lrs l LEFT JOIN vehicles v ON v.id = l.vehicle_id
            WHERE l.status <> 'Cancelled' AND string_to_array(replace(l.invoice_no, ' ', ''), ',') && string_to_array(?::text, ',') ORDER BY l.id DESC LIMIT 1`
        )
        .get(invs.map((x) => x.replace(/ /g, "")).join(","));
      if (twin) {
        const no = invs.find((x) => twin.invoice_no.includes(x));
        const e = new Error(`Invoice ${no} is already on LR ${twin.lr_no} (${[twin.vehicle_no, twin.lr_date.split("-").reverse().join("-")].filter(Boolean).join(", ")}).`);
        throw Object.assign(e, { status: 409, sameAs: { id: twin.id, lr_no: twin.lr_no } });
      }
    }
    const result = await db
      .prepare(
        `INSERT INTO lrs
          (lr_no, category, lr_date, consignor_name, consignor_address, consignee_name, consignee_address,
           vehicle_id, from_location, to_location, invoice_no, invoice_value, invoice_tax, invoice_total, eway_bill_no,
           freight_terms, amount, status, remarks, created_by, route_id, ${NOTE_COLS.join(", ")},
           transporter_id, t_rate_id, t_place, t_unit, t_client_rate, t_pay_rate, t_gst_pct, other_company, other_vehicle_no, other_kind, driver_name, driver_phone, driver_id, om_trip, from_place, to_place, coil_route_id, coil_rate, print_look)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ${NOTE_COLS.map(() => "?").join(", ")},
           ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?,
           -- driver = the booked driver, else the truck's current driver (Payments), kept even if the truck changes hands
           COALESCE(?::int, (SELECT id FROM payees WHERE vehicle_id = ? AND active AND kind <> 'staff' ORDER BY id LIMIT 1)), ?, ?, ?, ?, ?, 'named')` // print_look: see lrLook() in src/lib/lrFields.js
      )
      .run(
        lrNo,
        category,
        lrDate,
        consignorName.trim(),
        consignorAddress || null,
        consigneeName.trim(),
        consigneeAddress || null,
        vehicleId || null,
        fromLocation,
        toLocation,
        lrInvoiceNo || null,
        lrInvoiceValue,
        ret ? null : money(invoiceTax),
        // blank total = value + taxes
        ret ? null : money(invoiceTotal) ?? (lrInvoiceValue != null || money(invoiceTax) != null ? (lrInvoiceValue || 0) + (money(invoiceTax) || 0) : null),
        noEway ? null : String(ewayBillNo).split(",").map((x) => x.trim()).join(", "),
        // LR Creator doesn't set freight terms — always the default.
        (isOffice(req.user) && freightTerms) || "To Pay",
        amount || 0,
        lrStatus,
        remarks || null,
        req.user?.id || null,
        routeId || null,
        ...NOTE_COLS.map((c) => note[c] ?? null),
        trip?.transporterId ?? null,
        trip?.rate.id ?? null,
        trip?.rate.place ?? null,
        trip?.rate.unit ?? null,
        trip?.rates.clientRate ?? null,
        trip?.rates.payRate ?? null,
        trip?.gstPct ?? null,
        other ? other.company : null,
        other ? other.vehicleNo : null,
        other ? other.kind : null,
        driver?.driver_name ?? null,
        driver?.driver_phone ?? null,
        driver?.driver_id ?? null,
        driver ? null : vehicleId || null, // a picked / typed driver is final: no falling back to the truck's own
        om?.trip ?? null,
        places.fromPlace || null,
        places.toPlace || null,
        coil?.routeId ?? null,
        coil?.rate ?? null
      );

    const lrId = result.lastInsertRowid;

    const insertItem = db.prepare(
      "INSERT INTO lr_items (lr_id, no_of_pkgs, said_to_contain, weight_kg, rate_per_kg, freight_amount, remarks, invoice_no, invoice_value) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)"
    );
    for (const item of lines) {
      await insertItem.run(
        lrId,
        item.noOfPkgs || null,
        item.saidToContain || null,
        item.weightKg || null,
        item.ratePerKg || null,
        item.freightAmount || null,
        item.remarks || null,
        String(item.invoiceNo || "").trim() || null,
        money(item.invoiceValue) == null ? null : String(money(item.invoiceValue))
      );
    }

    for (const p of shots) {
      const [head, data] = p.split(";base64,");
      await db.prepare("INSERT INTO lr_photos (lr_id, mime, photo) VALUES (?, ?, decode(?, 'base64'))").run(lrId, head.slice(5), data);
    }

    await db
      .prepare("INSERT INTO lr_status_log (lr_id, status, note, changed_by) VALUES (?, ?, ?, ?)")
      .run(lrId, lrStatus, lrStatus === "In Transit" ? "LR created and dispatched" : "LR created", req.user?.id || null);

    if (lrStatus === "In Transit" && vehicleId) { // Other LRs have no truck of ours
      // A hired coil truck stays free for its other trips.
      await db.prepare("UPDATE vehicles SET status = 'In Transit' WHERE id = ? AND (transporter_id IS NULL OR NOT ?::boolean)").run(vehicleId, !!coil);
    }
    if (booking) await db.prepare("UPDATE truck_bookings SET status = 'lr', lr_id = ? WHERE id = ?").run(lrId, booking.id);

    return lrId;
  });
  } catch (e) {
    if (e.status === 409) return res.status(409).json({ error: e.message, sameAs: e.sameAs });
    throw e;
  }

  const full = await getFull(lrId);
  after(() => mailLr(full, "new", { userId: req.user?.id })); // client's LR email, after the answer
  res.status(201).json(forUser(full, req.user));
});

export const setStatus = route(async (req, res) => {
  const { id } = req.params;
  const { status, note, on } = req.body || {};
  if (!STATUSES.includes(status)) {
    return res.status(400).json({ error: `status must be one of ${STATUSES.join(", ")}` });
  }
  const lr = await getLr(id);
  if (!lr) return res.status(404).json({ error: "LR not found" });

  const allowedRoles = TRANSITIONS[`${lr.status}->${status}`];
  if (!allowedRoles) {
    return res.status(400).json({ error: `Cannot move an LR from ${lr.status} to ${status}` });
  }
  if (!allowedRoles.includes(req.user?.role)) {
    return res.status(403).json({
      error: `Only ${allowedRoles.join(" or ")} can move an LR from ${lr.status} to ${status}`,
    });
  }

  // Delivered on an earlier day (Arrivals): that day is kept, because bills take the unloading date from the log.
  if (on != null && (status !== "Delivered" || !isDate(on) || on < String(lr.lr_date).slice(0, 10) || on > todayIST()))
    return res.status(400).json({ error: "The delivery date must be from the LR date up to today." });
  const at = on && on !== todayIST() ? `${on} 06:30:00` : null; // noon in India, kept in UTC

  if (status === "Cancelled" && !reasonOk(note)) return res.status(400).json({ error: "Type the reason for cancelling this LR." });

  const RECEIVER_NOTE_BY_STATUS = {
    Delivered: "Delivery confirmed",
    Disputed: "Delivery disputed",
    Paid: "Payment received",
  };

  const resolvedNote =
    (status === "Cancelled" && `${String(note).trim().slice(0, 200)} (by ${req.user.name})`) ||
    note ||
    (status === "In Transit" && lr.status === "Draft"
      ? `Dispatched by ${req.user?.name}`
      : req.user?.role === "receiver"
        ? `${RECEIVER_NOTE_BY_STATUS[status] || status} by ${req.user.name}`
        : null);

  const problem = await withTransaction(async () => {
    if (status === "Cancelled") {
      // Locked, so a bill made in the same moment can't be missed. Money of this trip would drop out of its screens: take it back first.
      const now = await db.prepare("SELECT status, bill_id FROM lrs WHERE id = ? FOR UPDATE").get(id);
      if (now.status !== lr.status) return `LR ${lr.lr_no} was just changed by someone else. Reload the page.`;
      if (now.bill_id || (await db.prepare("SELECT 1 AS x FROM bills WHERE lr_id = ?").get(id))) return `LR ${lr.lr_no} is on a bill. Remove that bill first, then cancel the LR.`;
      if (await db.prepare("SELECT 1 AS x FROM trip_sheets WHERE lr_id = ? AND given_on IS NOT NULL").get(id)) return `Advance is already given for LR ${lr.lr_no}. Take it back in Salaries & Trips first, then cancel the LR.`;
      if (await db.prepare("SELECT 1 AS x FROM diesel_trips WHERE lr_id = ? AND closed_on IS NOT NULL").get(id)) return `The diesel of LR ${lr.lr_no} is already finished. Open it again in Diesel first, then cancel the LR.`;
    }
    await db.prepare(`UPDATE lrs SET status = ?, updated_at = ${NOW} WHERE id = ?`).run(status, id);
    await db
      .prepare(`INSERT INTO lr_status_log (lr_id, status, note, changed_by, changed_at) VALUES (?, ?, ?, ?, COALESCE(GREATEST(?::text, (SELECT MAX(changed_at) FROM lr_status_log WHERE lr_id = ? AND ?::text IS NOT NULL AND left(changed_at, 10) = left(?::text, 10))), ${NOW}))`)
      .run(id, status, resolvedNote, req.user?.id || null, at, id, at, at);

    if (lr.vehicle_id) {
      if (status === "In Transit") {
        await db.prepare("UPDATE vehicles SET status = 'In Transit' WHERE id = ?").run(lr.vehicle_id);
      } else if (VEHICLE_STATUS_BY_LR_STATUS[status]) {
        // A local truck can have several running LRs: it is free after the last one.
        await db.prepare("UPDATE vehicles SET status = ? WHERE id = ? AND NOT EXISTS (SELECT 1 FROM lrs x WHERE x.vehicle_id = vehicles.id AND x.status = 'In Transit')").run(VEHICLE_STATUS_BY_LR_STATUS[status], lr.vehicle_id);
      }
    }
  });

  if (problem) return res.status(409).json({ error: problem });

  if (status === "Cancelled") after(() => mailLr(id, "cancelled", { userId: req.user?.id }));
  res.json(forUser(await getFull(id), req.user));
});

export const update = route(requireRole(["owner", "dispatcher"]), async (req, res) => {
  const { id } = req.params;
  const lr = await getLr(id);
  if (!lr) return res.status(404).json({ error: "LR not found" });

  const {
    consignorName,
    consignorAddress,
    consigneeName,
    consigneeAddress,
    vehicleId,
    fromLocation,
    toLocation,
    invoiceNo,
    invoiceValue,
    invoiceTax,
    invoiceTotal,
    ewayBillNo,
    freightTerms,
    amount,
    remarks,
  } = req.body || {};
  const note = noteFields(req.body);

  await db
    .prepare(
      `UPDATE lrs SET
        consignor_name = COALESCE(?, consignor_name),
        consignor_address = COALESCE(?, consignor_address),
        consignee_name = COALESCE(?, consignee_name),
        consignee_address = COALESCE(?, consignee_address),
        vehicle_id = COALESCE(?::int, vehicle_id),
        from_location = COALESCE(?, from_location),
        to_location = COALESCE(?, to_location),
        invoice_no = COALESCE(?, invoice_no),
        invoice_value = COALESCE(?::double precision, invoice_value),
        invoice_tax = COALESCE(?::double precision, invoice_tax),
        invoice_total = COALESCE(?::double precision, invoice_total),
        eway_bill_no = COALESCE(?, eway_bill_no),
        freight_terms = COALESCE(?, freight_terms),
        amount = COALESCE(?::double precision, amount),
        remarks = COALESCE(?, remarks),
        ${NOTE_COLS.map((c) => `${c} = COALESCE(?, ${c})`).join(", ")},
        updated_at = ${NOW}
       WHERE id = ?`
    )
    .run(
      consignorName ?? null,
      consignorAddress ?? null,
      consigneeName ?? null,
      consigneeAddress ?? null,
      vehicleId ?? null,
      fromLocation ?? null,
      toLocation ?? null,
      invoiceNo ?? null,
      money(invoiceValue),
      money(invoiceTax),
      money(invoiceTotal),
      ewayBillNo ?? null,
      freightTerms ?? null,
      amount ?? null,
      remarks ?? null,
      ...NOTE_COLS.map((c) => note[c] ?? null),
      id
    );

  const full = await getFull(id);
  if (mailChanged(lr, full).length) after(() => mailLr(full, "revised", { userId: req.user?.id }));
  res.json(forUser(full, req.user));
});

// New LR choices Office makes in Settings (app_meta.lr_form_extras): boxes that are on (off = hidden), and the
// company filled in by default (client = clients.id) with its usual From place.
const EXTRAS = "lr_form_extras";
const cleanExtras = (v) => ({
  packing: v?.packing === true,
  seal: v?.seal === true,
  webcam: v?.webcam === true,
  client: Number.isInteger(v?.client) && v.client > 0 ? v.client : null,
  from: String(v?.from || "").trim().slice(0, 80),
});
export const readExtras = async () => {
  const row = await db.prepare("SELECT value FROM app_meta WHERE key = ?").get(EXTRAS);
  try {
    return cleanExtras(JSON.parse(row?.value || "{}"));
  } catch {
    return cleanExtras({});
  }
};
export const extras = route(async (_req, res) => res.json(await readExtras()));
export const saveExtras = route({ roles: ["owner", "dispatcher"] }, async (req, res) => {
  const v = cleanExtras({ ...(await readExtras()), ...req.body }); // only what was sent changes
  await db
    .prepare("INSERT INTO app_meta (key, value) VALUES (?, ?) ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value RETURNING key")
    .run(EXTRAS, JSON.stringify(v));
  res.json(v);
});
