"use client";

import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { ArrowLeft, Camera, CheckCircle2, X, AlertTriangle, Receipt } from "lucide-react";
import { api } from "../lib/api";
import { litres } from "../components/DieselCard";
import { compressPhoto, DRIVER_PHOTO } from "../lib/image";
import { isDate, todayIST } from "../lib/papers";
import { FUELS, fuelQty, isCng, oddPrice } from "../lib/diesel";
import { FUEL_PROMPT, FUEL_SCHEMA, cleanFuel } from "../lib/scan-fuel.js";

const SCAN_PROMPT = FUEL_PROMPT;
const SCAN_SCHEMA = FUEL_SCHEMA;
const cleanScan = cleanFuel;

const blank = () => ({ client_id: crypto.randomUUID(), litres: "", amount: "", station_name: "", fuel_type: "", km_reading: "", logged_date: todayIST() });

export default function DriverFuel() {
  const router = useRouter();
  const [photo, setPhoto] = useState(null);
  const [scanning, setScanning] = useState(false);
  const [scan, setScan] = useState(null);
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);
  const [done, setDone] = useState(null); // what was saved
  const camRef = useRef(null);
  const [f, setF] = useState(blank);
  const [truck, setTruck] = useState(null);
  useEffect(() => { api.driver.me().then((d) => setTruck(d.vehicle)).catch(() => {}); }, []);
  const cngTruck = isCng(truck);
  const fuel = f.fuel_type || (cngTruck ? "CNG" : "Diesel"); // "" = the truck's own fuel
  const cng = fuel === "CNG";
  const qty = cng ? "kg" : "litres";
  const noQty = fuel !== "Petrol" && !(Number(f.litres) > 0);
  const typed = (k) => (e) => setF((x) => ({ ...x, [k]: e.target.value.replace(/[^\d.]/g, "") }));
  const set = (k) => (e) => setF((x) => ({ ...x, [k]: e.target.value }));

  async function loadPhoto(file) {
    setError("");
    try {
      const url = await compressPhoto(file, DRIVER_PHOTO);
      setPhoto(url);
      setScanning(true);
      try {
        const [head, data] = url.split(",");
        const result = await api.driver.scan("fuel", data, head.slice(5, head.indexOf(";")));
        if (!result.legible) { setError("Could not read the receipt."); setScanning(false); return; }
        setScan(result);
        if (result.amount) setF((x) => ({ ...x, amount: result.amount, litres: result.litres || "", station_name: result.stationName || "", fuel_type: FUELS.includes(result.fuelType) && !(cngTruck && result.fuelType === "Diesel") ? result.fuelType : "", logged_date: isDate(result.date) && result.date <= todayIST() ? result.date : x.logged_date }));
      } catch (e) { setError(e.message); }
      setScanning(false);
    } catch (e) { setError(e.message); setScanning(false); }
  }

  async function save() {
    setSaving(true);
    setError("");
    try {
      const saved = await api.driver.submitFuel({ ...f, fuel_type: fuel, receipt_photo: photo, litres: Number(f.litres) || null, amount: Number(f.amount) || null, km_reading: Number(f.km_reading) || null });
      const trips = await api.driver.diesel().catch(() => []);
      setDone({ ...saved, trip: saved.lr_id && trips.find((t) => t.id === saved.lr_id) });
    } catch (e) {
      // fetch throws TypeError when there's no network
      setError(e instanceof TypeError ? "No internet. Nothing is lost. Keep this page open and tap Save again when you get network." : e.message);
    }
    finally { setSaving(false); }
  }

  if (done) return <Done saved={done} onMore={() => { setDone(null); setPhoto(null); setScan(null); setF(blank()); }} />;

  return (
    <div className="min-h-[100dvh] bg-gradient-to-b from-[#eaf4f7] via-canvas-soft to-canvas-soft font-sans flex flex-col">
      <div className="w-full max-w-md mx-auto flex-1 flex flex-col">
        <header className="sticky top-0 z-10 px-3 pt-[max(10px,env(safe-area-inset-top))] pb-2 bg-[#eaf4f7]/90 backdrop-blur">
          <div className="flex items-center gap-2 h-11">
            <button onClick={() => router.back()} aria-label="Back" className="w-10 h-10 rounded-xl flex items-center justify-center text-ink-secondary active:bg-white"><ArrowLeft className="w-5 h-5" /></button>
            <p className="flex-1 text-[16px] font-bold text-ink-secondary">{cngTruck ? "CNG" : "Fuel"} Receipt</p>
          </div>
        </header>
        <div className="flex-1 px-5 pt-3 pb-28 space-y-4 anim-in">
          <p className="text-[13.5px] text-ink-mute">Take a photo of the {cngTruck ? "CNG" : "pump"} receipt.</p>

          {!photo ? (
            <div className="space-y-3">
              <button onClick={() => camRef.current?.click()} className="w-full rounded-3xl border-2 border-dashed border-primary/35 bg-gradient-to-br from-[#eef8fb] to-white p-6 flex flex-col items-center gap-3">
                <span className="w-16 h-16 rounded-2xl bg-primary text-white flex items-center justify-center shadow-lg"><Camera className="w-7 h-7" /></span>
                <span className="text-[16px] font-bold text-ink-secondary">Take {cngTruck ? "CNG" : "fuel"} receipt photo</span>
                <span className="text-[12.5px] text-ink-mute">Pump slip, card receipt — any format</span>
              </button>
            </div>
          ) : (
            <div className="space-y-4">
              <div className="relative rounded-3xl overflow-hidden bg-[#0f2a35] shadow-lg">
                <img src={photo} alt="Fuel receipt" className={`w-full max-h-[34vh] object-contain transition ${scanning ? "opacity-70" : ""}`} />
                {scanning && (
                  <>
                    <div className="absolute inset-x-0 h-24 anim-scan bg-gradient-to-b from-transparent via-[#5eead4]/45 to-transparent" />
                    <span className="absolute bottom-3 left-1/2 -translate-x-1/2 h-9 px-4 rounded-[999px] bg-black/60 backdrop-blur text-white text-[13px] font-semibold">Reading receipt…</span>
                  </>
                )}
              </div>
              {scan?.duplicate && <Warn>This receipt may already be saved.</Warn>}

              <div className="grid grid-cols-2 gap-2.5">
                <Field label="Date"><input type="date" max={todayIST()} className="input" value={f.logged_date} onChange={set("logged_date")} /></Field>
                <Field label="Fuel"><select className="input" value={fuel} onChange={set("fuel_type")}>{(cngTruck ? ["CNG", "Petrol"] : FUELS).map((x) => <option key={x}>{x}</option>)}</select></Field>
                <Field label="Amount (₹) *"><input inputMode="decimal" className="input" value={f.amount} onChange={typed("amount")} placeholder="0" /></Field>
                <Field label={cng ? "Kg *" : fuel === "Diesel" ? "Litres *" : "Litres"}><input inputMode="decimal" className="input" value={f.litres} onChange={typed("litres")} placeholder="0" /></Field>
                <Field label="Station" wide><input className="input" value={f.station_name} onChange={set("station_name")} placeholder="Pump name" /></Field>
                <Field label="KM Reading"><input inputMode="numeric" className="input" value={f.km_reading} onChange={set("km_reading")} placeholder="Odometer" /></Field>
              </div>
              {oddPrice({ litres: Number(f.litres), amount: Number(f.amount), fuel_type: fuel }) && fuel !== "Petrol" && <Warn>Please check the {qty} and the amount once.</Warn>}
              <div className="flex justify-end">
                <button onClick={save} disabled={saving || scanning || !f.amount || noQty} className="w-full sm:w-auto h-14 px-8 rounded-2xl bg-gradient-to-r from-emerald-500 to-emerald-600 text-white text-[16px] font-bold shadow-lg shadow-emerald-500/30 disabled:opacity-50">
                  {saving ? "Saving…" : scanning ? "Reading receipt…" : !f.amount ? "Enter the amount" : noQty ? `Enter the ${qty}` : "Save Receipt"}
                </button>
              </div>
            </div>
          )}
          {error && <Warn>{error}</Warn>}
          <input ref={camRef} type="file" accept="image/*" capture="environment" hidden onChange={(e) => e.target.files[0] && loadPhoto(e.target.files[0])} />
        </div>
      </div>
    </div>
  );
}

