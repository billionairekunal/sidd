"use client";

import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { ArrowLeft, ArrowRight, CarFront, ChevronRight, Factory, Plus, Route, Trash2, TriangleAlert, Truck, Warehouse } from "lucide-react";
import { api } from "../lib/api";
import { clientKey, norm, placeScore } from "../lib/billing";
import { challanOk, challanProps, challansOf, goodsProblem, is12, isChallan, no12Props, paperOf, tripNote, truckFree } from "../lib/lrFields";
import { DriverCard, driverBody, driverProblem, driverToSend, ownDriver } from "../components/DriverPick";
import { CheckTag, Field, Step } from "../components/LRForm";
import OfficeHeader from "../components/OfficeHeader";
import ScanLR from "../components/ScanLR";
import Select from "../components/Select";
import Skeleton from "../components/Skeleton";

// New LR of the Om Logistic login: tap the trip, scan the paper, check, save. The LR gets the next T number. Places, the
// billing route and the hired truck's rate are set by the server (src/server/routes/om.js), so no money shows here.
const today = () => new Date().toLocaleDateString("en-CA", { timeZone: "Asia/Kolkata" });
const plate = (s) => String(s || "").toUpperCase().replace(/[^A-Z0-9]/g, "");
const money = (v) => Number(String(v || "").replace(/,/g, "")) || 0;
const emptyItem = () => ({ saidToContain: "", noOfPkgs: "", weightKg: "", invoiceValue: "" });
const isBlank = (i) => !["saidToContain", "noOfPkgs", "weightKg", "invoiceValue"].some((k) => String(i[k] || "").trim());
const KINDS = [
  { value: "local", label: "Local", hint: "Our local truck" },
  { value: "line", label: "Line", hint: "Our line truck" },
  { value: "t-local", label: "Local Transporter", hint: "Hired local truck" },
  { value: "t-line", label: "Line Transporter", hint: "Hired line truck" },
];

export default function OmLR() {
  const [data, setData] = useState(null);
  const [trip, setTrip] = useState("");
  const [error, setError] = useState("");
  useEffect(() => {
    api.lrs.om().then(setData).catch((e) => setError(e.message));
  }, []);
  const trips = data && [
    { value: "out", from: data.plant, to: data.om, hint: "With Challan No.", Icon: Warehouse },
    { value: "back", from: data.om, to: data.plant, hint: "With Challan No.", Icon: Factory },
    { value: "line", from: data.om, to: "Line place", hint: [data.places.slice(0, 3).join(", "), "with Invoice No."].filter(Boolean).join(" · "), Icon: Route },
  ];
  const now = trips?.find((t) => t.value === trip);
  return (
    <div className="flex-1 flex flex-col">
      <OfficeHeader />
      <div className="p-lg md:p-xxl space-y-xl max-w-5xl w-full">
        {error && <p role="alert" className="text-error bg-error-container/40 px-md py-sm rounded-lg">{error}</p>}
        {!data && !error && <Skeleton />}
        {data && !trip && (
          <section className="space-y-md max-w-3xl">
            <h1 className="text-[24px] md:text-[28px] font-extrabold text-ink-secondary">Where is the truck going?</h1>
            <div className="grid gap-4">
              {trips.map(({ value, from, to, hint, Icon }) => (
                <button key={value} type="button" onClick={() => setTrip(value)} className="w-full min-h-[92px] rounded-[22px] bg-white border border-hairline shadow-[0_10px_22px_-14px_rgb(4_20_92/0.45)] p-4 sm:px-6 flex items-center gap-4 text-left hover:border-primary active:scale-[0.99] transition">
                  <span className="w-12 h-12 rounded-[16px] btn-blue flex items-center justify-center shrink-0"><Icon className="w-6 h-6" strokeWidth={2.2} /></span>
                  <span className="min-w-0 flex-1">
                    <span className="flex items-center gap-2 flex-wrap text-[18px] sm:text-[20px] leading-tight font-extrabold text-ink-secondary">
                      {from} <ArrowRight className="w-5 h-5 text-primary shrink-0" strokeWidth={2.6} aria-label="to" /> {to}
                    </span>
                    <span className="block text-[13px] text-on-surface-variant mt-1">{hint}</span>
                  </span>
                  <ChevronRight className="w-5 h-5 text-primary shrink-0" strokeWidth={2.6} />
                </button>
              ))}
            </div>
          </section>
        )}
        {now && (
          <>
            <div className="btn-blue rounded-[22px] px-4 py-3 flex items-center gap-3 flex-wrap">
              <p className="flex-1 min-w-0 text-[18px] font-extrabold flex items-center gap-2 flex-wrap">{now.from} <ArrowRight className="w-5 h-5" strokeWidth={2.6} aria-label="to" /> {now.to}</p>
              <button type="button" onClick={() => setTrip("")} className="min-h-11 px-4 rounded-[999px] bg-white/15 font-bold text-[14px] inline-flex items-center gap-1.5"><ArrowLeft className="w-4 h-4" strokeWidth={2.6} /> Back</button>
            </div>
            <OmForm key={trip} data={data} trip={trip} />
          </>
        )}
      </div>
    </div>
  );
}

