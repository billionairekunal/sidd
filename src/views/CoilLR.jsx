"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { ArrowRight, Check, ChevronDown, TriangleAlert, UserRound } from "lucide-react";
import { api } from "../lib/api";
import { useAuth } from "../lib/AuthContext";
import { norm } from "../lib/billing";
import { challanProps, challansOf, coilInvoiceOk, coilTons, is12, no12Props } from "../lib/lrFields";
import { CheckTag, Field, Step } from "../components/LRForm";
import { askConfirm } from "../components/confirm";
import ScanLR from "../components/ScanLR";
import Skeleton from "../components/Skeleton";

// Coil LR, made for the driver's phone: driver, loaded at, photo, tons, save. The login of a coil truck opens its own truck;
// Office opens it for one truck (vehicleId) or to correct an LR (lr). Places, rates and numbers are set by the server
// (src/server/routes/coil.js), so no money shows here.
const today = () => new Date().toLocaleDateString("en-CA", { timeZone: "Asia/Kolkata" });
const plate = (s) => String(s || "").toUpperCase().replace(/[^A-Z0-9]/g, "");
const PARTY = ["Name", "Address", "Gstin"];
const COMPANIES = [["Sent by (Consignor)", "consignor", "sender"], ["Goes to (Consignee)", "consignee", "receiver"]];
const big = (on) => `w-full min-h-[64px] rounded-[18px] border-2 px-4 py-3 text-left flex items-center gap-3 transition active:scale-[0.99] ${on ? "btn-blue border-transparent" : "bg-white border-hairline text-ink-secondary"}`;

// What the photos say together: each invoice's tons once, however many photos it has (its e-way bill repeats it).
function readPhotos(reads) {
  const out = { invoiceNo: "", tons: "", coils: 0, goods: [] };
  let nos = [], kg = 0;
  for (const { fields: f, items } of reads) {
    const own = challansOf([f.invoiceNo, ...items.map((i) => i.invoiceNo)].join(","));
    const fresh = own.filter((n) => !nos.includes(n));
    if (fresh.length || !kg) {
      kg += Math.round((Number(f.tons) || 0) * 1000);
      out.coils += items.reduce((n, i) => n + (Number(i.noOfPkgs) || 0), 0);
      out.goods.push(...items.map((i) => i.saidToContain).filter(Boolean));
      out.invoiceValue = (out.invoiceValue || 0) + items.reduce((n, i) => n + (Number(i.invoiceValue) || 0), 0);
    }
    nos = [...nos, ...fresh];
    for (const k of ["invoiceDate", "consignorName", "consigneeName"]) out[k] ||= f[k];
    for (const c of ["consignor", "consignee"]) if (f[`${c}Name`] && f[`${c}Name`] === out[`${c}Name`]) for (const p of ["Address", "Gstin"]) out[c + p] ||= f[c + p];
    const eway = String(f.ewayBillNo || "").replace(/\D/g, "");
    if (eway.length === 12 && !out.ewayBillNo?.includes(eway)) out.ewayBillNo = [out.ewayBillNo, eway].filter(Boolean).join(", ");
  }
  return { ...out, invoiceNo: nos.join(", "), tons: kg ? String(kg / 1000) : "", coils: out.coils ? String(out.coils) : "", goods: [...new Set(out.goods)].join(", ").slice(0, 200), invoiceValue: out.invoiceValue ? String(Math.round(out.invoiceValue * 100) / 100) : "" };
}

export default function CoilLR({ vehicleId, lr }) {
  const { user } = useAuth();
  const [data, setData] = useState(null);
  const [error, setError] = useState("");
  const truckId = lr?.vehicle_id ?? vehicleId;
  const load = () => api.coil.screen(truckId).then(setData).catch((e) => setError(e.message));
  useEffect(() => {
    load();
  }, [truckId]); // eslint-disable-line react-hooks/exhaustive-deps
  if (!data) return error ? <p role="alert" className="text-error bg-error-container/40 px-md py-sm rounded-lg">{error}</p> : <Skeleton />;
  return (
    <div className="space-y-xl max-w-3xl w-full">
      <div className="btn-blue rounded-[22px] px-5 py-4 flex items-center justify-between gap-3 flex-wrap">
        <p className="text-[22px] font-extrabold">{data.truck.vehicle_no}</p>
        <p className="text-[16px] font-bold">{lr ? `Change LR ${lr.lr_no}` : "New Coil LR"}</p>
      </div>
      {user?.role === "coil" && data.open.length > 0 && <OpenTrips list={data.open} onDone={load} />}
      <CoilForm data={data} lr={lr} office={user?.role !== "coil"} />
    </div>
  );
}

