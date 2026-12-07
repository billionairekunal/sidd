"use client";

import { useEffect, useState, useMemo } from "react";
import { useSearchParams } from "next/navigation";
import { Plus, Search, X, ChevronDown, Wrench, Truck as TruckIcon, Check, AlertTriangle, Camera, Trash2 } from "lucide-react";
import { api } from "../lib/api";
import OfficeHeader from "../components/OfficeHeader";
import { askConfirm } from "../components/confirm";
import DriverPayments from "./DriverPayments";

const PILL = {
  due: "bg-[#fdecec] text-[#b91c1c] border-[#f5c2c2]",
  soon: "bg-[#fff7df] text-[#a16207] border-[#f3df9c]",
  ok: "bg-[#e8f7ee] text-[#15803d] border-[#bfe5cd]",
  unknown: "bg-surface-container text-ink-mute border-hairline",
};

export default function Maintenance() {
  const [tab, setTab] = useState(useSearchParams().get("tab") === "drivers" ? "drivers" : "parts");
  const [claims, setClaims] = useState(null);
  const loadClaims = () => api.claims.list().then(setClaims).catch((e) => setError(e.message));
  const toCheck = claims?.filter((c) => c.status === "pending").length || 0;
  const [data, setData] = useState(null);
  const [error, setError] = useState("");
  const [q, setQ] = useState("");
  const [filter, setFilter] = useState("all"); // all | due | soon | ok
  const [openId, setOpenId] = useState(null);
  const [parts, setParts] = useState([]);
  const [showAdd, setShowAdd] = useState(false);

  const reload = () => api.maintenance.overview().then(setData).catch((e) => setError(e.message));
  useEffect(() => { reload(); loadClaims(); api.maintenance.parts().then(setParts).catch(() => {}); }, []);

  const rows = useMemo(() => {
    if (!data) return [];
    let r = data;
    if (q) r = r.filter((v) => v.vehicle_no.toLowerCase().includes(q.toLowerCase()) || v.driver_name?.toLowerCase().includes(q.toLowerCase()));
    if (filter !== "all") r = r.filter((v) => v.worst.some((p) => p.status === filter) || (filter === "ok" && !v.worst.length));
    return r;
  }, [data, q, filter]);

  const open = data?.find((v) => v.id === openId);

  const counts = useMemo(() => {
    if (!data) return { due: 0, soon: 0, total: 0 };
    const due = data.filter((v) => v.worst.length).length;
    const soon = data.filter((v) => v.soon.length).length;
    return { due, soon, total: data.length };
  }, [data]);

  return (
    <div className="flex-1 flex flex-col">
      <OfficeHeader />
      <div className="p-4 md:px-xxl md:py-xl space-y-5">
        <header className="flex flex-wrap items-end justify-between gap-3">
          <div>
            <h1 className="text-[22px] md:text-[26px] font-bold text-ink-secondary tracking-tight">Vehicle Maintenance</h1>
            <p className="text-[13.5px] text-ink-mute mt-0.5">{tab === "parts" ? "Parts replacement schedule — based on km readings" : "Money drivers spent on grease, puncture and emergency"}</p>
          </div>
          {tab === "parts" && <button onClick={() => setShowAdd(true)} className="h-10 px-4 inline-flex items-center gap-2 rounded-md bg-primary hover:bg-primary-press text-white text-[14px] font-semibold shadow-sm">
            <Plus className="w-4 h-4" /> Add Part
          </button>}
        </header>

        {error && <p className="text-error text-sm">{error}</p>}

        <nav className="flex gap-6 border-b border-hairline">
          {[["parts", "Parts"], ["drivers", "Driver payments"]].map(([k, label]) => (
            <button key={k} onClick={() => setTab(k)} className={`h-11 -mb-px border-b-2 text-[14.5px] font-semibold flex items-center gap-2 ${tab === k ? "border-primary text-ink-secondary" : "border-transparent text-ink-mute"}`}>
              {label}
              {k === "drivers" && toCheck > 0 && <span className="min-w-5 h-5 px-1.5 rounded-[999px] bg-[#b91c1c] text-white text-[11.5px] font-bold flex items-center justify-center">{toCheck}</span>}
            </button>
          ))}
        </nav>

        {tab === "drivers" ? <DriverPayments claims={claims} onChanged={loadClaims} /> : <>
        <nav className="flex gap-2">
          {[["all", "All", counts.total], ["due", "Due Now", counts.due], ["soon", "Due Soon", counts.soon]].map(([k, label, c]) => (
            <button key={k} onClick={() => setFilter(k)} className={`h-10 px-4 rounded-full text-[13.5px] font-semibold border transition ${filter === k ? "bg-primary text-white border-primary" : "bg-white border-hairline text-ink-secondary hover:border-primary"}`}>
              {label} <span className="ml-1 text-[11px] opacity-75">{c}</span>
            </button>
          ))}
        </nav>

        <div className="flex items-center gap-2.5">
          <label className="flex items-center gap-2 h-9 px-2.5 rounded-md bg-white border border-hairline focus-within:border-primary flex-1 min-w-[180px] max-w-sm">
            <Search className="w-4 h-4 text-ink-mute" />
            <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Vehicle no. or driver" className="flex-1 min-w-0 bg-transparent text-[13.5px] focus:outline-none" />
            {q && <button onClick={() => setQ("")}><X className="w-4 h-4 text-ink-mute" /></button>}
          </label>
        </div>

        {!data ? <p className="text-ink-mute text-sm py-10 text-center">Loading…</p> : rows.length === 0 ? (
          <p className="text-ink-mute text-sm py-10 text-center">No vehicles match.</p>
        ) : (
          <ul className="space-y-2">
            {rows.map((v) => {
              const hasDue = v.worst.length > 0;
              return (
                <li key={v.id}>
                  <button onClick={() => setOpenId(openId === v.id ? null : v.id)} className={`w-full text-left rounded-lg border border-hairline p-3.5 ${hasDue ? "border-[#f5c2c2] bg-[#fdf3f3]" : "bg-white hover:bg-surface-container-low"} transition`}>
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex items-center gap-3">
                        <Plate no={v.vehicle_no} />
                        <div>
                          <p className="text-[14px] font-semibold text-ink-secondary">{v.category === "local" ? "Local" : "Line"} {v.driver_name && `· ${v.driver_name}`}</p>
                          <p className="text-[12px] text-ink-mute">{v.km.toLocaleString("en-IN")} km · {v.worst.length} part{v.worst.length !== 1 ? "s" : ""} due</p>
                        </div>
                      </div>
                      {hasDue ? <span className="text-[11.5px] rounded-[999px] px-2 py-0.5 font-semibold bg-[#fdecec] text-[#b91c1c]">Action needed</span> : <span className="text-[11.5px] rounded-[999px] px-2 py-0.5 font-semibold bg-emerald-50 text-emerald-700">OK</span>}
                    </div>
                    {openId === v.id && (
                      <div className="mt-3 pt-3 border-t border-hairline space-y-1.5">
                        {v.worst.map((p) => (
                          <div key={p.id} className="flex items-center justify-between gap-2 rounded-md bg-white border border-[#f5c2c2] px-3 py-2">
                            <div>
                              <p className="text-[13px] font-semibold text-[#991b1b]">{p.name}</p>
                              <p className="text-[11.5px] text-ink-mute">Due at {p.dueAt?.toLocaleString("en-IN")} km · {Math.abs(p.remaining).toLocaleString("en-IN")} km {p.remaining < 0 ? "overdue" : "left"}</p>
                            </div>
                            <span className={`text-[11px] rounded-[999px] px-2 py-0.5 font-semibold ${PILL.due}`}>Due</span>
                          </div>
                        ))}
                        {v.soon.map((p) => (
                          <div key={p.id} className="flex items-center justify-between gap-2 rounded-md bg-white border border-[#f3df9c] px-3 py-2">
                            <div>
                              <p className="text-[13px] font-semibold text-[#a16207]">{p.name}</p>
                              <p className="text-[11.5px] text-ink-mute">{p.remaining?.toLocaleString("en-IN")} km left</p>
                            </div>
                            <span className={`text-[11px] rounded-[999px] px-2 py-0.5 font-semibold ${PILL.soon}`}>Soon</span>
                          </div>
                        ))}
                        {v.parts.filter((p) => p.status === "ok").slice(0, 3).map((p) => (
                          <div key={p.id} className="flex items-center justify-between gap-2 px-3 py-1.5">
                            <p className="text-[12.5px] text-ink-mute">{p.name}</p>
                            <span className="text-[11px] text-emerald-700 font-semibold">{p.remaining?.toLocaleString("en-IN")} km left</span>
                          </div>
                        ))}
                        {v.parts.filter((p) => p.status === "ok").length > 3 && <p className="text-[11.5px] text-ink-mute">+{v.parts.filter((p) => p.status === "ok").length - 3} more OK</p>}
                      </div>
                    )}
                  </button>
                </li>
              );
            })}
          </ul>
        )}

        </>}

        {open && (
          <VehicleDetail vehicle={open} onClose={() => setOpenId(null)} onChanged={reload} />
        )}

        {showAdd && (
          <PartModal parts={parts} onClose={() => setShowAdd(false)} onDone={(p) => { setParts((x) => [...x, p]); }} />
        )}
      </div>
    </div>
  );
}

