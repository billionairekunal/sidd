import { after } from "next/server";
import { db, withTransaction, NOW } from "../db.js";
import { route } from "../auth.js";
import { passwordProblem, setPassword } from "../passwords.js";
import { coilMoney, norm } from "../../lib/billing.js";
import { isDate, todayIST } from "../../lib/papers.js";
import { challansOf, coilInvoiceOk, coilTons, is12 } from "../../lib/lrFields.js";
import { fail, lrDiff } from "./lrChange.js";
import { getFull, money } from "./lrs.js"; // lrs.js uses this file too: only called later, never while loading

// Coil desk: trucks that carry steel coils from the steel companies to our client, many short trips a day, paid per TON.
// A coil truck = a vehicle (own or hired) with a login of role "coil" (users.vehicle_id). Its driver makes the LR on the phone
// (views/CoilLR.jsx, numbers C01, C02 …); Office keeps trucks, drivers, routes and rates on /coil. The login never sees money.
const office = { roles: ["owner", "dispatcher"] };
const isCoil = (u) => u?.role === "coil";
const str = (v, max = 120) => String(v ?? "").replace(/\s+/g, " ").trim().slice(0, max);
const text = (v, max = 400) => String(v ?? "").trim().slice(0, max); // an address keeps its lines
const phoneOf = (v) => String(v ?? "").replace(/\D/g, "").replace(/^(91|0)(?=\d{10}$)/, "");
const gst = (v) => str(v, 15).toUpperCase().replace(/\s/g, "");

const truckOf = (vehicleId) =>
  db.prepare(
    `SELECT v.id, v.vehicle_no, v.status, v.transporter_id, t.name AS owner, t.gst_pct FROM vehicles v
       JOIN users u ON u.vehicle_id = v.id AND u.role = 'coil' LEFT JOIN transporters t ON t.id = v.transporter_id WHERE v.id = ?`
  ).get(Number(vehicleId) || -1);

// GET /api/coil?vehicleId= → what the New Coil LR screen needs (Office names the truck; a truck's login has its own).
export const screen = route({ roles: [...office.roles, "coil"] }, async (req, res) => {
  const truck = await truckOf(isCoil(req.user) ? req.user.vehicleId : req.query.vehicleId);
  if (!truck) return res.status(404).json({ error: "This is not a coil truck. Please call the office." });
  const [drivers, routes, last, lastDriver, open] = await Promise.all([
    db.prepare("SELECT id, name, phone FROM coil_drivers WHERE vehicle_id = ? ORDER BY name").all(truck.id),
    db.prepare(
      `SELECT id, from_location, to_location, plant, sender_name, sender_address, sender_gstin, receiver_name, receiver_address, receiver_gstin
         FROM coil_routes WHERE active ORDER BY id`
    ).all(),
    // The two companies and the goods of each route's last LR: filled in until a photo brings its own.
    db.prepare(
      `SELECT DISTINCT ON (l.coil_route_id) l.coil_route_id AS id, l.consignor_name, l.consignor_address, l.consignor_gstin, l.consignee_name, l.consignee_address, l.consignee_gstin
         FROM lrs l WHERE l.category = 'coil' AND l.status <> 'Cancelled' ORDER BY l.coil_route_id, l.id DESC`
    ).all(),
    db.prepare("SELECT driver_name AS name FROM lrs WHERE category = 'coil' AND vehicle_id = ? ORDER BY id DESC LIMIT 1").get(truck.id),
    db.prepare(
      `SELECT id, lr_no, lr_date, from_location, to_location, (SELECT sum(i.weight_kg::float8) / 1000 FROM lr_items i WHERE i.lr_id = lrs.id) AS tons
         FROM lrs WHERE category = 'coil' AND vehicle_id = ? AND status = 'In Transit' ORDER BY id DESC LIMIT 2`
    ).all(truck.id),
  ]);
  res.json({ truck: { id: truck.id, vehicle_no: truck.vehicle_no }, drivers, routes, last: Object.fromEntries(last.map(({ id, ...x }) => [id, x])), lastDriver: lastDriver?.name || "", open });
});

