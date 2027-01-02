import { after } from "next/server";
import { db, withTransaction, NOW } from "../db.js";
import { route } from "../auth.js";
import { axleOf, norm } from "../../lib/billing.js";
import { LR_REASONS, lrKind, is12, isChallan, challanOk, challansOf, omTripOf, paperOf, isReturn, lrParty, NO_GOODS } from "../../lib/lrFields.js";
import { sumWeightKg } from "../../lib/transporters.js";
import { getFull, hiredTrip, money, routeProblem } from "./lrs.js";
import { crew, driverOf, truckProblem } from "./bookings.js";

// "Change LR" (LR page / History): EVERY box of an LR can be changed after it was made, its type, number and date too. One lr_changes
// row (BEFORE → AFTER + reason) and one email with the REVISED PDF. What the client doesn't need (ownView) is only in the LR's log.
const who = { roles: ["owner", "dispatcher", "creator"] };

// Trucks with their own driver, all drivers and names typed before (New LR + Change LR).
export const crewList = route(who, async (req, res) => res.json(await crew()));

const str = (v, max = 200) => String(v ?? "").trim().slice(0, max);
const gst = (v) => str(v, 120).toUpperCase();
const isDate = (s) => /^\d{4}-\d{2}-\d{2}$/.test(s);
const dmy = (s) => (s ? String(s).slice(0, 10).split("-").reverse().join("/") : "");
const rs = (n) => (n == null ? "" : `Rs ${Number(n).toLocaleString("en-IN")}`);
export const fail = (error, status = 400) => Object.assign(new Error(error), { status });
const invoicesOf = (v) => str(v, 2000).split(",").map((s) => s.trim()).filter(Boolean);
const goodsText = (items) =>
  items
    .map((i) => [i.no_of_pkgs && `${i.no_of_pkgs} x`, i.said_to_contain, i.weight_kg && `${i.weight_kg} kg`, i.invoice_no && `(Inv ${i.invoice_no}${i.invoice_value ? `, ${rs(i.invoice_value)}` : ""})`].filter(Boolean).join(" "))
    .join("; ");

// What people read: [label, before, after]
const view = (lr) => [
  ["LR No.", lr.lr_no],
  ["LR Date", dmy(lr.lr_date)],
  ["LR Type", lrKind(lr)],
  ["Truck Owner", lr.other_company], // Other LR only
  ["Truck No.", lr.vehicle?.vehicle_no],
  ["Driver", lr.driver?.name || lr.vehicle?.driver_name],
  ["Driver Mobile", lr.driver?.phone || lr.vehicle?.driver_phone],
  ["From", lr.from_location],
  ["To", lr.to_location],
  ["From place", lr.from_place],
  ["To place", lr.to_place],
  ["Consignor", lr.consignor_name],
  ["Consignor Address", lr.consignor_address],
  ["Consignor GST No.", lr.consignor_gstin],
  ["Consignee", lr.consignee_name],
  ["Consignee Address", lr.consignee_address],
  ["Consignee GST No.", lr.consignee_gstin],
  [`${paperOf(lr)} No.`, lr.invoice_no],
  ["Returnable Doc No.", lr.doc_no],
  [isReturn(lr) ? "Doc Date" : `${paperOf(lr)} Date`, dmy(lr.invoice_date)],
  ["E-way Bill No.", lr.eway_bill_no],
  [`${paperOf(lr)} Value`, rs(lr.invoice_value)],
  ["Taxes", rs(lr.invoice_tax)],
  ["Total Value", rs(lr.invoice_total)],
  ["Seal No.", lr.seal_no],
  ["Method of Packing", lr.packing],
  ["Goods", goodsText(lr.items)],
];
// In the LR's log, not in the client's email (a change in only these sends none): our billing, and what MAIL_FIELDS leaves out.
const ownView = (lr) => [
  ["PO No.", lr.ref_no],
  ["Freight Terms", lr.freight_terms],
  ["Remarks", lr.remarks],
  ["Goods rate, freight, remarks", lr.items.map((i) => [i.rate_per_kg && `${i.rate_per_kg}/kg`, i.freight_amount && rs(money(i.freight_amount)), i.remarks].filter(Boolean).join(" ")).filter(Boolean).join("; ")],
  ["Rate card route", lr.rateRoute && `${lr.rateRoute.from_location} - ${lr.rateRoute.to_location}`],
  ["Trip", lr.category === "transporter" ? [lr.transporter?.name, lr.t_place].filter(Boolean).join(", ") : ""],
];
const diff = (b, a) =>
  a.map(([label, v], i) => [label, String(b[i][1] ?? "").trim(), String(v ?? "").trim()]).filter(([, was, is]) => was !== is);
