import { after } from "next/server";
import { db, withTransaction, NOW } from "../db.js";
import { route } from "../auth.js";
import { axleOf } from "../../lib/billing.js";
import { LR_REASONS, lrKind, is12, isReturn, NO_GOODS } from "../../lib/lrFields.js";
import { getFull, money } from "./lrs.js";
import { crew, driverOf, truckProblem } from "./bookings.js";

// "Change LR" (LR page / History): truck (Other LR: its kind, company, truck no.), driver, invoice, e-way bill, goods or receiving company changed after the LR
// was made. The LR keeps its number. One lr_changes row (BEFORE → AFTER + reason) and one email with the REVISED PDF.
const who = { roles: ["owner", "dispatcher", "creator"] };

// Trucks with their own driver, all drivers and names typed before (New LR + Change LR).
export const crewList = route(who, async (req, res) => res.json(await crew()));

const str = (v, max = 200) => String(v ?? "").trim().slice(0, max);
const gst = (v) => str(v, 120).toUpperCase();
const isDate = (s) => /^\d{4}-\d{2}-\d{2}$/.test(s);
const dmy = (s) => (s ? String(s).slice(0, 10).split("-").reverse().join("/") : "");
const rs = (n) => (n == null ? "" : `Rs ${Number(n).toLocaleString("en-IN")}`);
const fail = (error, status = 400) => Object.assign(new Error(error), { status });
const invoicesOf = (v) => str(v, 2000).split(",").map((s) => s.trim()).filter(Boolean);
const goodsText = (items) =>
  items
    .map((i) => [i.no_of_pkgs && `${i.no_of_pkgs} x`, i.said_to_contain, i.weight_kg && `${i.weight_kg} kg`, i.invoice_no && `(Inv ${i.invoice_no}${i.invoice_value ? `, ${rs(i.invoice_value)}` : ""})`].filter(Boolean).join(" "))
    .join("; ");

// What people read: [label, before, after]
const view = (lr) => [
  ["LR Type", lrKind(lr)],
  ["Truck Owner", lr.other_company], // Other LR only
  ["Truck No.", lr.vehicle?.vehicle_no],
  ["Driver", lr.driver?.name || lr.vehicle?.driver_name],
  ["Driver Mobile", lr.driver?.phone || lr.vehicle?.driver_phone],
  ["Invoice No.", lr.invoice_no],
  ["Returnable Doc No.", lr.doc_no],
  [isReturn(lr) ? "Doc Date" : "Invoice Date", dmy(lr.invoice_date)],
  ["E-way Bill No.", lr.eway_bill_no],
  ["Invoice Value", rs(lr.invoice_value)],
  ["Taxes", rs(lr.invoice_tax)],
  ["Seal No.", lr.seal_no],
  ["Consignee", lr.consignee_name],
  ["Consignee Address", lr.consignee_address],
  ["Consignee GST No.", lr.consignee_gstin],
  ["To", lr.to_location],
  ["Goods", goodsText(lr.items)],
];
export function lrDiff(before, now) {
  const b = view(before);
  return view(now)
    .map(([label, v], i) => [label, String(b[i][1] ?? ""), String(v ?? "")])
    .filter(([, was, is]) => was !== is);
}

// The goods lines as they will be: known id = that line changed, no id = new line, left out = removed.
function newItems(old, body, keepWeight) {
  if (!Array.isArray(body)) return old;
  const out = body.slice(0, 60).map((i) => {
    const o = old.find((x) => x.id === Number(i.id));
    const v = money(i.invoiceValue);
    return {
      ...(o || { id: null }),
      no_of_pkgs: str(i.noOfPkgs, 40) || null,
      said_to_contain: str(i.saidToContain) || null,
      weight_kg: keepWeight ? o?.weight_kg ?? null : str(i.weightKg, 20) || null,
      invoice_no: str(i.invoiceNo, 60) || null,
      invoice_value: v == null ? null : String(v),
    };
  });
  return out.filter((i) => i.no_of_pkgs || i.said_to_contain || i.weight_kg || i.invoice_no || i.invoice_value);
}