function Plate({ no }) {
  return (
    <span className="inline-block font-bold tracking-wide rounded-[3px] border border-[#d9c24a] bg-[#fff3b0] text-[#1f2b37] text-[13px] px-2 py-0.5 whitespace-nowrap">
      {no}
    </span>
  );
}

function VehicleDetail({ vehicle, onClose, onChanged }) {
  const [history, setHistory] = useState(null);
  const [tab, setTab] = useState("parts");

  const [error, setError] = useState("");
  const load = () => api.maintenance.vehicleDetail(vehicle.id).then(setHistory).catch((e) => setError(e.message));
  useEffect(() => { load(); }, [vehicle.id]);

  async function removeKm(r) {
    if (!(await askConfirm(`Delete the reading ${r.km_reading.toLocaleString("en-IN")} km (${r.reading_date})? This can't be undone.`))) return;
    setError("");
    try {
      await api.maintenance.removeKm(r.id);
      await Promise.all([load(), onChanged()]);
    } catch (e) { setError(e.message); }
  }

  return (
    <div className="fixed inset-0 z-50">
      <div className="absolute inset-0 bg-[#0f2a35]/40 backdrop-blur-[2px]" onClick={onClose} />
      <aside className="absolute right-0 top-0 h-full w-full max-w-[500px] bg-canvas-soft shadow-2xl flex flex-col">
        <div className="bg-white border-b border-hairline px-5 pt-4">
          <div className="flex items-start justify-between gap-3">
            <div>
              <Plate no={vehicle.vehicle_no} />
              <p className="text-[13px] text-ink-mute mt-1.5">{vehicle.category === "local" ? "Local" : "Line"} {vehicle.driver_name && `· ${vehicle.driver_name}`}</p>
            </div>
            <button onClick={onClose} className="w-9 h-9 flex items-center justify-center rounded-md hover:bg-surface-container shrink-0"><X className="w-5 h-5 text-ink-mute" /></button>
          </div>
          <nav className="flex gap-5 mt-3">
            {[["parts", "Parts"], ["km", "KM History"], ["changes", "Change History"]].map(([k, label]) => (
              <button key={k} onClick={() => setTab(k)} className={`h-10 -mb-px border-b-2 text-[13.5px] ${tab === k ? "border-primary font-semibold text-ink-secondary" : "border-transparent text-ink-mute"}`}>
                {label}
              </button>
            ))}
          </nav>
        </div>
        <div className="flex-1 overflow-y-auto p-5 space-y-3">
          {error && <p className="text-error text-sm">{error}</p>}
          {tab === "parts" && (
            <ul className="space-y-2">
              {vehicle.parts.map((p) => (
                <li key={p.id} className={`rounded-lg border border-hairline p-3 flex items-center justify-between gap-3 ${p.status === "due" ? "border-[#f5c2c2] bg-[#fdf3f3]" : p.status === "soon" ? "border-[#f3df9c] bg-[#fffbec]" : "bg-white"}`}>
                  <div>
                    <p className="text-[14px] font-semibold text-ink-secondary">{p.name}</p>
                    <p className="text-[12.5px] text-ink-mute">{p.km.toLocaleString("en-IN")} km · change every {p.change_km.toLocaleString("en-IN")} km {p.lastChange ? `· last: ${p.lastChange.changed_date}` : ""}</p>
                  </div>
                  <span className={`text-[11px] rounded-[999px] px-2 py-0.5 font-semibold ${PILL[p.status] || PILL.unknown}`}>
                    {p.status === "due" ? `Due by ${Math.abs(p.remaining).toLocaleString("en-IN")} km` : p.status === "soon" ? `${p.remaining?.toLocaleString("en-IN")} km left` : "OK"}
                  </span>
                </li>
              ))}
            </ul>
          )}
          {tab === "km" && history?.kmHistory?.length ? (
            <ul className="space-y-2">
              {history.kmHistory.map((r) => (
                <li key={r.id} className="bg-white rounded-lg border border-hairline px-3 py-2.5 flex items-center justify-between">
                  <div>
                    <p className="text-[14px] font-semibold text-ink-secondary">{r.km_reading?.toLocaleString("en-IN")} km</p>
                    <p className="text-[11.5px] text-ink-mute">{r.reading_date}</p>
                  </div>
                  <button onClick={() => removeKm(r)} aria-label="Delete reading" className="w-9 h-9 flex items-center justify-center rounded-md text-error hover:bg-error-container"><Trash2 className="w-4 h-4" /></button>
                </li>
              ))}
            </ul>
          ) : tab === "km" ? <Empty text="No km readings yet." /> : null}
          {tab === "changes" && history?.maintHistory?.length ? (
            <ul className="space-y-2">
              {history.maintHistory.map((r) => (
                <li key={r.id} className="bg-white rounded-lg border border-hairline p-3">
                  <div className="flex items-center justify-between">
                    <p className="text-[14px] font-semibold text-ink-secondary">{r.part_name}</p>
                    <p className="text-[11.5px] text-ink-mute">{r.changed_date}</p>
                  </div>
                  <p className="text-[12.5px] text-ink-mute mt-1">{r.km_at_change?.toLocaleString("en-IN")} km {r.tyre_no && `· Tyre: ${r.tyre_no}`} {r.driver_note && `· ${r.driver_note}`}</p>
                  {r.photo && <img src={r.photo} alt="" className="mt-2 w-20 h-20 object-cover rounded-lg border border-hairline" />}
                </li>
              ))}
            </ul>
          ) : tab === "changes" ? <Empty text="No changes recorded yet." /> : null}
        </div>
      </aside>
    </div>
  );
}

