"use client";

import { Fragment, useEffect, useState } from "react";
import Link from "next/link";
import { ChevronDown, ChevronRight, Plus, X } from "lucide-react";
import { api } from "../lib/api";
import OfficeHeader from "../components/OfficeHeader";
import Select from "../components/Select";
import { askConfirm } from "../components/confirm";
import { rupees, UNIT_LABEL } from "../lib/transporters";

// Transporters: other companies' trucks we hire. Month money (client pays us → we pay them → profit),
// then each transporter's trucks, trips & rates, and login.
const thisMonth = () => new Date().toISOString().slice(0, 7);
const tons = (n) => (n ? `${Math.round(n * 1000) / 1000} t` : "—");

export default function Transporters() {
  const [list, setList] = useState(null);
  const [error, setError] = useState("");
  const reload = () => api.transporters.list().then(setList).catch((e) => setError(e.message));
  useEffect(() => {
    reload();
  }, []);

  // Runs a change; the answer is the updated transporter.
  async function run(fn) {
    setError("");
    try {
      const t = await fn();
      setList((l) => l.map((x) => (x.id === t.id ? t : x)));
      return true;
    } catch (e) {
      setError(e.message);
      return false;
    }
  }

  return (
    <div className="flex-1 flex flex-col">
      <OfficeHeader />
      <div className="p-4 md:p-xxl space-y-xl max-w-6xl">
        <header>
          <h1 className="text-[22px] md:text-3xl font-semibold text-ink-secondary">Transporters</h1>
          <p className="text-on-surface-variant text-sm mt-xs">
            Hired trucks of other transporters. The client pays us, we pay the transporter, the difference is our profit.
          </p>
        </header>
        {error && <p className="text-error bg-error-container/40 px-md py-sm rounded-lg text-sm">{error}</p>}
        <MonthSummary />
        {list?.map((t) => <TransporterCard key={t.id} t={t} run={run} />)}
        <AddTransporter onAdded={(t) => setList((l) => [...l, t])} onError={setError} />
      </div>
    </div>
  );
}