async function checkTruck(lr, vehicleId, booking) {
  const v = await db.prepare("SELECT id, vehicle_no, vehicle_type, category, status, transporter_id FROM vehicles WHERE id = ?").get(vehicleId);
  if (!v) throw fail("Vehicle not found");
  if (lr.category === "transporter") {
    if (v.transporter_id !== lr.transporter_id || v.status === "Sold") throw fail("Pick a truck of the same transporter.");
    const r = lr.t_rate_id && (await db.prepare("SELECT axle FROM transporter_rates WHERE id = ?").get(lr.t_rate_id));
    if (r?.axle && axleOf(v.vehicle_type) !== r.axle) throw fail(`This trip is for ${r.axle === "multi" ? "MXL" : "SXL"} trucks.`);
    return v;
  }
  const bad = await truckProblem(vehicleId, booking?.id ?? null, isReturn(lr));
  if (bad) throw fail(bad, 409);
  if (!isReturn(lr) && v.category !== lr.category) throw fail(`The LR is a ${lr.category} LR. Pick a ${lr.category} truck.`);
  return v;
}

// POST /api/lrs/:id/change. Only the keys sent are changed.
export const changeLr = route(who, async (req, res) => {
  const id = Number(req.params.id) || -1;
  const b = req.body || {};
  const has = (k) => b[k] !== undefined;
  const reason = str(b.reason, 120);
  if (!reason) return res.status(400).json({ error: `Pick or type the reason (${LR_REASONS[0]}, …).` });
  let changeId;
  try {
    changeId = await withTransaction(async () => {
      await db.prepare("SELECT pg_advisory_xact_lock(34441)").get(); // same lock as new LRs and bookings: one truck, one trip
      await db.prepare("SELECT id FROM lrs WHERE id = ? FOR UPDATE").get(id);
      const lr = await getFull(id);
      if (!lr) throw fail("LR not found", 404);
      if (!["Draft", "In Transit"].includes(lr.status)) throw fail(`LR ${lr.lr_no} is ${lr.status}, so it can't be changed any more.`);
      if (lr.bill_id) throw fail(`LR ${lr.lr_no} is already on a bill. The office must remove that bill first.`);
      if (b.seen && b.seen !== lr.updated_at) throw fail("Somebody else changed this LR just now. Open it again to see the newest.", 409);
      const booking = await db.prepare("SELECT * FROM truck_bookings WHERE lr_id = ?").get(id);

      // ---- Other LR (outside truck, typed): Local / Line Other, company, truck no., driver and mobile
      const other = lr.category === "other" || (lr.category === "returnable" && !!lr.other_kind); // Returnable (Line Transporter) Other: its kind stays
      let out = { other_kind: lr.other_kind, other_company: lr.other_company, other_vehicle_no: lr.other_vehicle_no };
      if (other) {
        if (Number(b.vehicleId)) throw fail("An Other LR has no truck of ours.");
        out = {
          other_kind: has("otherKind") ? (lr.category === "other" && ["local", "line"].includes(b.otherKind) ? b.otherKind : lr.other_kind) : lr.other_kind,
          other_company: has("otherCompany") ? str(b.otherCompany, 80) : lr.other_company,
          other_vehicle_no: has("otherVehicleNo") ? str(b.otherVehicleNo, 20).toUpperCase() : lr.other_vehicle_no,
        };
        if (!out.other_company || !out.other_vehicle_no) throw fail("Type the truck owner's company and the truck number.");
      }

      // ---- truck and driver
      const vehicleId = other ? null : Number(b.vehicleId) || lr.vehicle_id;
      const truckChanged = vehicleId !== lr.vehicle_id;
      const truck = truckChanged ? await checkTruck(lr, vehicleId, booking) : lr.vehicle;
      let d = { driver_id: lr.driver_id, driver_name: lr.driver_name, driver_phone: lr.driver_phone };
      if (other && has("driverName")) {
        const name = str(b.driverName, 60);
        const phone = String(b.driverPhone || "").replace(/\D/g, "").slice(-10);
        if (!name || phone.length < 10) throw fail("Type the driver's name and 10-digit mobile number.");
        d = { driver_id: null, driver_name: name, driver_phone: phone };
      } else if (has("driverName")) {
        if (!vehicleId) throw fail("Pick the truck first.");
        const [x, err] = await driverOf(vehicleId, b);
        if (err) throw fail(err);
        d = x;
      } else if (truckChanged) throw fail("Pick or type the driver of the new truck.");

      // ---- goods, invoice, receiving company
      const hired = lr.category === "transporter"; // its pay depends on the weight and the trip: those stay
      const items = newItems(lr.items, b.items, hired);
      const ret = isReturn(lr); // Returnable LR: its document instead of invoice and e-way bill
      const docNo = ret && has("docNo") ? str(b.docNo, 120) || null : lr.doc_no;
      const sealNo = ret && has("sealNo") ? str(b.sealNo, 120) || null : lr.seal_no;
      if (ret && !docNo) throw fail("Type the Returnable Doc No. of the paper.");
      if (ret && !items.some((i) => i.said_to_contain)) throw fail("Fill the returnable material (name and quantity).");
      if (!ret && Array.isArray(b.items) && !(items.length && items.every((i) => i.said_to_contain))) throw fail(NO_GOODS);
      const lineNos = [...new Set(items.map((i) => i.invoice_no).filter(Boolean))];
      const invoiceNo = ret ? null : has("invoiceNo") || has("items") ? [...new Set([...invoicesOf(has("invoiceNo") ? b.invoiceNo : lr.invoice_no), ...lineNos])].join(", ") || null : lr.invoice_no;
      const eway = ret ? null : has("ewayBillNo") ? invoicesOf(b.ewayBillNo).join(", ") : lr.eway_bill_no;
      if (!ret && !is12(invoiceNo)) throw fail("Invoice No. must be 12 digits (numbers only)");
      if (!ret && !is12(eway)) throw fail("E-way Bill No. must be 12 digits (numbers only)");
      const lineValues = items.map((i) => money(i.invoice_value)).filter((v) => v != null);
      const value = lineValues.length ? lineValues.reduce((x, y) => x + y, 0) : has("invoiceValue") ? money(b.invoiceValue) : lr.invoice_value;
      const tax = has("invoiceTax") ? money(b.invoiceTax) : lr.invoice_tax;
      const total = value === lr.invoice_value && tax === lr.invoice_tax ? lr.invoice_total : value != null || tax != null ? (value || 0) + (tax || 0) : null;
      const date = has("invoiceDate") ? str(b.invoiceDate, 10) : lr.invoice_date;
      if (date && !isDate(date)) throw fail("The date is not right.");
      const party = (key, col, f = str) => (has(key) && !hired ? f(b[key]) || null : lr[col]);
      const consignee = party("consigneeName", "consignee_name");
      const to = party("toLocation", "to_location");
      if (!consignee || !to) throw fail("Consignee name and To are needed.");
      const starts = lr.status === "Draft" && !lr.vehicle_id && vehicleId; // a waiting LR gets its truck: dispatched, like a new LR

      await db
        .prepare(
          `UPDATE lrs SET vehicle_id = ?, driver_id = ?, driver_name = ?, driver_phone = ?, invoice_no = ?, invoice_date = ?, invoice_value = ?,
             invoice_tax = ?, invoice_total = ?, eway_bill_no = ?, consignee_name = ?, consignee_address = ?, consignee_gstin = ?, to_location = ?,
             route_id = ?, status = ?, other_kind = ?, other_company = ?, other_vehicle_no = ?, doc_no = ?, seal_no = ?, updated_at = ${NOW} WHERE id = ?`
        )
        .run(
          vehicleId || null, d.driver_id, d.driver_name, d.driver_phone, invoiceNo, date || null, value, tax, total,
          eway, consignee, party("consigneeAddress", "consignee_address"),
          party("consigneeGstin", "consignee_gstin", gst), to,
          ret || to === lr.to_location ? lr.route_id : null, // another place = another rate: Billing finds the route again
          starts ? "In Transit" : lr.status, out.other_kind, out.other_company, out.other_vehicle_no, docNo, sealNo, id
        );
      if (Array.isArray(b.items)) {
        const keep = items.map((i) => i.id).filter(Boolean);
        await db.prepare("DELETE FROM lr_items WHERE lr_id = ? AND NOT (id = ANY(?::int[]))").run(id, keep);
        for (const i of items) {
          const v = [i.no_of_pkgs, i.said_to_contain, i.weight_kg, i.invoice_no, i.invoice_value];
          if (i.id) await db.prepare("UPDATE lr_items SET no_of_pkgs = ?, said_to_contain = ?, weight_kg = ?, invoice_no = ?, invoice_value = ? WHERE id = ? AND lr_id = ?").run(...v, i.id, id);
          else await db.prepare("INSERT INTO lr_items (no_of_pkgs, said_to_contain, weight_kg, invoice_no, invoice_value, lr_id) VALUES (?, ?, ?, ?, ?, ?)").run(...v, id);
        }
      }

      const now = await getFull(id);
      const changes = lrDiff(lr, now);
      if (!changes.length && d.driver_id === lr.driver_id) throw fail("Nothing was changed.");

      if (truckChanged) {
        // The old truck is free again (unless another running LR still has it).
        await db
          .prepare("UPDATE vehicles SET status = 'Available' WHERE id = ? AND status = 'In Transit' AND NOT EXISTS (SELECT 1 FROM lrs WHERE vehicle_id = vehicles.id AND status = 'In Transit')")
          .run(lr.vehicle_id);
        if (now.status === "In Transit") await db.prepare("UPDATE vehicles SET status = 'In Transit' WHERE id = ?").run(vehicleId);
      }
      // Diesel saving goes to who drives now, unless that trip is already finished.
      if (d.driver_id !== lr.driver_id) await db.prepare("UPDATE diesel_trips SET payee_id = ? WHERE lr_id = ? AND closed_on IS NULL").run(d.driver_id, id);
      const { lastInsertRowid } = await db
        .prepare("INSERT INTO lr_changes (lr_id, changes, reason, changed_by) VALUES (?, ?, ?, ?)")
        .run(id, JSON.stringify(changes), reason, req.user?.id || null);
      await db
        .prepare("INSERT INTO lr_status_log (lr_id, status, note, changed_by) VALUES (?, ?, ?, ?)")
        .run(id, now.status, `Changed (${reason}): ${changes.map(([k, was, is]) => (k === "Goods" ? "Goods" : `${k} ${was || "-"} → ${is || "-"}`)).join("; ") || "driver"}`.slice(0, 900), req.user?.id || null);
      // A booked truck's LR: the booking shows the same truck and driver.
      if (booking && (truckChanged || has("driverName"))) {
        await db.prepare("UPDATE truck_bookings SET vehicle_id = ?, driver_id = ?, driver_name = ?, driver_phone = ? WHERE id = ?").run(vehicleId, d.driver_id, d.driver_name, d.driver_phone, booking.id);
        const snap = (x, no) => JSON.stringify({ vehicle_id: x.vehicle_id, vehicle_no: no, driver_id: x.driver_id, driver_name: x.driver_name, driver_phone: x.driver_phone });
        await db
          .prepare("INSERT INTO truck_booking_changes (booking_id, before, after, reason, changed_by) VALUES (?, ?, ?, ?, ?)")
          .run(booking.id, snap(booking, lr.vehicle?.vehicle_no), snap({ ...d, vehicle_id: vehicleId }, truck.vehicle_no), reason, req.user?.id || null);
      }
      return lastInsertRowid;
    });
  } catch (e) {
    if (e.status) return res.status(e.status).json({ error: e.message });
    throw e;
  }
  const full = await getFull(id);
  after(() => import("./lrmail.js").then((m) => m.mailLr(full, "revised", { userId: req.user?.id, manual: true, changeId })));
  const { t_client_rate, t_pay_rate, ...safe } = full; // LR Creator sees no rates
  res.json(req.user.role === "creator" ? safe : full);
});