export const lrDiff = (before, now) => diff(view(before), view(now));

// The goods lines as they will be: known id = that line changed, no id = new line, left out = removed.
function newItems(old, body) {
  if (!Array.isArray(body)) return old;
  const out = body.slice(0, 60).map((i) => {
    const o = old.find((x) => x.id === Number(i.id));
    const v = money(i.invoiceValue);
    return {
      ...(o || { id: null }),
      no_of_pkgs: str(i.noOfPkgs, 40) || null,
      said_to_contain: str(i.saidToContain) || null,
      weight_kg: str(i.weightKg, 20) || null,
      rate_per_kg: i.ratePerKg === undefined ? o?.rate_per_kg ?? null : str(i.ratePerKg, 20) || null,
      freight_amount: i.freightAmount === undefined ? o?.freight_amount ?? null : str(i.freightAmount, 20) || null,
      remarks: i.remarks === undefined ? o?.remarks ?? null : str(i.remarks) || null,
      invoice_no: str(i.invoiceNo, 60) || null,
      invoice_value: v == null ? null : String(v),
    };
  });
  return out.filter((i) => i.no_of_pkgs || i.said_to_contain || i.weight_kg || i.invoice_no || i.invoice_value || i.rate_per_kg || i.freight_amount || i.remarks);
}

// Another truck, or the same truck on another kind of LR (category = as the LR will be).
async function checkTruck(lr, vehicleId, category, booking) {
  const v = await db.prepare("SELECT id, vehicle_no, vehicle_type, category, status, transporter_id FROM vehicles WHERE id = ?").get(vehicleId);
  if (!v) throw fail("Vehicle not found");
  if (category === "transporter") {
    if (v.transporter_id !== lr.transporter_id || v.status === "Sold") throw fail("Pick a truck of the same transporter.");
    const r = lr.t_rate_id && (await db.prepare("SELECT axle FROM transporter_rates WHERE id = ?").get(lr.t_rate_id));
    if (r?.axle && axleOf(v.vehicle_type) !== r.axle) throw fail(`This trip is for ${r.axle === "multi" ? "MXL" : "SXL"} trucks.`);
    return v;
  }
  const ret = category === "returnable";
  const bad = vehicleId !== lr.vehicle_id && (await truckProblem(vehicleId, booking?.id ?? null, ret || !!lr.om_trip)); // an Om Logistic truck loads again where it unloaded
  if (bad) throw fail(bad, 409);
  if (ret ? !["local", "line"].includes(v.category) : v.category !== category) throw fail(ret ? "Pick one of our own trucks." : `This is a ${category} LR. Pick a ${category} truck.`);
  return v;
}

// Another LR number: digits only, written like the series ("5" → "05"; an Om Logistic LR: "T05"), and nobody else may have it.
async function cleanNo(v, lr) {
  const no = str(v, 12);
  if (no === lr.lr_no) return no;
  const T = lr.om_trip ? "T" : "";
  const digits = T ? no.replace(/^T[\s-]*/i, "") : no;
  if (!/^\d{1,6}$/.test(digits) || !Number(digits)) throw fail(T ? "LR No. must be T and a number, like T05." : "LR No. must be a number.");
  const n = T + String(Number(digits)).padStart(2, "0");
  const taken = await db
    .prepare("SELECT 1 AS x FROM lrs WHERE lr_no = ? AND id <> ? UNION ALL SELECT 1 FROM truck_bookings WHERE lr_no = ? AND lr_id IS DISTINCT FROM ?::int LIMIT 1")
    .get(n, lr.id, n, lr.id);
  if (taken) throw fail(`LR ${n} is already used. Type another number.`, 409);
  return n;
}

