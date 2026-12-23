"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { useParams, useRouter } from "next/navigation";
import { Plus, Trash2 } from "lucide-react";
import { api } from "../lib/api";
import { LR_REASONS, lrCanChange, tripNote, truckFree, is12, no12Props, isReturn, goodsProblem } from "../lib/lrFields";
import { axleOf } from "../lib/billing";
import Select from "../components/Select";
import Skeleton from "../components/Skeleton";
import OfficeHeader from "../components/OfficeHeader";
import DriverPick, { driverBody, driverProblem, ownDriver, pickFor } from "../components/DriverPick";
import { useAuth } from "../lib/AuthContext";

// Change an LR after it was made (truck, driver, invoice, e-way bill, goods, receiving company). Same LR number; the server
// emails BEFORE → AFTER with the REVISED PDF (src/server/routes/lrChange.js). Then the new LR opens for printing.

const s = (v) => (v == null ? "" : String(v));
const uniq = (a) => [...new Set(a.map((x) => x.trim()).filter(Boolean))];
const toItem = (i) => ({ id: i.id, noOfPkgs: s(i.no_of_pkgs), saidToContain: s(i.said_to_contain), weightKg: s(i.weight_kg), invoiceNo: s(i.invoice_no), invoiceValue: s(i.invoice_value) });
const num = (v) => Number(s(v).replace(/,/g, "")) || 0;

