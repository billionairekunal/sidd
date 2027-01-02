"use client";

import { useEffect, useState } from "react";
import { FilePlus2, Pencil, Plus, Trash2, UserRound } from "lucide-react";
import Link from "next/link";
import { api } from "../lib/api";
import { rupees } from "../lib/transporters";
import { askConfirm } from "../components/confirm";
import { Field } from "../components/LRForm";
import OfficeHeader from "../components/OfficeHeader";
import Select from "../components/Select";
import Skeleton from "../components/Skeleton";
import CoilLR from "./CoilLR";
import { Modal } from "./Fleet";

// Office: the coil trucks (each with its login and its drivers), the routes with their rate per ton, and the month's tons.
const thisMonth = () => new Date().toLocaleDateString("en-CA", { timeZone: "Asia/Kolkata" }).slice(0, 7);
const tonsOf = (x) => `${x.trips} ${x.trips === 1 ? "trip" : "trips"} · ${x.tons.toLocaleString("en-IN")} tons`;
const btn = "inline-flex items-center justify-center gap-1.5 min-h-11 px-4 rounded-[999px] text-[14px] font-bold";
const icon = "w-10 h-10 shrink-0 rounded-[999px] flex items-center justify-center hover:bg-surface-container";

export default function CoilTrucks() {
  const [month, setMonth] = useState(thisMonth);
  const [d, setD] = useState(null);
  const [error, setError] = useState("");
  const [edit, setEdit] = useState(null); // { what: "truck" | "driver" | "route", … } in the box
  const [making, setMaking] = useState(null); // the truck an LR is being made for
  useEffect(() => {
    api.coil.desk(month).then(setD).catch((e) => setError(e.message));
  }, [month]);

  async function save(body) {
    setD(await api.coil.save(month, body));
    setEdit(null);
  }
  async function remove(what, id, question) {
    if (!(await askConfirm(question))) return;
    setError("");
    await api.coil.remove(month, what, id).then(setD).catch((e) => setError(e.message));
  }

  return (
    <div className="flex-1 flex flex-col">
      <OfficeHeader />
      <div className="p-4 md:p-xxl space-y-xl max-w-6xl w-full">
        {making ? (
          <>
            <button onClick={() => setMaking(null)} className="text-[15px] font-semibold text-primary">← Coil Trucks</button>
            <CoilLR vehicleId={making} />
          </>
        ) : (
          <>
            <header className="flex items-end justify-between gap-md flex-wrap">
              <h1 className="text-[26px] md:text-3xl font-semibold text-ink-secondary">Coil Trucks</h1>
              <div className="flex items-center gap-2">
                <input type="month" aria-label="Month" value={month} max={thisMonth()} onChange={(e) => e.target.value && setMonth(e.target.value)} className="input !w-auto" />
                <Link href="/lrs?category=coil" className={`${btn} border border-hairline bg-white`}>Coil LRs</Link>
              </div>
            </header>
            {error && <p role="alert" className="text-error font-medium">{error}</p>}
            {!d && !error && <Skeleton rows={6} />}
            {d && (
              <>
                <section aria-label="This month" className="btn-blue rounded-[22px] px-6 py-5 flex flex-wrap gap-x-12 gap-y-3">
                  {[["Trips", d.total.trips], ["Tons", d.total.tons.toLocaleString("en-IN")], ["Money (before GST)", rupees(d.total.money)]].map(([k, v]) => <div key={k}><p className="text-[13px] text-white/80">{k}</p><p className="text-[26px] font-extrabold">{v}</p></div>)}
                </section>

                <section className="space-y-md">
                  <div className="flex items-center justify-between gap-2"><h2 className="text-[20px] font-bold text-ink-secondary">Trucks</h2><button onClick={() => setEdit({ what: "truck" })} className={`${btn} btn-blue`}><Plus className="w-4 h-4" strokeWidth={3} /> Add truck</button></div>
                  <div className="grid md:grid-cols-2 gap-4">
                    {d.trucks.map((t) => (
                      <article key={t.id} aria-label={t.vehicle_no} className="rounded-[20px] border border-hairline bg-white p-4 space-y-3">
                        <div className="flex items-start gap-2">
                          <div className="flex-1 min-w-0">
                            <h3 className="text-[19px] font-extrabold text-ink-secondary">{t.vehicle_no}</h3>
                            <p className="text-[13.5px] text-on-surface-variant">{t.owner || "Our truck"} · {tonsOf(t)}</p>
                          </div>
                          <button aria-label={`Remove ${t.vehicle_no}`} onClick={() => remove("truck", t.user_id, `Remove ${t.vehicle_no} and its login from the coil trucks?`)} className={`${icon} text-error`}><Trash2 className="w-[18px] h-[18px]" /></button>
                        </div>
                        <p className="text-[14px] text-ink-secondary">Login ID: <strong>{t.login_id}</strong> · <Link href={`/logins?q=${t.login_id}`} className="font-semibold text-primary">Password</Link></p>
                        <ul className="divide-y divide-hairline border-y border-hairline">
                          {t.drivers.map((x) => (
                            <li key={x.id} className="flex items-center gap-2 py-1.5">
                              <UserRound className="w-5 h-5 text-primary shrink-0" />
                              <p className="flex-1 min-w-0 text-[15px] font-semibold text-ink-secondary break-words">{x.name}{x.phone && <span className="font-medium text-on-surface-variant"> · {x.phone}</span>}</p>
                              <button aria-label={`Change ${x.name}`} onClick={() => setEdit({ what: "driver", vehicleId: t.id, truck: t.vehicle_no, ...x })} className={icon}><Pencil className="w-4 h-4" /></button>
                              <button aria-label={`Remove ${x.name}`} onClick={() => remove("driver", x.id, `Remove driver ${x.name} from ${t.vehicle_no}?`)} className={`${icon} text-error`}><Trash2 className="w-4 h-4" /></button>
                            </li>
                          ))}
                          {!t.drivers.length && <li className="py-3 text-[14px] text-on-surface-variant">No driver yet</li>}
                        </ul>
                        <div className="grid grid-cols-2 gap-2">
                          <button onClick={() => setEdit({ what: "driver", vehicleId: t.id, truck: t.vehicle_no })} className={`${btn} border-2 border-primary text-primary`}><Plus className="w-4 h-4" strokeWidth={3} /> Add driver</button>
                          <button onClick={() => setMaking(t.id)} className={`${btn} btn-blue`}><FilePlus2 className="w-4 h-4" /> Make LR</button>
                        </div>
                      </article>
                    ))}
                    {!d.trucks.length && <p className="rounded-[20px] border border-dashed border-hairline bg-white py-12 text-center text-ink-mute md:col-span-2">No coil truck yet</p>}
                  </div>
                </section>

                <section className="space-y-md">
                  <div className="flex items-center justify-between gap-2"><h2 className="text-[20px] font-bold text-ink-secondary">Routes and rates</h2><button onClick={() => setEdit({ what: "route", client_name: d.routes[0]?.client_name || "" })} className={`${btn} btn-blue`}><Plus className="w-4 h-4" strokeWidth={3} /> Add route</button></div>
                  <ul className="rounded-[20px] border border-hairline bg-white divide-y divide-hairline">
                    {d.routes.map((r) => (
                      <li key={r.id} className="p-4 flex items-center gap-2">
                        <div className="flex-1 min-w-0">
                          <p className="text-[16px] font-bold text-ink-secondary">{r.from_location} → {r.to_location}{r.plant && <span className="font-medium text-on-surface-variant"> · {r.plant}</span>}</p>
                          <p className="text-[13.5px] text-on-surface-variant">{r.client_name} · {tonsOf(r)}</p>
                        </div>
                        <p className={`text-right text-[17px] font-extrabold ${r.rate ? "text-ink-secondary" : "text-error"}`}>{r.rate ? <>{rupees(r.rate)}<span className="block text-[12px] font-medium text-on-surface-variant">per ton</span></> : "No rate"}</p>
                        <button aria-label={`Change ${r.from_location} to ${r.to_location}`} onClick={() => setEdit({ what: "route", ...r })} className={icon}><Pencil className="w-4 h-4" /></button>
                        <button aria-label={`Remove ${r.from_location} to ${r.to_location}`} onClick={() => remove("route", r.id, `Remove the route ${r.from_location} → ${r.to_location}? LRs already made stay as they are.`)} className={`${icon} text-error`}><Trash2 className="w-4 h-4" /></button>
                      </li>
                    ))}
                    {!d.routes.length && <li className="py-12 text-center text-ink-mute">No route yet</li>}
                  </ul>
                </section>
              </>
            )}
          </>
        )}
      </div>
      {edit && <EditBox key={`${edit.what}-${edit.id || 0}`} start={edit} d={d} onSave={save} onClose={() => setEdit(null)} />}
    </div>
  );
}

