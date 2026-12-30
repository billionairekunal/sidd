"use client";

import { useCallback, useEffect, useState } from "react";
import { Settings } from "lucide-react";
import { api } from "../lib/api";
import { useAuth } from "../lib/AuthContext";
import { fmtDate } from "../lib/papers";
import PhoneAlertsCard, { PickPeople } from "./PhoneAlerts";

const KINDS = {
  reached: { label: "Reached the plant", color: "#16a34a" },
  stop: { label: "Standing too long", color: "#ea7a0c" },
  gps: { label: "GPS stopped", color: "#7b8794" },
  speed: { label: "Over speed", color: "#dc2626" },
};
const when = (sec) => `${fmtDate(new Date(sec * 1000 + 19_800_000).toISOString().slice(0, 10))}, ${new Date(sec * 1000).toLocaleTimeString("en-US", { timeZone: "Asia/Kolkata", hour: "numeric", minute: "2-digit" })}`;
const box = "h-11 w-24 px-3 rounded-lg border border-hairline text-[15px] font-semibold text-ink-secondary focus:outline-none focus:border-primary";

// Live Map: truck alerts of the last 7 days (tap = that truck on the map), and the owner's settings for them.
export default function TruckAlerts({ onTruck }) {
  const { user } = useAuth();
  const [data, setData] = useState(null);
  const [setting, setSetting] = useState(false);
  const load = useCallback(() => api.truckAlerts().then(setData).catch(() => {}), []); // the page itself says when the internet is down
  useEffect(() => {
    load();
    const t = setInterval(() => !document.hidden && load(), 120_000);
    return () => clearInterval(t);
  }, [load]);
  if (!data) return null;
  const mine = data.people.find((p) => p.id === user?.id);

  return (
    <section aria-label="Truck alerts" className="space-y-2">
      {mine?.on && <PhoneAlertsCard title="Get truck alerts on this phone" text="" />}
      <div className="flex flex-wrap gap-2 items-start">
        <details className="bg-white rounded-xl border border-hairline open:w-full">
          <summary className="px-3 h-11 flex items-center text-[14px] font-semibold text-ink-secondary cursor-pointer">Alerts ({data.list.length})</summary>
          <div className="p-3 pt-0 space-y-2 max-h-[50vh] overflow-y-auto">
            {data.list.map((a) => (
              <button key={a.id} data-alert={a.kind} onClick={() => onTruck(a.vehicle_id)} className="w-full text-left flex items-start gap-3 rounded-lg border border-hairline p-3 hover:border-primary">
                <span role="img" aria-label={KINDS[a.kind]?.label} className="w-2.5 h-2.5 mt-1.5 rounded-full shrink-0" style={{ background: KINDS[a.kind]?.color }} />
                <span className="min-w-0 flex-1 sm:flex sm:justify-between sm:gap-3">
                  <span className="block min-w-0">
                    <span className="block text-[14px] font-semibold text-ink-secondary">{a.title}</span>
                    <span className="block text-[13px] text-ink-mute">{a.body}</span>
                  </span>
                  <span className="block shrink-0 text-[12.5px] text-ink-mute">{when(a.made)}</span>
                </span>
              </button>
            ))}
            {!data.list.length && <p className="text-[14px] text-ink-mute">No alerts in the last 7 days.</p>}
          </div>
        </details>
        {user?.role === "owner" && !setting && (
          <button onClick={() => setSetting(true)} className="h-11 px-3 inline-flex items-center gap-2 bg-white rounded-xl border border-hairline text-[14px] font-semibold text-ink-secondary">
            <Settings className="w-4 h-4" /> Alert settings
          </button>
        )}
      </div>
      {setting && <AlertSettings data={data} onClose={() => setSetting(false)} onSaved={async () => (await load(), setSetting(false))} />}
    </section>
  );
}

function AlertSettings({ data, onClose, onSaved }) {
  const [picked, setPicked] = useState(new Set(data.people.filter((p) => p.on).map((p) => p.id)));
  const [off, setOff] = useState(data.off);
  const [hours, setHours] = useState(String(data.hours));
  const [speed, setSpeed] = useState(String(data.speed));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  async function save() {
    setBusy(true);
    setError("");
    try {
      await api.saveTruckAlerts({ ids: [...picked], off, hours: Number(hours), speed: Number(speed) });
      await onSaved();
    } catch (e) {
      setError(e.message);
      setBusy(false);
    }
  }
  const noPhone = data.people.filter((p) => picked.has(p.id) && !p.phones).map((p) => p.name);
  return (
    <div className="bg-white rounded-xl border border-hairline p-4 grid md:grid-cols-2 gap-5">
      <div className="space-y-1.5">
        <h2 className="text-[15px] font-bold text-ink-secondary pb-1">Who gets them on the phone</h2>
        <PickPeople people={data.people} picked={picked} onChange={setPicked} />
        {noPhone.length > 0 && <p className="text-[13px] text-[#b45309]">{noPhone.join(", ")}: log in on the phone, open Live Map, tap <b>Turn on</b>.</p>}
      </div>
      <div className="space-y-1.5">
        <h2 className="text-[15px] font-bold text-ink-secondary pb-1">Which alerts</h2>
        {Object.entries(KINDS).map(([k, { label, color }]) => (
          <label key={k} className="flex items-center gap-3 rounded-lg border border-hairline px-3 h-12 text-[14px] font-semibold text-ink-secondary">
            <input type="checkbox" className="w-5 h-5 accent-[#7c3aed]" checked={!off.includes(k)} onChange={(e) => setOff(e.target.checked ? off.filter((x) => x !== k) : [...off, k])} />
            <span className="w-2.5 h-2.5 rounded-full" style={{ background: color }} /> {label}
          </label>
        ))}
        <div className="flex flex-wrap gap-x-6 gap-y-2 pt-2 text-[14px] text-ink-secondary">
          <label className="flex items-center gap-2">Standing <input inputMode="numeric" aria-label="Standing hours" value={hours} onChange={(e) => setHours(e.target.value.replace(/\D/g, "").slice(0, 2))} className={box} /> hours</label>
          <label className="flex items-center gap-2">Speed <input inputMode="numeric" aria-label="Speed limit" value={speed} onChange={(e) => setSpeed(e.target.value.replace(/\D/g, "").slice(0, 3))} className={box} /> km/h</label>
        </div>
        <p className="text-[13px] text-ink-mute">At night the standing hours are double.</p>
      </div>
      <div className="md:col-span-2 flex flex-wrap items-center gap-2">
        <button onClick={save} disabled={busy} className="h-11 px-5 rounded-lg bg-primary text-white text-[14px] font-semibold disabled:opacity-60">{busy ? "Saving…" : "Save"}</button>
        <button onClick={onClose} className="h-11 px-5 rounded-lg border border-hairline text-[14px] font-semibold text-ink-mute">Cancel</button>
        {error && <p role="alert" className="text-[13.5px] text-error">{error}</p>}
      </div>
    </div>
  );
}