function OmForm({ data, trip }) {
  const router = useRouter();
  const { home, crew, transporters, places, last } = data;
  const challan = isChallan({ om_trip: trip });
  const doc = paperOf({ om_trip: trip });
  const [form, setForm] = useState(() => {
    const own = { name: home.name, address: home.address || "", gstin: home.gstin || "" };
    const from = last[trip]?.consignor_name ? { name: last[trip].consignor_name, address: last[trip].consignor_address || "", gstin: last[trip].consignor_gstin || "" } : own;
    const to = trip === "line" ? { name: "", address: "", gstin: "" }
      : last[trip] ? { name: last[trip].consignee_name, address: last[trip].consignee_address || "", gstin: last[trip].consignee_gstin || "" }
        : trip === "back" ? own : { name: data.om, address: "", gstin: "" };
    return {
      kind: "", vehicleId: "", driverName: "", driverPhone: "", toLocation: "", lrDate: today(),
      invoiceNo: "", invoiceDate: "", ewayBillNo: "", invoiceTax: "", refNo: "", remarks: "",
      consignorName: from.name, consignorAddress: from.address, consignorGstin: from.gstin,
      consigneeName: to.name, consigneeAddress: to.address, consigneeGstin: to.gstin,
    };
  });
  const [items, setItems] = useState([emptyItem()]);
  const [photos, setPhotos] = useState([]); // scanned photos, saved with the LR
  const [ai, setAi] = useState(() => new Set()); // boxes filled from the photo, highlighted until edited
  const [notes, setNotes] = useState([]);
  const [driver, setDriver] = useState(null); // null = the truck's own
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);
  const hand = useRef(new Set()); // boxes filled by hand: a photo never changes them
  const formRef = useRef(form);
  formRef.current = form;
  const itemsRef = useRef(items);
  itemsRef.current = items;

  // Every truck this login may use. Ours may still be on a trip: it unloads and loads at the same gate.
  const trucks = [
    ...crew.trucks.filter((v) => ["local", "line"].includes(v.category) && truckFree(v, true)).map((v) => ({ ...v, kind: v.category })),
    ...transporters.flatMap((t) => t.vehicles.map((v) => ({ ...v, kind: `t-${t.kind === "line" ? "line" : "local"}`, owner: t.name }))),
  ];
  const truck = trucks.find((v) => String(v.id) === form.vehicleId);
  const hired = form.kind.startsWith("t-");
  const crewTruck = !hired && crew.trucks.find((t) => String(t.id) === form.vehicleId);
  const driverNow = hired ? form.driverName : (driver || (crewTruck && ownDriver(crewTruck, crew.drivers)))?.name;

  function set(key, value) {
    hand.current.add(key);
    setAi((s) => new Set([...s].filter((k) => k !== key)));
    setForm((f) => ({ ...f, [key]: value }));
  }
  const tag = (k) => ai.has(k);
  const box = (key, rest = {}) => ({ className: "input", value: form[key], onChange: (e) => set(key, e.target.value), ...rest });
  function pickKind(kind) {
    setDriver(null);
    hand.current.add("kind");
    hand.current.delete("vehicleId");
    setForm((f) => ({ ...f, kind, vehicleId: "" }));
  }

  // First photo fills the form; more photos fill empty boxes and add their challan / invoice numbers and goods lines.
  function applyScan({ legible, fields: got, items: rows, unclearFields }, index, photoId) {
    const f = formRef.current;
    const say = [];
    const patch = {};
    const put = (k, v) => { if (v && !hand.current.has(k) && (index === 0 || !String(f[k]).trim())) patch[k] = v; };
    for (const k of ["invoiceDate", "refNo"]) put(k, got[k]);

    // Numbers: every photo's own, each once.
    const have = challansOf(f.invoiceNo);
    const found = challansOf([got.invoiceNo, ...rows.map((i) => i.invoiceNo)].join(","));
    const isNew = found.filter((x) => !have.includes(x));
    if (isNew.length && !hand.current.has("invoiceNo")) patch.invoiceNo = (index === 0 ? found : [...have, ...isNew]).join(", ");
    const eway = String(got.ewayBillNo || "").replace(/\D/g, "");
    if (eway.length === 12 && !hand.current.has("ewayBillNo") && !f.ewayBillNo.includes(eway)) patch.ewayBillNo = index > 0 && f.ewayBillNo.trim() ? `${f.ewayBillNo}, ${eway}` : eway;

    // The sender is always our client (its plant's address may differ from paper to paper).
    if (got.consignorName) {
      if (norm(got.consignorName).startsWith(clientKey(home.name))) for (const k of ["consignorAddress", "consignorGstin"]) put(k, got[k]);
      else say.push(`The paper shows ${got.consignorName} as the sender. These LRs are only for ${home.name}: please check the paper.`);
    }
    if (got.consigneeName && !hand.current.has("consigneeName") && (index === 0 || !f.consigneeName.trim()))
      Object.assign(patch, { consigneeName: got.consigneeName, consigneeAddress: got.consigneeAddress || "", consigneeGstin: got.consigneeGstin || "" });
    if (!challan && got.toLocation) put("toLocation", places.find((p) => placeScore(p, got.toLocation) > 0) || got.toLocation);

    // The truck: its full number, or only the last 4 digits written by hand on a challan.
    const no = plate(got.vehicleNo);
    if (no) {
      const hits = trucks.filter((v) => (/^\d{4}$/.test(no) ? plate(v.vehicle_no).endsWith(no) : plate(v.vehicle_no) === no));
      if (hand.current.has("vehicleId") && truck) {
        if (!hits.includes(truck)) say.push(`The paper shows truck ${got.vehicleNo}, but you picked ${truck.vehicle_no}.`);
      } else if (hits.length === 1) {
        Object.assign(patch, { kind: hits[0].kind, vehicleId: String(hits[0].id) });
        setDriver(null);
        // The driver's name on the paper is not this truck's own driver.
        const t = crew.trucks.find((x) => x.id === hits[0].id);
        const own = t && ownDriver(t, crew.drivers).name;
        const same = (a, b) => norm(a).includes(norm(b)) || norm(b).includes(norm(a));
        if (own && got.driverName && !got.driverName.split(/\s+/).some((w) => w.length > 2 && same(own, w))) say.push(`The paper shows driver ${got.driverName}. This truck's driver is ${own}: change the driver if needed.`);
      } else say.push(hits.length ? `More than one truck ends with ${no}. Pick the truck by hand.` : `Truck ${got.vehicleNo} is not in the truck list, or not free now. Pick the truck by hand.`);
    }
    put("driverName", got.driverName);

    // The e-way bill repeats the goods of its challan / invoice (mostly one line without a quantity): never both, in any order.
    const sum = (list, k) => Math.round(list.reduce((s, i) => s + money(i[k]), 0));
    const cur = itemsRef.current.filter((i) => !isBlank(i));
    const known = index > 0 && found.length > 0 && !isNew.length;
    const noQty = rows.length > 0 && !sum(rows, "noOfPkgs");
    const again = known && eway && (noQty || (sum(rows, "invoiceValue") > 0 && sum(rows, "invoiceValue") === sum(cur, "invoiceValue")));
    const fresh = again ? [] : rows;
    if (fresh.length) {
      const kept = known && !noQty ? cur.filter((i) => !(i._eway && found.includes(challansOf(i.invoiceNo)[0]))) : cur;
      itemsRef.current = [...kept, ...fresh.map((i) => ({ ...emptyItem(), ...i, _photo: photoId, _eway: Boolean(eway) && noQty }))];
      setItems(itemsRef.current);
    }
    if (money(got.taxAmount) > 0 && fresh.length && !hand.current.has("invoiceTax")) patch.invoiceTax = String(Math.round((index === 0 ? 0 : money(f.invoiceTax)) * 100 + money(got.taxAmount) * 100) / 100);
    if (!legible || (!rows.length && !found.length)) say.push("The photo was hard to read. Take it again in good light with the whole paper in it, or fill the boxes by hand.");
    else if (unclearFields.length) say.push("Some words on the paper were not clear. Please check every box.");
    // The next photo of the same batch reads formRef before React draws again.
    formRef.current = { ...f, ...patch };
    setForm((cur) => ({ ...cur, ...patch }));
    setAi((s) => new Set([...(index === 0 ? [] : s), ...Object.keys(patch).filter((k) => patch[k]), ...(fresh.length ? ["items"] : [])]));
    setNotes(say);
  }
  const removePhoto = (id) => {
    setItems((rows) => {
      const left = rows.filter((r) => r._photo !== id);
      return left.length ? left : [emptyItem()];
    });
    setNotes([]);
  };

  const setItem = (n, key) => (e) => {
    const v = key === "saidToContain" ? e.target.value : e.target.value.replace(/[^\d.]/g, "");
    setAi((s) => new Set([...s].filter((k) => k !== "items")));
    setItems((rows) => rows.map((r, i) => (i === n ? { ...r, [key]: v } : r)));
  };
  const value = Math.round(items.reduce((s, i) => s + money(i.invoiceValue), 0) * 100) / 100;

  async function submit(e) {
    e.preventDefault();
    setError("");
    const rows = items.filter((i) => !isBlank(i));
    const send = hired ? null : driverToSend(crewTruck, crew.drivers, driver);
    if (!truck) return setError("Pick the truck.");
    if (send && driverProblem(send)) return setError(driverProblem(send));
    if (hired && form.driverName.trim() && form.driverPhone.replace(/\D/g, "").length < 10) return setError(`Type ${form.driverName.trim()}'s 10-digit mobile number, or leave the driver empty.`);
    if (!challan && !form.toLocation.trim()) return setError("Pick where the truck goes.");
    if (challan ? !challanOk(form.invoiceNo) : !is12(form.invoiceNo)) return setError(challan ? "Type the Challan No. as it is on the paper." : "Invoice No. must be 12 digits.");
    if (!(challan && !form.ewayBillNo.trim()) && !is12(form.ewayBillNo)) return setError("E-way Bill No. must be 12 digits.");
    if (goodsProblem(rows)) return setError(goodsProblem(rows));
    setSaving(true);
    try {
      const { kind, driverName, driverPhone, ...rest } = form;
      const docs = challansOf(form.invoiceNo);
      const lr = await api.lrs.create({
        ...rest,
        omTrip: trip,
        category: hired ? "transporter" : kind,
        vehicleId: truck.id,
        photos: photos.map((p) => p.src),
        // A line's number read from its photo counts only while it is still in the box above.
        items: rows.map((i) => ({ saidToContain: i.saidToContain.trim(), noOfPkgs: i.noOfPkgs, weightKg: i.weightKg, invoiceValue: i.invoiceValue, invoiceNo: docs.length === 1 ? docs[0] : docs.find((d) => d === String(i.invoiceNo || "").toUpperCase().trim()) || "" })),
        ...(send ? driverBody(send) : hired && driverName.trim() ? { driverName, driverPhone } : {}),
      });
      router.push(`/lrs/${lr.id}/invoice`);
    } catch (err) {
      setError(err.message);
      setSaving(false);
    }
  }

  return (
    <form onSubmit={submit} className="space-y-lg">
      <section aria-label="Step 1: Scan" className="space-y-md">
        <ScanLR photos={photos} setPhotos={setPhotos} onResult={applyScan} onRemove={removePhoto} plain webcam={data.webcam} kind="om" />
        {notes.length > 0 && (
          <div role="status" className="rounded-lg border border-amber-200 bg-amber-50 text-amber-900 px-4 py-3 text-[13.5px] font-medium flex gap-2.5">
            <TriangleAlert className="w-[18px] h-[18px] shrink-0 mt-px" aria-hidden="true" />
            <div className="space-y-1">{notes.map((t) => <p key={t}>{t}</p>)}</div>
          </div>
        )}
      </section>

      <Step n={2} title="Truck" vip done={Boolean(truck)} tag={tag("vehicleId") && <CheckTag />}>
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-3" role="group" aria-label="Truck type">
          {KINDS.map((k) => (
            <button key={k.value} type="button" aria-pressed={form.kind === k.value} onClick={() => form.kind !== k.value && pickKind(k.value)} className={`min-h-[84px] rounded-[18px] border-2 p-3 text-left transition active:scale-[0.98] ${form.kind === k.value ? "btn-blue border-transparent" : "bg-white border-hairline text-ink-secondary hover:border-primary"}`}>
              <Truck className="w-5 h-5 mb-1" strokeWidth={2.2} aria-hidden="true" />
              <span className="block text-[15px] leading-tight font-extrabold">{k.label}</span>
              <span className={`block text-[12px] ${form.kind === k.value ? "text-white/80" : "text-on-surface-variant"}`}>{k.hint}</span>
            </button>
          ))}
        </div>
        {form.kind && (
          <Field icon="truck" label="Truck number">
            <Select
              key={form.kind}
              icon={<CarFront className="w-5 h-5 text-primary shrink-0" strokeWidth={2.2} />}
              value={form.vehicleId}
              onChange={(id) => (setDriver(null), set("vehicleId", id))}
              placeholder="Select truck"
              options={trucks.filter((v) => v.kind === form.kind).map((v) => ({
                value: String(v.id),
                label: v.vehicle_no,
                hint: [v.owner, v.vehicle_type, !v.owner && (v.away ? "no driver now" : ownDriver(v, crew.drivers).name || "no driver"), tripNote(v)].filter(Boolean).join(" · "),
              }))}
            />
          </Field>
        )}
        {crewTruck && <DriverCard key={crewTruck.id} crew={crew} truck={crewTruck} value={driver} onChange={setDriver} />}
        {hired && truck && (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-lg">
            <Field icon="user" label="Driver name" sub="(if known)" ai={tag("driverName")}><input {...box("driverName", { maxLength: 60 })} /></Field>
            <Field icon="user" label="Driver mobile"><input {...box("driverPhone", { inputMode: "tel", maxLength: 14, placeholder: "10-digit mobile" })} /></Field>
          </div>
        )}
      </Step>

      <Step n={3} title={`${doc} and E-way Bill`} done={challan ? challanOk(form.invoiceNo) : is12(form.invoiceNo) && is12(form.ewayBillNo)}>
        <div className="grid grid-cols-1 md:grid-cols-3 gap-lg items-end">
          <Field icon="doc" label={`${doc} No.`} ai={tag("invoiceNo")}><input className="input" {...(challan ? challanProps : no12Props)(form.invoiceNo, (v) => set("invoiceNo", v))} /></Field>
          <Field icon="doc" label={`${doc} Date`} ai={tag("invoiceDate")}><input {...box("invoiceDate", { type: "date" })} /></Field>
          <Field icon="doc" label="E-way Bill No." sub={challan ? "(if there is one)" : undefined} ai={tag("ewayBillNo")}><input className="input" {...no12Props(form.ewayBillNo, (v) => set("ewayBillNo", v), !challan)} /></Field>
        </div>
      </Step>

      <Step n={4} title="From and To" done={Boolean(form.consigneeName.trim() && (challan || form.toLocation.trim()))}>
        {!challan && (
          <Field icon="pin" label="Truck goes to" ai={tag("toLocation")}>
            <div className="flex flex-wrap gap-2 mb-2">
              {places.map((p) => (
                <button key={p} type="button" aria-pressed={form.toLocation === p} onClick={() => set("toLocation", p)} className={`min-h-11 px-4 rounded-[999px] border-2 text-[14px] font-bold ${form.toLocation === p ? "btn-blue border-transparent" : "bg-white border-hairline text-ink-secondary"}`}>{p}</button>
              ))}
            </div>
            <input {...box("toLocation", { required: true, maxLength: 80, placeholder: "Tap a place, or type it" })} />
          </Field>
        )}
        <div className="grid grid-cols-1 md:grid-cols-2 gap-lg">
          {[["Sent by (Consignor)", "consignor"], ["Goes to (Consignee)", "consignee"]].map(([title, k]) => (
            <div key={k} className="rounded-lg border border-hairline p-md space-y-md">
              <p className="text-[15px] font-bold text-ink-secondary">{title}</p>
              <Field label="Company Name" ai={tag(`${k}Name`)}><input {...box(`${k}Name`, { required: true, maxLength: 120, readOnly: k === "consignor", className: `input ${k === "consignor" ? "bg-surface-container" : ""}` })} /></Field>
              <Field label="Address" ai={tag(`${k}Address`)}><textarea {...box(`${k}Address`, { rows: 3 })} /></Field>
              <Field label="GST No." ai={tag(`${k}Gstin`)}><input {...box(`${k}Gstin`, { className: "input uppercase", maxLength: 15, placeholder: "15-digit GSTIN" })} /></Field>
            </div>
          ))}
        </div>
      </Step>

      <Step n={5} title="Goods" tag={tag("items") && <CheckTag />} done={!goodsProblem(items.filter((i) => !isBlank(i)))}>
        <div className="space-y-4">
          {items.map((r, n) => (
            <div key={n} className="border-b border-hairline pb-4 last:border-0 space-y-2">
              <div className="flex items-end gap-2">
                <label className="flex-1 min-w-0 flex flex-col gap-1">
                  <span className="text-[12px] font-medium text-on-surface-variant">Said to Contain {items.length > 1 ? n + 1 : ""}</span>
                  <input className="input" value={r.saidToContain} onChange={setItem(n, "saidToContain")} placeholder="Goods name" maxLength={300} required={n === 0 || !isBlank(r)} />
                </label>
                <button type="button" aria-label={`Remove goods line ${n + 1}`} onClick={() => setItems((x) => (x.length > 1 ? x.filter((_, i) => i !== n) : [emptyItem()]))} className="h-11 w-11 rounded-[999px] text-error flex items-center justify-center hover:bg-error/5"><Trash2 className="w-[18px] h-[18px]" /></button>
              </div>
              <div className="grid grid-cols-3 gap-2">
                {[["noOfPkgs", "Quantity"], ["weightKg", "Weight (Kg)"], ["invoiceValue", "Value (₹)"]].map(([k, label]) => (
                  <label key={k} className="min-w-0 flex flex-col gap-1">
                    <span className="text-[12px] font-medium text-on-surface-variant">{label}</span>
                    <input className="input" inputMode="decimal" value={r[k]} onChange={setItem(n, k)} maxLength={14} />
                  </label>
                ))}
              </div>
            </div>
          ))}
        </div>
        <div className="flex items-center justify-between gap-md flex-wrap">
          <button type="button" onClick={() => setItems((x) => [...x, emptyItem()])} className="inline-flex items-center gap-1.5 min-h-11 text-[15px] font-semibold text-primary"><Plus className="w-4 h-4" strokeWidth={2.6} /> Add goods</button>
          {value > 0 && <p className="text-[17px] font-extrabold text-ink-secondary">Value: ₹{value.toLocaleString("en-IN")}</p>}
        </div>
      </Step>

      <Step n={6} title="Other Details" done={Boolean(form.lrDate)}>
        <div className="grid grid-cols-1 md:grid-cols-3 gap-lg">
          <Field label="LR Date"><input {...box("lrDate", { type: "date", required: true })} /></Field>
          <Field label="Taxes (₹)" ai={tag("invoiceTax")}><input {...box("invoiceTax", { inputMode: "decimal", maxLength: 14 })} /></Field>
          <Field label="Remarks"><input {...box("remarks", { maxLength: 200 })} /></Field>
        </div>
      </Step>

      <section className="bg-surface rounded-xl border border-hairline shadow-[0_12px_30px_-18px_rgb(4_20_92/0.5)] p-lg space-y-md">
        <dl className="grid grid-cols-2 md:grid-cols-4 gap-md text-[14px]">
          {[
            ["Truck", truck?.vehicle_no || "Not picked yet"],
            ["Driver", driverNow || "—"],
            [`${doc} No.`, form.invoiceNo || "—"],
            ["Route", trip === "out" ? `${data.plant} → ${data.om}` : `${data.om} → ${trip === "back" ? data.plant : form.toLocation || "?"}`],
          ].map(([k, v]) => (
            <div key={k} className="min-w-0">
              <dt className="text-[12px] text-on-surface-variant">{k}</dt>
              <dd className="font-bold text-ink-secondary break-words">{v}</dd>
            </div>
          ))}
        </dl>
        {error && <p role="alert" className="text-error font-medium bg-error-container/40 px-md py-sm rounded-lg">{error}</p>}
        <div className="flex justify-end">
          <button type="submit" disabled={saving} className="flex-1 sm:flex-none min-h-12 btn-blue px-xl py-md rounded-full font-bold disabled:opacity-60">{saving ? "Saving…" : "Create Lorry Receipt"}</button>
        </div>
      </section>
    </form>
  );
}