export default function LRChange() {
  const { id } = useParams();
  const router = useRouter();
  const { user } = useAuth();
  const [lr, setLr] = useState(null);
  const [crew, setCrew] = useState(null);
  const [f, setF] = useState(null);
  const [items, setItems] = useState([]);
  const [driver, setDriver] = useState(null);
  const [reason, setReason] = useState("");
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);
  const [others, setOthers] = useState({ companies: [], trucks: [] }); // Other LR: companies + trucks used before

  useEffect(() => {
    (async () => {
      const [l, c] = await Promise.all([api.lrs.get(id), api.lrs.crew()]);
      if (l.category === "transporter") {
        // Hired truck: only trucks of the same transporter (that fit the trip); their drivers are typed.
        const t = (await api.transporters.list()).find((x) => x.id === l.transporter_id);
        const axle = t?.rates.find((r) => r.id === l.t_rate_id)?.axle;
        c.trucks = (t?.vehicles || []).filter((v) => v.id === l.vehicle_id || !axle || axleOf(v.vehicle_type) === axle).map((v) => ({ ...v, status: "Available", category: "transporter" }));
        c.drivers = [];
      }
      if (l.category === "other" || (l.category === "returnable" && l.other_kind)) api.lrs.others().then(setOthers).catch(() => {});
      setLr(l);
      setCrew(c);
      setDriver(pickFor(c.drivers, l.driver_id, l.driver?.name || l.vehicle?.driver_name, l.driver?.phone || l.vehicle?.driver_phone));
      setItems(l.items.map(toItem));
      setF({
        vehicleId: s(l.vehicle_id), invoiceNo: s(l.invoice_no), invoiceDate: s(l.invoice_date).slice(0, 10), invoiceValue: s(l.invoice_value), invoiceTax: s(l.invoice_tax),
        docNo: s(l.doc_no), sealNo: s(l.seal_no),
        otherKind: s(l.other_kind), otherCompany: s(l.other_company), otherVehicleNo: s(l.other_vehicle_no), driverName: s(l.driver?.name), driverPhone: s(l.driver?.phone),
        ewayBillNo: s(l.eway_bill_no), consigneeName: s(l.consignee_name), consigneeAddress: s(l.consignee_address), consigneeGstin: s(l.consignee_gstin), toLocation: s(l.to_location),
      });
    })().catch((e) => setError(e.message));
  }, [id]);

  if (!f) return <Shell>{error ? <p className="text-error">{error}</p> : <Skeleton rows={6} />}</Shell>;
  if (!lrCanChange(lr, user)) {
    return (
      <Shell lr={lr}>
        <p className="rounded-lg bg-surface-container px-md py-sm text-sm">
          {lr.bill_id ? "This LR is already on a bill. The office must remove that bill first." : `This LR is ${lr.status}, so it can't be changed any more.`}
        </p>
      </Shell>
    );
  }

  const hired = lr.category === "transporter";
  const other = lr.category === "other" || (lr.category === "returnable" && !!lr.other_kind); // outside truck, typed
  const ret = isReturn(lr); // Returnable LR: its document instead of invoice and e-way bill; any of our trucks
  // Other LR: a truck typed before brings its company and driver.
  function pickOtherTruck(e) {
    const v = e.target.value.toUpperCase();
    const t = others.trucks.find((x) => x.vehicle_no.replace(/[^A-Z0-9]/g, "") === v.replace(/[^A-Z0-9]/g, ""));
    setF((x) => ({ ...x, otherVehicleNo: v, ...(t && v !== s(lr.other_vehicle_no) && { otherCompany: t.company || x.otherCompany, driverName: t.driver_name || x.driverName, driverPhone: t.driver_phone || x.driverPhone }) }));
  }
  const set = (k) => (e) => setF((x) => ({ ...x, [k]: e.target.value }));
  const truck = crew.trucks.find((t) => String(t.id) === f.vehicleId);
  const trucks = crew.trucks.filter((t) => t.id === lr.vehicle_id || (ret ? truckFree(t, true) : t.category === lr.category && truckFree(t) && !t.booked));
  const truckChanged = f.vehicleId !== s(lr.vehicle_id);
  const before = pickFor(crew.drivers, lr.driver_id, lr.driver?.name || lr.vehicle?.driver_name, lr.driver?.phone || lr.vehicle?.driver_phone);
  const driverChanged = truckChanged || ["pick", "name", "phone"].some((k) => driver[k] !== before[k]);
  function pickTruck(v) {
    setF((x) => ({ ...x, vehicleId: v }));
    setDriver(v === s(lr.vehicle_id) ? before : ownDriver(crew.trucks.find((t) => String(t.id) === v), crew.drivers));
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
  const setItemV = (n, k) => (v) => setItems((rows) => rows.map((r, i) => (i === n ? { ...r, [k]: v } : r)));
  const setItem = (n, k) => (e) => setItemV(n, k)(e.target.value);

  async function save() {
    setError("");
    const bad = other
      ? !f.otherCompany.trim() || !f.otherVehicleNo.trim() ? "Type the truck owner's company and the truck number." : !f.driverName.trim() || f.driverPhone.replace(/\D/g, "").length < 10 ? "Type the driver's name and 10-digit mobile number." : ""
      : f.vehicleId && driverChanged && driverProblem(driver);
    if (bad) return setError(bad);
    if (ret && (!f.docNo.trim() || !items.some((i) => i.saidToContain.trim()))) return setError("Returnable Doc No. and the material are needed.");
    if (!ret && goodsProblem(items.filter((i) => Object.entries(i).some(([k, v]) => k !== "id" && String(v).trim())))) return setError(goodsProblem([]));
    const wrong = ret ? [] : [!many && !is12(f.invoiceNo) && "Invoice No.", !is12(f.ewayBillNo) && "E-way Bill No.", items.some((i) => i.invoiceNo.trim() && !is12(i.invoiceNo)) && "Invoice No. in the goods"].filter(Boolean);
    if (wrong.length) return setError(`${wrong.join(", ")}: must be 12 digits (numbers only).`);
    if (!reason.trim()) return setError("Pick or type the reason for the change.");
    setSaving(true);
    try {
      const oldNos = uniq(lr.items.map((i) => s(i.invoice_no)));
      const { vehicleId, invoiceNo, invoiceValue, otherKind, otherCompany, otherVehicleNo, driverName, driverPhone, docNo, sealNo, ...rest } = f;
      await api.lrs.change(id, {
        ...rest,
        ...(ret ? { docNo, sealNo } : {}),
        vehicleId: Number(vehicleId) || null,
        ...(other ? { otherKind: otherKind || null, otherCompany, otherVehicleNo, driverName, driverPhone } : driverChanged && vehicleId ? driverBody(driver) : {}),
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

  const value = lineValues ? items.reduce((a, i) => a + num(i.invoiceValue), 0) : num(f.invoiceValue);
  return (
    <Shell lr={lr}>
      {other ? (
      <Card title="Outside truck and driver">
        <div className="flex flex-wrap gap-2" role="group" aria-label="Which Other LR">
          {(lr.category === "other" ? [["local", "Local Other"], ["line", "Line Other"]] : []).map(([k, label]) => (
            <button key={k} type="button" aria-pressed={f.otherKind === k} onClick={() => setF((x) => ({ ...x, otherKind: k }))} className={`min-h-11 px-5 rounded-full border-2 font-bold text-[14px] ${f.otherKind === k ? "bg-primary border-primary text-white" : "bg-surface border-hairline text-ink-secondary"}`}>
              {label}
            </button>
          ))}
        </div>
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
        <div className="max-w-sm">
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
        </div>
        {f.vehicleId && <DriverPick crew={crew} truck={truck} value={driver} onChange={setDriver} />}
        {truckChanged && truck?.away && <Note>{truck.vehicle_no} has no driver now: its driver is on a trip with {truck.away.vehicle_no}.</Note>}
        {truckChanged && lr.vehicle && <Note>{lr.vehicle.vehicle_no} comes off this trip and {truck?.vehicle_no} goes on it.</Note>}
      </Card>
      )}

      {ret ? (
      <Card title="Returnable document">
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-md">
          <Field label="Returnable Doc No."><input className="input" value={f.docNo} onChange={set("docNo")} maxLength={60} /></Field>
          <Field label="Doc Date"><input type="date" className="input" value={f.invoiceDate} onChange={set("invoiceDate")} /></Field>
          <Field label="Seal No."><input className="input" value={f.sealNo} onChange={set("sealNo")} maxLength={60} /></Field>
        </div>
      </Card>
      ) : (
      <Card title="Invoice and e-way bill">
        <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 gap-md">
          {many ? (
            <Field label="Invoice No."><p className="input bg-surface-container">{lineNos.join(", ")}</p><span className="text-[11.5px] font-normal">This LR has several invoices: change each one in the goods below.</span></Field>
          ) : (
            <Field label="Invoice No."><input className="input" {...no12Props(f.invoiceNo, setInvoice)} /></Field>
          )}
          <Field label="Invoice date"><input type="date" className="input" value={f.invoiceDate} onChange={set("invoiceDate")} /></Field>
          <Field label="E-way Bill No."><input className="input" {...no12Props(f.ewayBillNo, (v) => setF((x) => ({ ...x, ewayBillNo: v })))} /></Field>
          {lineValues ? (
            <Field label="Invoice value (sum of the goods below)"><p className="input bg-surface-container">₹{value.toLocaleString("en-IN")}</p></Field>
          ) : (
            <Field label="Invoice value"><input className="input" inputMode="decimal" value={f.invoiceValue} onChange={set("invoiceValue")} /></Field>
          )}
          <Field label="Taxes (GST)"><input className="input" inputMode="decimal" value={f.invoiceTax} onChange={set("invoiceTax")} /></Field>
          <Field label="Total"><p className="input bg-surface-container">₹{(value + num(f.invoiceTax)).toLocaleString("en-IN")}</p></Field>
        </div>
      </Card>
      )}

      <Card title={ret ? "Returnable material" : "Goods"}>
        {items.map((r, n) => (
          <div key={r.id || `new${n}`} className={`grid grid-cols-2 ${ret ? "md:grid-cols-[4fr_1fr_auto]" : "md:grid-cols-[2fr_1fr_1fr_1.3fr_1.2fr_auto]"} gap-sm items-end border-b border-hairline pb-sm last:border-0`}>
            <div className="col-span-2 md:col-span-1"><Field label={ret ? "Material" : "Goods"}><input className="input" value={r.saidToContain} onChange={setItem(n, "saidToContain")} /></Field></div>
            <Field label={ret ? "Quantity (Nos)" : "Packages"}><input className="input" value={r.noOfPkgs} onChange={setItem(n, "noOfPkgs")} /></Field>
            {!ret && (
            <>
            <Field label="Weight (Kg)"><input className="input disabled:opacity-60" inputMode="decimal" value={r.weightKg} onChange={setItem(n, "weightKg")} disabled={hired} /></Field>
            <Field label="Invoice No."><input className="input" {...no12Props(r.invoiceNo, setItemV(n, "invoiceNo"), false)} /></Field>
            <Field label="Value"><input className="input" inputMode="decimal" value={r.invoiceValue} onChange={setItem(n, "invoiceValue")} /></Field>
            </>
            )}
            {!hired && (
              <button type="button" aria-label={`Remove line ${n + 1}`} onClick={() => setItems((x) => x.filter((_, i) => i !== n))} className="h-11 w-11 rounded-full text-error flex items-center justify-center hover:bg-error/5">
                <Trash2 className="w-4 h-4" />
              </button>
            )}
          </div>
        ))}
        {!hired && (
          <button type="button" onClick={() => setItems((x) => [...x, toItem({})])} className="inline-flex items-center gap-1 text-primary text-sm font-semibold">
            <Plus className="w-4 h-4" /> {ret ? "Add material" : "Add goods line"}
          </button>
        )}
        {hired && <p className="text-[12px] text-on-surface-variant">The weight decides the transporter&apos;s payment, so it can&apos;t be changed here.</p>}
      </Card>

      {!hired && (
        <Card title="Receiving company (only if the load goes to another party)">
          <div className="grid grid-cols-1 md:grid-cols-2 gap-md">
            <Field label="Consignee Name"><input className="input" value={f.consigneeName} onChange={set("consigneeName")} /></Field>
            <Field label="To"><input className="input" value={f.toLocation} onChange={set("toLocation")} /></Field>
            <Field label="Consignee Address"><input className="input" value={f.consigneeAddress} onChange={set("consigneeAddress")} /></Field>
            <Field label="Consignee GST No."><input className="input uppercase" value={f.consigneeGstin} onChange={set("consigneeGstin")} /></Field>
          </div>
        </Card>
      )}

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
        <p className="text-[12.5px] text-on-surface-variant mr-auto">The LR number stays {lr.lr_no}. The email shows before and after, with the new LR PDF.</p>
        <Link href={`/lrs/${id}`} className="px-lg py-md text-sm">Cancel</Link>
        <button type="button" onClick={save} disabled={saving} className="px-xl py-md rounded-full bg-primary hover:bg-primary-press text-on-primary font-semibold disabled:opacity-60">
          {saving ? "Saving…" : "Create new LR & email"}
        </button>
      </div>
    </Shell>
  );
}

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