// What the screen sends for a coil LR → [{ body, routeId, rate, hired, driver }] or [null, what is wrong]. Used by lrs.create and change.
export async function coilLr(b = {}, user) {
  const truck = await truckOf(isCoil(user) ? user.vehicleId : b.vehicleId);
  if (!truck || truck.status === "Sold") return [null, "This is not a coil truck. Please call the office."];
  const r = await db.prepare("SELECT *, rate::float8 AS rate FROM coil_routes WHERE id = ?").get(Number(b.coilRouteId) || -1);
  if (!r || (!r.active && r.id !== b.oldRouteId)) return [null, "Pick where the coil was loaded"];
  let d;
  if (Number(b.driverId)) {
    d = await db.prepare("SELECT name, phone FROM coil_drivers WHERE id = ? AND vehicle_id = ?").get(Number(b.driverId), truck.id);
    if (!d) return [null, "That driver is not in this truck's list"];
  } else {
    d = { name: str(b.driverName, 60), phone: phoneOf(b.driverPhone) };
    if (!/\p{L}{2}/u.test(d.name)) return [null, "Pick or type the driver's name"];
    if (d.phone && d.phone.length !== 10) return [null, "The driver's mobile number must be 10 digits"];
  }
  const tons = coilTons(b.tons);
  if (!tons) return [null, "Type the weight in tons, like 33.704"];
  const invoiceNo = challansOf(b.invoiceNo).join(", ");
  if (!coilInvoiceOk(invoiceNo)) return [null, "Type the Invoice No. as it is on the paper"];
  const eway = String(b.ewayBillNo ?? "").trim();
  if (eway && !is12(eway)) return [null, "E-way Bill No. must be 12 digits (numbers only)"];
  // A hired truck: its own agreed rate per ton on this trip (Transporters page). None: the LR is still made, Office sees it is missing.
  const pay = truck.transporter_id
    ? (await db.prepare("SELECT id, place, from_location, to_location, pay_rate FROM transporter_rates WHERE transporter_id = ? AND unit = 'ton' ORDER BY id").all(truck.transporter_id))
        .find((x) => norm(x.from_location) === norm(r.from_location) && norm(x.to_location) === norm(r.to_location))
    : null;
  // A company left empty: the one saved with the route.
  const party = (c, mine, place) => {
    const own = str(b[`${c}Name`]);
    const [name, address, gstin] = own ? [own, b[`${c}Address`], b[`${c}Gstin`]] : [r[`${mine}_name`] || place, r[`${mine}_address`], r[`${mine}_gstin`]];
    return { [`${c}Name`]: name, [`${c}Address`]: text(address), [`${c}Gstin`]: gst(gstin) };
  };
  return [{
    routeId: r.id,
    rate: r.rate,
    driver: { driver_id: null, driver_name: d.name, driver_phone: d.phone || null },
    hired: truck.transporter_id
      ? { transporterId: truck.transporter_id, gstPct: truck.gst_pct, rate: { id: pay?.id ?? null, place: pay?.place || r.from_location, unit: "ton" }, rates: { clientRate: r.rate, payRate: pay?.pay_rate || null, routeId: null } }
      : null,
    body: {
      category: "coil",
      vehicleId: truck.id,
      lrDate: isCoil(user) ? undefined : b.lrDate, // the truck's login: always today
      fromLocation: r.from_location,
      toLocation: r.to_location,
      ...party("consignor", "sender", r.from_location),
      ...party("consignee", "receiver", r.to_location),
      invoiceNo,
      invoiceDate: str(b.invoiceDate, 10),
      ewayBillNo: eway,
      invoiceValue: money(b.invoiceValue),
      remarks: text(b.remarks, 200),
      photos: b.photos,
      sameInvoice: !!b.sameInvoice,
      items: [{ noOfPkgs: str(b.coils, 20), saidToContain: str(b.goods, 200) || "Steel Coil", weightKg: String(Math.round(tons * 1000)) }],
    },
  }];
}

