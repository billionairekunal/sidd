import { db, withTransaction } from "../db.js";
import { route } from "../auth.js";
import { isDate } from "../../lib/papers.js";
import {
  fortnight, previousFortnight, isMonth, clientKey, norm, matchRoute, billTotals, returnable, routeLabel, returnRate,
} from "../../lib/billing.js";

const office = { roles: ["owner", "dispatcher"] };

const ddmmyyyy = (d) => (d ? d.split("-").reverse().join("/") : "");

function parsePeriod(q) {
  const half = Number(q.half);
  if (!isMonth(q.month) || (half !== 1 && half !== 2)) return null;
  return fortnight(q.month, half);
}

async function billsWithLines(where, ...params) {
  const bills = await db.prepare(`SELECT * FROM bills WHERE ${where} ORDER BY kind DESC, id`).all(...params);
  if (!bills.length) return [];
  const lines = await db
    .prepare("SELECT * FROM bill_lines WHERE bill_id = ANY(?::int[]) ORDER BY id")
    .all(bills.map((b) => b.id));
  return bills.map((b) => ({ ...b, lines: lines.filter((l) => l.bill_id === b.id) }));
}

// Everything the Billing screen and the print page need for one client and one fortnight.
async function loadPeriod(clientName, p) {
  const client = await db.prepare("SELECT * FROM clients WHERE name = ?").get(clientName);
  if (!client) return null;
  const prev = previousFortnight(p.month, p.half);
  const [routes, lrs, bills, prevLines] = await Promise.all([
    db.prepare("SELECT * FROM rate_routes WHERE client_name = ? ORDER BY id").all(client.name),
    // Consignor typed many ways → match on the client's first word (see clientKey).
    db.prepare(
      `SELECT l.id, l.lr_no, l.lr_date, l.category, l.status, l.consignor_name, l.from_location, l.to_location,
              l.route_id, l.vehicle_id, v.vehicle_no, v.vehicle_type, l.invoice_no, l.consignee_name,
              -- Goods for the cover list: material names, packages and weight (first number in each typed field).
              -- No question marks in this SQL, not even in comments: db.prepare turns each one into a parameter.
              (SELECT string_agg(DISTINCT NULLIF(trim(i.said_to_contain), ''), ', ') FROM lr_items i WHERE i.lr_id = l.id) AS material,
              (SELECT sum(substring(i.no_of_pkgs FROM '[0-9][0-9]*[.]{0,1}[0-9]*')::float8) FROM lr_items i WHERE i.lr_id = l.id) AS qty,
              (SELECT sum(substring(i.weight_kg FROM '[0-9][0-9]*[.]{0,1}[0-9]*')::float8) FROM lr_items i WHERE i.lr_id = l.id) AS weight
         FROM lrs l LEFT JOIN vehicles v ON v.id = l.vehicle_id
        WHERE l.lr_date BETWEEN ? AND ? AND l.status <> 'Cancelled'
          AND regexp_replace(lower(l.consignor_name), '[^a-z0-9]', '', 'g') LIKE ?
        ORDER BY l.lr_date, l.id`
    ).all(p.start, p.end, `${clientKey(client.name)}%`),
    billsWithLines("client_name = ? AND period_start = ?", client.name, p.start),
    db.prepare(
      `SELECT bl.route_id, bl.carry_out FROM bill_lines bl JOIN bills b ON b.id = bl.bill_id
        WHERE b.kind = 'returnable' AND b.client_name = ? AND b.period_start = ?`
    ).all(client.name, prev.start),
  ]);

  const withTotals = (b) => ({ ...b, ...billTotals(b.lines, b.gst_rate, client.gstin) });
  const allBills = bills.map(withTotals);
  const trips = lrs.map((lr) => {
    const picked = lr.route_id ? routes.find((r) => r.id === lr.route_id) : null;
    const route = picked || matchRoute(lr, routes);
    return {
      ...lr,
      billable: lr.status !== "Draft", // Draft = no vehicle yet, the trip hasn't run
      route,
      routeAuto: !picked && !!route,
      bill: allBills.find((b) => b.kind === "trip" && b.lr_id === lr.id) || null,
    };
  });

  const retBill = allBills.find((b) => b.kind === "returnable") || null;
  const returnables = routes
    .filter((r) => r.returnable)
    .map((r) => {
      const line = retBill?.lines.find((l) => l.route_id === r.id);
      const suggestedCarryIn = prevLines.find((l) => l.route_id === r.id)?.carry_out ?? 0;
      const trips_ = trips.filter((t) => t.billable && t.route?.id === r.id).length;
      const carryIn = line ? line.carry_in ?? 0 : suggestedCarryIn;
      return { route: r, trips: trips_, carryIn, suggestedCarryIn, ...returnable(trips_, carryIn) };
    });

  return { client, period: p, routes, trips, returnables, bills: allBills, returnableBill: retBill };
}

