"use client";

import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { ArrowLeft, Camera, CheckCircle2, X, AlertTriangle } from "lucide-react";
import { api } from "../lib/api";
import { compressPhoto } from "../lib/image";
import { todayIST } from "../lib/papers";
import { askConfirm } from "../components/confirm";

const BIG_JUMP = 2000; // km since the last reading: probably a misread photo, so ask first

export default function DriverKm() {
  const router = useRouter();
  const [photo, setPhoto] = useState(null);
  const [scanning, setScanning] = useState(false);
  const [scan, setScan] = useState(null);
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);
  const [done, setDone] = useState(false);
  const camRef = useRef(null);
  const [f, setF] = useState({ km_reading: "", reading_date: todayIST() });
  const set = (k) => (e) => setF((x) => ({ ...x, [k]: e.target.value }));

  const [last, setLast] = useState(null); // the truck's last reading
  useEffect(() => { api.driver.me().then((d) => setLast(d.km)).catch(() => {}); }, [done]);
  const tooLow = !!last && f.km_reading !== "" && Number(f.km_reading) <= last.km_reading;

  async function loadPhoto(file) {
    setError("");
    try {
      const url = await compressPhoto(file, { maxSide: 1600, maxBytes: 340_000 });
      setPhoto(url);
      setScanning(true);
      try {
        const [head, data] = url.split(",");
        const result = await api.driver.scan("odo", data, head.slice(5, head.indexOf(";")));
        if (result.kmReading) setF((x) => ({ ...x, km_reading: result.kmReading }));
        setScan(result);
      } catch {}
      setScanning(false);
    } catch (e) { setError(e.message); setScanning(false); }
  }

  async function save() {
    const added = last ? Number(f.km_reading) - last.km_reading : 0;
    if (added > BIG_JUMP && !(await askConfirm(`This is ${added.toLocaleString("en-IN")} km more than the last reading. Is ${Number(f.km_reading).toLocaleString("en-IN")} km correct?`, { okLabel: "Yes, save" }))) return;
    setSaving(true);
    setError("");
    try {
      await api.driver.submitKm({ ...f, photo: photo || null, km_reading: Number(f.km_reading) });
      setDone(true);
    } catch (e) { setError(e.message); }
    finally { setSaving(false); }
  }

  if (done) return <Done onMore={() => { setDone(false); setPhoto(null); setScan(null); setF({ km_reading: "", reading_date: todayIST() }); }} />;

  return (
    <div className="min-h-[100dvh] bg-gradient-to-b from-[#eaf4f7] via-canvas-soft to-canvas-soft font-sans flex flex-col">
      <div className="w-full max-w-md mx-auto flex-1 flex flex-col">
        <header className="sticky top-0 z-10 px-3 pt-[max(10px,env(safe-area-inset-top))] pb-2 bg-[#eaf4f7]/90 backdrop-blur">
          <div className="flex items-center gap-2 h-11">
            <button onClick={() => router.back()} className="w-10 h-10 rounded-xl flex items-center justify-center text-ink-secondary active:bg-white"><ArrowLeft className="w-5 h-5" /></button>
            <p className="flex-1 text-[16px] font-bold text-ink-secondary">Daily KM Reading</p>
          </div>
        </header>
        <div className="flex-1 px-5 pt-3 pb-28 space-y-4 anim-in">
          <p className="text-[13.5px] text-ink-mute">Take a photo of the odometer. The km reading will be filled automatically.</p>

          {!photo ? (
            <button onClick={() => camRef.current?.click()} className="w-full rounded-3xl border-2 border-dashed border-teal-300 bg-gradient-to-br from-[#e3f2f6] to-white p-6 flex flex-col items-center gap-3">
              <span className="w-16 h-16 rounded-2xl bg-teal-100 text-teal-600 flex items-center justify-center"><Camera className="w-7 h-7" /></span>
              <span className="text-[16px] font-bold text-ink-secondary">Take odometer photo</span>
            </button>
          ) : (
            <div className="space-y-4">
              <div className="relative rounded-3xl overflow-hidden bg-[#0f2a35] shadow-lg">
                <img src={photo} alt="Odometer" className={`w-full max-h-[34vh] object-contain ${scanning ? "opacity-70" : ""}`} />
                {scanning && <span className="absolute bottom-3 left-1/2 -translate-x-1/2 h-9 px-4 rounded-[999px] bg-black/60 backdrop-blur text-white text-[13px] font-semibold">Reading km…</span>}
              </div>
              <div className="grid grid-cols-2 gap-2.5">
                <label className="col-span-2 rounded-2xl bg-white border border-hairline px-3.5 py-2.5">
                  <span className="block text-[10.5px] font-bold uppercase tracking-[0.1em] text-ink-mute mb-0.5">KM Reading *</span>
                  <input inputMode="numeric" className="input text-[28px] font-extrabold" value={f.km_reading} onChange={set("km_reading")} placeholder="0" />
                  {scan?.kmReading && <p className="text-[11px] text-emerald-600 mt-0.5">Read from photo: {Number(scan.kmReading).toLocaleString("en-IN")} km</p>}
                  {last && (
                    <p className={`text-[12.5px] mt-1 font-semibold ${tooLow ? "text-[#b91c1c]" : "text-ink-mute"}`}>
                      {tooLow ? "KM must be more than the last reading: " : "Last reading: "}
                      {last.km_reading.toLocaleString("en-IN")} km
                    </p>
                  )}
                </label>
                <label className="rounded-2xl bg-white border border-hairline px-3.5 py-2.5">
                  <span className="block text-[10.5px] font-bold uppercase tracking-[0.1em] text-ink-mute mb-0.5">Date</span>
                  <input type="date" className="input" min={last?.reading_date} max={todayIST()} value={f.reading_date} onChange={set("reading_date")} />
                </label>
              </div>
              <div className="flex justify-end">
                <button onClick={save} disabled={saving || scanning || !f.km_reading || tooLow} className="w-full sm:w-auto h-14 px-8 rounded-2xl bg-gradient-to-r from-teal-500 to-teal-600 text-white text-[16px] font-bold shadow-lg disabled:opacity-50">
                  {saving ? "Saving…" : "Save KM"}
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

function Warn({ children }) {
  return <p className="flex gap-2 rounded-2xl px-4 py-3 text-[13px] font-medium bg-[#fde8e8] text-[#991b1c]"><AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" /> {children}</p>;
}

function Done({ onMore }) {
  return (
    <div className="min-h-[100dvh] flex flex-col items-center justify-center px-6 text-center">
      <span className="w-24 h-24 rounded-[999px] bg-gradient-to-br from-emerald-400 to-emerald-600 text-white flex items-center justify-center shadow-xl"><CheckCircle2 className="w-12 h-12" strokeWidth={3} /></span>
      <p className="mt-6 text-[13px] font-bold uppercase tracking-[0.16em] text-emerald-600">KM saved</p>
      <div className="flex gap-3 mt-8 w-full max-w-sm">
        <button onClick={onMore} className="flex-1 h-12 rounded-2xl bg-primary text-white font-bold">Add another</button>
        <button onClick={() => window.history.back()} className="flex-1 h-12 rounded-2xl bg-white border border-hairline text-ink-secondary font-bold">Go back</button>
      </div>
    </div>
  );
}
