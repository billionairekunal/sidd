"use client";

// New LR for a transporter's own login (filled by their driver on a phone): company on top,
// trucks and trips as big buttons, then only what the LR needs.
import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { Truck, Route } from "lucide-react";
import { api } from "../lib/api";
import { no12Props } from "../lib/lrFields";
import Skeleton from "../components/Skeleton";
import OfficeHeader from "../components/OfficeHeader";
import ScanLR from "../components/ScanLR";
import { UNIT_LABEL, tripLabel } from "../lib/transporters";
import { axleOf } from "../lib/billing";

const today = () => {
  const d = new Date();
  return new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 10);
};
// "Kalyani" → the saved client "Kalyani Maxion Wheels" (with address and GST), else the place itself.
const firstWord = (s) => String(s || "").trim().split(/\s+/)[0].toLowerCase();
const plate = (s) => String(s || "").toUpperCase().replace(/[^A-Z0-9]/g, "");
const num = (v) => Number(String(v ?? "").replace(/,/g, "")) || 0;
// Trips a truck may run: Line trips are for SXL or MXL trucks (axle), others for any truck.
const fits = (r, truck) => !r.axle || (truck && axleOf(truck.vehicle_type) === r.axle);
const payHint = (r) =>
  r.pay_rate == null
    ? `Paid ${UNIT_LABEL[r.unit]}`
    : !(r.pay_rate > 0)
      ? "Rate: the office will fill it"
    : r.slab_kg != null
      ? `₹${r.pay_rate} up to ${r.slab_kg / 1000} t · ₹${r.pay_rate_above} above`
      : `₹${r.pay_rate} ${UNIT_LABEL[r.unit]}`;
const party = (place, clients) => {
  const c = clients.find((x) => firstWord(x.name) === firstWord(place));
  return c ? { name: c.name, address: c.address || "", gstin: c.gstin || "" } : { name: place, address: "", gstin: "" };
};