function Field({ label, wide, children }) {
  return (
    <label className={`rounded-2xl bg-white border border-hairline px-3.5 py-2.5 focus-within:border-primary ${wide ? "col-span-2" : ""}`}>
      <span className="block text-[10.5px] font-bold uppercase tracking-[0.1em] text-ink-mute mb-0.5">{label}</span>
      {children}
    </label>
  );
}

function Warn({ children }) {
  return <p className="flex gap-2 rounded-2xl px-4 py-3 text-[13px] font-medium bg-[#fde8e8] text-[#991b1b]"><AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" /> {children}</p>;
}

function Done({ saved, onMore }) {
  const router = useRouter();
  const t = saved.trip;
  return (
    <div className="min-h-[100dvh] flex flex-col items-center justify-center px-6 text-center">
      <span className="w-24 h-24 rounded-[999px] bg-gradient-to-br from-emerald-400 to-emerald-600 text-white flex items-center justify-center shadow-xl"><CheckCircle2 className="w-12 h-12" strokeWidth={3} /></span>
      <p className="mt-6 text-[13px] font-bold uppercase tracking-[0.16em] text-emerald-600">{isCng(saved) && "CNG "}Receipt saved</p>
      {isCng(saved) && (
        <>
          <p className="mt-2 text-[34px] font-extrabold leading-tight text-ink-secondary">{fuelQty(saved)}</p>
          <p className="text-[16px] text-ink-mute">₹{Number(saved.amount).toLocaleString("en-IN")}</p>
        </>
      )}
      {t && (
        <>
          <p className="mt-3 text-[14px] text-ink-mute">{saved.litres} L taken off your trip to {t.to_location}</p>
          <p className={`mt-2 text-[34px] font-extrabold leading-tight ${t.left < 0 ? "text-[#b91c1c]" : "text-ink-secondary"}`}>{litres(Math.abs(t.left))} {t.left < 0 ? "extra" : "left"}</p>
          <p className="text-[14px] text-ink-mute">out of {litres(t.litres)}</p>
        </>
      )}
      <div className="flex gap-3 mt-8 w-full max-w-sm">
        <button onClick={onMore} className="flex-1 h-12 rounded-2xl bg-primary text-white font-bold flex items-center justify-center gap-2 shadow-lg">Add another</button>
        <button onClick={() => router.push("/driver")} className="flex-1 h-12 rounded-2xl bg-white border border-hairline text-ink-secondary font-bold">Home</button>
      </div>
    </div>
  );
}
