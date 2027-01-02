"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { useParams, useRouter } from "next/navigation";
import { Plus, Trash2 } from "lucide-react";
import { api } from "../lib/api";
import { LR_REASONS, challanOk, challanProps, isChallan, lrCanChange, omTripOf, paperOf, tripNote, truckFree, is12, no12Props, goodsProblem } from "../lib/lrFields";
import { axleOf, backRoutes, cardNames, matchBack, matchRoute, onCard, routeLabel, routesFor } from "../lib/billing";
import { tripLabel } from "../lib/transporters";
import { LR_CATEGORIES, OTHER_KINDS, lrType } from "../components/LRCategory";
import ClientCombobox from "../components/ClientCombobox";
import Select from "../components/Select";
import Skeleton from "../components/Skeleton";
import OfficeHeader from "../components/OfficeHeader";
import DriverPick, { driverBody, driverProblem, ownDriver, pickFor } from "../components/DriverPick";
import CoilLR from "./CoilLR";
import { useAuth } from "../lib/AuthContext";

// Change an LR after it was made: EVERY box, also its type, number and date. The server emails BEFORE → AFTER with the
// REVISED PDF (src/server/routes/lrChange.js). Then the new LR opens for printing.

const s = (v) => (v == null ? "" : String(v));
const uniq = (a) => [...new Set(a.map((x) => x.trim()).filter(Boolean))];
const toItem = (i) => ({
  id: i.id, noOfPkgs: s(i.no_of_pkgs), saidToContain: s(i.said_to_contain), weightKg: s(i.weight_kg), invoiceNo: s(i.invoice_no), invoiceValue: s(i.invoice_value),
  ratePerKg: s(i.rate_per_kg), freightAmount: s(i.freight_amount), remarks: s(i.remarks),
});
const num = (v) => Number(s(v).replace(/,/g, "")) || 0;
const typeOf = (l) => lrType(l.category, l.category === "transporter" ? l.transporter?.kind : l.other_kind);
const TYPES = [...LR_CATEGORIES.filter((c) => c.value !== "other"), ...OTHER_KINDS];
// LR type → what is saved: { category, otherKind }.
const split = (type) => {
  const [category, kind = null] = type.split("-");
  return type === "other-returnable" || type === "other-transporter" ? { category: "returnable", otherKind: kind } : { category, otherKind: category === "other" ? kind : null };
};
const toForm = (l) => ({
  type: typeOf(l), lrNo: s(l.lr_no), lrDate: s(l.lr_date).slice(0, 10),
  vehicleId: s(l.vehicle_id), transporterId: s(l.transporter_id), transporterRateId: s(l.t_rate_id),
  otherCompany: s(l.other_company), otherVehicleNo: s(l.other_vehicle_no), driverName: s(l.driver?.name || l.vehicle?.driver_name), driverPhone: s(l.driver?.phone || l.vehicle?.driver_phone),
  invoiceNo: s(l.invoice_no), invoiceDate: s(l.invoice_date).slice(0, 10), invoiceValue: s(l.invoice_value), invoiceTax: s(l.invoice_tax), ewayBillNo: s(l.eway_bill_no),
  docNo: s(l.doc_no), sealNo: s(l.seal_no), refNo: s(l.ref_no), packing: s(l.packing), freightTerms: s(l.freight_terms), remarks: s(l.remarks),
  consignorName: s(l.consignor_name), consignorAddress: s(l.consignor_address), consignorGstin: s(l.consignor_gstin), fromLocation: s(l.from_location),
  consigneeName: s(l.consignee_name), consigneeAddress: s(l.consignee_address), consigneeGstin: s(l.consignee_gstin), toLocation: s(l.to_location),
  fromPlace: s(l.from_place), toPlace: s(l.to_place),
});
// Changed alone, these send no email (ownView in lrChange.js).
const QUIET = ["refNo", "freightTerms", "remarks", "transporterRateId"];
const QUIET_ITEM = ["ratePerKg", "freightAmount", "remarks"];

