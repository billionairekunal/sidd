"use client";

import "leaflet/dist/leaflet.css";
import { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { ExternalLink, MapPin, MapPinCheck, X } from "lucide-react";
import { api } from "../lib/api";
import { useAuth } from "../lib/AuthContext";
import { fmtDate, todayIST } from "../lib/papers";
import { askConfirm } from "./confirm";
import { Plate } from "../views/Fleet";

const ist = (sec) => new Date(sec * 1000 + 19_800_000).toISOString();
export const when = (sec) => `${fmtDate(ist(sec).slice(0, 10))}, ${new Date(sec * 1000).toLocaleTimeString("en-US", { timeZone: "Asia/Kolkata", hour: "numeric", minute: "2-digit" })}`;
export const stood = (sec) => (sec < 3600 ? `${Math.round(sec / 60)} min` : `${Math.floor(sec / 3600)} h ${Math.round((sec % 3600) / 60)} min`);
const btn = "h-10 px-4 rounded-lg text-[13.5px] font-semibold disabled:opacity-60";

// Office: trucks that reached the plant (by GPS), old LRs that are still open, and where the plants are. Shows nothing when there is nothing to do.
export default function Arrivals() {
  const [data, setData] = useState(null);
  const [setting, setSetting] = useState(null); // plant being put on the map
  const load = useCallback(() => api.arrivals().then(setData).catch(() => {}), []); // the page itself says when the internet is down
  useEffect(() => {
    load();
    const t = setInterval(() => !document.hidden && load(), 120_000);
    return () => clearInterval(t);
  }, [load]);
  if (!data) return null;
  const { reached, old, unknown, places } = data;
  if (!reached.length && !old.length && !unknown.length && !places.length) return null;

  return (
    <section aria-label="Arrivals" className="space-y-2">
      {reached.length > 0 && (
        <>
          <h2 className="text-[16px] font-bold text-ink-secondary">Reached ({reached.length})</h2>
          {reached.map((r) => <Row key={`${r.id}-${r.at}`} r={r} onDone={load} />)}
        </>
      )}
      <div className="flex flex-wrap gap-2 items-start">
        {old.length > 0 && (
          <Fold title={`Old LRs still open (${old.length})`}>{old.map((r) => <Row key={r.id} r={r} onDone={load} />)}</Fold>
        )}
        {(unknown.length > 0 || places.length > 0) && (
          <Fold title={unknown.length ? `Plants to set on the map (${unknown.length})` : "Plants on the map"}>
            {unknown.map((p) => (
              <Plant key={p.key} title={p.name} text={[p.consignee, p.address].filter(Boolean).join(", ")} label="Set place" onClick={() => setSetting(p)} />
            ))}
            {places.map((p) => <Plant key={p.key} title={p.name} label="Change" done onClick={() => setSetting({ ...p, start: p, pin: p })} />)}
          </Fold>
        )}
      </div>
      {setting && <PlacePicker plant={setting} onClose={() => setSetting(null)} onSaved={() => (setSetting(null), load())} />}
    </section>
  );
}

function Fold({ title, children }) {
  return (
    <details className="group bg-white rounded-xl border border-hairline open:w-full">
      <summary className="px-3 h-11 flex items-center text-[14px] font-semibold text-ink-secondary cursor-pointer">{title}</summary>
      <div className="p-3 pt-0 space-y-2">{children}</div>
    </details>
  );
}

function Plant({ title, text, label, done, onClick }) {
  return (
    <div className="flex items-center justify-between gap-3 rounded-lg border border-hairline p-3">
      <div className="min-w-0">
        <p className="text-[14px] font-semibold text-ink-secondary flex items-center gap-1.5">{done && <MapPinCheck className="w-4 h-4 text-emerald-600" />}{title}</p>
        {text && <p className="text-[13px] text-ink-mute line-clamp-2">{text}</p>}
      </div>
      <button onClick={onClick} className={`${btn} shrink-0 border border-hairline text-ink-secondary`}>{label}</button>
    </div>
  );
}

// One LR. With r.at the GPS saw the stop (r.sure: at the known plant; else only near the town, so we ask). Without: an old LR, the office types the day.
function Row({ r, onDone }) {
  const { user } = useAuth();
  const gps = !!r.at;
  const [on, setOn] = useState(gps ? ist(r.at).slice(0, 10) : "");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const run = async (fn) => {
    setBusy(true);
    setError("");
    try {
      await fn();
      await onDone();
    } catch (e) {
      setError(e.message);
    }
    setBusy(false);
  };
  const mark = async () => {
    if (!on) return setError("Choose the delivery date.");
    if (!(await askConfirm(`Mark LR ${r.lr_no} (${r.vehicle_no}, ${r.to}) as Delivered on ${fmtDate(on)}?`, { okLabel: "Mark Delivered", danger: false }))) return;
    run(async () => {
      await api.lrs.setStatus(r.id, "Delivered", `Delivery confirmed by ${user.name}${gps ? `. GPS: reached ${when(r.at)}` : ""}`, on);
      if (gps && !r.sure) await api.savePlace({ key: r.key, name: r.to, lat: r.lat, lng: r.lng }); // now we know this plant
    });
  };
  return (
    <div data-arrival={r.lr_no} className={`bg-white rounded-xl border p-3 flex flex-wrap items-center gap-3 ${gps ? "border-l-4 border-l-emerald-600 border-hairline" : "border-hairline"}`}>
      <div className="min-w-0 flex-1 basis-64">
        <p className="flex flex-wrap items-center gap-2 text-[14.5px] font-semibold text-ink-secondary">
          <Plate no={r.vehicle_no} small />
          {!gps ? <>To {r.to}</> : r.sure ? <>Reached {r.to}</> : <>Is this the {r.to} plant?</>}
        </p>
        <p className="text-[13px] text-ink-mute mt-1">
          <Link href={`/lrs/${r.id}`} className="font-semibold text-primary">LR {r.lr_no}</Link> of {fmtDate(r.lr_date)}
          {gps && <> · {when(r.at)} · stood {stood(r.till - r.at)}{r.left && ", then left"}</>}
        </p>
        {gps && !r.sure && (
          <a href={`https://www.google.com/maps/search/?api=1&query=${r.lat},${r.lng}`} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 text-[13px] font-semibold text-primary mt-0.5">
            <ExternalLink className="w-3.5 h-3.5" /> {r.near}, see it on the map
          </a>
        )}
        {error && <p role="alert" className="text-[13px] font-semibold text-error">{error}</p>}
      </div>
      <div className="flex flex-wrap items-center gap-2 w-full sm:w-auto">
        <input type="date" aria-label={`Delivery date of LR ${r.lr_no}`} value={on} min={String(r.lr_date).slice(0, 10)} max={todayIST()} onChange={(e) => (setOn(e.target.value), setError(""))} className="h-10 px-2 rounded-lg border border-hairline bg-white text-[14px]" />
        {gps && <button disabled={busy} onClick={() => run(() => api.notReached(r.id, r.at))} className={`${btn} border border-hairline text-ink-secondary`}>{r.sure ? "Not yet" : "No"}</button>}
        <button disabled={busy} onClick={mark} className={`${btn} flex-1 sm:flex-none whitespace-nowrap bg-emerald-600 text-white`}>{gps && !r.sure ? "Yes, delivered" : "Mark Delivered"}</button>
      </div>
    </div>
  );
}

// "13.0247, 80.0206" (Google Maps: hold on the place, copy) or a full Google Maps link.
export function readPlace(text) {
  const m = String(text).match(/!3d(-?\d+\.\d+)!4d(-?\d+\.\d+)/) || String(text).match(/(-?\d{1,2}\.\d{3,})\s*(?:,|%2C)\s*\+?(-?\d{1,3}\.\d{3,})/i);
  return m ? { lat: +m[1], lng: +m[2] } : null;
}

function PlacePicker({ plant, onClose, onSaved }) {
  const box = useRef(null), at = useRef({});
  const [pin, setPin] = useState(plant.pin ? { lat: plant.pin.lat, lng: plant.pin.lng } : null);
  const [text, setText] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    let gone = false;
    import("leaflet").then((m) => {
      if (gone) return;
      const L = m.default || m;
      const map = L.map(box.current).setView([plant.start.lat, plant.start.lng], plant.pin ? 15 : 12);
      map.attributionControl.setPrefix(false);
      L.tileLayer("https://tile.openstreetmap.org/{z}/{x}/{y}.png", { maxZoom: 19, attribution: '© <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>' }).addTo(map);
      map.on("click", (e) => setPin({ lat: e.latlng.lat, lng: e.latlng.lng }));
      at.current = { L, map };
      setPin((p) => p && { ...p }); // draw the old pin
    });
    return () => {
      gone = true;
      at.current.map?.remove();
      at.current = {};
    };
  }, [plant]);
  useEffect(() => {
    const { L, map } = at.current;
    if (!map || !pin) return;
    at.current.ring?.remove();
    at.current.ring = L.circle([pin.lat, pin.lng], { radius: 1000, color: "#16a34a", weight: 2 }).addTo(map); // PLACE_KM
    at.current.dot?.remove();
    at.current.dot = L.circleMarker([pin.lat, pin.lng], { radius: 7, color: "#fff", weight: 3, fillColor: "#16a34a", fillOpacity: 1 }).addTo(map);
  }, [pin]);
  const paste = (v) => {
    setText(v);
    const p = readPlace(v);
    if (p) setPin(p), at.current.map?.setView([p.lat, p.lng], 15);
  };
  const save = async () => {
    setBusy(true);
    try {
      await api.savePlace({ key: plant.key, name: plant.name, ...pin });
      onSaved();
    } catch (e) {
      setError(e.message);
      setBusy(false);
    }
  };
  return (
    <div className="!mt-0 fixed inset-0 z-[70] flex items-end sm:items-center justify-center sm:p-4" role="dialog" aria-modal="true" aria-label={`Set ${plant.name} on the map`}>
      <div className="absolute inset-0 bg-[#0f2a35]/45" onClick={onClose} />
      <div className="relative w-full sm:max-w-3xl bg-white rounded-t-xl sm:rounded-xl shadow-2xl p-4 space-y-3">
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0">
            <h2 className="text-[17px] font-bold text-ink-secondary">Where is the {plant.name} plant?</h2>
            {plant.address && <p className="text-[13px] text-ink-mute line-clamp-2">{plant.consignee}, {plant.address}</p>}
          </div>
          <button aria-label="Close" onClick={onClose} className="w-10 h-10 -mr-2 -mt-2 flex items-center justify-center"><X className="w-5 h-5" /></button>
        </div>
        <label className="flex items-center gap-2 h-11 px-3 rounded-lg border border-hairline focus-within:border-primary">
          <MapPin className="w-4 h-4 text-ink-mute shrink-0" />
          <input value={text} onChange={(e) => paste(e.target.value)} placeholder="Paste the Google Maps place, or tap the map" aria-label="Google Maps place" className="flex-1 min-w-0 text-[14px] focus:outline-none" />
        </label>
        {text && !readPlace(text) && <p className="text-[13px] font-semibold text-error">No place found in this text. Short links don&apos;t work: copy the numbers, like 13.0247, 80.0206</p>}
        <div ref={box} className="isolate h-[46vh] rounded-lg border border-hairline bg-[#e8eef2]" />
        {error && <p role="alert" className="text-[13px] font-semibold text-error">{error}</p>}
        <button disabled={!pin || busy} onClick={save} className={`${btn} w-full bg-primary text-white`}>{busy ? "Saving…" : "Save place"}</button>
      </div>
    </div>
  );
}
