import { db, withTransaction, istDate } from "../db.js";
import { route } from "../auth.js";
import { isDate } from "../../lib/papers.js";
import { lrParty } from "../../lib/lrFields.js";
import { fortnight, isMonth, clientKey, norm, billTotals, groupLines, returnLines, routeOfLr, routeLabel, tripMoney, coilMoney } from "../../lib/billing.js";

const office = { roles: ["owner", "dispatcher"] };

const dmy = (d) => (d ? d.split("-").reverse().join("/") : "");

function parsePeriod(q) {
  const half = Number(q.half);
  if (!isMonth(q.month) || (half !== 1 && half !== 2)) return null;
  return fortnight(q.month, half);
}

// Bills with their lines in one query.
const billsWithLines = (where, ...params) =>
  db.prepare(
    `SELECT b.*, COALESCE((SELECT json_agg(bl ORDER BY bl.id) FROM bill_lines bl WHERE bl.bill_id = b.id), '[]') AS lines
       FROM bills b WHERE ${where} ORDER BY b.id`
  ).all(...params);

// Trip rows for billing. No question marks inside this SQL except parameters (db.prepare turns each
// one into a parameter). Goods: material names, packages and weight (first number in each field).
const TRIP_SQL = `
  SELECT l.id, l.lr_no, l.lr_date, l.category, l.status, l.consignor_name, l.from_location, l.to_location,
         l.route_id, l.bill_group_id, l.pod_pending,
         -- Unloading date = the day the Receiver marked the LR Delivered (India time).
         (SELECT to_char(min(${istDate("s.changed_at")}), 'YYYY-MM-DD') FROM lr_status_log s
           WHERE s.lr_id = l.id AND s.status = 'Delivered') AS unloaded_on,
         l.vehicle_id, COALESCE(v.vehicle_no, l.other_vehicle_no) AS vehicle_no, v.vehicle_type, COALESCE(l.invoice_no, 'Doc ' || l.doc_no) AS invoice_no, l.consignee_name,
         COALESCE(b.id, lb.id) AS bill_id, COALESCE(b.bill_no, lb.bill_no) AS bill_no,
         (SELECT string_agg(DISTINCT NULLIF(trim(i.said_to_contain), ''), ', ') FROM lr_items i WHERE i.lr_id = l.id) AS material,
         (SELECT sum(substring(i.no_of_pkgs FROM '[0-9][0-9]*[.]{0,1}[0-9]*')::float8) FROM lr_items i WHERE i.lr_id = l.id) AS qty,
         (SELECT sum(substring(i.weight_kg FROM '[0-9][0-9]*[.]{0,1}[0-9]*')::float8) FROM lr_items i WHERE i.lr_id = l.id) AS weight
    FROM lrs l
    LEFT JOIN vehicles v ON v.id = l.vehicle_id
    LEFT JOIN bills b ON b.id = l.bill_id
    LEFT JOIN bills lb ON lb.lr_id = l.id
   WHERE l.status <> 'Cancelled' AND l.category <> 'coil' -- coil LRs are paid per ton, never by the trip rate card
     -- Returnable LRs: billed to who gets the material back (lrParty). On a local truck they are paid by the 1-in-4 return
     -- trips already, so they are not trips here unless a route was picked for them.
     AND NOT (l.category = 'returnable' AND COALESCE(v.category, '') = 'local' AND l.route_id IS NULL)
     AND regexp_replace(lower(CASE WHEN l.category = 'returnable' THEN l.consignee_name ELSE l.consignor_name END), '[^a-z0-9]', '', 'g') LIKE `;

const byBillNo = (a, b) =>
  (Number(a.bill_no) || Infinity) - (Number(b.bill_no) || Infinity) || String(a.bill_no).localeCompare(String(b.bill_no)) || a.id - b.id;