export default function LRChange() {
  const { id } = useParams();
  const router = useRouter();
  const { user } = useAuth();
  const [lr, setLr] = useState(null);
  const [ownCrew, setCrew] = useState(null);
  const [f, setF] = useState(null);
  const [items, setItems] = useState([]);
  const [driver, setDriver] = useState(null);
  const [total, setTotal] = useState(null); // total typed by hand; null = as it was, or value + taxes
  const [picked, setPicked] = useState(null); // rate-card route picked by hand; null = found by itself
  const [reason, setReason] = useState("");
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);
  const [others, setOthers] = useState({ companies: [], trucks: [] }); // outside trucks used before
  const [clients, setClients] = useState([]);
  const [transporters, setTransporters] = useState([]);
  const [rates, setRates] = useState({ client: "", routes: [] });

  useEffect(() => {
    (async () => {
      const [l, c] = await Promise.all([api.lrs.get(id), api.lrs.crew()]);
      setLr(l);
      if (l.category === "coil") return; // its own screen
      setCrew(c);
      setDriver(savedDriver(l, c));
      setItems(l.items.map(toItem));
      setF(toForm(l));
    })().catch((e) => setError(e.message));
    api.clients.list().then(setClients).catch(() => {});
    api.lrs.others().then(setOthers).catch(() => {});
    api.transporters.list().then(setTransporters).catch(() => {});
  }, [id]);

  const { category, otherKind } = split(f?.type || "");
  const ret = category === "returnable"; // Returnable LR: its document instead of invoice and e-way bill; any of our trucks
  // The rate-card routes of the client (lrParty).
  const party = (ret ? f?.consigneeName : f?.consignorName)?.trim() || "";
  useEffect(() => {
    if (!party) return setRates({ client: "", routes: [] });
    let stale = false;
    const t = setTimeout(() => api.lrs.routes(party).then((d) => stale || setRates({ client: d.client || "", routes: d.routes })).catch(() => {}), 350);
    return () => {
      stale = true;
      clearTimeout(t);
    };
  }, [party]);

  if (lr?.category === "coil" && lrCanChange(lr, user)) return <Shell lr={lr}><CoilLR lr={lr} /></Shell>;
  if (!f && lr?.category !== "coil") return <Shell>{error ? <p className="text-error">{error}</p> : <Skeleton rows={6} />}</Shell>;
  if (!lrCanChange(lr, user)) {
    return (
      <Shell lr={lr}>
        <p className="rounded-lg bg-surface-container px-md py-sm text-sm">
          {lr.bill_id ? "This LR is already on a bill. The office must remove that bill first." : `This LR is ${lr.status}, so it can't be changed any more.`}
        </p>
      </Shell>
    );
  }

  const was = toForm(lr);
  const hired = category === "transporter";
  const other = category === "other" || (ret && !!otherKind); // outside truck, typed
  const typeChanged = f.type !== was.type;
  // An Om Logistic LR: its places say if it goes on a challan or an invoice.
  const paper = lr.om_trip ? { om_trip: omTripOf(f.fromLocation, f.toLocation, f.consignorName) } : {};
  const challan = isChallan(paper);
  const doc = paperOf(paper);
  const docProps = challan ? challanProps : no12Props;
  const docOk = challan ? challanOk : is12;
  const set = (k) => (e) => setF((x) => ({ ...x, [k]: e.target.value }));
  // Another place or company: the route picked for the old one goes.
  const place = (patch) => (setPicked(null), setF((x) => ({ ...x, ...patch })));

  // Hired truck: the trucks and trips of its transporter; their drivers are typed. The LR's own ones stay even if switched off.
  const haulers = transporters.filter((t) => `transporter-${t.kind}` === f.type);
  if (f.type === was.type && lr.transporter && !haulers.some((t) => t.id === lr.transporter_id)) haulers.push({ ...lr.transporter, vehicles: [], rates: [] });
  const hauler = haulers.find((t) => String(t.id) === f.transporterId);
  const sameHauler = hired && f.transporterId === was.transporterId;
  const hiredTrucks = [...(hauler?.vehicles || []), ...(sameHauler && lr.vehicle && !hauler?.vehicles.some((v) => v.id === lr.vehicle_id) ? [lr.vehicle] : [])];
  const crew = hired ? { ...ownCrew, trucks: hiredTrucks, drivers: [] } : ownCrew;
  const truck = crew.trucks.find((t) => String(t.id) === f.vehicleId);
  const trips = (hauler?.rates || []).filter((r) => !r.axle || axleOf(truck?.vehicle_type) === r.axle);
  const trucks = hired
    ? hiredTrucks
    : crew.trucks.filter((t) => (ret ? ["local", "line"].includes(t.category) : t.category === category) && (t.id === lr.vehicle_id || (truckFree(t, ret || !!lr.om_trip) && (ret || !!lr.om_trip || !t.booked))));

  const truckChanged = f.vehicleId !== was.vehicleId;
  const before = savedDriver(lr, crew);
  const driverChanged = truckChanged || ["pick", "name", "phone"].some((k) => driver[k] !== before[k]);
  const driverOfTruck = (v, c = crew) => (v === was.vehicleId ? savedDriver(lr, c) : ownDriver(c.trucks.find((t) => String(t.id) === v), c.drivers));
  function pickTruck(v) {
    const t = crew.trucks.find((x) => String(x.id) === v);
    const trip = hired && hauler?.rates.find((r) => String(r.id) === f.transporterRateId);
    setF((x) => ({ ...x, vehicleId: v, ...(trip?.axle && axleOf(t?.vehicle_type) !== trip.axle ? { transporterRateId: "" } : {}) }));
    setDriver(driverOfTruck(v));
  }
  // Another LR type: this LR's truck stays when it fits that type.
  function pickType(type) {
    const to = split(type);
    const mine = ownCrew.trucks.find((t) => t.id === lr.vehicle_id);
    const fits = type === was.type || (!to.otherKind && (to.category === "returnable" ? !!mine : mine?.category === to.category));
    const v = fits ? was.vehicleId : "";
    place({ type, vehicleId: v, transporterId: type === was.type ? was.transporterId : "", transporterRateId: type === was.type ? was.transporterRateId : "" });
    setDriver(v ? savedDriver(lr, to.category === "transporter" ? { drivers: [] } : ownCrew) : { pick: "", name: "", phone: "" });
  }
  function pickHauler(v) {
    if (v === was.transporterId) place({ transporterId: v, vehicleId: was.vehicleId, transporterRateId: was.transporterRateId });
    else place({ transporterId: v, vehicleId: "", transporterRateId: "" });
    setDriver(v === was.transporterId ? before : { pick: "", name: "", phone: "" });
  }
  function pickTrip(v) {
    const r = hauler.rates.find((x) => String(x.id) === v);
    const c = r && r.client_name && clients.find((x) => x.name === r.client_name);
    place({ transporterRateId: v, ...(r && onCard(f, r, cardNames(hauler.rates.find((x) => String(x.id) === f.transporterRateId) || {}))), ...(c && c.name !== f.consignorName ? { consignorName: c.name, consignorAddress: c.address || "", consignorGstin: c.gstin || "" } : {}) });
  }
  // A truck typed before brings its company and driver.
  function pickOtherTruck(e) {
    const v = e.target.value.toUpperCase();
    const t = others.trucks.find((x) => x.vehicle_no.replace(/[^A-Z0-9]/g, "") === v.replace(/[^A-Z0-9]/g, ""));
    setF((x) => ({ ...x, otherVehicleNo: v, ...(t && v !== was.otherVehicleNo && { otherCompany: t.company || x.otherCompany, driverName: t.driver_name || x.driverName, driverPhone: t.driver_phone || x.driverPhone }) }));
  }

  // Rate-card route: stays as saved until the place, company, LR type or truck size changes; then the one that fits, as on New LR.
  const isLocal = f.type === "local" || f.type === "other-local" || f.type === "transporter-local";
  const axle = axleOf(truck?.vehicle_type);
  const oldAxle = axleOf(lr.vehicle?.vehicle_type);
  const otherAxle = !!axle && !!oldAxle && axle !== oldAxle;
  const kindOfTruck = (vid) => ownCrew.trucks.find((t) => String(t.id) === vid)?.category;
  const moved = typeChanged || ["fromLocation", "toLocation", ret ? "consigneeName" : "consignorName"].some((k) => f[k].trim() !== was[k].trim()) || (ret && truckChanged && kindOfTruck(f.vehicleId) !== kindOfTruck(was.vehicleId));
  const routes = ret ? backRoutes(rates.routes, rates.client) : routesFor(rates.routes, isLocal, rates.client);
  const trip4 = { from_location: f.fromLocation, to_location: f.toLocation, vehicle_type: truck?.vehicle_type };
  // A returnable load on our local truck is paid by the 1-in-4 rule: no route.
  const freeReturn = ret && !other && truck?.category === "local";
  const found = freeReturn ? null : ret ? matchBack(trip4, routes, rates.client) : matchRoute(trip4, routes);
  const routeId = picked ?? (moved ? s(found?.id) : otherAxle ? s(found?.id || lr.route_id) : s(lr.route_id));
  const showRoute = f.type !== "transporter-line" && !(freeReturn && !routeId);
  function pickRoute(v) {
    const r = routes.find((x) => String(x.id) === v);
    // From / To become the route's names, the real places stay small; the names of the route before are not places.
    if (r) setF((x) => ({ ...x, ...onCard(x, r, cardNames(routes.find((y) => String(y.id) === routeId) || {})) }));
    setPicked(v === "none" ? "" : v);
  }

  // One invoice on the LR: its box and the goods lines are the same number, so they change together.
  // Several invoices: each is changed in its own goods line.
  const lineNos = uniq(items.map((i) => i.invoiceNo));
  const many = uniq(lr.items.map((i) => s(i.invoice_no))).length > 1;
  const setInvoice = (v) => {
    setItems((rows) => rows.map((r) => (r.invoiceNo && r.invoiceNo.trim() === f.invoiceNo.trim() ? { ...r, invoiceNo: v } : r)));
    setF((x) => ({ ...x, invoiceNo: v }));
  };
  const lineValues = items.some((i) => i.invoiceValue.trim());
  const value = lineValues ? items.reduce((a, i) => a + num(i.invoiceValue), 0) : num(f.invoiceValue);
  const sameMoney = value === num(lr.invoice_value) && num(f.invoiceTax) === num(lr.invoice_tax);
  const autoTotal = sameMoney ? s(lr.invoice_total) : s(Math.round((value + num(f.invoiceTax)) * 100) / 100);
  // Does the client get an email? Only for what the email shows.
  const readable = (list) => JSON.stringify(list.map((i) => Object.entries(i).filter(([k]) => !QUIET_ITEM.includes(k))));
  const mails = Object.keys(was).some((k) => !QUIET.includes(k) && f[k] !== was[k]) || driverChanged || total != null || readable(items) !== readable(lr.items.map(toItem));
  const setItemV = (n, k) => (v) => setItems((rows) => rows.map((r, i) => (i === n ? { ...r, [k]: v } : r)));
  const setItem = (n, k) => (e) => setItemV(n, k)(e.target.value);

  async function save() {
    setError("");
    const need = [["lrNo", "LR No."], ["lrDate", "LR Date"], ["consignorName", "Consignor Name"], ["fromLocation", "From"], ["consigneeName", "Consignee Name"], ["toLocation", "To"]].filter(([k]) => !f[k].trim()).map(([, l]) => l);
    if (need.length) return setError(`Fill ${need.join(", ")}.`);
    if (hired && (!f.transporterId || !f.vehicleId || (!f.transporterRateId && (typeChanged || !sameHauler || was.transporterRateId)))) return setError("Pick the transporter, its truck and the trip.");
    if (!other && !f.vehicleId && (lr.status !== "Draft" || ret)) return setError("Pick the truck.");
    const bad = other
      ? !f.otherCompany.trim() || !f.otherVehicleNo.trim() ? "Type the truck owner's company and the truck number." : !f.driverName.trim() || f.driverPhone.replace(/\D/g, "").length < 10 ? "Type the driver's name and 10-digit mobile number." : ""
      : f.vehicleId && driverChanged && driverProblem(driver);
    if (bad) return setError(bad);
    if (ret && (!f.docNo.trim() || !items.some((i) => i.saidToContain.trim()))) return setError("Returnable Doc No. and the material are needed.");
    if (!ret && goodsProblem(items.filter((i) => Object.entries(i).some(([k, v]) => k !== "id" && String(v).trim())))) return setError(goodsProblem([]));
    const wrong = ret ? [] : [!many && !challan && !is12(f.invoiceNo) && "Invoice No.", !(challan && !f.ewayBillNo.trim()) && !is12(f.ewayBillNo) && "E-way Bill No.", items.some((i) => i.invoiceNo.trim() && !docOk(i.invoiceNo)) && `${doc} No. in the goods`].filter(Boolean);
    if (challan && !many && !challanOk(f.invoiceNo)) return setError("Type the Challan No. as it is on the paper.");
    if (wrong.length) return setError(challan && !wrong.includes("E-way Bill No.") ? `Check the ${wrong[0]}.` : `${wrong.join(", ")}: must be 12 digits (numbers only).`);
    if (!reason.trim()) return setError("Pick or type the reason for the change.");
    setSaving(true);
    try {
      const oldNos = uniq(lr.items.map((i) => s(i.invoice_no)));
      const { type, vehicleId, transporterId, transporterRateId, otherCompany, otherVehicleNo, driverName, driverPhone, invoiceNo, invoiceValue, freightTerms, docNo, ...rest } = f;
      await api.lrs.change(id, {
        ...rest,
        category,
        otherKind,
        ...(ret ? { docNo } : {}),
        ...(hired ? { transporterRateId: Number(transporterRateId) || null } : {}),
        ...(showRoute || !hired ? { routeId: Number(routeId) || null } : {}),
        ...(freightTerms !== was.freightTerms ? { freightTerms } : {}),
        ...(total != null ? { invoiceTotal: total } : {}),
        vehicleId: other ? null : Number(vehicleId) || null,
        ...(other ? { otherCompany, otherVehicleNo, driverName, driverPhone } : driverChanged && vehicleId ? driverBody(driver) : {}),
        // Several invoices: keep only the numbers that are not in the goods lines; the lines bring theirs.
        invoiceNo: many ? uniq(s(lr.invoice_no).split(",")).filter((n) => !oldNos.includes(n)).join(", ") : invoiceNo,
        ...(lineValues ? {} : { invoiceValue }),
        items,
        reason,
        seen: lr.updated_at,
      });
      router.push(`/lrs/${id}/invoice`);
    } catch (e) {
      setError(e.message);
      setSaving(false);
    }
  }

  const removeLine = (n) => (
    <button type="button" aria-label={`Remove line ${n + 1}`} onClick={() => setItems((x) => x.filter((_, i) => i !== n))} className="h-11 w-11 shrink-0 rounded-full text-error flex items-center justify-center hover:bg-error/5">
      <Trash2 className="w-4 h-4" />
    </button>
  );
  return (
    <Shell lr={lr}>
      <Card title="LR">
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-md">
          <Field label="LR Type">
            <Select
              value={f.type}
              onChange={pickType}
              options={(was.type === "other" ? [LR_CATEGORIES.find((c) => c.value === "other"), ...TYPES] : TYPES).filter((t) => !lr.om_trip || !/return|other-transporter/.test(t.value)).map((t) => ({ value: t.value, label: t.label }))}
            />
          </Field>
          <Field label="LR No."><input className="input" inputMode={lr.om_trip ? "text" : "numeric"} value={f.lrNo} onChange={set("lrNo")} maxLength={12} /></Field>
          <Field label="LR Date"><input type="date" className="input" value={f.lrDate} onChange={set("lrDate")} /></Field>
        </div>
      </Card>

      {other ? (
      <Card title="Outside truck and driver">
        <div className="grid grid-cols-1 md:grid-cols-2 gap-md">
          <Field label="Truck owner's company">
            <input className="input" list="other-companies" autoComplete="off" value={f.otherCompany} onChange={set("otherCompany")} maxLength={80} />
            <datalist id="other-companies">{others.companies.map((n) => <option key={n} value={n} />)}</datalist>
          </Field>
          <Field label="Truck number">
            <input className="input uppercase" list="other-trucks" autoComplete="off" value={f.otherVehicleNo} onChange={pickOtherTruck} maxLength={20} />
            <datalist id="other-trucks">{others.trucks.map((t) => <option key={t.vehicle_no} value={t.vehicle_no}>{[t.company, t.driver_name].filter(Boolean).join(" · ")}</option>)}</datalist>
          </Field>
          <Field label="Driver name"><input className="input" value={f.driverName} onChange={set("driverName")} maxLength={60} /></Field>
          <Field label="Driver mobile"><input className="input" inputMode="tel" value={f.driverPhone} onChange={set("driverPhone")} maxLength={14} /></Field>
        </div>
      </Card>
      ) : (
      <Card title="Truck and driver">
        <div className={hired ? "grid grid-cols-1 md:grid-cols-3 gap-md" : "max-w-sm"}>
          {hired && (
            <Field label="Transporter">
              <Select value={f.transporterId} onChange={pickHauler} placeholder="Pick the transporter" options={haulers.map((t) => ({ value: String(t.id), label: t.name, hint: t.owner_name || "" }))} />
            </Field>
          )}
          <Field label="Truck">
            <Select
              value={f.vehicleId}
              onChange={pickTruck}
              placeholder="Pick the truck"
              options={trucks.map((t) => ({
                value: String(t.id),
                label: t.vehicle_no,
                hint: t.id === lr.vehicle_id ? "On this LR now" : t.away ? "No driver now" : [t.vehicle_type, crew.drivers.find((p) => p.id === t.driver_id)?.name || t.driver_name || "no driver", tripNote(t)].filter(Boolean).join(" · "),
              }))}
            />
          </Field>
          {hired && (
            <Field label="Trip">
              <Select
                value={f.transporterRateId}
                onChange={pickTrip}
                placeholder={(sameHauler && !was.transporterRateId && lr.t_place) || "Pick the trip"}
                options={[
                  ...trips.map((r) => ({ value: String(r.id), label: tripLabel(r) })),
                  ...(sameHauler && was.transporterRateId && !hauler?.rates.some((r) => String(r.id) === was.transporterRateId) ? [{ value: was.transporterRateId, label: s(lr.t_place) }] : []),
                ]}
              />
            </Field>
          )}
        </div>
        {f.vehicleId && <DriverPick crew={crew} truck={truck} value={driver} onChange={setDriver} />}
        {truckChanged && truck?.away && <Note>{truck.vehicle_no} has no driver now: its driver is on a trip with {truck.away.vehicle_no}.</Note>}
        {truckChanged && truck && lr.vehicle_id && <Note>{lr.vehicle.vehicle_no} comes off this trip and {truck?.vehicle_no} goes on it.</Note>}
      </Card>
      )}

      <Card title="From and To">
        <div className="grid grid-cols-1 md:grid-cols-2 gap-md">
          <Field label="From"><input className="input" value={f.fromLocation} onChange={(e) => place({ fromLocation: e.target.value })} /></Field>
          <Field label="To"><input className="input" value={f.toLocation} onChange={(e) => place({ toLocation: e.target.value })} /></Field>
          <Field label="From place (small on the LR)"><input className="input" value={f.fromPlace} onChange={set("fromPlace")} maxLength={60} /></Field>
          <Field label="To place (small on the LR)"><input className="input" value={f.toPlace} onChange={set("toPlace")} maxLength={60} /></Field>
        </div>
        {showRoute && (
          <Field label="Route (for billing)">
            <Select
              value={routeId || "none"}
              onChange={pickRoute}
              options={[
                { value: "none", label: "Not on rate card", hint: "Office sets the route at billing" },
                ...routes.map((r) => ({ value: String(r.id), label: routeLabel(r) })),
                ...(lr.rateRoute && !moved && !routes.some((r) => r.id === lr.route_id) ? [{ value: String(lr.route_id), label: routeLabel(lr.rateRoute) }] : []),
              ]}
            />
          </Field>
        )}
      </Card>

      <div className="grid grid-cols-1 md:grid-cols-2 gap-lg">
        {[["consignor", "Consignor", "Sending company"], ["consignee", "Consignee", "Receiving company"]].map(([k, name, title]) => (
          <Card key={k} title={title}>
            <Field label={`${name} Name`}>
              {(k === "consignee") === ret ? (
                <ClientCombobox value={f[`${k}Name`]} clients={clients} onChange={(v) => place({ [`${k}Name`]: v })} onPick={(c) => place({ [`${k}Name`]: c.name, [`${k}Address`]: c.address || "", [`${k}Gstin`]: c.gstin || "" })} />
              ) : (
                <input className="input" value={f[`${k}Name`]} onChange={set(`${k}Name`)} />
              )}
            </Field>
            <Field label={`${name} Address`}><textarea className="input" rows={2} value={f[`${k}Address`]} onChange={set(`${k}Address`)} /></Field>
            <Field label={`${name} GST No.`}><input className="input uppercase" value={f[`${k}Gstin`]} onChange={set(`${k}Gstin`)} maxLength={15} /></Field>
          </Card>
        ))}
      </div>

      {ret ? (
      <Card title="Returnable document">
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-md">
          <Field label="Returnable Doc No."><input className="input" value={f.docNo} onChange={set("docNo")} maxLength={60} /></Field>
          <Field label="Doc Date"><input type="date" className="input" value={f.invoiceDate} onChange={set("invoiceDate")} /></Field>
          <Field label="Seal No."><input className="input" value={f.sealNo} onChange={set("sealNo")} maxLength={60} /></Field>
        </div>
      </Card>
      ) : (
      <Card title={`${doc} and e-way bill`}>
        <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 gap-md">
          {many ? (
            <Field label={`${doc} No.`}><p className="input bg-surface-container">{lineNos.join(", ")}</p><span className="text-[11.5px] font-normal">This LR has several {doc.toLowerCase()}s: change each one in the goods below.</span></Field>
          ) : (
            <Field label={`${doc} No.`}><input className="input" {...docProps(f.invoiceNo, setInvoice)} /></Field>
          )}
          <Field label={`${doc} date`}><input type="date" className="input" value={f.invoiceDate} onChange={set("invoiceDate")} /></Field>
          <Field label="E-way Bill No."><input className="input" {...no12Props(f.ewayBillNo, (v) => setF((x) => ({ ...x, ewayBillNo: v })))} /></Field>
          {lineValues ? (
            <Field label={`${doc} value (sum of the goods below)`}><p className="input bg-surface-container">₹{value.toLocaleString("en-IN")}</p></Field>
          ) : (
            <Field label={`${doc} value`}><input className="input" inputMode="decimal" value={f.invoiceValue} onChange={set("invoiceValue")} /></Field>
          )}
          <Field label="Taxes (GST)"><input className="input" inputMode="decimal" value={f.invoiceTax} onChange={set("invoiceTax")} /></Field>
          <Field label="Total Value"><input className="input" inputMode="decimal" value={total ?? autoTotal} onChange={(e) => setTotal(e.target.value)} /></Field>
        </div>
      </Card>
      )}

      <Card title="Other details">
        <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-4 gap-md">
          <Field label="PO No."><input className="input" value={f.refNo} onChange={set("refNo")} maxLength={120} /></Field>
          {!ret && <Field label="Vehicle Seal No."><input className="input" value={f.sealNo} onChange={set("sealNo")} maxLength={120} /></Field>}
          <Field label="Method of Packing"><input className="input" value={f.packing} onChange={set("packing")} maxLength={120} /></Field>
          {user?.role !== "creator" && (
            <Field label="Freight Terms">
              <Select value={f.freightTerms} onChange={(v) => setF((x) => ({ ...x, freightTerms: v }))} options={["Paid", "To Pay", "To Be Billed"].map((v) => ({ value: v, label: v }))} />
            </Field>
          )}
        </div>
        <Field label="Remarks"><textarea className="input" rows={2} value={f.remarks} onChange={set("remarks")} /></Field>
      </Card>

      <Card title={ret ? "Returnable material" : "Goods"}>
        {items.map((r, n) => (
          <div key={r.id || `new${n}`} className={`grid grid-cols-2 ${ret ? "md:grid-cols-[4fr_1fr_auto]" : "md:grid-cols-[2fr_1fr_1.4fr_1.2fr]"} gap-sm items-end border-b border-hairline pb-sm last:border-0`}>
            <div className="col-span-2 md:col-span-1"><Field label={ret ? "Material" : "Goods"}><input className="input" value={r.saidToContain} onChange={setItem(n, "saidToContain")} /></Field></div>
            <Field label={ret ? "Quantity (Nos)" : "Packages"}><input className="input" value={r.noOfPkgs} onChange={setItem(n, "noOfPkgs")} /></Field>
            {!ret && (
            <>
            <Field label={`${doc} No.`}><input className="input" {...docProps(r.invoiceNo, setItemV(n, "invoiceNo"), false)} /></Field>
            <Field label="Value"><input className="input" inputMode="decimal" value={r.invoiceValue} onChange={setItem(n, "invoiceValue")} /></Field>
            <Field label="Remarks"><input className="input" value={r.remarks} onChange={setItem(n, "remarks")} /></Field>
            <Field label="Weight (Kg)"><input className="input" inputMode="decimal" value={r.weightKg} onChange={setItem(n, "weightKg")} /></Field>
            <Field label="Rate/Kg"><input className="input" inputMode="decimal" value={r.ratePerKg} onChange={setItem(n, "ratePerKg")} /></Field>
            <div className="flex items-end gap-sm [&>label]:flex-1">
              <Field label="Freight (₹)"><input className="input" inputMode="decimal" value={r.freightAmount} onChange={setItem(n, "freightAmount")} /></Field>
              {removeLine(n)}
            </div>
            </>
            )}
            {ret && removeLine(n)}
          </div>
        ))}
        <button type="button" onClick={() => setItems((x) => [...x, toItem({})])} className="inline-flex items-center gap-1 text-primary text-sm font-semibold">
          <Plus className="w-4 h-4" /> {ret ? "Add material" : "Add goods line"}
        </button>
      </Card>

      <Card title="Why is it changed?">
        <div className="flex flex-wrap gap-1.5">
          {LR_REASONS.map((r) => (
            <button key={r} type="button" onClick={() => (setReason(r), setError(""))} aria-pressed={reason === r} className={`px-3 py-1.5 rounded-full text-[13px] border ${reason === r ? "bg-[#c2410c] text-white border-[#c2410c]" : "bg-surface border-hairline"}`}>
              {r}
            </button>
          ))}
        </div>
        <input className="input" aria-label="Reason" value={reason} onChange={(e) => setReason(e.target.value)} placeholder="Reason (pick above or type). It is shown in the email." maxLength={120} />
      </Card>

      {error && <p role="alert" className="text-error bg-error-container/40 px-md py-sm rounded-lg text-sm">{error}</p>}
      <div className="flex flex-wrap justify-end items-center gap-md">
        <Link href={`/lrs/${id}`} className="px-lg py-md text-sm">Cancel</Link>
        <button type="button" onClick={save} disabled={saving} className="px-xl py-md rounded-full bg-primary hover:bg-primary-press text-on-primary font-semibold disabled:opacity-60">
          {saving ? "Saving…" : mails ? "Create new LR & email" : "Create new LR"}
        </button>
      </div>
    </Shell>
  );
}