export const period = route(office, async (req, res) => {
  const p = parsePeriod(req.query);
  if (!p) return res.status(400).json({ error: "month (YYYY-MM) and half (1 or 2) are required" });
  const data = await loadPeriod(req.query.client, p);
  if (!data) return res.status(404).json({ error: "Client not found" });
  res.json(data);
});

// Next free number for a prefix: highest numeric suffix + 1.
async function nextSeq(prefix) {
  const rows = await db.prepare("SELECT bill_no FROM bills WHERE left(bill_no, ?) = ?").all(prefix.length, prefix);
  return rows.reduce((max, r) => Math.max(max, Number(r.bill_no.slice(prefix.length)) || 0), 0) + 1;
}

const tripParticulars = (t) =>
  `${/^LR/i.test(t.lr_no) ? "" : "LR "}${t.lr_no} dt. ${ddmmyyyy(t.lr_date)} · Vehicle ${t.vehicle_no || "—"} · ${routeLabel(t.route)}`;

const returnableParticulars = (x) =>
  `Returnable empties ${routeLabel(x.route)}: ${x.trips} trips this fortnight + ${x.carryIn} carried = ${x.counted} → ` +
  `${x.paid} paid return trip${x.paid === 1 ? "" : "s"} (1 per 4); ${x.carryOut} carried forward`;