// PUT /api/coil/:id (Office) → a coil LR corrected until it is delivered or billed. Logged; emailed as REVISED only to people who get coil LRs.
export const change = route(office, async (req, res) => {
  const id = Number(req.params.id) || -1, b = req.body || {};
  let changeId;
  try {
    changeId = await withTransaction(async () => {
      await db.prepare("SELECT id FROM lrs WHERE id = ? FOR UPDATE").get(id);
      const lr = await getFull(id);
      if (lr?.category !== "coil") throw fail("LR not found", 404);
      if (lr.status !== "In Transit") throw fail(`LR ${lr.lr_no} is ${lr.status}, so it can't be changed any more.`);
      if (lr.bill_id) throw fail(`LR ${lr.lr_no} is already on a bill. The office must remove that bill first.`);
      if (b.seen && b.seen !== lr.updated_at) throw fail("Somebody else changed this LR just now. Open it again to see the newest.", 409);
      const [x, err] = await coilLr({ ...b, oldRouteId: lr.coil_route_id }, req.user);
      if (err) throw fail(err);
      const n = x.body, date = n.lrDate || lr.lr_date;
      if (!isDate(date) || date > todayIST()) throw fail("The LR date is not right.");
      if (n.invoiceDate && !isDate(n.invoiceDate)) throw fail("The invoice date is not right.");
      // The same trip keeps the rates of the day it was made.
      const sameTrip = x.routeId === lr.coil_route_id, sameTruck = n.vehicleId === lr.vehicle_id, h = x.hired;
      const row = {
        lr_date: date, vehicle_id: n.vehicleId, from_location: n.fromLocation, to_location: n.toLocation, coil_route_id: x.routeId, coil_rate: sameTrip ? lr.coil_rate : x.rate, ...x.driver,
        consignor_name: n.consignorName, consignor_address: n.consignorAddress || null, consignor_gstin: n.consignorGstin || null,
        consignee_name: n.consigneeName, consignee_address: n.consigneeAddress || null, consignee_gstin: n.consigneeGstin || null,
        invoice_no: n.invoiceNo, invoice_date: n.invoiceDate || null, eway_bill_no: n.ewayBillNo || null, invoice_value: n.invoiceValue, invoice_total: n.invoiceValue == null ? null : n.invoiceValue + (lr.invoice_tax || 0), remarks: n.remarks || null,
        ...(sameTrip && sameTruck ? {} : { transporter_id: h?.transporterId ?? null, t_rate_id: h?.rate.id ?? null, t_place: h?.rate.place ?? null, t_unit: h ? "ton" : null, t_client_rate: h?.rates.clientRate ?? null, t_pay_rate: h?.rates.payRate ?? null, t_gst_pct: h?.gstPct ?? null }),
      };
      await db.prepare(`UPDATE lrs SET ${Object.keys(row).map((k) => `${k} = ?`).join(", ")}, updated_at = ${NOW} WHERE id = ?`).run(...Object.values(row), id);
      const [i] = n.items;
      await db.prepare("UPDATE lr_items SET no_of_pkgs = ?, said_to_contain = ?, weight_kg = ? WHERE lr_id = ?").run(i.noOfPkgs || null, i.saidToContain, i.weightKg, id); // a coil LR has one goods line
      if (!sameTruck) {
        await freeTruck(lr.vehicle_id);
        if (!h) await db.prepare("UPDATE vehicles SET status = 'In Transit' WHERE id = ?").run(n.vehicleId);
      }
      const changes = lrDiff(lr, await getFull(id));
      if (!changes.length && row.remarks === lr.remarks) throw fail("Nothing was changed.");
      await db.prepare("INSERT INTO lr_status_log (lr_id, status, note, changed_by) VALUES (?, ?, ?, ?)")
        .run(id, lr.status, `Changed: ${changes.map(([k, was, is]) => `${k} ${was || "-"} → ${is || "-"}`).join("; ") || "remarks"}`.slice(0, 900), req.user.id);
      if (!changes.length) return null;
      return (await db.prepare("INSERT INTO lr_changes (lr_id, changes, reason, changed_by) VALUES (?, ?, ?, ?)").run(id, JSON.stringify(changes), "Wrong entry", req.user.id)).lastInsertRowid;
    });
  } catch (e) {
    if (e.status) return res.status(e.status).json({ error: e.message });
    throw e;
  }
  const full = await getFull(id);
  if (changeId) after(() => import("./lrmail.js").then((m) => m.mailLr(full, "revised", { userId: req.user.id, manual: true, changeId })));
  res.json(full);
});

const freeTruck = (id) =>
  db.prepare("UPDATE vehicles SET status = 'Available' WHERE id = ? AND status = 'In Transit' AND NOT EXISTS (SELECT 1 FROM lrs x WHERE x.vehicle_id = vehicles.id AND x.status = 'In Transit')").run(id);