// Everything the Billing screen and the print page need for one client and one fortnight.
async function loadPeriod(clientName, p) {
  // Everything in one parallel round (each round trip to the database costs time).
  const key = `${clientKey(clientName)}%`;
  const [client, routes, groups, lrs, lateLrs, bills, lateBilledRows] = await Promise.all([
    db.prepare("SELECT * FROM clients WHERE name = ?").get(clientName),
    db.prepare("SELECT * FROM rate_routes WHERE client_name = ? ORDER BY id").all(clientName),
    db.prepare("SELECT * FROM bill_groups WHERE client_name = ? ORDER BY sort, id").all(clientName),
    db.prepare(`${TRIP_SQL} ? AND l.lr_date BETWEEN ? AND ? ORDER BY l.lr_date, l.id`).all(key, p.start, p.end),
    // Earlier trips not billed yet (POD came late, or missed): billed as "Pending PODs" bills.
    db.prepare(`${TRIP_SQL} ? AND l.lr_date < ? AND l.status <> 'Draft' AND b.id IS NULL AND lb.id IS NULL ORDER BY l.lr_date, l.id`).all(key, p.start),
    billsWithLines("b.client_name = ? AND b.period_start = ?", clientName, p.start),
    // Earlier trips that sit on this fortnight's "Pending PODs" bills (for the printed trip list).
    db.prepare(
      `${TRIP_SQL} ? AND l.lr_date < ? AND l.bill_id IN (SELECT id FROM bills WHERE client_name = ? AND period_start = ?) ORDER BY l.lr_date, l.id`
    ).all(key, p.start, clientName, p.start),
  ]);
  if (!client) return null;

  const enrich = (lr) => {
    const picked = lr.route_id ? routes.find((r) => r.id === lr.route_id) : null;
    const route = routeOfLr(lr, routes, client.name);
    const billable = lr.status !== "Draft"; // Draft = no vehicle yet, the trip hasn't run
    return {
      ...lr,
      billable,
      route,
      routeAuto: !picked && !!route,
      group_id: lr.bill_group_id || route?.bill_group_id || null,
      groupAuto: !lr.bill_group_id,
      ready: billable && !!route && !lr.pod_pending && !lr.bill_id,
    };
  };
  const trips = lrs.map(enrich);
  const late = lateLrs.map(enrich);
  const allBills = bills.map((b) => ({ ...b, ...billTotals(b.lines, b.gst_rate, client.gstin) })).sort(byBillNo);
  const lateBilled = lateBilledRows.map(enrich);

  // What the returnable bill will hold: this fortnight's trips on returnable routes that are billed or ready.
  const returnPreview = returnLines(trips.filter((t) => t.billable && t.route && !t.pod_pending));

  return {
    client,
    period: p,
    routes,
    groups,
    trips,
    late,
    lateBilled,
    returnPreview,
    bills: allBills,
    returnableBill: allBills.find((b) => b.kind === "returnable") || null,
  };
}

export const period = route(office, async (req, res) => {
  const p = parsePeriod(req.query);
  if (!p) return res.status(400).json({ error: "month (YYYY-MM) and half (1 or 2) are required" });
  const data = await loadPeriod(req.query.client, p);
  if (!data) return res.status(404).json({ error: "Client not found" });
  res.json(data);
});