function PartModal({ parts, onClose, onDone }) {
  const [f, setF] = useState({ name: "", change_km: 10000 });
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");

  async function save(e) {
    e.preventDefault();
    setSaving(true);
    setError("");
    try {
      const p = await api.maintenance.upsertPart(f);
      onDone(p);
      onClose();
    } catch (e) { setError(e.message); setSaving(false); }
  }

  return (
    <div className="fixed inset-0 z-[60] flex items-end sm:items-center justify-center p-0 sm:p-4">
      <div className="absolute inset-0 bg-[#0f2a35]/45 backdrop-blur-[2px]" onClick={onClose} />
      <div className="relative w-full sm:max-w-md bg-white rounded-t-xl sm:rounded-xl shadow-2xl max-h-[92dvh] overflow-y-auto">
        <div className="sticky top-0 bg-white flex items-center justify-between px-5 py-4 border-b border-hairline z-10">
          <h2 className="text-[17px] font-bold text-ink-secondary">Add Maintenance Part</h2>
          <button onClick={onClose}><X className="w-5 h-5 text-ink-mute" /></button>
        </div>
        <form onSubmit={save} className="p-5 space-y-4">
          <label className="block">
            <span className="block text-[12px] font-semibold text-ink-secondary mb-1">Part name</span>
            <input className="input" value={f.name} onChange={(e) => setF((x) => ({ ...x, name: e.target.value }))} placeholder="e.g. Air Filter" required />
          </label>
          <label className="block">
            <span className="block text-[12px] font-semibold text-ink-secondary mb-1">Change every (km)</span>
            <input type="number" className="input" value={f.change_km} onChange={(e) => setF((x) => ({ ...x, change_km: Number(e.target.value) }))} required />
          </label>
          {error && <p className="text-error text-sm">{error}</p>}
          <div className="flex justify-end gap-2 pt-1">
            <button type="button" onClick={onClose} className="h-10 px-4 rounded-md border border-hairline text-[14px] font-semibold">Cancel</button>
            <button disabled={saving} className="h-10 px-5 rounded-md bg-primary text-white text-[14px] font-semibold disabled:opacity-60">{saving ? "Saving…" : "Add Part"}</button>
          </div>
        </form>
      </div>
    </div>
  );
}

function Empty({ text }) {
  return <p className="rounded-lg border border-dashed border-hairline bg-white py-8 text-center text-[13px] text-ink-mute">{text}</p>;
}
