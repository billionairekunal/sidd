"use client";

import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { ArrowRight, CarFront, Plus, Route, Trash2, TriangleAlert } from "lucide-react";
import { api } from "../lib/api";
import { backRoutes, cardNames, clientKey, localReturns, matchBack, norm, onCard, routeLabel } from "../lib/billing";
import { tripNote, truckFree } from "../lib/lrFields";
import { DriverCard, driverBody, driverProblem, driverToSend, ownDriver } from "../components/DriverPick";
import { CheckTag, Field, SmallPlaces, Step } from "../components/LRForm";
import useCard from "../components/useCard";
import { LrDate, createLr } from "../components/LrDate";
import ClientCombobox from "../components/ClientCombobox";
import ScanLR from "../components/ScanLR";
import Select from "../components/Select";

// New LR → Returnable: the empty pallets, rings, separators and bags our truck brings back. Made from the party's returnable
// document, so only what that paper has: no invoice, e-way bill, value or weight. Same LR number series as every other LR.
const plate = (s) => String(s || "").toUpperCase().replace(/[^A-Z0-9]/g, "");
const qty = (v) => Number(String(v || "").replace(/,/g, "")) || 0;
const emptyItem = () => ({ saidToContain: "", noOfPkgs: "" });
const FIELDS = ["docNo", "docDate", "sealNo", "consignorName", "consignorAddress", "consignorGstin", "consigneeName", "consigneeAddress", "consigneeGstin", "fromLocation", "toLocation", "fromPlace", "toPlace"];
const PAIRS = [["consignorName", "consigneeName"], ["consignorAddress", "consigneeAddress"], ["consignorGstin", "consigneeGstin"], ["fromLocation", "toLocation"]];