function MonthSummary() {
  const [month, setMonth] = useState(thisMonth());
  const [data, setData] = useState(null);
  const [open, setOpen] = useState(null);
  useEffect(() => {
    setData(null);
    api.transporters.summary(month).then(setData).catch(() => setData({ error: true }));
  }, [month]);
  const th = "py-2 px-3 font-semibold text-right";
  const td = "py-2.5 px-3 text-right whitespace-nowrap";

  return (
    <section className="bg-surface rounded-xl border border-hairline">
      <div className="flex flex-wrap items-center justify-between gap-3 px-lg py-md border-b border-hairline">
        <h2 className="font-semibold text-ink-secondary">Trips and money</h2>
        <input type="month" className="input w-44" value={month} onChange={(e) => e.target.value && setMonth(e.target.value)} />
      </div>
      {!data ? (
        <p className="p-lg text-sm text-ink-mute">Loading…</p>
      ) : data.error ? (
        <p className="p-lg text-sm text-error">Couldn't load the month.</p>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full text-[13.5px] text-ink-secondary">
            <thead>
              <tr className="text-[11px] text-ink-mute uppercase tracking-[0.06em] border-b border-hairline">
                <th className="py-2 px-3 font-semibold text-left">Transporter</th>
                <th className={th}>Trips</th>
                <th className={th}>Tons</th>
                <th className={th}>Client pays us</th>
                <th className={th}>We pay them</th>
                <th className={th}>GST</th>
                <th className={th}>Total to pay</th>
                <th className={th}>Our profit</th>
              </tr>
            </thead>
            <tbody>
              {data.transporters.map((t) => (
                <Fragment key={t.id}>
                  <tr
                    className={`border-b border-hairline ${t.trips ? "cursor-pointer hover:bg-surface-container-low" : "text-ink-mute"}`}
                    onClick={() => t.trips && setOpen(open === t.id ? null : t.id)}
                  >
                    <td className="py-2.5 px-3">
                      <span className="inline-flex items-center gap-1 font-semibold">
                        {t.trips ? open === t.id ? <ChevronDown className="w-4 h-4" /> : <ChevronRight className="w-4 h-4" /> : <span className="w-4" />}
                        {t.name}
                      </span>
                      <span className="block pl-5 text-[12px] text-ink-mute">{t.owner_name}</span>
                    </td>
                    <td className={td}>{t.trips}</td>
                    <td className={td}>{tons(t.tons)}</td>
                    <td className={td}>{rupees(t.get)}</td>
                    <td className={td}>{rupees(t.pay)}</td>
                    <td className={td}>{t.gst ? rupees(t.gst) : "—"}</td>
                    <td className={`${td} font-semibold`}>{rupees(t.payTotal)}</td>
                    <td className={`${td} font-semibold text-[#15803d]`}>{rupees(t.profit)}</td>
                  </tr>
                  {open === t.id &&
                    t.lrs.map((l) => (
                      <tr key={l.id} className="border-b border-hairline bg-surface-container-low text-[12.5px]">
                        <td className="py-2 px-3 pl-9">
                          <Link href={`/lrs/${l.id}`} className="font-semibold text-primary hover:underline">{l.lr_no}</Link>
                          <span className="text-ink-mute"> · {l.lr_date} · {l.vehicle_no} · {l.t_place}</span>
                        </td>
                        <td className={td}>1</td>
                        <td className={td}>{l.t_unit === "ton" ? tons(l.tons) : "per trip"}</td>
                        <td className={td}>{rupees(l.get)}</td>
                        <td className={td}>{rupees(l.pay)}</td>
                        <td className={td}>{l.gst ? rupees(l.gst) : "—"}</td>
                        <td className={td}>{rupees(l.payTotal)}</td>
                        <td className={td}>{rupees(l.profit)}</td>
                      </tr>
                    ))}
                </Fragment>
              ))}
              <tr className="font-bold">
                <td className="py-3 px-3">Total</td>
                <td className={td}>{data.total.trips}</td>
                <td className={td}>{tons(data.total.tons)}</td>
                <td className={td}>{rupees(data.total.get)}</td>
                <td className={td}>{rupees(data.total.pay)}</td>
                <td className={td}>{data.total.gst ? rupees(data.total.gst) : "—"}</td>
                <td className={td}>{rupees(data.total.payTotal)}</td>
                <td className={`${td} text-[#15803d]`}>{rupees(data.total.profit)}</td>
              </tr>
            </tbody>
          </table>
          <p className="px-lg py-sm text-[12px] text-ink-mute border-t border-hairline">
            Profit = client pays us − we pay them (before GST). Cancelled LRs are not counted. Click a row to see its LRs.
          </p>
        </div>
      )}
    </section>
  );
}

const label = "text-[12px] font-medium text-on-surface-variant";