// The truck's LRs still on the way: the driver taps Unloaded when the coil is down.
function OpenTrips({ list, onDone }) {
  const [busy, setBusy] = useState(0);
  const [error, setError] = useState("");
  async function done(t) {
    if (!(await askConfirm(`LR ${t.lr_no}: is the coil unloaded at ${t.to_location}?`, { okLabel: "Yes, unloaded", danger: false }))) return;
    setBusy(t.id);
    setError("");
    await api.coil.unloaded(t.id).catch((e) => setError(e.message));
    await onDone();
    setBusy(0);
  }
  return (
    <section aria-label="On the way" className="rounded-[22px] border border-hairline bg-white divide-y divide-hairline">
      {list.map((t) => (
        <div key={t.id} className="p-4 flex items-center gap-3">
          <p className="flex-1 min-w-0 text-[16px] font-bold text-ink-secondary">{t.lr_no} · {t.from_location} → {t.to_location}<span className="block text-[13px] font-medium text-on-surface-variant">{t.lr_date.split("-").reverse().join("-")} · {t.tons} tons</span></p>
          <button type="button" disabled={busy === t.id} onClick={() => done(t)} className="min-h-12 px-5 rounded-[999px] bg-[#15803d] text-white font-bold text-[15px] disabled:opacity-60">{busy === t.id ? "Saving…" : "Unloaded"}</button>
        </div>
      ))}
      {error && <p role="alert" className="p-4 text-error font-medium">{error}</p>}
    </section>
  );
}