const savedDriver = (l, c) => pickFor(c.drivers, l.driver_id, l.driver?.name || l.vehicle?.driver_name, l.driver?.phone || l.vehicle?.driver_phone);

function Shell({ lr, children }) {
  return (
    <div className="flex-1 flex flex-col">
      <OfficeHeader />
      <div className="p-lg md:p-xxl space-y-lg max-w-5xl">
        <header>
          <Link href={lr ? `/lrs/${lr.id}` : "/lrs"} className="text-sm text-primary hover:underline">← Back</Link>
          <h1 className="text-3xl font-semibold text-ink-secondary mt-xs">Change LR {lr?.lr_no}</h1>
          {lr && <p className="text-on-surface-variant text-sm mt-xs">{lr.consignor_name} · {lr.from_location} → {lr.to_location}</p>}
        </header>
        {children}
      </div>
    </div>
  );
}
const Card = ({ title, children }) => (
  <section className="bg-surface rounded-xl border border-hairline p-lg space-y-md">
    <h2 className="font-semibold text-ink-secondary">{title}</h2>
    {children}
  </section>
);
const Field = ({ label, children }) => (
  <label className="flex flex-col gap-1 text-[12.5px] font-medium text-on-surface-variant min-w-0">
    {label}
    {children}
  </label>
);
const Note = ({ children }) => <p className="rounded-lg bg-[#fff7ed] border border-[#fdba74] text-[#9a3412] px-md py-sm text-[13px]">{children}</p>;