const TYPES = ["local", "line", "transporter", "other", "returnable"];
const KINDS = { other: ["local", "line"], returnable: ["returnable", "transporter"] };
const TERMS = ["Paid", "To Pay", "To Be Billed"];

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
      await db.prepare("SELECT pg_advisory_xact_lock(34441)").get(); // same lock as new LRs and bookings: one truck, one trip, one number
      await db.prepare("SELECT id FROM lrs WHERE id = ? FOR UPDATE").get(id);
      const lr = await getFull(id);
      if (!lr) throw fail("LR not found", 404);
      if (!["Draft", "In Transit"].includes(lr.status)) throw fail(`LR ${lr.lr_no} is ${lr.status}, so it can't be changed any more.`);
      if (lr.category === "coil") throw fail("A coil LR is changed on its own screen. Open it again.");
      if (lr.bill_id) throw fail(`LR ${lr.lr_no} is already on a bill. The office must remove that bill first.`);
      if (b.seen && b.seen !== lr.updated_at) throw fail("Somebody else changed this LR just now. Open it again to see the newest.", 409);
      const booking = await db.prepare("SELECT * FROM truck_bookings WHERE lr_id = ?").get(id);

      // ---- LR type, number, date
      const category = has("category") ? b.category : lr.category;
      if (!TYPES.includes(category)) throw fail("Pick the LR type.");
      const sameKind = category === lr.category && (category === "other" || !has("category")); // returnable + category without a kind = our own truck
      const kind = KINDS[category]?.includes(b.otherKind) ? b.otherKind : sameKind ? lr.other_kind : null;
      if (category === "other" && !kind && lr.category !== "other") throw fail("Pick Local Other or Line Other.");
      if (lr.om_trip && category === "returnable") throw fail("An Om Logistic LR can't be a Returnable LR.");
      const ret = category === "returnable"; // Returnable LR: its document instead of invoice and e-way bill
      const hired = category === "transporter";
      const other = category === "other" || (ret && !!kind); // outside truck, typed
      const wasOther = lr.category === "other" || (isReturn(lr) && !!lr.other_kind);
      const typeChanged = category !== lr.category || other !== wasOther;
      if (typeChanged && lr.vehicle_id && (lr.category === "line" || other || hired)) {
        // Money already given or paid for this trip would drop out of the salary / diesel screens.
        const given = await db
          .prepare("SELECT 1 AS x FROM trip_sheets WHERE lr_id = ? AND given_on IS NOT NULL UNION ALL SELECT 1 FROM diesel_trips WHERE lr_id = ? AND (paid_on IS NOT NULL OR closed_on IS NOT NULL) LIMIT 1")
          .get(id, id);
        if (given) throw fail(`Money or diesel is already entered for LR ${lr.lr_no}'s trip (Salaries / Diesel). Take that back first, then change the LR type.`, 409);
      }
      const lrNo = has("lrNo") ? await cleanNo(b.lrNo, lr) : lr.lr_no;
      const lrDate = has("lrDate") ? str(b.lrDate, 10) : lr.lr_date;
      if (has("lrDate") && !isDate(lrDate)) throw fail("The LR date is not right.");

      // ---- outside truck (Other LR, Returnable Other): company, truck no., driver and mobile are typed
      let out = { other_kind: kind, other_company: null, other_vehicle_no: null };
      if (other) {
        if (Number(b.vehicleId)) throw fail("An Other LR has no truck of ours.");
        out = {
          other_kind: kind,
          other_company: has("otherCompany") ? str(b.otherCompany, 80) : lr.other_company,
          other_vehicle_no: has("otherVehicleNo") ? str(b.otherVehicleNo, 20).toUpperCase() : lr.other_vehicle_no,
        };
        if (!out.other_company || !out.other_vehicle_no) throw fail("Type the truck owner's company and the truck number.");
      }

      // ---- goods first: a hired trip can be paid by their weight
      let items = newItems(lr.items, b.items);
      if (ret) items = items.map((i) => ({ ...i, weight_kg: null, invoice_no: null, invoice_value: null, rate_per_kg: null, freight_amount: null }));
      const goodsChanged = Array.isArray(b.items) || (ret && typeChanged);

      // ---- truck, hired trip and driver
      const vehicleId = other ? null : Number(b.vehicleId) || (typeChanged ? null : lr.vehicle_id);
      if (!vehicleId && !other && (lr.status !== "Draft" || hired || ret)) throw fail("Pick the truck.");
      const truckChanged = vehicleId !== lr.vehicle_id;
      let t = Object.fromEntries(["transporter_id", "t_rate_id", "t_place", "t_unit", "t_client_rate", "t_pay_rate", "t_gst_pct"].map((k) => [k, hired ? lr[k] : null]));
      let trip = null;
      let truck = lr.vehicle;
      if (hired) {
        const owner = truckChanged ? (await db.prepare("SELECT transporter_id FROM vehicles WHERE id = ?").get(vehicleId))?.transporter_id : lr.transporter_id;
        const rateId = Number(b.transporterRateId) || (typeChanged ? null : lr.t_rate_id);
        const [was, is] = [sumWeightKg(lr.items), sumWeightKg(items)];
        const row = lr.t_rate_id && was !== is && (await db.prepare("SELECT slab_kg FROM transporter_rates WHERE id = ?").get(lr.t_rate_id));
        if (typeChanged || rateId !== lr.t_rate_id || owner !== lr.transporter_id || (row?.slab_kg != null && (was > row.slab_kg !== is > row.slab_kg || !is))) {
          // Another trip, transporter or side of the weight limit: that trip's rates of today.
          const [x, err] = await hiredTrip(vehicleId, rateId, items);
          if (err) throw fail(err);
          trip = x;
          t = { transporter_id: x.transporterId, t_rate_id: x.rate.id, t_place: x.rate.place, t_unit: x.rate.unit, t_client_rate: x.rates.clientRate, t_pay_rate: x.rates.payRate, t_gst_pct: x.gstPct };
          if (truckChanged) truck = await db.prepare("SELECT vehicle_no FROM vehicles WHERE id = ?").get(vehicleId);
        } else {
          if (truckChanged) truck = await checkTruck(lr, vehicleId, category, booking);
          if (lr.t_unit === "ton" && was > 0 && !(is > 0)) throw fail("This trip is paid by weight: fill the Weight (Kg) in the goods.");
        }
      } else if (vehicleId && (truckChanged || typeChanged)) truck = await checkTruck(lr, vehicleId, category, booking);
      let d = { driver_id: lr.driver_id, driver_name: lr.driver_name, driver_phone: lr.driver_phone };
      if (other) {
        const name = has("driverName") ? str(b.driverName, 60) : lr.driver?.name;
        const phone = String((has("driverName") ? b.driverPhone : lr.driver?.phone) || "").replace(/\D/g, "").slice(-10);
        if (!name || phone.length < 10) throw fail("Type the driver's name and 10-digit mobile number.");
        d = { driver_id: null, driver_name: name, driver_phone: phone };
      } else if (has("driverName")) {
        if (!vehicleId) throw fail("Pick the truck first.");
        const [x, err] = await driverOf(vehicleId, b);
        if (err) throw fail(err);
        d = x;
      } else if (truckChanged) throw fail("Pick or type the driver of the new truck.");

      // ---- document or invoice, e-way bill, values
      const text = (key, col, max = 200) => (has(key) ? str(b[key], max) || null : lr[col]);
      const docNo = ret ? text("docNo", "doc_no", 120) : null;
      if (ret && !docNo) throw fail("Type the Returnable Doc No. of the paper.");
      if (ret && !items.some((i) => i.said_to_contain)) throw fail("Fill the returnable material (name and quantity).");
      if (!ret && (Array.isArray(b.items) || typeChanged) && !(items.length && items.every((i) => i.said_to_contain))) throw fail(NO_GOODS);
      const lineNos = [...new Set(items.map((i) => i.invoice_no).filter(Boolean))];
      // An Om Logistic LR: other places can make it a challan trip or an invoice trip.
      const place = (key, col) => (has(key) ? str(b[key]) : lr[col]);
      const omTrip = lr.om_trip && omTripOf(place("fromLocation", "from_location"), place("toLocation", "to_location"), place("consignorName", "consignor_name"));
      const challan = isChallan({ om_trip: omTrip });
      const invoiceNo = ret ? null : challan ? challansOf([has("invoiceNo") ? b.invoiceNo : lr.invoice_no, ...lineNos].join(",")).join(", ") : has("invoiceNo") || has("items") ? [...new Set([...invoicesOf(has("invoiceNo") ? b.invoiceNo : lr.invoice_no), ...lineNos])].join(", ") || null : lr.invoice_no;
      const eway = ret ? null : has("ewayBillNo") ? invoicesOf(b.ewayBillNo).join(", ") : lr.eway_bill_no;
      if (challan && !challanOk(invoiceNo)) throw fail("Type the Challan No. as it is on the paper");
      if (!ret && !challan && !is12(invoiceNo)) throw fail("Invoice No. must be 12 digits (numbers only)");
      if (!ret && !(challan && !eway) && !is12(eway)) throw fail("E-way Bill No. must be 12 digits (numbers only)");
      const lineValues = items.map((i) => money(i.invoice_value)).filter((v) => v != null);
      const value = ret ? null : lineValues.length ? lineValues.reduce((x, y) => x + y, 0) : has("invoiceValue") ? money(b.invoiceValue) : lr.invoice_value;
      const tax = ret ? null : has("invoiceTax") ? money(b.invoiceTax) : lr.invoice_tax;
      const typedTotal = has("invoiceTotal") ? money(b.invoiceTotal) : null; // blank = value + taxes
      const total = ret ? null : typedTotal ?? (!has("invoiceTotal") && value === lr.invoice_value && tax === lr.invoice_tax ? lr.invoice_total : value != null || tax != null ? Math.round(((value || 0) + (tax || 0)) * 100) / 100 : null);
      const date = has("invoiceDate") ? str(b.invoiceDate, 10) : lr.invoice_date;
      if (date && !isDate(date)) throw fail("The date is not right.");
      const terms = has("freightTerms") ? b.freightTerms : lr.freight_terms;
      if (has("freightTerms") && !TERMS.includes(terms)) throw fail("Pick the freight terms.");
      const freight = (list) => list.reduce((x, i) => x + (money(i.freight_amount) || 0), 0);
      const amount = goodsChanged && (freight(items) || freight(lr.items)) ? freight(items) : lr.amount;

      // ---- companies, places and the rate-card route
      const consignor = text("consignorName", "consignor_name");
      const consignee = text("consigneeName", "consignee_name");
      const from = text("fromLocation", "from_location");
      const to = text("toLocation", "to_location");
      const realPlace = (key, col, name) => { const p = text(key, col, 60); return norm(p) === norm(name) ? null : p; }; // small on the LR
      if (!consignor || !from) throw fail("Consignor name and From are needed.");
      if (!consignee || !to) throw fail("Consignee name and To are needed.");
      const party = ret ? consignee : consignor; // lrParty
      const partyChanged = party !== lrParty(lr);
      // Another place, company or LR type = another rate: when no route is picked, Billing finds it again by itself.
      let routeId = trip?.rates.routeId || (has("routeId") ? Number(b.routeId) || null : typeChanged || trip || (!ret && !hired && (to !== lr.to_location || from !== lr.from_location)) ? null : lr.route_id);
      if (routeId && (routeId !== lr.route_id || partyChanged)) {
        const bad = await routeProblem(routeId, party, trip || (hired && !has("routeId") ? { rates: { routeId } } : null));
        if (bad && (trip?.rates.routeId || hired || routeId !== lr.route_id)) throw fail(bad);
        if (bad) routeId = null;
      }
      const starts = lr.status === "Draft" && !lr.vehicle_id && (vehicleId || other); // a waiting LR gets its truck: dispatched, like a new LR

      const row = {
        lr_no: lrNo, lr_date: lrDate, category, vehicle_id: vehicleId || null, ...d, ...out, ...t,
        consignor_name: consignor, consignor_address: text("consignorAddress", "consignor_address", 400), consignor_gstin: has("consignorGstin") ? gst(b.consignorGstin) || null : lr.consignor_gstin,
        consignee_name: consignee, consignee_address: text("consigneeAddress", "consignee_address", 400), consignee_gstin: has("consigneeGstin") ? gst(b.consigneeGstin) || null : lr.consignee_gstin,
        from_location: from, to_location: to, route_id: routeId,
        from_place: realPlace("fromPlace", "from_place", from), to_place: realPlace("toPlace", "to_place", to),
        invoice_no: invoiceNo, invoice_date: date || null, invoice_value: value, invoice_tax: tax, invoice_total: total, eway_bill_no: eway || null, om_trip: omTrip, doc_no: docNo,
        ref_no: text("refNo", "ref_no", 120), seal_no: text("sealNo", "seal_no", 120), packing: text("packing", "packing", 120),
        freight_terms: terms, amount: amount || 0, remarks: text("remarks", "remarks", 1000), status: starts ? "In Transit" : lr.status,
      };
      await db.prepare(`UPDATE lrs SET ${Object.keys(row).map((k) => `${k} = ?`).join(", ")}, updated_at = ${NOW} WHERE id = ?`).run(...Object.values(row), id);
      if (goodsChanged) {
        const keep = items.map((i) => i.id).filter(Boolean);
        await db.prepare("DELETE FROM lr_items WHERE lr_id = ? AND NOT (id = ANY(?::int[]))").run(id, keep);
        for (const i of items) {
          const v = [i.no_of_pkgs, i.said_to_contain, i.weight_kg, i.invoice_no, i.invoice_value, i.rate_per_kg, i.freight_amount, i.remarks];
          if (i.id) await db.prepare("UPDATE lr_items SET no_of_pkgs = ?, said_to_contain = ?, weight_kg = ?, invoice_no = ?, invoice_value = ?, rate_per_kg = ?, freight_amount = ?, remarks = ? WHERE id = ? AND lr_id = ?").run(...v, i.id, id);
          else await db.prepare("INSERT INTO lr_items (no_of_pkgs, said_to_contain, weight_kg, invoice_no, invoice_value, rate_per_kg, freight_amount, remarks, lr_id) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)").run(...v, id);
        }
      }

      const now = await getFull(id);
      const changes = lrDiff(lr, now);
      const own = diff(ownView(lr), ownView(now));
      if (!changes.length && !own.length && d.driver_id === lr.driver_id) throw fail("Nothing was changed.");

      if (truckChanged) {
        // The old truck is free again (unless another running LR still has it).
        await db
          .prepare("UPDATE vehicles SET status = 'Available' WHERE id = ? AND status = 'In Transit' AND NOT EXISTS (SELECT 1 FROM lrs WHERE vehicle_id = vehicles.id AND status = 'In Transit')")
          .run(lr.vehicle_id);
        if (vehicleId && now.status === "In Transit") await db.prepare("UPDATE vehicles SET status = 'In Transit' WHERE id = ?").run(vehicleId);
      }
      // Diesel saving goes to who drives now, unless that trip is already finished.
      if (d.driver_id !== lr.driver_id) await db.prepare("UPDATE diesel_trips SET payee_id = ? WHERE lr_id = ? AND closed_on IS NULL").run(d.driver_id, id);
      await db
        .prepare("INSERT INTO lr_status_log (lr_id, status, note, changed_by) VALUES (?, ?, ?, ?)")
        .run(id, now.status, `Changed (${reason}): ${[...changes, ...own].map(([k, was, is]) => (k === "Goods" ? "Goods" : `${k} ${was || "-"} → ${is || "-"}`)).join("; ") || "driver"}`.slice(0, 900), req.user?.id || null);
      if (booking && lrNo !== lr.lr_no) await db.prepare("UPDATE truck_bookings SET lr_no = ? WHERE id = ?").run(lrNo, booking.id);
      const ours = vehicleId && !hired;
      // The booked LR no longer runs on a truck of ours: its booking is over.
      if (booking && !ours && booking.status !== "left") await db.prepare(`UPDATE truck_bookings SET status = 'left', left_at = ${NOW} WHERE id = ?`).run(booking.id);
      // A booked truck's LR: the booking shows the same truck and driver.
      if (booking && ours && (truckChanged || has("driverName"))) {
        await db.prepare("UPDATE truck_bookings SET vehicle_id = ?, driver_id = ?, driver_name = ?, driver_phone = ? WHERE id = ?").run(vehicleId, d.driver_id, d.driver_name, d.driver_phone, booking.id);
        const snap = (x, no) => JSON.stringify({ vehicle_id: x.vehicle_id, vehicle_no: no, driver_id: x.driver_id, driver_name: x.driver_name, driver_phone: x.driver_phone });
        await db
          .prepare("INSERT INTO truck_booking_changes (booking_id, before, after, reason, changed_by) VALUES (?, ?, ?, ?, ?)")
          .run(booking.id, snap(booking, lr.vehicle?.vehicle_no), snap({ ...d, vehicle_id: vehicleId }, truck.vehicle_no), reason, req.user?.id || null);
      }
      if (!changes.length) return null; // nothing for the client to read: no email
      const { lastInsertRowid } = await db
        .prepare("INSERT INTO lr_changes (lr_id, changes, reason, changed_by) VALUES (?, ?, ?, ?)")
        .run(id, JSON.stringify(changes), reason, req.user?.id || null);
      return lastInsertRowid;
    });
  } catch (e) {
    if (e.status) return res.status(e.status).json({ error: e.message });
    throw e;
  }
  const full = await getFull(id);
  if (changeId) after(() => import("./lrmail.js").then((m) => m.mailLr(full, "revised", { userId: req.user?.id, manual: true, changeId })));
  const { t_client_rate, t_pay_rate, ...safe } = full; // LR Creator sees no rates
  res.json(req.user.role === "creator" ? safe : full);
});