// POST /api/coil/:id/unloaded → the driver says the coil is unloaded: that LR is Delivered.
export const unloaded = route({ roles: ["coil"] }, async (req, res) => {
  const id = Number(req.params.id) || -1;
  const done = await withTransaction(async () => {
    const r = await db.prepare(`UPDATE lrs SET status = 'Delivered', updated_at = ${NOW} WHERE id = ? AND category = 'coil' AND vehicle_id = ? AND status = 'In Transit'`).run(id, req.user.vehicleId ?? -1);
    if (!r.changes) return false;
    await db.prepare("INSERT INTO lr_status_log (lr_id, status, note, changed_by) VALUES (?, 'Delivered', 'Unloaded (said by the coil truck)', ?)").run(id, req.user.id);
    await freeTruck(req.user.vehicleId);
    return true;
  });
  if (!done) return res.status(409).json({ error: "This LR is not on the way any more. Open the page again." });
  res.json({ ok: true });
});

// ---------- Office: /coil ----------

async function desk(month) {
  const [trucks, drivers, routes, lrs, vehicles, clients] = await Promise.all([
    db.prepare(
      `SELECT u.id AS user_id, u.employee_id AS login_id, u.last_login, v.id, v.vehicle_no, t.name AS owner
         FROM users u JOIN vehicles v ON v.id = u.vehicle_id LEFT JOIN transporters t ON t.id = v.transporter_id WHERE u.role = 'coil' ORDER BY v.vehicle_no`
    ).all(),
    db.prepare("SELECT id, vehicle_id, name, phone FROM coil_drivers ORDER BY name").all(),
    db.prepare("SELECT *, rate::float8 AS rate FROM coil_routes WHERE active ORDER BY id").all(),
    db.prepare(
      `SELECT l.vehicle_id, l.coil_route_id, l.status, COALESCE(l.coil_rate, r.rate)::float8 AS rate, (SELECT sum(i.weight_kg::float8) FROM lr_items i WHERE i.lr_id = l.id) AS kg
         FROM lrs l LEFT JOIN coil_routes r ON r.id = l.coil_route_id WHERE l.category = 'coil' AND l.status NOT IN ('Draft', 'Cancelled') AND l.lr_date LIKE ?`
    ).all(`${month}-%`),
    db.prepare(
      `SELECT v.id, v.vehicle_no, t.name AS owner FROM vehicles v LEFT JOIN transporters t ON t.id = v.transporter_id
        WHERE v.status <> 'Sold' AND NOT EXISTS (SELECT 1 FROM users u WHERE u.vehicle_id = v.id AND u.role = 'coil') ORDER BY v.vehicle_no`
    ).all(),
    db.prepare("SELECT name, address, gstin FROM clients ORDER BY id").all(),
  ]);
  const sum = (rows) => ({ trips: rows.length, tons: Math.round(rows.reduce((n, l) => n + l.kg, 0)) / 1000, money: Math.round(rows.reduce((n, l) => n + coilMoney(l.kg, l.rate || 0), 0) * 100) / 100 });
  return {
    month,
    total: sum(lrs),
    trucks: trucks.map((t) => ({ ...t, drivers: drivers.filter((d) => d.vehicle_id === t.id), ...sum(lrs.filter((l) => l.vehicle_id === t.id)) })),
    routes: routes.map((r) => ({ ...r, ...sum(lrs.filter((l) => l.coil_route_id === r.id)) })),
    vehicles,
    clients,
  };
}

const monthOf = (v) => (/^\d{4}-(0[1-9]|1[0-2])$/.test(v || "") ? v : todayIST().slice(0, 7));
export const deskGet = route(office, async (req, res) => res.json(await desk(monthOf(req.query.month))));