// POST { client, month, half, billDate, carryIn: { [routeId]: n } }
// → one bill per unbilled trip that has a route, and the fortnight's returnable bill (recalculated).
export const generate = route(office, async (req, res) => {
  const b = req.body || {};
  const p = parsePeriod(b);
  if (!p) return res.status(400).json({ error: "month (YYYY-MM) and half (1 or 2) are required" });
  if (!isDate(b.billDate)) return res.status(400).json({ error: "Bill date is required" });
  const data = await loadPeriod(b.client, p);
  if (!data) return res.status(404).json({ error: "Client not found" });
  const { client } = data;
  const prefix = client.bill_prefix;

  const made = await withTransaction(async () => {
    let seq = await nextSeq(prefix);
    let count = 0;
    const insertBill = (billNo, kind, lrId) =>
      db.prepare(
        `INSERT INTO bills (bill_no, bill_date, kind, client_name, period_start, period_end, lr_id, gst_rate, created_by)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
      ).run(billNo, b.billDate, kind, client.name, p.start, p.end, lrId, client.gst_rate, req.user.id);
    // Many rows per statement: the database is far away, one round trip per bill is too slow.
    const insertLines = (lines) =>
      lines.length &&
      db.prepare(
        `INSERT INTO bill_lines (bill_id, route_id, particulars, qty, rate, trips, carry_in, carry_out) VALUES ${lines.map(() => "(?, ?, ?, ?, ?, ?, ?, ?)").join(", ")}`
      ).run(...lines.flatMap((l) => [l.bill_id, l.route_id, l.particulars, l.qty, l.rate, l.trips ?? null, l.carry_in ?? null, l.carry_out ?? null]));

    const todo = data.trips.filter((t) => t.billable && t.route && !t.bill);
    if (todo.length) {
      const rows = await db.prepare(
        `INSERT INTO bills (bill_no, bill_date, kind, client_name, period_start, period_end, lr_id, gst_rate, created_by)
         VALUES ${todo.map(() => "(?, ?, 'trip', ?, ?, ?, ?, ?, ?)").join(", ")} RETURNING id, lr_id`
      ).all(...todo.flatMap((t) => [`${prefix}${seq++}`, b.billDate, client.name, p.start, p.end, t.id, client.gst_rate, req.user.id]));
      await insertLines(todo.flatMap((t) => {
        const bill_id = rows.find((r) => r.lr_id === t.id).id;
        const trip = { bill_id, route_id: t.route.id, particulars: tripParticulars(t), qty: 1, rate: t.route.rate };
        // Mathadi (loading/unloading labour) at that plant: its own line on the bill.
        return t.route.mathadi > 0
          ? [trip, { bill_id, route_id: t.route.id, particulars: `Mathadi charges — ${t.route.to_location}`, qty: 1, rate: t.route.mathadi }]
          : [trip];
      }));
      count = todo.length;
    }

    // Returnable bill: recalculated every time (office can edit it afterwards).
    const lines = data.returnables
      .map((x) => {
        const override = b.carryIn?.[x.route.id];
        const carryIn = Number.isInteger(Number(override)) && Number(override) >= 0 ? Number(override) : x.carryIn;
        return { ...x, carryIn, ...returnable(x.trips, carryIn) };
      })
      .filter((x) => x.counted > 0);
    const paidAny = lines.some((x) => x.paid > 0);
    let ret = data.returnableBill;
    if (ret) {
      await db.prepare("DELETE FROM bill_lines WHERE bill_id = ?").run(ret.id);
      if (!lines.length) {
        await db.prepare("DELETE FROM bills WHERE id = ?").run(ret.id);
        ret = null;
      } else {
        // A ₹0 returnable record has no number; it gets one once trips are paid.
        const billNo = ret.bill_no || (paidAny ? `${prefix}${seq++}` : null);
        await db.prepare("UPDATE bills SET bill_date = ?, bill_no = ?, gst_rate = ? WHERE id = ?").run(b.billDate, billNo, client.gst_rate, ret.id);
      }
    } else if (lines.length) {
      const r = await insertBill(paidAny ? `${prefix}${seq++}` : null, "returnable", null);
      ret = { id: r.lastInsertRowid };
    }
    if (ret) {
      await insertLines(lines.map((x) => ({
        bill_id: ret.id, route_id: x.route.id, particulars: returnableParticulars(x), qty: x.paid, rate: returnRate(x.route),
        trips: x.trips, carry_in: x.carryIn, carry_out: x.carryOut,
      })));
    }
    return count;
  });

  res.json({ made, ...(await loadPeriod(client.name, p)) });
});

// POST { lrId, routeId|null } — office picks the rate-card route for an LR.
export const setLrRoute = route(office, async (req, res) => {
  const { lrId, routeId } = req.body || {};
  if (routeId && !(await db.prepare("SELECT 1 FROM rate_routes WHERE id = ?").get(routeId))) {
    return res.status(400).json({ error: "Route not found" });
  }
  await db.prepare("UPDATE lrs SET route_id = ? WHERE id = ?").run(routeId || null, lrId);
  res.json({ ok: true });
});

// PATCH { bill_no, bill_date, lines: [{ id, particulars, qty, rate }] }
export const updateBill = route(office, async (req, res) => {
  const bill = (await billsWithLines("id = ?", req.params.id))[0];
  if (!bill) return res.status(404).json({ error: "Bill not found" });
  const b = req.body || {};
  if (b.bill_no !== undefined && !String(b.bill_no).trim() && bill.kind === "trip") {
    return res.status(400).json({ error: "Bill number can't be empty" });
  }
  if (b.bill_date !== undefined && !isDate(b.bill_date)) return res.status(400).json({ error: "Bill date is invalid" });
  for (const l of b.lines || []) {
    if (!bill.lines.some((x) => x.id === l.id)) return res.status(400).json({ error: "Line not on this bill" });
    if (!String(l.particulars || "").trim()) return res.status(400).json({ error: "Particulars can't be empty" });
    if (!(Number(l.qty) >= 0) || !(Number(l.rate) >= 0)) return res.status(400).json({ error: "Qty and rate must be 0 or more" });
  }
  try {
    await withTransaction(async () => {
      if (b.bill_no !== undefined || b.bill_date !== undefined || b.title !== undefined) {
        await db.prepare("UPDATE bills SET bill_no = ?, bill_date = ?, title = ? WHERE id = ?").run(
          b.bill_no !== undefined ? String(b.bill_no).trim() || null : bill.bill_no,
          b.bill_date ?? bill.bill_date,
          b.title !== undefined ? String(b.title).trim().slice(0, 60) || null : bill.title, // empty = default name
          bill.id
        );
      }
      for (const l of b.lines || []) {
        const old = bill.lines.find((x) => x.id === l.id);
        // Returnable line: paid trips changed → what's left to carry changes too.
        const carryOut = old.trips == null ? null : Math.max(0, old.trips + (old.carry_in || 0) - 4 * Number(l.qty));
        await db.prepare("UPDATE bill_lines SET particulars = ?, qty = ?, rate = ?, carry_out = ? WHERE id = ?")
          .run(String(l.particulars).trim(), Number(l.qty), Number(l.rate), carryOut, l.id);
      }
    });
  } catch (err) {
    if (err.code === "23505") return res.status(409).json({ error: "That bill number is already used" });
    throw err;
  }
  res.json({ ok: true });
});

export const removeBill = route(office, async (req, res) => {
  await db.prepare("DELETE FROM bills WHERE id = ?").run(req.params.id);
  res.json({ ok: true });
});

// Client a consignor name belongs to (same first word, see clientKey), or null.
export async function clientForConsignor(consignor) {
  const key = norm(consignor);
  if (!key) return null;
  const clients = await db.prepare("SELECT name FROM clients").all();
  return clients.find((c) => clientKey(c.name) && key.startsWith(clientKey(c.name))) || null;
}

// GET ?consignor= → that client's rate-card routes for New LR. No rates: the LR Creator picks the
// route, money stays with Office.
export const routesForConsignor = route({ roles: ["owner", "dispatcher", "creator"] }, async (req, res) => {
  const client = await clientForConsignor(req.query.consignor);
  const routes = client
    ? await db.prepare("SELECT id, from_location, to_location, axle FROM rate_routes WHERE client_name = ? ORDER BY id").all(client.name)
    : [];
  res.json({ client: client?.name || null, routes });
});

// ---- Rate card ----

function cleanRate(b = {}) {
  const blank = (v) => v === "" || v == null;
  const out = {
    from_location: String(b.from_location || "").trim(),
    to_location: String(b.to_location || "").trim(),
    axle: b.axle === "single" || b.axle === "multi" ? b.axle : null,
    rate: Number(b.rate),
    mathadi: blank(b.mathadi) ? 0 : Number(b.mathadi),
    returnable: !!b.returnable,
    return_rate: b.returnable && !blank(b.return_rate) ? Number(b.return_rate) : null,
  };
  if (!out.from_location || !out.to_location) return [null, "From and To are required"];
  if (!(out.rate >= 0)) return [null, "Rate must be 0 or more"];
  if (!(out.mathadi >= 0)) return [null, "Mathadi must be 0 or more"];
  if (out.return_rate != null && !(out.return_rate >= 0)) return [null, "Return-trip rate must be 0 or more"];
  return [out, null];
}
const RATE_COLS = ["from_location", "to_location", "axle", "rate", "mathadi", "returnable", "return_rate"];

export const listRates = route(office, async (req, res) => {
  const client = await db.prepare("SELECT * FROM clients WHERE name = ?").get(req.query.client);
  if (!client) return res.status(404).json({ error: "Client not found" });
  const routes = await db.prepare("SELECT * FROM rate_routes WHERE client_name = ? ORDER BY id").all(client.name);
  res.json({ client, routes });
});

export const createRate = route(office, async (req, res) => {
  const client = await db.prepare("SELECT name FROM clients WHERE name = ?").get(req.body?.client);
  if (!client) return res.status(400).json({ error: "Client not found" });
  const [v, error] = cleanRate(req.body);
  if (error) return res.status(400).json({ error });
  const r = await db.prepare(`INSERT INTO rate_routes (client_name, ${RATE_COLS}) VALUES (?, ${RATE_COLS.map(() => "?")})`)
    .run(client.name, ...RATE_COLS.map((k) => v[k]));
  res.status(201).json(await db.prepare("SELECT * FROM rate_routes WHERE id = ?").get(r.lastInsertRowid));
});

export const updateRate = route(office, async (req, res) => {
  const [v, error] = cleanRate(req.body);
  if (error) return res.status(400).json({ error });
  await db.prepare(`UPDATE rate_routes SET ${RATE_COLS.map((k) => `${k} = ?`)} WHERE id = ?`)
    .run(...RATE_COLS.map((k) => v[k]), req.params.id);
  res.json(await db.prepare("SELECT * FROM rate_routes WHERE id = ?").get(req.params.id));
});

export const removeRate = route(office, async (req, res) => {
  await db.prepare("DELETE FROM rate_routes WHERE id = ?").run(req.params.id);
  res.json({ ok: true });
});

// PATCH { client, gst_rate, bill_prefix, address, gstin } — billing details of a client.
export const updateClient = route(office, async (req, res) => {
  const b = req.body || {};
  const gst = Number(b.gst_rate);
  const prefix = String(b.bill_prefix || "").trim();
  const gstin = String(b.gstin || "").trim().toUpperCase();
  if (!(gst >= 0 && gst <= 28)) return res.status(400).json({ error: "GST % must be between 0 and 28" });
  if (!prefix || prefix.length > 20) return res.status(400).json({ error: "Bill number prefix is required (up to 20 characters)" });
  if (gstin && !/^\d{2}[A-Z0-9]{13}$/.test(gstin)) return res.status(400).json({ error: "GSTIN must be 15 characters" });
  const r = await db.prepare("UPDATE clients SET gst_rate = ?, bill_prefix = ?, address = ?, gstin = ? WHERE name = ?")
    .run(gst, prefix, String(b.address || "").trim() || null, gstin || null, b.client);
  if (!r.changes) return res.status(404).json({ error: "Client not found" });
  res.json(await db.prepare("SELECT * FROM clients WHERE name = ?").get(b.client));
});