// GET ?month=YYYY-MM → what the LRs of that month earn by the rate card (Revenue page). The same LRs, routes and rates as Billing,
// for all clients at once. missed = LRs Billing would leave out, with the reason.
export const tripRevenue = route(office, async (req, res) => {
  const { month } = req.query;
  if (!isMonth(month)) return res.status(400).json({ error: "month (YYYY-MM) is required" });
  const [clients, routes, lrs, months, billed, coils] = await Promise.all([
    db.prepare("SELECT name, gst_rate FROM clients ORDER BY id").all(),
    db.prepare("SELECT * FROM rate_routes ORDER BY id").all(),
    db.prepare(`${TRIP_SQL} '%' AND l.status <> 'Draft' AND l.lr_date BETWEEN ? AND ? ORDER BY l.lr_date DESC, l.id DESC`).all(`${month}-01`, `${month}-31`),
    db.prepare("SELECT DISTINCT left(lr_date, 7) AS m FROM lrs WHERE status NOT IN ('Draft', 'Cancelled') ORDER BY m DESC").all(),
    // ponytail: a billed trip earns the rates on its bill (the office can change them there); a changed qty is not spread over the trips.
    db.prepare("SELECT bl.bill_id, bl.route_id, sum(bl.rate)::float8 AS rate FROM bill_lines bl JOIN bills b ON b.id = bl.bill_id WHERE b.kind = 'group' GROUP BY 1, 2").all(),
    // Coil LRs: tons × the rate per ton kept on the LR (no rate then = the route's rate of today).
    db.prepare(
      `SELECT l.id, l.lr_no, l.lr_date, v.vehicle_no, l.from_location, l.to_location, r.client_name, r.plant, COALESCE(l.coil_rate, r.rate)::float8 AS per_ton,
              (SELECT sum(i.weight_kg::float8) FROM lr_items i WHERE i.lr_id = l.id) AS kg
         FROM lrs l LEFT JOIN coil_routes r ON r.id = l.coil_route_id LEFT JOIN vehicles v ON v.id = l.vehicle_id
        WHERE l.category = 'coil' AND l.status NOT IN ('Draft', 'Cancelled') AND l.lr_date BETWEEN ? AND ?`
    ).all(`${month}-01`, `${month}-31`),
  ]);
  const onBill = new Map(billed.map((b) => [`${b.bill_id}:${b.route_id}`, b.rate]));
  const trips = [], missed = [];
  for (const lr of lrs) {
    const row = { id: lr.id, lr_no: lr.lr_no, date: lr.lr_date, truck: lr.vehicle_no || "" };
    const party = lrParty(lr), key = norm(party);
    const client = clients.find((c) => clientKey(c.name) && key.startsWith(clientKey(c.name)));
    const r = client && routeOfLr(lr, routes.filter((x) => x.client_name === client.name), client.name);
    if (!r) {
      missed.push({ ...row, from: lr.from_location, to: lr.to_location, why: client ? "No rate in the rate card" : `${party || "Company"} is not in Clients` });
      continue;
    }
    const m = tripMoney(r), sum = onBill.get(`${lr.bill_id}:${r.id}`);
    if (sum != null && sum !== m.rate + m.extra) Object.assign(m, { rate: sum, extra: 0, total: sum + m.back });
    trips.push({ ...row, client: client.name, gst: client.gst_rate, route: routeLabel(r), extraLabel: r.mathadi_label || "Mathadi", bill_no: lr.bill_no, ...m });
  }
  for (const l of coils) {
    const row = { id: l.id, lr_no: l.lr_no, date: l.lr_date, truck: l.vehicle_no || "" };
    if (!l.per_ton) {
      missed.push({ ...row, from: l.from_location, to: l.to_location, why: "No rate per ton (Coil Trucks page)" });
      continue;
    }
    const total = coilMoney(l.kg, l.per_ton);
    trips.push({ ...row, client: l.client_name, gst: clients.find((c) => c.name === l.client_name)?.gst_rate ?? 0, route: `${l.from_location} → ${l.to_location}${l.plant ? ` (${l.plant})` : ""} · Coil`, extraLabel: "", tons: l.kg / 1000, perTon: l.per_ton, rate: 0, extra: 0, back: 0, coil: total, total });
  }
  trips.sort((a, b) => b.date.localeCompare(a.date) || b.id - a.id);
  res.json({ trips, missed, months: months.map((x) => x.m) });
});

