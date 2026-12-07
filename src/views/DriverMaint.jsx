"use client";

import { useEffect, useRef, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { ArrowLeft, Camera, CheckCircle2, X, AlertTriangle, Wrench } from "lucide-react";
import { api } from "../lib/api";
import { compressPhoto } from "../lib/image";
import { todayIST } from "../lib/papers";
import { CLAIM_KINDS } from "../lib/claims";
import DriverClaim from "./DriverClaim";

const TABS = [{ key: "part", label: "Part" }, ...CLAIM_KINDS];

export default function DriverMaint() {
  const router = useRouter();
  const asked = useSearchParams().get("tab");
  const [tab, setTab] = useState(TABS.some((t) => t.key === asked) ? asked : "part");
  const camRef = useRef(null);
  const [parts, setParts] = useState([]);
  const [photo, setPhoto] = useState(null);
  const [scanning, setScanning] = useState(false);
  const [scan, setScan] = useState(null);
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);
  const [done, setDone] = useState(false);
  const [f, setF] = useState({ part_id: "", tyre_no: "", km_at_change: "", changed_date: todayIST(), driver_note: "" });
  const set = (k) => (e) => setF((x) => ({ ...x, [k]: e.target.value }));

  useEffect(() => { api.maintenance.parts().then(setParts).catch(() => {}); }, []);

  async function loadPhoto(file) {
    setError("");
    try {
      const url = await compressPhoto(file, { maxSide: 1600, maxBytes: 340_000 });
      setPhoto(url);
      setScanning(true);
      try {
        const [head, data] = url.split(",");
        const result = await api.driver.scan("tyre", data, head.slice(5, head.indexOf(";")));
        if (result.tyreNo) setF((x) => ({ ...x, tyre_no: result.tyreNo }));
        setScan(result);
      } catch {}
      setScanning(false);
    } catch (e) { setError(e.message); setScanning(false); }
  }

  const chosenPart = parts.find((p) => String(p.id) === String(f.part_id));
  const needsTyre = chosenPart?.requires_tyre_no;

  async function save() {
    setSaving(true);
    setError("");
    try {
      await api.driver.submitMaintenance({ ...f, photo, part_id: Number(f.part_id), km_at_change: Number(f.km_at_change) });
      setDone(true);
    } catch (e) { setError(e.message); }
    finally { setSaving(false); }
  }

  if (done) return <Done onMore={() => { setDone(false); setPhoto(null); setScan(null); setF({ part_id: "", tyre_no: "", km_at_change: "", changed_date: todayIST(), driver_note: "" }); }} />;

  return (
    <div className="min-h-[100dvh] bg-gradient-to-b from-[#eaf4f7] via-canvas-soft to-canvas-soft font-sans flex flex-col">
      <div className="w-full max-w-md mx-auto flex-1 flex flex-col">
        <header className="sticky top-0 z-10 px-3 pt-[max(10px,env(safe-area-inset-top))] pb-2 bg-[#eaf4f7]/90 backdrop-blur">
          <div className="flex items-center gap-2 h-11">
            <button onClick={() => router.back()} className="w-10 h-10 rounded-xl flex items-center justify-center text-ink-secondary active:bg-white"><ArrowLeft className="w-5 h-5" /></button>
            <p className="flex-1 text-[16px] font-bold text-ink-secondary">Maintenance</p>
          </div>
          <nav className="grid grid-cols-4 gap-1 p-1 mt-1 rounded-xl bg-white border border-hairline">
            {TABS.map((t) => (
              <button key={t.key} onClick={() => setTab(t.key)} aria-pressed={tab === t.key} className={`h-11 rounded-lg text-[13px] font-bold ${tab === t.key ? "bg-primary text-white" : "text-ink-secondary"}`}>{t.label}</button>
            ))}
          </nav>
        </header>
        <div className="flex-1 px-5 pt-3 pb-28 space-y-4 anim-in">
          {tab !== "part" ? <DriverClaim kind={tab} /> : <>
          <p className="text-[13.5px] text-ink-mute">Take a photo of the replaced part / tyre. {needsTyre && "Enter the tyre number."}</p>

          {!photo ? (
            <button onClick={() => camRef.current?.click()} className="w-full rounded-3xl border-2 border-dashed border-purple-300 bg-gradient-to-br from-[#f5f0ff] to-white p-6 flex flex-col items-center gap-3">
              <span className="w-16 h-16 rounded-2xl bg-purple-100 text-purple-600 flex items-center justify-center"><Camera className="w-7 h-7" /></span>
              <span className="text-[16px] font-bold text-ink-secondary">Take part / tyre photo</span>
              <span className="text-[12.5px] text-ink-mute">Tyre number will be read automatically</span>
            </button>
          ) : (
            <div className="space-y-4">
              <div className="relative rounded-3xl overflow-hidden bg-[#0f2a35] shadow-lg">
                <img src={photo} alt="Part photo" className={`w-full max-h-[34vh] object-contain ${scanning ? "opacity-70" : ""}`} />
                {scanning && <span className="absolute bottom-3 left-1/2 -translate-x-1/2 h-9 px-4 rounded-[999px] bg-black/60 backdrop-blur text-white text-[13px] font-semibold">Reading tyre number…</span>}
              </div>
              <div className="grid grid-cols-1 gap-2.5">
                <label className="block rounded-2xl bg-white border border-hairline px-3.5 py-2.5">
                  <span className="block text-[10.5px] font-bold uppercase tracking-[0.1em] text-ink-mute mb-0.5">Part changed *</span>
                  <select className="input" value={f.part_id} onChange={set("part_id")} required>
                    <option value="">Tap to pick</option>
                    {parts.map((p) => <option key={p.id} value={p.id}>{p.name} (every {p.change_km.toLocaleString("en-IN")} km)</option>)}
                  </select>
                </label>
                {needsTyre && (
                  <label className="block rounded-2xl bg-white border border-hairline px-3.5 py-2.5">
                    <span className="block text-[10.5px] font-bold uppercase tracking-[0.1em] text-ink-mute mb-0.5">Tyre Number *</span>
                    <input className="input" value={f.tyre_no} onChange={set("tyre_no")} placeholder="DOT code from tyre" required={!!needsTyre} />
                    {scan?.tyreNo && <p className="text-[11px] text-emerald-600 mt-0.5">Read from photo: {scan.tyreNo}</p>}
                  </label>
                )}
                <Field label="KM at change"><input inputMode="numeric" className="input" value={f.km_at_change} onChange={set("km_at_change")} placeholder="Odometer reading" /></Field>
                <Field label="Date"><input type="date" className="input" value={f.changed_date} onChange={set("changed_date")} /></Field>
                <Field label="Note (optional)" wide><input className="input" value={f.driver_note} onChange={set("driver_note")} placeholder="Any remark" /></Field>
              </div>
              <div className="flex justify-end">
                <button onClick={save} disabled={saving || !f.part_id || !f.km_at_change} className="w-full sm:w-auto h-14 px-8 rounded-2xl bg-gradient-to-r from-purple-500 to-purple-600 text-white text-[16px] font-bold shadow-lg disabled:opacity-50">
                  {saving ? "Saving…" : "Save Change"}
                </button>
              </div>
            </div>
          )}
          {error && <Warn>{error}</Warn>}
          <input ref={camRef} type="file" accept="image/*" capture="environment" hidden onChange={(e) => e.target.files[0] && loadPhoto(e.target.files[0])} />
          </>}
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
  return <p className="flex gap-2 rounded-2xl px-4 py-3 text-[13px] font-medium bg-[#fde8e8] text-[#991b1c]"><AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" /> {children}</p>;
}

function Done({ onMore }) {
  return (
    <div className="min-h-[100dvh] flex flex-col items-center justify-center px-6 text-center">
      <span className="w-24 h-24 rounded-[999px] bg-gradient-to-br from-emerald-400 to-emerald-600 text-white flex items-center justify-center shadow-xl"><CheckCircle2 className="w-12 h-12" strokeWidth={3} /></span>
      <p className="mt-6 text-[13px] font-bold uppercase tracking-[0.16em] text-emerald-600">Change recorded</p>
      <div className="flex gap-3 mt-8 w-full max-w-sm">
        <button onClick={onMore} className="flex-1 h-12 rounded-2xl bg-primary text-white font-bold">Report another</button>
        <button onClick={() => window.history.back()} className="flex-1 h-12 rounded-2xl bg-white border border-hairline text-ink-secondary font-bold">Go back</button>
      </div>
    </div>
  );
}