function EditBox({ start, d, onSave, onClose }) {
  const { what } = start;
  const [f, setF] = useState(start);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const box = (k, rest = {}) => ({ className: "input", value: f[k] ?? "", onChange: (e) => setF({ ...f, [k]: e.target.value }), ...rest });
  const title = { truck: "Add coil truck", driver: `${start.id ? "Change" : "Add"} driver · ${start.truck}`, route: `${start.id ? "Change" : "Add"} coil route` }[what];
  async function submit(e) {
    e.preventDefault();
    setBusy(true);
    setError("");
    try {
      await onSave(f);
    } catch (err) {
      setError(err.message);
      setBusy(false);
    }
  }
  return (
    <Modal title={title} onClose={onClose} wide={what === "route"}>
      <form onSubmit={submit} className="space-y-lg">
        {what === "truck" && (
          <>
            <Field label="Truck"><Select value={f.vehicleId || ""} onChange={(vehicleId) => setF({ ...f, vehicleId })} placeholder="Select truck" find="Truck number" options={d.vehicles.map((v) => ({ value: String(v.id), label: v.vehicle_no, hint: v.owner || "Our truck" }))} /></Field>
            <Field label="Password for its login"><input {...box("password", { minLength: 6, required: true, autoComplete: "off" })} /></Field>
          </>
        )}
        {what === "driver" && (
          <>
            <Field label="Driver name"><input {...box("name", { required: true, maxLength: 60, autoFocus: true })} /></Field>
            <Field label="Mobile" sub="(if known)"><input {...box("phone", { inputMode: "tel", maxLength: 14 })} /></Field>
          </>
        )}
        {what === "route" && (
          <>
            <div className="grid sm:grid-cols-2 gap-md">
              <Field label="From"><input {...box("from_location", { required: true, maxLength: 60 })} /></Field>
              <Field label="To"><input {...box("to_location", { required: true, maxLength: 60 })} /></Field>
              <Field label="Plant"><input {...box("plant", { maxLength: 40, placeholder: "Car Plant" })} /></Field>
              <Field label="Rate per ton (₹, before GST)"><input {...box("rate", { inputMode: "decimal", maxLength: 9 })} /></Field>
            </div>
            <Field label="Who pays"><Select value={f.client_name} onChange={(client_name) => setF({ ...f, client_name })} placeholder="Select company" options={d.clients.map((c) => ({ value: c.name, label: c.name }))} /></Field>
            {[["Sender on the LR", "sender"], ["Receiver on the LR", "receiver"]].map(([t, k]) => (
              <div key={k} className="space-y-md border-t border-hairline pt-md">
                <p className="text-[15px] font-bold text-ink-secondary">{t}</p>
                <Field label="Company Name"><input {...box(`${k}_name`, { maxLength: 120 })} /></Field>
                <Field label="Address"><textarea {...box(`${k}_address`, { rows: 2, maxLength: 400 })} /></Field>
                <Field label="GST No."><input {...box(`${k}_gstin`, { className: "input uppercase", maxLength: 15 })} /></Field>
              </div>
            ))}
          </>
        )}
        {error && <p role="alert" className="text-error font-medium">{error}</p>}
        <button disabled={busy} className="w-full min-h-12 btn-blue rounded-full font-bold disabled:opacity-60">{busy ? "Saving…" : "Save"}</button>
      </form>
    </Modal>
  );
}