// Next bill number for a prefix: highest number used + 1, but not below the client's "next bill no".
async function nextSeq(prefix, start) {
  const rows = await db.prepare("SELECT bill_no FROM bills WHERE bill_no IS NOT NULL AND left(bill_no, ?) = ?").all(prefix.length, prefix);
  const max = rows.reduce((m, r) => {
    const rest = r.bill_no.slice(prefix.length);
    return /^\d+$/.test(rest) ? Math.max(m, Number(rest)) : m;
  }, 0);
  return Math.max(max + 1, Number(start) || 1);
}

const groupKey = (t) => (t.group_id ? `g${t.group_id}` : "none");

function groupTrips(trips) {
  const m = new Map();
  for (const t of trips) {
    if (!m.has(groupKey(t))) m.set(groupKey(t), []);
    m.get(groupKey(t)).push(t);
  }
  return m;
}

// POST { client, month, half, billDate, lateIds: [lrId] }
// → one tax invoice per bill group for this fortnight's ready trips (added to the group's bill if it
// exists), one "Pending PODs" invoice per group for the chosen earlier trips, and the returnable
// bill (return trips = trips ÷ 4) recalculated.
export const generate = route(office, async (req, res) => {
  const b = req.body || {};
  const p = parsePeriod(b);
  if (!p) return res.status(400).json({ error: "month (YYYY-MM) and half (1 or 2) are required" });
  if (!isDate(b.billDate)) return res.status(400).json({ error: "Bill date is required" });
  const data = await loadPeriod(b.client, p);
  if (!data) return res.status(404).json({ error: "Client not found" });
  const { client, groups } = data;
  const prefix = client.bill_prefix || "";
  const groupById = new Map(groups.map((g) => [g.id, g]));
  const order = (key) => (key === "none" ? 1e9 : groups.findIndex((g) => `g${g.id}` === key));
  const lateIds = new Set((Array.isArray(b.lateIds) ? b.lateIds : []).map(Number));

  const result = await withTransaction(async () => {
    let seq = await nextSeq(prefix, client.next_bill_no);
    const made = [];

    // Many rows per statement: the database is far away, one round trip per row is too slow.
    const insertLines = (billId, lines) =>
      lines.length &&
      db.prepare(
        `INSERT INTO bill_lines (bill_id, route_id, particulars, qty, rate, trips) VALUES ${lines.map(() => "(?, ?, ?, ?, ?, ?)").join(", ")}`
      ).run(...lines.flatMap((l) => [billId, l.route_id, l.particulars, l.qty, l.rate, l.trips ?? null]));
    const newBill = async (kind, groupId, extra = {}) => {
      const g = groupId ? groupById.get(groupId) : null;
      const r = await db.prepare(
        `INSERT INTO bills (bill_no, bill_date, kind, client_name, period_start, period_end, gst_rate, group_id, po_no, period_label, note, created_by)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      ).run(`${prefix}${seq++}`, b.billDate, kind, client.name, p.start, p.end, client.gst_rate, groupId, g?.po_no || null, extra.period_label || null, extra.note || null, req.user.id);
      return r.lastInsertRowid;
    };
    const link = (billId, trips) => db.prepare("UPDATE lrs SET bill_id = ? WHERE id = ANY(?::int[])").run(billId, trips.map((t) => t.id));
    const replaceLines = async (billId, lines) => {
      await db.prepare("DELETE FROM bill_lines WHERE bill_id = ?").run(billId);
      await insertLines(billId, lines);
    };

    // 1. This fortnight: one invoice per bill group.
    const ready = groupTrips(data.trips.filter((t) => t.ready));
    for (const key of [...ready.keys()].sort((a, c) => order(a) - order(c))) {
      const groupId = key === "none" ? null : Number(key.slice(1));
      const existing = data.bills.find((x) => x.kind === "group" && !x.note && (x.group_id ?? null) === groupId);
      const billId = existing ? existing.id : await newBill("group", groupId);
      await link(billId, ready.get(key));
      // Lines from every trip on this bill (earlier ones + the new ones).
      const onBill = data.trips.filter((t) => t.bill_id === billId || ready.get(key).includes(t));
      await replaceLines(billId, groupLines(onBill));
      if (existing) await db.prepare("UPDATE bills SET bill_date = ? WHERE id = ?").run(b.billDate, billId);
      made.push(billId);
    }

    // 2. Earlier trips chosen by office (POD received late): "Pending PODs" invoices per group.
    const lateReady = groupTrips(data.late.filter((t) => lateIds.has(t.id) && t.ready));
    for (const key of [...lateReady.keys()].sort((a, c) => order(a) - order(c))) {
      const trips = lateReady.get(key);
      const dates = trips.map((t) => t.lr_date).sort();
      const billId = await newBill("group", key === "none" ? null : Number(key.slice(1)), {
        note: "Pending PODs",
        period_label: `${dmy(dates[0])} To ${dmy(dates[dates.length - 1])}`,
      });
      await link(billId, trips);
      await insertLines(billId, groupLines(trips));
      made.push(billId);
    }

    // 3. Returnable bill: trips on returnable routes this fortnight that are now billed, ÷ 4.
    const nowBilled = data.trips.filter((t) => t.route && (t.bill_id || t.ready));
    const rLines = returnLines(nowBilled);
    const ret = data.returnableBill;
    if (!rLines.length) {
      if (ret) await db.prepare("DELETE FROM bills WHERE id = ?").run(ret.id);
    } else if (ret) {
      await replaceLines(ret.id, rLines);
      await db.prepare("UPDATE bills SET bill_date = ?, bill_no = COALESCE(bill_no, ?) WHERE id = ?").run(b.billDate, `${prefix}${seq++}`, ret.id);
    } else {
      await insertLines(await newBill("returnable", null), rLines);
    }
    return made.length;
  });

  res.json({ made: result, ...(await loadPeriod(client.name, p)) });
});

// POST { lrId, route_id, pod_pending } — a trip's rate-card route and POD status, set on the Billing
// screen while the trip isn't billed. Its invoice (bill group) follows the route.
export const updateTrip = route(office, async (req, res) => {
  const b = req.body || {};
  const lr = await db.prepare("SELECT id, bill_id FROM lrs WHERE id = ?").get(b.lrId);
  if (!lr) return res.status(404).json({ error: "LR not found" });
  const sets = [];
  const vals = [];
  const set = (col, v) => {
    sets.push(`${col} = ?`);
    vals.push(v);
  };
  if (lr.bill_id) return res.status(400).json({ error: "This trip is already on a bill — delete that bill first to change it" });
  if ("route_id" in b) {
    if (b.route_id && !(await db.prepare("SELECT 1 FROM rate_routes WHERE id = ?").get(b.route_id))) return res.status(400).json({ error: "Route not found" });
    set("route_id", b.route_id || null);
  }
  if ("pod_pending" in b) set("pod_pending", !!b.pod_pending);
  if (!sets.length) return res.json({ ok: true });
  await db.prepare(`UPDATE lrs SET ${sets.join(", ")} WHERE id = ?`).run(...vals, lr.id);
  res.json({ ok: true });
});

// PATCH { bill_no, bill_date, title, po_no, lines: [{ id, particulars, qty, rate }] }
export const updateBill = route(office, async (req, res) => {
  const bill = (await billsWithLines("b.id = ?", req.params.id))[0];
  if (!bill) return res.status(404).json({ error: "Bill not found" });
  const b = req.body || {};
  if (b.bill_no !== undefined && !String(b.bill_no).trim()) return res.status(400).json({ error: "Bill number can't be empty" });
  if (b.bill_date !== undefined && !isDate(b.bill_date)) return res.status(400).json({ error: "Bill date is invalid" });
  for (const l of b.lines || []) {
    if (!bill.lines.some((x) => x.id === l.id)) return res.status(400).json({ error: "Line not on this bill" });
    if (!String(l.particulars || "").trim()) return res.status(400).json({ error: "Particulars can't be empty" });
    if (!(Number(l.qty) >= 0) || !(Number(l.rate) >= 0)) return res.status(400).json({ error: "Qty and rate must be 0 or more" });
  }
  const text = (v, max, old) => (v !== undefined ? String(v).trim().slice(0, max) || null : old);
  try {
    await withTransaction(async () => {
      await db.prepare("UPDATE bills SET bill_no = ?, bill_date = ?, title = ?, po_no = ? WHERE id = ?").run(
        b.bill_no !== undefined ? String(b.bill_no).trim() : bill.bill_no,
        b.bill_date ?? bill.bill_date,
        text(b.title, 60, bill.title), // empty = "Tax Invoice"
        text(b.po_no, 40, bill.po_no),
        bill.id
      );
      for (const l of b.lines || []) {
        await db.prepare("UPDATE bill_lines SET particulars = ?, qty = ?, rate = ? WHERE id = ?")
          .run(String(l.particulars).trim(), Number(l.qty), Number(l.rate), l.id);
      }
    });
  } catch (err) {
    if (err.code === "23505") return res.status(409).json({ error: "That bill number is already used" });
    throw err;
  }
  res.json({ ok: true });
});

// Deleting a bill frees its trips (lrs.bill_id → null) so they can be billed again.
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
    ? await db.prepare("SELECT id, from_location, to_location, axle, is_local, returnable FROM rate_routes WHERE client_name = ? ORDER BY id").all(client.name)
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
    mathadi_label: String(b.mathadi_label || "").trim().slice(0, 30) || "Mathadi",
    is_local: typeof b.is_local === "boolean" ? b.is_local : null, // null = not sent: stays as it is
    returnable: !!b.returnable,
    return_rate: b.returnable && !blank(b.return_rate) ? Number(b.return_rate) : null,
    bill_group_id: Number(b.bill_group_id) || null,
  };
  if (!out.from_location || !out.to_location) return [null, "From and To are required"];
  if (!(out.rate >= 0)) return [null, "Rate must be 0 or more"];
  if (!(out.mathadi >= 0)) return [null, "Mathadi must be 0 or more"];
  if (out.return_rate != null && !(out.return_rate >= 0)) return [null, "Return-trip rate must be 0 or more"];
  return [out, null];
}
const RATE_COLS = ["from_location", "to_location", "axle", "is_local", "rate", "mathadi", "mathadi_label", "returnable", "return_rate", "bill_group_id"];

export const listRates = route(office, async (req, res) => {
  const client = await db.prepare("SELECT * FROM clients WHERE name = ?").get(req.query.client);
  if (!client) return res.status(404).json({ error: "Client not found" });
  const [routes, groups] = await Promise.all([
    db.prepare("SELECT * FROM rate_routes WHERE client_name = ? ORDER BY id").all(client.name),
    db.prepare("SELECT * FROM bill_groups WHERE client_name = ? ORDER BY sort, id").all(client.name),
  ]);
  res.json({ client, routes, groups });
});

export const createRate = route(office, async (req, res) => {
  const client = await db.prepare("SELECT name FROM clients WHERE name = ?").get(req.body?.client);
  if (!client) return res.status(400).json({ error: "Client not found" });
  const [v, error] = cleanRate(req.body);
  if (error) return res.status(400).json({ error });
  const r = await db.prepare(`INSERT INTO rate_routes (client_name, ${RATE_COLS}) VALUES (?, ${RATE_COLS.map((k) => (k === "is_local" ? "COALESCE(?::boolean, false)" : "?"))})`)
    .run(client.name, ...RATE_COLS.map((k) => v[k]));
  res.status(201).json(await db.prepare("SELECT * FROM rate_routes WHERE id = ?").get(r.lastInsertRowid));
});

export const updateRate = route(office, async (req, res) => {
  const [v, error] = cleanRate(req.body);
  if (error) return res.status(400).json({ error });
  await db.prepare(`UPDATE rate_routes SET ${RATE_COLS.map((k) => (k === "is_local" ? "is_local = COALESCE(?::boolean, is_local)" : `${k} = ?`))} WHERE id = ?`)
    .run(...RATE_COLS.map((k) => v[k]), req.params.id);
  res.json(await db.prepare("SELECT * FROM rate_routes WHERE id = ?").get(req.params.id));
});

export const removeRate = route(office, async (req, res) => {
  await db.prepare("DELETE FROM rate_routes WHERE id = ?").run(req.params.id);
  res.json({ ok: true });
});

// ---- Bill groups (which routes share one tax invoice, and its PO number) ----

function cleanGroup(b = {}) {
  const out = {
    name: String(b.name || "").trim().slice(0, 60),
    po_no: String(b.po_no || "").trim().slice(0, 40) || null,
    sort: Number.parseInt(b.sort, 10) || 0,
  };
  return out.name ? [out, null] : [null, "Bill group name is required"];
}

export const createGroup = route(office, async (req, res) => {
  const client = await db.prepare("SELECT name FROM clients WHERE name = ?").get(req.body?.client);
  if (!client) return res.status(400).json({ error: "Client not found" });
  const [v, error] = cleanGroup(req.body);
  if (error) return res.status(400).json({ error });
  const r = await db.prepare("INSERT INTO bill_groups (client_name, name, po_no, sort) VALUES (?, ?, ?, ?)").run(client.name, v.name, v.po_no, v.sort);
  res.status(201).json(await db.prepare("SELECT * FROM bill_groups WHERE id = ?").get(r.lastInsertRowid));
});

export const updateGroup = route(office, async (req, res) => {
  const [v, error] = cleanGroup(req.body);
  if (error) return res.status(400).json({ error });
  await db.prepare("UPDATE bill_groups SET name = ?, po_no = ?, sort = ? WHERE id = ?").run(v.name, v.po_no, v.sort, req.params.id);
  res.json(await db.prepare("SELECT * FROM bill_groups WHERE id = ?").get(req.params.id));
});

export const removeGroup = route(office, async (req, res) => {
  await db.prepare("DELETE FROM bill_groups WHERE id = ?").run(req.params.id);
  res.json({ ok: true });
});

// PATCH { client, legal_name, gst_rate, bill_prefix, next_bill_no, address, gstin } — billing details.
export const updateClient = route(office, async (req, res) => {
  const b = req.body || {};
  const gst = Number(b.gst_rate);
  const prefix = String(b.bill_prefix || "").trim();
  const gstin = String(b.gstin || "").trim().toUpperCase();
  const next = b.next_bill_no === "" || b.next_bill_no == null ? null : Number(b.next_bill_no);
  if (!(gst >= 0 && gst <= 28)) return res.status(400).json({ error: "GST % must be between 0 and 28" });
  if (prefix.length > 20) return res.status(400).json({ error: "Bill number prefix can be up to 20 characters" });
  if (next != null && !(Number.isInteger(next) && next > 0)) return res.status(400).json({ error: "Next bill number must be a whole number" });
  if (gstin && !/^\d{2}[A-Z0-9]{13}$/.test(gstin)) return res.status(400).json({ error: "GSTIN must be 15 characters" });
  const r = await db.prepare(
    "UPDATE clients SET legal_name = ?, gst_rate = ?, bill_prefix = ?, next_bill_no = ?, address = ?, gstin = ? WHERE name = ?"
  ).run(String(b.legal_name || "").trim() || null, gst, prefix, next, String(b.address || "").trim() || null, gstin || null, b.client);
  if (!r.changes) return res.status(404).json({ error: "Client not found" });
  res.json(await db.prepare("SELECT * FROM clients WHERE name = ?").get(b.client));
});