function CoilForm({ data, lr, office }) {
  const router = useRouter();
  const { drivers, routes, last } = data;
  const item = lr?.items?.[0] || {};
  // An LR's driver who is not in the list (any more) is shown as typed.
  const lrDriver = lr && drivers.find((d) => norm(d.name) === norm(lr.driver?.name));
  const [driverId, setDriverId] = useState(() => (lr ? lrDriver?.id || 0 : drivers.length ? (drivers.find((d) => d.name === data.lastDriver) || (drivers.length === 1 && drivers[0]))?.id ?? null : 0)); // 0 = another name, typed
  const [routeId, setRouteId] = useState(lr?.coil_route_id ?? null);
  // Typed by hand (or the LR's own); a box not in here shows what the photos say, then what is saved for the route.
  const [hand, setHand] = useState(() =>
    lr ? {
      driverName: lrDriver ? "" : lr.driver?.name || "", driverPhone: lrDriver ? "" : lr.driver?.phone || "", lrDate: lr.lr_date,
      invoiceNo: lr.invoice_no || "", invoiceDate: lr.invoice_date || "", ewayBillNo: lr.eway_bill_no || "", invoiceValue: lr.invoice_value ?? "", remarks: lr.remarks || "",
      tons: item.weight_kg ? String(Number(item.weight_kg) / 1000) : "", coils: item.no_of_pkgs || "", goods: item.said_to_contain || "",
      consignorName: lr.consignor_name, consignorAddress: lr.consignor_address || "", consignorGstin: lr.consignor_gstin || "",
      consigneeName: lr.consignee_name, consigneeAddress: lr.consignee_address || "", consigneeGstin: lr.consignee_gstin || "",
    } : {}
  );
  const [photos, setPhotos] = useState([]);
  const [reads, setReads] = useState([]); // [{ id, fields, items, … }], one per photo that was read
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);

  const paper = readPhotos(reads);
  const route = routes.find((r) => r.id === routeId);
  const from = last[routeId];
  const saved = {};
  for (const [, c, mine] of COMPANIES) {
    // The paper's company with an empty address: never another company's address beside it.
    const same = (name) => !paper[`${c}Name`] || norm(paper[`${c}Name`]) === norm(name);
    for (const p of PARTY) {
      const k = p.toLowerCase();
      saved[c + p] = (route && same(route[`${mine}_name`]) && route[`${mine}_${k}`]) || (from && same(from[`${c}_name`]) && from[`${c}_${k}`]) || "";
    }
  }
  const f = (k) => String(hand[k] ?? (paper[k] || saved[k] || (k === "lrDate" ? today() : "")));
  const ai = (k) => hand[k] == null && Boolean(paper[k]);
  const set = (k, v) => setHand((h) => ({ ...h, [k]: v }));
  const box = (k, rest = {}) => ({ className: "input", value: f(k), onChange: (e) => set(k, e.target.value), ...rest });

  function applyScan(read, _index, id) {
    setReads((all) => [...all, { ...read, id }]);
    // The sender's name on the paper picks "Loaded at" when only one route starts there.
    const sender = norm(read.fields.consignorName);
    const hits = routes.filter((r) => [r.sender_name, r.from_location].some((n) => n && sender.startsWith(norm(n).split(" ")[0])));
    if (sender && hits.length === 1) setRouteId((r) => r ?? hits[0].id);
  }
  const notes = [
    ...new Set(reads.flatMap((r) => [
      r.fields.vehicleNo && plate(r.fields.vehicleNo).length > 7 && plate(r.fields.vehicleNo) !== plate(data.truck.vehicle_no) && `The paper shows truck ${r.fields.vehicleNo}. This is ${data.truck.vehicle_no}.`,
      (!r.legible || (!r.fields.invoiceNo && !r.fields.tons)) && "The photo was hard to read. Take it again in good light, or type the boxes by hand.",
    ])),
  ].filter(Boolean);

  const tonsOk = coilTons(f("tons")) != null;
  const invoiceOk = coilInvoiceOk(f("invoiceNo"));
  const driverOk = Boolean(driverId) || (driverId === 0 && f("driverName").trim().length > 1);

  async function submit(e) {
    e?.preventDefault();
    const stop = !driverOk ? "Pick the driver." : !route && !(lr && routeId) ? "Pick where the coil was loaded." : !invoiceOk ? "Type the Invoice No. as it is on the paper." : !tonsOk ? "Type the weight in tons, like 33.704." : f("ewayBillNo").trim() && !is12(f("ewayBillNo")) ? "E-way Bill No. must be 12 digits." : "";
    setError(stop);
    if (stop) return;
    setSaving(true);
    const body = { category: "coil", vehicleId: data.truck.id, driverId, coilRouteId: routeId, photos: photos.map((p) => p.src) };
    for (const k of ["driverName", "driverPhone", "lrDate", "invoiceNo", "invoiceDate", "ewayBillNo", "invoiceValue", "remarks", "tons", "coils", "goods", ...COMPANIES.flatMap(([, c]) => PARTY.map((p) => c + p))]) body[k] = f(k);
    try {
      const done = lr ? await api.coil.change(lr.id, { ...body, seen: lr.updated_at }) : await create(body);
      if (!done) return setSaving(false);
      router.push(lr ? `/lrs/${lr.id}` : `/lrs/${done.id}/invoice`);
    } catch (err) {
      setError(err.message);
      setSaving(false);
    }
  }
  async function create(body) {
    try {
      return await api.lrs.create(body);
    } catch (err) {
      if (!err.data?.sameAs) throw err;
      return (await askConfirm(`${err.message} Make one more LR for it?`, { okLabel: "Yes, one more", danger: false, careful: true })) ? api.lrs.create({ ...body, sameInvoice: true }) : null;
    }
  }

  return (
    <form onSubmit={submit} className="space-y-lg" noValidate>
      <Step n={1} title="Driver" done={driverOk}>
        <div className="grid sm:grid-cols-2 gap-3" role="group" aria-label="Driver">
          {drivers.map((d) => (
            <button key={d.id} type="button" aria-pressed={driverId === d.id} onClick={() => setDriverId(d.id)} className={big(driverId === d.id)}>
              <UserRound className="w-6 h-6 shrink-0" /> <span className="flex-1 min-w-0 text-[18px] font-extrabold break-words">{d.name}</span> {driverId === d.id && <Check className="w-6 h-6" strokeWidth={3} />}
            </button>
          ))}
          {drivers.length > 0 && <button type="button" aria-pressed={driverId === 0} onClick={() => setDriverId(0)} className={big(driverId === 0)}><span className="text-[16px] font-bold">Other driver</span></button>}
        </div>
        {driverId === 0 && (
          <div className="grid sm:grid-cols-2 gap-md">
            <Field label="Driver name"><input {...box("driverName", { maxLength: 60, autoComplete: "off" })} /></Field>
            <Field label="Mobile"><input {...box("driverPhone", { inputMode: "tel", maxLength: 14 })} /></Field>
          </div>
        )}
      </Step>

      <Step n={2} title="Loaded at" vip done={Boolean(routeId)}>
        <div className="grid gap-3" role="group" aria-label="Loaded at">
          {routes.map((r) => (
            <button key={r.id} type="button" aria-pressed={routeId === r.id} onClick={() => setRouteId(r.id)} className={big(routeId === r.id)}>
              <span className="flex-1 min-w-0 text-[18px] font-extrabold flex items-center gap-2 flex-wrap">{r.from_location} <ArrowRight className="w-5 h-5 shrink-0" strokeWidth={2.6} aria-label="to" /> {r.to_location}{r.plant && <span className={`text-[14px] font-bold ${routeId === r.id ? "text-white/85" : "text-on-surface-variant"}`}>{r.plant}</span>}</span>
              {routeId === r.id && <Check className="w-6 h-6" strokeWidth={3} />}
            </button>
          ))}
          {!routes.length && <p className="font-medium text-error">No routes yet. Please call the office.</p>}
        </div>
      </Step>

      {!lr && (
        <Step n={3} title="Photo of the invoice" done={reads.length > 0}>
          <ScanLR photos={photos} setPhotos={setPhotos} onResult={applyScan} onRemove={(id) => setReads((all) => all.filter((r) => r.id !== id))} plain webcam={office} kind="coil" />
          {notes.length > 0 && (
            <div role="status" className="rounded-lg border border-amber-200 bg-amber-50 text-amber-900 px-4 py-3 text-[14px] font-medium flex gap-2.5">
              <TriangleAlert className="w-[18px] h-[18px] shrink-0 mt-px" aria-hidden="true" />
              <div className="space-y-1">{notes.map((t) => <p key={t}>{t}</p>)}</div>
            </div>
          )}
        </Step>
      )}

      <Step n={lr ? 3 : 4} title="Weight and Invoice" vip done={tonsOk && invoiceOk} tag={(ai("tons") || ai("invoiceNo")) && <CheckTag />}>
        <div className="grid sm:grid-cols-2 gap-lg">
          <Field label="Weight in tons" ai={ai("tons")}><input {...box("tons", { inputMode: "decimal", maxLength: 6, placeholder: "33.704", className: "input !h-16 !text-[28px] font-extrabold", onChange: (e) => set("tons", e.target.value.replace(/[^\d.]/g, "")) })} /></Field>
          <Field label="Invoice No." ai={ai("invoiceNo")}><input {...challanProps(f("invoiceNo"), (v) => set("invoiceNo", v))} className="input !h-16 !text-[20px] font-extrabold" /></Field>
        </div>
      </Step>

      <details className="group rounded-[22px] border border-hairline bg-white" open={Boolean(lr)}>
        <summary className="list-none cursor-pointer min-h-[60px] px-5 flex items-center justify-between text-[16px] font-bold text-ink-secondary">More details <ChevronDown className="w-5 h-5 transition group-open:rotate-180" /></summary>
        <div className="p-5 pt-1 space-y-lg">
          <div className="grid sm:grid-cols-2 gap-lg">
            {office && <Field label="LR Date"><input {...box("lrDate", { type: "date", max: today() })} /></Field>}
            <Field label="Invoice Date" ai={ai("invoiceDate")}><input {...box("invoiceDate", { type: "date" })} /></Field>
            <Field label="E-way Bill No." sub="(if there is one)" ai={ai("ewayBillNo")}><input className="input" {...no12Props(f("ewayBillNo"), (v) => set("ewayBillNo", v), false)} /></Field>
            <Field label="Goods" ai={ai("goods")}><input {...box("goods", { maxLength: 200, placeholder: "Steel Coil" })} /></Field>
            <Field label="Number of coils" ai={ai("coils")}><input {...box("coils", { inputMode: "numeric", maxLength: 6 })} /></Field>
            <Field label="Invoice value (₹)" ai={ai("invoiceValue")}><input {...box("invoiceValue", { inputMode: "decimal", maxLength: 14 })} /></Field>
            <Field label="Remarks"><input {...box("remarks", { maxLength: 200 })} /></Field>
          </div>
          {COMPANIES.map(([title, c]) => (
            <div key={c} className="space-y-md border-t border-hairline pt-md">
              <p className="text-[15px] font-bold text-ink-secondary">{title}</p>
              <Field label="Company Name" ai={ai(`${c}Name`)}><input {...box(`${c}Name`, { maxLength: 120 })} /></Field>
              <Field label="Address" ai={ai(`${c}Address`)}><textarea {...box(`${c}Address`, { rows: 2 })} /></Field>
              <Field label="GST No." ai={ai(`${c}Gstin`)}><input {...box(`${c}Gstin`, { className: "input uppercase", maxLength: 15 })} /></Field>
            </div>
          ))}
        </div>
      </details>

      {error && <p role="alert" className="text-error text-[16px] font-bold bg-error-container/40 px-md py-3 rounded-lg">{error}</p>}
      <button type="submit" disabled={saving} className="w-full min-h-16 btn-blue rounded-full text-[20px] font-extrabold disabled:opacity-60">{saving ? "Saving…" : lr ? "Save changes" : "Save LR"}</button>
    </form>
  );
}