export default function TransporterLR() {
  const router = useRouter();
  const [t, setT] = useState(null);
  const [clients, setClients] = useState([]);
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);
  const [photos, setPhotos] = useState([]); // scanned photos, saved with the LR
  const [scanNote, setScanNote] = useState(null);
  const [f, setF] = useState({
    vehicleId: "", rateId: "", lrDate: today(), consignor: "", consignee: "",
    invoiceNo: "", ewayBillNo: "", saidToContain: "", noOfPkgs: "", weightKg: "",
  });
  const set = (k) => (e) => setF((x) => ({ ...x, [k]: e.target.value }));

  useEffect(() => {
    Promise.all([api.transporters.list(), api.clients.list()])
      .then(([list, cl]) => {
        const mine = list[0];
        setT(mine || false);
        setClients(cl);
        if (!mine) return;
        // One truck → picked; then its only trip → picked.
        const truck = mine.vehicles.length === 1 ? mine.vehicles[0] : null;
        // Trips depend on the truck size: none is picked before the truck.
        const ok = truck || !mine.rates.some((r) => r.axle) ? mine.rates.filter((r) => fits(r, truck)) : [];
        setF((x) => ({
          ...x,
          vehicleId: truck ? String(truck.id) : "",
          ...(ok.length === 1 ? tripFields(ok[0], cl) : {}),
        }));
      })
      .catch((e) => setError(e.message));
  }, []);

  // The trip's client (Billing bills it) is the consignor; else the From place's client.
  const tripFields = (r, cl = clients) => ({
    rateId: String(r.id),
    consignor: r.client_name || party(r.from_location, cl).name,
    consignee: party(r.to_location, cl).name,
  });
  const trip = t?.rates.find((r) => String(r.id) === f.rateId);
  const truck = t?.vehicles.find((v) => String(v.id) === f.vehicleId);
  const trips = t ? t.rates.filter((r) => fits(r, truck)) : [];
  const needsTruck = t?.rates.some((r) => r.axle) && !truck;
  const perTon = trip?.unit === "ton" || trip?.slab_kg != null; // weight needed
  function pickTruck(v) {
    // A trip for the other truck size is dropped.
    setF((x) => {
      const cur = t.rates.find((r) => String(r.id) === x.rateId);
      return { ...x, vehicleId: String(v.id), ...(cur && !fits(cur, v) ? { rateId: "" } : {}) };
    });
  }

  // Photo of the tax invoice / LR: photo 1 fills the form, later photos (more invoices on the
  // same truck) add their invoice no., pieces and weight.
  function applyScan({ legible, fields, items }, index = 0) {
    const first = index === 0;
    const lines = items || [];
    const invoices = [...new Set([fields.invoiceNo, ...lines.map((i) => i.invoiceNo)].map((x) => String(x || "").trim()).filter(Boolean))];
    const weight = lines.reduce((s, i) => s + num(i.weightKg), 0);
    const pcs = lines.reduce((s, i) => s + num(i.noOfPkgs), 0);
    const material = [...new Set(lines.map((i) => String(i.saidToContain || "").trim()).filter(Boolean))].join(", ");
    const truck = fields.vehicleNo && t.vehicles.find((v) => plate(v.vehicle_no) === plate(fields.vehicleNo));
    const got = [
      truck && "Truck", first && fields.lrDate && "Date", invoices.length && "Invoice No.", fields.ewayBillNo && "E-way Bill",
      fields.consignorName && "From company", fields.consigneeName && "To company", material && "Material", pcs && "Pieces", weight && "Weight",
    ].filter(Boolean);
    setF((x) => {
      const n = { ...x };
      const put = (k, v) => { if (v && (first || !String(x[k]).trim())) { n[k] = v; } };
      const add = (k, v) => { if (v) { n[k] = first || !x[k] ? String(v) : String(Math.round((num(x[k]) + v) * 1000) / 1000); } };
      if (truck) {
        n.vehicleId = String(truck.id);
        const cur = t.rates.find((r) => String(r.id) === x.rateId);
        if (cur && !fits(cur, truck)) n.rateId = "";
      }
      if (first) put("lrDate", fields.lrDate);
      if (invoices.length) {
        n.invoiceNo = first ? invoices.join(", ") : [...new Set([...x.invoiceNo.split(/,\s*/).filter(Boolean), ...invoices])].join(", ");
      }
      put("ewayBillNo", fields.ewayBillNo);
      put("consignor", fields.consignorName && party(fields.consignorName, clients).name);
      put("consignee", fields.consigneeName && party(fields.consigneeName, clients).name);
      put("saidToContain", material);
      add("noOfPkgs", pcs);
      add("weightKg", weight);
      return n;
    });
    setScanNote({
      legible,
      got,
      truck: fields.vehicleNo && !truck ? `Truck "${fields.vehicleNo}" isn't one of your trucks — tap your truck above.` : "",
      photo: index + 1,
    });
  }

  async function save(e) {
    e.preventDefault();
    setError("");
    if (!f.vehicleId) return setError("Tap your truck number.");
    if (!trip) return setError("Tap the trip.");
    if (!f.consignor.trim() || !f.consignee.trim()) return setError("Fill From company and To company.");
    if (!fits(trip, truck)) return setError("This trip is not for this truck — tap the trip again.");
    if (perTon && !(Number(f.weightKg) > 0)) return setError("This trip is paid by weight — fill the Weight (Kg).");
    const from = party(f.consignor, clients);
    const to = party(f.consignee, clients);
    setSaving(true);
    try {
      const lr = await api.lrs.create({
        category: "transporter",
        transporterRateId: Number(f.rateId),
        vehicleId: Number(f.vehicleId),
        lrDate: f.lrDate,
        consignorName: f.consignor.trim(),
        consignorAddress: from.name === f.consignor.trim() ? from.address : "",
        consignorGstin: from.name === f.consignor.trim() ? from.gstin : "",
        consigneeName: f.consignee.trim(),
        consigneeAddress: to.name === f.consignee.trim() ? to.address : "",
        consigneeGstin: to.name === f.consignee.trim() ? to.gstin : "",
        fromLocation: trip.from_location,
        toLocation: trip.to_location,
        ewayBillNo: f.ewayBillNo.trim(),
        amount: 0,
        photos: photos.map((p) => p.src),
        items: [{ noOfPkgs: f.noOfPkgs, saidToContain: f.saidToContain, weightKg: f.weightKg, invoiceNo: f.invoiceNo.trim() }],
      });
      router.push(`/lrs/${lr.id}/invoice`);
    } catch (err) {
      setError(err.message);
      setSaving(false);
    }
  }

  return (
    <div className="flex-1 flex flex-col">
      <OfficeHeader />
      <div className="p-lg md:p-xxl max-w-2xl w-full space-y-lg">
        {t === null && !error && <Skeleton />}
        {t === false && <p className="text-error">This login isn't linked to a transporter. Please call the Siddheshwar office.</p>}
        {t && (
          <>
            <header className="rounded-xl bg-[#7e22ce] text-white px-lg py-md">
              <p className="text-[12px] uppercase tracking-wide opacity-80">New Lorry Receipt</p>
              <h1 className="text-2xl font-bold leading-tight">{t.name}</h1>
              {t.owner_name && <p className="text-sm opacity-90">{t.owner_name}</p>}
            </header>

            <ScanLR photos={photos} setPhotos={setPhotos} onResult={applyScan} />
            {scanNote && (
              <div className={`rounded-lg border px-md py-sm text-[13px] ${scanNote.legible && scanNote.got.length ? "border-amber-200 bg-amber-50 text-amber-900" : "border-[#f8d4d4] bg-[#fdf2f2] text-[#991b1b]"}`}>
                <p className="font-semibold">
                  {!scanNote.legible
                    ? "The photo was hard to read. Please take it again in good light."
                    : scanNote.got.length
                      ? `Filled from ${scanNote.photo > 1 ? `photo ${scanNote.photo}` : "the photo"}: ${scanNote.got.join(", ")}. Please check before saving.`
                      : "Couldn't find LR details in this photo. Please fill by hand."}
                </p>
                {scanNote.truck && <p>{scanNote.truck}</p>}
              </div>
            )}

            <form onSubmit={save} className="space-y-lg">
              <Step n="1" title="Your truck">
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-sm">
                  {t.vehicles.map((v) => (
                    <Pick key={v.id} on={f.vehicleId === String(v.id)} onClick={() => pickTruck(v)}>
                      <Truck className="w-5 h-5 shrink-0" />
                      <span className="text-lg font-bold tracking-wide">{v.vehicle_no}</span>
                      {v.vehicle_type && <span className="ml-auto text-[12px] font-bold opacity-80">{v.vehicle_type}</span>}
                    </Pick>
                  ))}
                </div>
              </Step>

              <Step n="2" title="Trip">
                <div className="grid grid-cols-1 gap-sm">
                  {needsTruck && <p className="text-sm text-on-surface-variant">Tap your truck first — trips depend on SXL / MXL.</p>}
                  {!needsTruck && !trips.length && <p className="text-sm text-error">No trips for this truck. Please call the Siddheshwar office.</p>}
                  {!needsTruck && trips.map((r) => (
                    <Pick key={r.id} on={f.rateId === String(r.id)} onClick={() => setF((x) => ({ ...x, ...tripFields(r) }))}>
                      <Route className="w-5 h-5 shrink-0" />
                      <span className="min-w-0">
                        <span className="block text-base font-bold">{tripLabel(r)}</span>
                        <span className="block text-[12px] opacity-80">
                          {payHint(r)}
                        </span>
                      </span>
                    </Pick>
                  ))}
                </div>
              </Step>

              <Step n="3" title="LR details">
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-md">
                  <In label="Date"><input type="date" className="input" value={f.lrDate} onChange={set("lrDate")} required /></In>
                  <In label="Invoice No."><input className="input" {...no12Props(f.invoiceNo, (v) => setF((x) => ({ ...x, invoiceNo: v })))} /></In>
                  <In label="From company (Consignor)"><input className="input" value={f.consignor} onChange={set("consignor")} /></In>
                  <In label="To company (Consignee)"><input className="input" value={f.consignee} onChange={set("consignee")} /></In>
                  <In label="Material"><input className="input" value={f.saidToContain} onChange={set("saidToContain")} placeholder="e.g. Coil" required /></In>
                  <In label="No. of pieces"><input className="input" inputMode="numeric" value={f.noOfPkgs} onChange={set("noOfPkgs")} /></In>
                  <In label={perTon ? "Weight (Kg) — needed" : "Weight (Kg)"}>
                    <input className="input" inputMode="decimal" value={f.weightKg} onChange={set("weightKg")} required={perTon} />
                  </In>
                  <In label="E-way Bill No."><input className="input" {...no12Props(f.ewayBillNo, (v) => setF((x) => ({ ...x, ewayBillNo: v })))} /></In>
                </div>
              </Step>

              {error && <p className="text-error bg-error-container/40 px-md py-sm rounded-lg">{error}</p>}
              <button
                type="submit"
                disabled={saving}
                className="w-full py-md rounded-full bg-primary hover:bg-primary-press text-on-primary text-lg font-semibold disabled:opacity-60"
              >
                {saving ? "Saving…" : "Create LR"}
              </button>
            </form>
          </>
        )}
        {error && !t && <p className="text-error">{error}</p>}
      </div>
    </div>
  );
}

function Step({ n, title, children }) {
  return (
    <section className="bg-surface rounded-xl border border-hairline p-lg space-y-md">
      <h2 className="text-base font-semibold text-ink-secondary flex items-center gap-sm">
        <span className="w-6 h-6 rounded-full bg-[#f3e8ff] text-[#7e22ce] text-[13px] font-bold flex items-center justify-center">{n}</span>
        {title}
      </h2>
      {children}
    </section>
  );
}

function Pick({ on, onClick, children }) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-pressed={on}
      className={`text-left rounded-xl border-2 px-md py-md flex items-center gap-md transition-colors ${
        on ? "border-[#7e22ce] bg-[#7e22ce] text-white" : "border-hairline bg-surface text-ink-secondary hover:border-[#7e22ce]"
      }`}
    >
      {children}
    </button>
  );
}

function In({ label, children }) {
  return (
    <label className="flex flex-col gap-xs text-sm">
      <span className="font-medium text-on-surface-variant">{label}</span>
      {children}
    </label>
  );
}