function TransporterCard({ t, run }) {
  const [f, setF] = useState(t);
  useEffect(() => setF(t), [t]);
  const changed = ["name", "owner_name", "phone", "gst_pct", "code"].some((k) => String(f[k] ?? "") !== String(t[k] ?? ""));
  const [truck, setTruck] = useState("");
  const [login, setLogin] = useState({ loginId: t.login_id || "", password: "" });

  return (
    <section className={`bg-surface rounded-xl border border-hairline p-lg space-y-lg ${t.active ? "" : "opacity-60"}`}>
      <div className="grid grid-cols-2 md:grid-cols-[2fr_1.4fr_1fr_0.7fr_0.7fr_auto] gap-md items-end">
        <label className="flex flex-col gap-1 col-span-2 md:col-span-1">
          <span className={label}>Company</span>
          <input className="input font-semibold" value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} />
        </label>
        <label className="flex flex-col gap-1">
          <span className={label}>Owner</span>
          <input className="input" value={f.owner_name || ""} onChange={(e) => setF({ ...f, owner_name: e.target.value })} />
        </label>
        <label className="flex flex-col gap-1">
          <span className={label}>Phone</span>
          <input className="input" inputMode="tel" value={f.phone || ""} onChange={(e) => setF({ ...f, phone: e.target.value })} />
        </label>
        <label className="flex flex-col gap-1">
          <span className={label}>GST %</span>
          <input className="input" inputMode="decimal" value={f.gst_pct} onChange={(e) => setF({ ...f, gst_pct: e.target.value })} />
        </label>
        <label className="flex flex-col gap-1">
          <span className={label}>LR prefix</span>
          <input className="input uppercase" maxLength={6} value={f.code} onChange={(e) => setF({ ...f, code: e.target.value })} />
        </label>
        <div className="flex gap-2 col-span-2 md:col-span-1">
          {changed && (
            <button className="btn-primary h-10 px-4 rounded-md bg-primary text-white text-sm font-semibold" onClick={() => run(() => api.transporters.update(t.id, f))}>
              Save
            </button>
          )}
          <button
            className="h-10 px-3 rounded-md border border-hairline text-sm text-on-surface-variant"
            onClick={() => run(() => api.transporters.update(t.id, { ...t, active: !t.active }))}
          >
            {t.active ? "Switch off" : "Switch on"}
          </button>
        </div>
      </div>

      <div>
        <p className={`${label} mb-2`}>Trucks</p>
        <div className="flex flex-wrap gap-2 items-center">
          {t.vehicles.map((v) => (
            <span key={v.id} className="inline-flex items-center gap-1 rounded-md bg-surface-container-low border border-hairline pl-2.5 pr-1 py-1 text-[13px] font-semibold">
              {v.vehicle_no}
              <button
                title="Remove truck"
                className="p-0.5 rounded hover:bg-error-container/50 text-ink-mute hover:text-error"
                onClick={async () => (await askConfirm(`Remove ${v.vehicle_no} from ${t.name}? Its old LRs stay.`, { okLabel: "Remove" })) && run(() => api.transporters.removeVehicle(t.id, v.id))}
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </span>
          ))}
          <form
            className="inline-flex gap-1"
            onSubmit={async (e) => {
              e.preventDefault();
              if (truck.trim() && (await run(() => api.transporters.addVehicle(t.id, { vehicle_no: truck })))) setTruck("");
            }}
          >
            <input className="input-sm w-36 uppercase" placeholder="MH 14 AB 1234" value={truck} onChange={(e) => setTruck(e.target.value)} />
            <button className="h-8 px-2 rounded-md border border-hairline text-primary" title="Add truck">
              <Plus className="w-4 h-4" />
            </button>
          </form>
        </div>
      </div>

      <div>
        <p className={`${label} mb-2`}>Trips and rates</p>
        <div className="hidden md:grid grid-cols-[1.3fr_1.2fr_1.2fr_0.9fr_0.8fr_0.8fr_84px] gap-2 mb-1 text-[11px] uppercase tracking-[0.05em] text-ink-mute font-semibold">
          <span>Trip</span>
          <span>From</span>
          <span>To</span>
          <span>Paid</span>
          <span>Client pays us ₹</span>
          <span>We pay them ₹</span>
        </div>
        <div className="space-y-2">
          {t.rates.map((r) => (
            <RateRow key={r.id} rate={r} onSave={(v) => run(() => api.transporters.updateRate(t.id, r.id, v))}
              onDelete={async () => (await askConfirm(`Delete trip ${r.place}? Old LRs keep their rates.`)) && run(() => api.transporters.removeRate(t.id, r.id))} />
          ))}
          <RateRow key={`new-${t.rates.length}`} onSave={(v) => run(() => api.transporters.addRate(t.id, v))} />
        </div>
      </div>

      <form
        className="flex flex-wrap items-end gap-2"
        onSubmit={async (e) => {
          e.preventDefault();
          if (await run(() => api.transporters.setLogin(t.id, login))) setLogin((l) => ({ ...l, password: "" }));
        }}
      >
        <label className="flex flex-col gap-1">
          <span className={label}>Login ID {t.login_id ? "" : "(no login yet)"}</span>
          <input className="input w-44" autoComplete="off" value={login.loginId} onChange={(e) => setLogin({ ...login, loginId: e.target.value })} />
        </label>
        <label className="flex flex-col gap-1">
          <span className={label}>{t.login_id ? "New password (blank = keep)" : "Password"}</span>
          <input className="input w-44" type="password" autoComplete="new-password" value={login.password} onChange={(e) => setLogin({ ...login, password: e.target.value })} />
        </label>
        <button className="h-10 px-4 rounded-md border border-primary/60 text-primary text-sm font-semibold">
          {t.login_id ? "Update login" : "Create login"}
        </button>
      </form>
    </section>
  );
}