// POST { what: "truck" | "driver" | "route", id?, … } → saved; answers the whole desk.
const SAVE = {
  async truck(b, user) {
    const v = await db.prepare("SELECT id, vehicle_no FROM vehicles WHERE id = ? AND status <> 'Sold'").get(Number(b.vehicleId) || -1);
    if (!v) throw fail("Pick the truck.");
    const loginId = v.vehicle_no.toLowerCase().replace(/[^a-z0-9]/g, "");
    const problem = passwordProblem(b.password, { role: "coil", employee_id: loginId });
    if (problem) throw fail(problem);
    if (await db.prepare("SELECT 1 AS x FROM users WHERE lower(employee_id) = ? OR (role = 'coil' AND vehicle_id = ?)").get(loginId, v.id)) throw fail(`${v.vehicle_no} already has a login.`, 409);
    await withTransaction(async () => {
      const { lastInsertRowid: id } = await db.prepare("INSERT INTO users (employee_id, name, password_hash, role, vehicle_id) VALUES (?, ?, '-', 'coil', ?)").run(loginId, v.vehicle_no, v.id);
      await setPassword({ id, role: "coil" }, b.password, user, "created");
    });
  },
  async driver(b) {
    const name = str(b.name, 60), phone = phoneOf(b.phone);
    if (!/\p{L}{2}/u.test(name)) throw fail("Type the driver's name.");
    if (phone && phone.length !== 10) throw fail("The mobile number must be 10 digits.");
    if (!(await truckOf(b.vehicleId))) throw fail("Pick a coil truck.");
    if (await db.prepare("SELECT 1 AS x FROM coil_drivers WHERE vehicle_id = ? AND lower(name) = lower(?) AND id <> ?").get(Number(b.vehicleId), name, Number(b.id) || 0)) throw fail(`${name} is already in this truck's list.`, 409);
    if (Number(b.id)) await db.prepare("UPDATE coil_drivers SET name = ?, phone = ? WHERE id = ? AND vehicle_id = ?").run(name, phone || null, Number(b.id), Number(b.vehicleId));
    else await db.prepare("INSERT INTO coil_drivers (vehicle_id, name, phone) VALUES (?, ?, ?)").run(Number(b.vehicleId), name, phone || null);
  },
  async route(b) {
    const rate = money(b.rate);
    const row = {
      client_name: str(b.client_name), from_location: str(b.from_location, 60), to_location: str(b.to_location, 60), plant: str(b.plant, 40) || null, rate,
      sender_name: str(b.sender_name) || null, sender_address: text(b.sender_address) || null, sender_gstin: gst(b.sender_gstin) || null,
      receiver_name: str(b.receiver_name) || null, receiver_address: text(b.receiver_address) || null, receiver_gstin: gst(b.receiver_gstin) || null,
    };
    if (!row.from_location || !row.to_location) throw fail("Type From and To.");
    if (!(await db.prepare("SELECT 1 AS x FROM clients WHERE name = ?").get(row.client_name))) throw fail("Pick the company that pays.");
    if (rate != null && !(rate > 0 && rate < 100000)) throw fail("The rate per ton is not right.");
    const cols = Object.keys(row);
    if (Number(b.id)) await db.prepare(`UPDATE coil_routes SET ${cols.map((c) => `${c} = ?`).join(", ")} WHERE id = ?`).run(...Object.values(row), Number(b.id));
    else await db.prepare(`INSERT INTO coil_routes (${cols.join(", ")}) VALUES (${cols.map(() => "?").join(", ")})`).run(...Object.values(row));
  },
};
// DELETE ?what=&id= : LRs keep their driver's name and their route; a truck with LRs keeps its login (change its password instead).
const REMOVE = {
  driver: (id) => db.prepare("DELETE FROM coil_drivers WHERE id = ?").run(id),
  route: (id) => db.prepare("UPDATE coil_routes SET active = false WHERE id = ?").run(id),
  async truck(id) {
    const u = await db.prepare("SELECT vehicle_id, EXISTS (SELECT 1 FROM lrs l WHERE l.category = 'coil' AND l.vehicle_id = users.vehicle_id) AS used FROM users WHERE id = ? AND role = 'coil'").get(id);
    if (u?.used) throw fail("This truck already has coil LRs, so it stays. To stop it, change its password in Logins & Passwords.", 409);
    if (!u) return;
    await db.prepare("DELETE FROM coil_drivers WHERE vehicle_id = ?").run(u.vehicle_id);
    await db.prepare("DELETE FROM users WHERE id = ? AND role = 'coil'").run(id);
  },
};
const answer = (table, pick) =>
  route(office, async (req, res) => {
    const { what, id, body } = pick(req);
    if (!Object.hasOwn(table, what)) return res.status(400).json({ error: "Nothing to save" });
    try {
      await (table === SAVE ? SAVE[what](body, req.user) : REMOVE[what](id));
    } catch (e) {
      if (e.status) return res.status(e.status).json({ error: e.message });
      throw e;
    }
    res.json(await desk(monthOf(req.query.month)));
  });
export const deskSave = answer(SAVE, (req) => ({ what: req.body?.what, body: req.body || {} }));
export const deskRemove = answer(REMOVE, (req) => ({ what: req.query.what, id: Number(req.query.id) || -1 }));