// props come from NewLR.jsx: trucks, clients, crew (drivers) and Office's New LR settings (extras).
// outside = a truck we don't have, so its owner, number and driver are typed: "returnable" = Returnable Other (market truck),
// "transporter" = Returnable Other Line Transporter (a line transporter's truck).
// booking = a booked truck (Truck Booking): its LR no., truck and driver are used.
const OUT = ["otherCompany", "otherVehicleNo", "otherDriverName", "otherDriverPhone"];
export default function ReturnableLR({ vehicles, clients, crew, extras, outside = false, booking = null }) {
  const router = useRouter();
  const [form, setForm] = useState({ ...Object.fromEntries([...FIELDS, ...OUT].map((k) => [k, ""])), vehicleId: booking ? String(booking.vehicle_id) : "", lrDate: "", remarks: "Returnable Material" });
  const [others, setOthers] = useState({ companies: [], trucks: [] }); // outside trucks used before
  useEffect(() => {
    if (outside) api.lrs.others().then(setOthers).catch(() => {});
  }, [outside]);
  const [items, setItems] = useState([emptyItem()]);
  const [photos, setPhotos] = useState([]); // scanned photos, saved with the LR
  const [paperTotal, setPaperTotal] = useState(null); // TOTAL printed on the paper
  const [ai, setAi] = useState(() => new Set()); // boxes filled from the photo, highlighted until edited
  const [notes, setNotes] = useState([]);
  const [driver, setDriver] = useState(null); // null = the truck's own
  const [routes, setRoutes] = useState([]);
  const [localBack, setLocalBack] = useState([]); // our local trucks' return trips ("Mumbai → Acme")
  const [route, setRoute] = useState(""); // "" = found by itself, "none", or a route id
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);
  const hand = useRef(new Set(booking ? ["vehicleId"] : [])); // boxes filled by hand: a photo never changes them
  const formRef = useRef(form);
  formRef.current = form;

  // The material goes back to the company Office chose as default (Settings): filled in from the start.
  const home = clients.find((c) => c.id === extras.client);
  useEffect(() => {
    if (!home || formRef.current.consigneeName) return;
    setForm((f) => ({ ...f, consigneeName: home.name, consigneeAddress: home.address || "", consigneeGstin: home.gstin || "", toLocation: f.toLocation || extras.from || "" }));
  }, [home, extras.from]);

  const trucks = vehicles.filter((v) => booking ? v.id === booking.vehicle_id : (v.category === "local" || v.category === "line") && (truckFree(v, true) || String(v.id) === form.vehicleId));
  const truck = vehicles.find((v) => String(v.id) === form.vehicleId);
  const crewTruck = !booking && crew?.trucks.find((t) => String(t.id) === form.vehicleId);
  const driverNow = driver || (crewTruck && ownDriver(crewTruck, crew.drivers));

  // Billing: only the receiving company's return loads ("Chennai → …"). Local trucks' returns are paid by the 1-in-4 rule.
  const client = clients.find((c) => clientKey(c.name) && norm(form.consigneeName).startsWith(clientKey(c.name)))?.name;
  useEffect(() => {
    setRoute("");
    setLocalBack([]);
    if (!client) return setRoutes([]);
    let stale = false;
    api.lrs.routes(client).then((d) => stale || (setRoutes(backRoutes(d.routes, client)), setLocalBack(localReturns(d.routes)))).catch(() => stale || setRoutes([]));
    return () => {
      stale = true;
    };
  }, [client]);
  const autoRoute = client && matchBack({ from_location: form.fromLocation, vehicle_type: truck?.vehicle_type }, routes, client);
  const showRoute = (outside || truck?.category === "line") && routes.length > 0;
  const routeId = !showRoute || route === "none" ? null : Number(route) || autoRoute?.id || null;

  // From / To = the rate card's names, as on every LR; the paper's places move to the small boxes.
  const [typing, setTyping] = useState(false);
  const cardRoute = routes.find((r) => r.id === routeId) || null;
  const card = useCard({ form, setForm, hand, r: cardRoute, typing });
  const cursor = { onFocus: () => setTyping(true), onBlur: () => setTyping(false), readOnly: Boolean(cardRoute), className: `input ${cardRoute ? "!bg-surface-container" : ""}` };

  function set(key, value) {
    hand.current.add(key);
    setAi((s) => new Set([...s].filter((k) => k !== key)));
    setForm((f) => ({ ...f, [key]: value }));
  }
  const pickTruck = (id) => (setDriver(null), set("vehicleId", id));
  // An outside truck used before brings its owner and last driver (only into empty boxes).
  function pickOtherTruck(value) {
    set("otherVehicleNo", value);
    const t = others.trucks.find((x) => plate(x.vehicle_no) === plate(value));
    if (t) setForm((f) => ({ ...f, otherCompany: f.otherCompany.trim() ? f.otherCompany : t.company || "", otherDriverName: f.otherDriverName.trim() ? f.otherDriverName : t.driver_name || "", otherDriverPhone: f.otherDriverPhone.trim() ? f.otherDriverPhone : t.driver_phone || "" }));
  }
  const box = (key, rest = {}) => ({ className: "input", value: form[key], onChange: (e) => set(key, e.target.value), ...rest });

  // First photo fills the form; more photos (next pages) only fill empty boxes and add their lines.
  function applyScan({ legible, fields: read, items: rows, unclearFields }, index, photoId) {
    const f = formRef.current;
    const got = { ...read };
    const say = [];
    // The paper has two companies; the one with our client's GST number is always who gets its material back.
    if (home?.gstin && got.consignorGstin === home.gstin && got.consigneeGstin !== home.gstin) for (const [a, b] of PAIRS) [got[a], got[b]] = [got[b], got[a]];
    const patch = {};
    for (const k of FIELDS) if (got[k] && !hand.current.has(k) && (index === 0 || !f[k])) patch[k] = got[k];
    // From / To filled by hand from the rate card: the paper's places are the small ones.
    if (card.current) for (const [k, small] of [["fromLocation", "fromPlace"], ["toLocation", "toPlace"]]) if (got[k] && hand.current.has(k) && !hand.current.has(small) && norm(got[k]) !== norm(f[k])) patch[small] = got[k];
    // Nothing of the default company may stay with another one.
    if (patch.consigneeName && clientKey(patch.consigneeName) !== clientKey(f.consigneeName)) for (const k of ["consigneeAddress", "consigneeGstin", "toLocation"]) if (!hand.current.has(k)) patch[k] = got[k];

    if (outside) {
      if (got.vehicleNo && !hand.current.has("otherVehicleNo") && (index === 0 || !f.otherVehicleNo)) patch.otherVehicleNo = got.vehicleNo.toUpperCase();
      if (got.driverPhone && !f.otherDriverPhone.trim()) patch.otherDriverPhone = got.driverPhone;
    } else if (got.vehicleNo) {
      const v = vehicles.find((x) => plate(x.vehicle_no) === plate(got.vehicleNo));
      if (hand.current.has("vehicleId") && truck) {
        if (plate(truck.vehicle_no) !== plate(got.vehicleNo)) say.push(`The paper shows truck ${got.vehicleNo}, but you picked ${truck.vehicle_no}.`);
      } else if (!v || !["local", "line"].includes(v.category)) say.push(`Truck ${got.vehicleNo} is not in our truck list. Pick the truck by hand.`);
      else if (!truckFree(v, true)) say.push(`Truck ${v.vehicle_no} is ${v.status.toLowerCase()} right now, so it wasn't picked.`);
      else {
        patch.vehicleId = String(v.id);
        // The driver's mobile on the paper: one of our other drivers drove it.
        const t = crew?.trucks.find((x) => x.id === v.id);
        const own = t && ownDriver(t, crew.drivers);
        const p = got.driverPhone && crew?.drivers.find((d) => String(d.phone || "").replace(/\D/g, "").slice(-10) === got.driverPhone);
        if (p && String(p.id) !== own?.pick) setDriver({ pick: String(p.id), name: p.name, phone: got.driverPhone });
        else if (own?.name && !own.phone && got.driverPhone) setDriver({ ...own, phone: got.driverPhone });
        else setDriver(null);
      }
    }
    if (!legible || !rows.length) say.push("The photo was hard to read. Take it again in good light with the whole paper in it, or fill the boxes by hand.");
    else if (unclearFields.length) say.push("Some words on the paper were not clear. Please check every box.");
    setForm((cur) => ({ ...cur, ...patch }));
    setAi((s) => new Set([...(index === 0 ? [] : s), ...Object.keys(patch), ...(rows.length ? ["items"] : [])]));
    if (rows.length) setItems((cur) => [...cur.filter((i) => (i.saidToContain.trim() || i.noOfPkgs) && (index > 0 || !i._photo)), ...rows.map((i) => ({ ...i, _photo: photoId }))]);
    if (got.totalQty) setPaperTotal({ photo: photoId, n: qty(got.totalQty) });
    setNotes(say);
  }
  function removePhoto(id) {
    setItems((rows) => {
      const left = rows.filter((r) => r._photo !== id);
      return left.length ? left : [emptyItem()];
    });
    setPaperTotal((t) => (t?.photo === id ? null : t));
    setNotes([]);
  }

  const setItem = (n, key) => (e) => {
    const v = key === "noOfPkgs" ? e.target.value.replace(/[^\d.]/g, "") : e.target.value;
    setItems((rows) => rows.map((r, i) => (i === n ? { ...r, [key]: v } : r)));
  };
  const total = items.reduce((s, i) => s + qty(i.noOfPkgs), 0);

  async function submit(e) {
    e.preventDefault();
    setError("");
    const rows = items.filter((i) => i.saidToContain.trim());
    const send = driverToSend(crewTruck, crew?.drivers, driver);
    if (outside) {
      if (!form.otherCompany.trim() || !form.otherVehicleNo.trim()) return setError("Type the truck owner's company and the truck number.");
      if (!form.otherDriverName.trim() || form.otherDriverPhone.replace(/\D/g, "").length < 10) return setError("Type the driver's name and 10-digit mobile number.");
    } else if (!form.vehicleId) return setError("Pick the truck.");
    if (send && driverProblem(send)) return setError(driverProblem(send));
    if (!rows.length) return setError("Fill the returnable material (name and quantity).");
    setSaving(true);
    try {
      const { docDate, otherDriverName, otherDriverPhone, ...rest } = form;
      const lr = await createLr({
        ...rest,
        category: "returnable",
        invoiceDate: docDate, // saved as the document's date
        ...(outside ? { otherKind: outside, vehicleId: null, driverName: otherDriverName, driverPhone: otherDriverPhone } : { vehicleId: Number(form.vehicleId) }),
        routeId,
        bookingId: booking?.id ?? null,
        photos: photos.map((p) => p.src),
        items: rows.map(({ saidToContain, noOfPkgs }) => ({ saidToContain: saidToContain.trim(), noOfPkgs })),
        ...(send ? driverBody(send) : {}),
      });
      router.push(`/lrs/${lr.id}/invoice`);
    } catch (err) {
      setError(err.message);
      setSaving(false);
    }
  }

  const onLocalBack = localBack.find((r) => r.from_location === form.fromLocation && r.to_location === form.toLocation);
  const tag = (k) => ai.has(k);
  return (
    <form onSubmit={submit} className="space-y-lg">
      <section aria-label="Step 1: Scan" className="space-y-md">
        <ScanLR photos={photos} setPhotos={setPhotos} onResult={applyScan} onRemove={removePhoto} plain webcam={extras.webcam} kind="returnable" />
        {notes.length > 0 && <Warn>{notes.map((t) => <p key={t}>{t}</p>)}</Warn>}
      </section>

      <Step n={2} title="Truck and Document" vip done={Boolean((outside ? form.otherVehicleNo.trim() && form.otherDriverName.trim() : form.vehicleId) && form.docNo.trim())}>
        {outside ? (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-lg">
            <Field icon="user" label={outside === "transporter" ? "Line transporter (company)" : "Truck owner's company"} ai={tag("otherCompany")}>
              <input {...box("otherCompany", { list: "other-companies", autoComplete: "off", placeholder: "Pick from the list, or type a new name", maxLength: 80, required: true })} />
              <datalist id="other-companies">{others.companies.map((n) => <option key={n} value={n} />)}</datalist>
            </Field>
            <Field icon="truck" label="Truck number" ai={tag("otherVehicleNo")}>
              <input {...box("otherVehicleNo", { className: "input uppercase", list: "other-trucks", autoComplete: "off", onChange: (e) => pickOtherTruck(e.target.value), placeholder: "MH-14-XX-0000", maxLength: 20, required: true })} />
              <datalist id="other-trucks">{others.trucks.map((t) => <option key={t.vehicle_no} value={t.vehicle_no}>{[t.company, t.driver_name].filter(Boolean).join(" · ")}</option>)}</datalist>
            </Field>
            <Field icon="user" label="Driver name">
              <input {...box("otherDriverName", { placeholder: "Name", maxLength: 60, required: true })} />
            </Field>
            <Field icon="user" label="Driver mobile" ai={tag("otherDriverPhone")}>
              <input {...box("otherDriverPhone", { inputMode: "tel", placeholder: "10-digit mobile", maxLength: 14, required: true })} />
            </Field>
          </div>
        ) : (
        <>
        <Field icon="truck" label="Truck" ai={tag("vehicleId")}>
          <Select
            icon={<CarFront className="w-5 h-5 text-primary shrink-0" strokeWidth={2.2} />}
            value={form.vehicleId}
            onChange={pickTruck}
            find="Type truck number"
            placeholder="Select truck"
            options={trucks.map((v) => {
              const t = crew?.trucks.find((x) => x.id === v.id);
              const name = booking?.driver_name || crew?.drivers.find((p) => p.id === t?.driver_id)?.name || v.driver_name || "no driver";
              return { value: String(v.id), label: v.vehicle_no, hint: [v.category === "local" ? "Local" : "Line", v.vehicle_type, t?.away && !booking ? "no driver now" : name, tripNote(t)].filter(Boolean).join(" · ") };
            })}
          />
        </Field>
        {crewTruck && <DriverCard key={crewTruck.id} crew={crew} truck={crewTruck} value={driver} onChange={setDriver} />}
        </>
        )}
        <div className="grid grid-cols-1 md:grid-cols-3 gap-lg items-end">
          <Field icon="doc" label="Returnable Doc No." ai={tag("docNo")}>
            <input {...box("docNo", { required: true, maxLength: 60, placeholder: "Number on the paper" })} />
          </Field>
          <Field icon="doc" label="Doc Date" ai={tag("docDate")}>
            <input {...box("docDate", { type: "date" })} />
          </Field>
          <Field icon="doc" label="Seal No." ai={tag("sealNo")}>
            <input {...box("sealNo", { maxLength: 60 })} />
          </Field>
        </div>
      </Step>

      <Step n={3} title="From and To" done={Boolean(form.consignorName.trim() && form.consigneeName.trim() && form.fromLocation.trim() && form.toLocation.trim())}>
        {truck?.category === "local" && localBack.length > 0 && (
          <Field icon="pin" label="Return trip">
            <Select
              icon={<Route className="w-5 h-5 text-primary shrink-0" strokeWidth={2.2} />}
              value={String(onLocalBack?.id || "")}
              onChange={(id) => {
                const r = localBack.find((x) => String(x.id) === id);
                const places = onCard(formRef.current, r, card.current);
                card.current = { ...cardNames(r), trip: true };
                hand.current.add("fromLocation").add("toLocation");
                setForm((f) => ({ ...f, ...places }));
              }}
              placeholder="Pick the return trip"
              options={localBack.map((r) => ({ value: String(r.id), label: `${routeLabel(r)} (Return Trip)` }))}
            />
          </Field>
        )}
        <div className="grid grid-cols-[1fr_auto_1fr] gap-2 md:gap-md items-end">
          <Field icon="pin" label="From" ai={tag("fromLocation")}>
            <input {...box("fromLocation", { required: true, placeholder: "Enter place", ...cursor })} />
          </Field>
          <span className="w-9 h-9 mb-1.5 rounded-[999px] bg-primary-container text-primary flex items-center justify-center" aria-hidden="true">
            <ArrowRight className="w-[18px] h-[18px]" strokeWidth={2.4} />
          </span>
          <Field icon="pin" label="To" ai={tag("toLocation")}>
            <input {...box("toLocation", { required: true, placeholder: "Enter destination", ...cursor })} />
          </Field>
        </div>
        {(cardRoute || onLocalBack || form.fromPlace || form.toPlace) && <SmallPlaces form={form} set={set} ai={ai} />}
        <div className="grid grid-cols-1 md:grid-cols-2 gap-lg">
          <Party title="Sent by (Consignor)">
            <Field label="Company Name" ai={tag("consignorName")}>
              <input {...box("consignorName", { required: true, placeholder: "First company on the paper" })} />
            </Field>
            <Field label="Address" ai={tag("consignorAddress")}>
              <textarea {...box("consignorAddress", { rows: 3 })} />
            </Field>
            <Field label="GST No." ai={tag("consignorGstin")}>
              <input {...box("consignorGstin", { className: "input uppercase", maxLength: 15, placeholder: "15-digit GSTIN" })} />
            </Field>
          </Party>
          <Party title="Goes back to (Consignee)">
            <Field label="Company Name" ai={tag("consigneeName")}>
              <ClientCombobox
                value={form.consigneeName}
                onChange={(v) => set("consigneeName", v)}
                onPick={(c) => {
                  set("consigneeName", c.name);
                  setForm((f) => ({ ...f, consigneeAddress: c.address || "", consigneeGstin: c.gstin || "" }));
                }}
                clients={clients}
                required
              />
            </Field>
            <Field label="Address" ai={tag("consigneeAddress")}>
              <textarea {...box("consigneeAddress", { rows: 3 })} />
            </Field>
            <Field label="GST No." ai={tag("consigneeGstin")}>
              <input {...box("consigneeGstin", { className: "input uppercase", maxLength: 15, placeholder: "15-digit GSTIN" })} />
            </Field>
          </Party>
        </div>
        {showRoute && (
          <Field icon="pin" label="Route" sub="(for billing)">
            <Select
              icon={<Route className="w-5 h-5 text-primary shrink-0" strokeWidth={2.2} />}
              value={route === "none" ? "none" : routeId ? String(routeId) : ""}
              onChange={setRoute}
              placeholder="Pick the route"
              options={[{ value: "none", label: "Not on rate card", hint: "Office sets the route at billing" }, ...routes.map((r) => ({ value: String(r.id), label: routeLabel(r) }))]}
            />
          </Field>
        )}
      </Step>

      <Step n={4} title="Returnable Material" tag={tag("items") && <CheckTag />} done={items.some((i) => i.saidToContain.trim() && i.noOfPkgs)}>
        <div className="space-y-3">
          {items.map((r, n) => (
            <div key={n} className="grid grid-cols-[1fr_auto] sm:grid-cols-[1fr_120px_auto] gap-2 items-end border-b border-hairline pb-3 last:border-0">
              <label className="flex flex-col gap-1 min-w-0 col-span-2 sm:col-span-1">
                <span className="text-[12px] font-medium text-on-surface-variant">Material {n + 1}</span>
                <input className="input" value={r.saidToContain} onChange={setItem(n, "saidToContain")} placeholder="Pallet, ring, bag…" maxLength={200} required={n === 0} />
              </label>
              <label className="flex flex-col gap-1 min-w-0">
                <span className="text-[12px] font-medium text-on-surface-variant">Quantity (Nos)</span>
                <input className="input" inputMode="numeric" value={r.noOfPkgs} onChange={setItem(n, "noOfPkgs")} maxLength={10} required={Boolean(r.saidToContain.trim())} />
              </label>
              <button type="button" aria-label={`Remove material ${n + 1}`} onClick={() => setItems((x) => (x.length > 1 ? x.filter((_, i) => i !== n) : [emptyItem()]))} className="h-11 w-11 rounded-[999px] text-error flex items-center justify-center hover:bg-error/5">
                <Trash2 className="w-[18px] h-[18px]" />
              </button>
            </div>
          ))}
        </div>
        <div className="flex items-center justify-between gap-md flex-wrap">
          <button type="button" onClick={() => setItems((x) => [...x, emptyItem()])} className="inline-flex items-center gap-1.5 min-h-11 text-[15px] font-semibold text-primary">
            <Plus className="w-4 h-4" strokeWidth={2.6} /> Add material
          </button>
          <p className="text-[17px] font-extrabold text-ink-secondary">Total: {total.toLocaleString("en-IN")} Nos</p>
        </div>
        {paperTotal && paperTotal.n !== total && (
          <Warn>
            <p>The paper says TOTAL {paperTotal.n.toLocaleString("en-IN")}, but the lines add up to {total.toLocaleString("en-IN")}. Please check each quantity with the paper.</p>
          </Warn>
        )}
      </Step>

      <Step n={5} title="Other Details" done>
        <div className="grid grid-cols-1 md:grid-cols-2 gap-lg">
          <LrDate value={form.lrDate} onChange={(v) => set("lrDate", v)} />
          <Field label="Remarks">
            <input {...box("remarks", { maxLength: 200 })} />
          </Field>
        </div>
      </Step>

      <section className="bg-surface rounded-xl border border-hairline shadow-[0_12px_30px_-18px_rgb(4_20_92/0.5)] p-lg space-y-md">
        <dl className="grid grid-cols-2 md:grid-cols-4 gap-md text-[14px]">
          {[
            ["Truck", truck?.vehicle_no || "Not picked yet"],
            ["Driver", driverNow?.name || "—"],
            ["Doc No.", form.docNo || "—"],
            ["Route", `${form.fromLocation || "?"} → ${form.toLocation || "?"}`],
          ].map(([k, v]) => (
            <div key={k} className="min-w-0">
              <dt className="text-[12px] text-on-surface-variant">{k}</dt>
              <dd className="font-bold text-ink-secondary break-words">{v}</dd>
            </div>
          ))}
        </dl>
        {error && <p role="alert" className="text-error font-medium bg-error-container/40 px-md py-sm rounded-lg">{error}</p>}
        <div className="flex justify-end gap-md [&>button]:min-h-12">
          <button type="button" onClick={() => router.back()} className="px-xl py-md rounded-full border border-hairline text-on-surface-variant">
            Cancel
          </button>
          <button type="submit" disabled={saving} className="flex-1 sm:flex-none btn-blue px-xl py-md rounded-full font-bold disabled:opacity-60">
            {saving ? "Saving…" : "Create Lorry Receipt"}
          </button>
        </div>
      </section>
    </form>
  );
}

const Party = ({ title, children }) => (
  <div className="rounded-lg border border-hairline p-md space-y-md">
    <p className="text-[15px] font-bold text-ink-secondary">{title}</p>
    {children}
  </div>
);
const Warn = ({ children }) => (
  <div role="status" className="rounded-lg border border-amber-200 bg-amber-50 text-amber-900 px-4 py-3 text-[13.5px] font-medium flex gap-2.5">
    <TriangleAlert className="w-[18px] h-[18px] shrink-0 mt-px" aria-hidden="true" />
    <div className="space-y-1">{children}</div>
  </div>
);