const UNITS = [
  { value: "ton", label: UNIT_LABEL.ton },
  { value: "trip", label: UNIT_LABEL.trip },
];

// One trip: name, From → To, per ton / trip, client rate, our pay rate. No `rate` = the "add" row.
function RateRow({ rate, onSave, onDelete }) {
  const blank = { place: "", from_location: "", to_location: "", unit: "trip", client_rate: "", pay_rate: "" };
  const [f, setF] = useState(rate || blank);
  const changed = !rate || Object.keys(blank).some((k) => String(f[k]) !== String(rate[k]));
  const set = (k) => (e) => setF({ ...f, [k]: e.target.value });
  return (
    <form
      className="grid grid-cols-2 md:grid-cols-[1.3fr_1.2fr_1.2fr_0.9fr_0.8fr_0.8fr_84px] gap-2 items-center"
      onSubmit={async (e) => {
        e.preventDefault();
        if ((await onSave(f)) && !rate) setF(blank);
      }}
    >
      <input className="input-sm col-span-2 md:col-span-1" placeholder={rate ? "" : "New trip name"} value={f.place} onChange={set("place")} />
      <input className="input-sm" placeholder="From" value={f.from_location} onChange={set("from_location")} />
      <input className="input-sm" placeholder="To" value={f.to_location} onChange={set("to_location")} />
      <Select size="sm" value={f.unit} onChange={(v) => setF({ ...f, unit: v })} options={UNITS} />
      <input className="input-sm" inputMode="decimal" placeholder="Client ₹" title="Client pays us" value={f.client_rate} onChange={set("client_rate")} />
      <input className="input-sm" inputMode="decimal" placeholder="We pay ₹" title="We pay the transporter (before GST)" value={f.pay_rate} onChange={set("pay_rate")} />
      <div className="flex gap-1">
        {changed && (rate || f.place) && (
          <button className="h-8 px-3 rounded-md bg-primary text-white text-[12.5px] font-semibold">{rate ? "Save" : "Add"}</button>
        )}
        {rate && (
          <button type="button" title="Delete trip" onClick={onDelete} className="h-8 px-2 rounded-md text-ink-mute hover:text-error">
            <X className="w-4 h-4" />
          </button>
        )}
      </div>
    </form>
  );
}

function AddTransporter({ onAdded, onError }) {
  const blank = { name: "", owner_name: "", phone: "", gst_pct: "0" };
  const [f, setF] = useState(blank);
  return (
    <form
      className="bg-surface rounded-xl border border-dashed border-hairline p-lg flex flex-wrap items-end gap-md"
      onSubmit={async (e) => {
        e.preventDefault();
        try {
          onAdded(await api.transporters.create(f));
          setF(blank);
        } catch (err) {
          onError(err.message);
        }
      }}
    >
      <label className="flex flex-col gap-1">
        <span className={label}>New transporter (company)</span>
        <input className="input w-60" value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} required />
      </label>
      <label className="flex flex-col gap-1">
        <span className={label}>Owner</span>
        <input className="input w-44" value={f.owner_name} onChange={(e) => setF({ ...f, owner_name: e.target.value })} />
      </label>
      <label className="flex flex-col gap-1">
        <span className={label}>Phone</span>
        <input className="input w-36" value={f.phone} onChange={(e) => setF({ ...f, phone: e.target.value })} />
      </label>
      <label className="flex flex-col gap-1">
        <span className={label}>GST %</span>
        <input className="input w-20" inputMode="decimal" value={f.gst_pct} onChange={(e) => setF({ ...f, gst_pct: e.target.value })} />
      </label>
      <button className="h-10 px-4 rounded-md bg-primary text-white text-sm font-semibold inline-flex items-center gap-1">
        <Plus className="w-4 h-4" /> Add transporter
      </button>
    </form>
  );
}
