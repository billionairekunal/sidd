"use client";

import { Fragment, useEffect, useState } from "react";
import Link from "next/link";
import { ChevronDown, ChevronRight, Plus, X } from "lucide-react";
import { api } from "../lib/api";
import Skeleton from "../components/Skeleton";
import OfficeHeader from "../components/OfficeHeader";
import Select from "../components/Select";
import { askConfirm } from "../components/confirm";
import { rupees, UNIT_LABEL, tripRates } from "../lib/transporters";

// Transporters: other companies' trucks we hire. Month money (client pays us → we pay them → profit),
// then each transporter's trucks, trips & rates, and login. Local transporters have their own trips;
// Line transporters share the Line rate list (route + SXL / MXL, client rate from the Billing rate card).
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
        {list && (
          <>
            <h2 className="text-lg font-semibold text-ink-secondary pt-md">Local transporters</h2>
            {list.filter((t) => t.kind !== "line").map((t) => <TransporterCard key={t.id} t={t} run={run} />)}
            <h2 className="text-lg font-semibold text-ink-secondary pt-md">Line transporters</h2>
            {list.filter((t) => t.kind === "line").map((t) => <TransporterCard key={t.id} t={t} run={run} />)}
            <LineRates onError={setError} onChange={reload} />
          </>
        )}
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
        <div className="p-lg"><Skeleton /></div>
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
                      <span className="block pl-5 text-[12px] text-ink-mute">
                        {t.kind === "line" ? "Line" : "Local"} · {t.owner_name}
                        {t.missing ? <span className="text-[#b45309]"> · {t.missing} trip{t.missing === 1 ? "" : "s"} with a rate missing</span> : null}
                      </span>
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
                        <td className={td}>{l.get == null ? <span className="text-[#b45309]">rate missing</span> : rupees(l.get)}</td>
                        <td className={td}>{l.pay == null ? <span className="text-[#b45309]">rate missing</span> : rupees(l.pay)}</td>
                        <td className={td}>{l.gst ? rupees(l.gst) : "—"}</td>
                        <td className={td}>{l.payTotal == null ? "—" : rupees(l.payTotal)}</td>
                        <td className={td}>{l.profit == null ? "—" : rupees(l.profit)}</td>
                      </tr>
                    ))}
                </Fragment>
              ))}
              {["local", "line"].map((k) => (
                <tr key={k} className="font-semibold border-b border-hairline bg-surface-container-low">
                  <td className="py-2.5 px-3">{k === "line" ? "Line total" : "Local total"}</td>
                  <td className={td}>{data.kinds[k].trips}</td>
                  <td className={td}>{tons(data.kinds[k].tons)}</td>
                  <td className={td}>{rupees(data.kinds[k].get)}</td>
                  <td className={td}>{rupees(data.kinds[k].pay)}</td>
                  <td className={td}>{data.kinds[k].gst ? rupees(data.kinds[k].gst) : "—"}</td>
                  <td className={td}>{rupees(data.kinds[k].payTotal)}</td>
                  <td className={`${td} text-[#15803d]`}>{rupees(data.kinds[k].profit)}</td>
                </tr>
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
            Profit = client pays us − we pay them (before GST). A trip with a rate missing (client's or ours) is left
            out of that column and of profit until the rate is filled. Cancelled LRs are not counted. Click a row to see its LRs.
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
  const changed = ["name", "owner_name", "phone", "gst_pct", "code", "kind"].some((k) => String(f[k] ?? "") !== String(t[k] ?? ""));
  const [truck, setTruck] = useState("");
  const [truckType, setTruckType] = useState(t.kind === "line" ? "MXL" : "");
  const ownRates = t.rates.filter((r) => r.transporter_id === t.id);
  const [login, setLogin] = useState({ loginId: t.login_id || "", password: "" });

  return (
    <section className={`bg-surface rounded-xl border border-hairline p-lg space-y-lg ${t.active ? "" : "opacity-60"}`}>
      <div className="grid grid-cols-2 md:grid-cols-[2fr_1.3fr_1fr_0.9fr_0.6fr_0.7fr_auto] gap-md items-end">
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
          <span className={label}>Type</span>
          <Select value={f.kind} onChange={(v) => setF({ ...f, kind: v })} options={KINDS} />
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
              {v.vehicle_type && <span className="text-[11px] font-bold text-[#7e22ce]">{v.vehicle_type}</span>}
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
              if (truck.trim() && (await run(() => api.transporters.addVehicle(t.id, { vehicle_no: truck, vehicle_type: truckType || null })))) setTruck("");
            }}
          >
            <input className="input-sm w-36 uppercase" placeholder="MH 14 AB 1234" value={truck} onChange={(e) => setTruck(e.target.value)} />
            <div className="w-24">
              <Select size="sm" value={truckType} onChange={setTruckType} options={TRUCK_TYPES} />
            </div>
            <button className="h-8 px-2 rounded-md border border-hairline text-primary" title="Add truck">
              <Plus className="w-4 h-4" />
            </button>
          </form>
        </div>
      </div>

      {t.kind === "line" ? (
        <p className="text-[13px] text-on-surface-variant">
          Trips and rates: the <b>Line rate list</b> below (by route and SXL / MXL truck).
        </p>
      ) : (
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
          {ownRates.map((r) => (
            <RateRow key={r.id} rate={r} onSave={(v) => run(() => api.transporters.updateRate(t.id, r.id, v))}
              onDelete={async () => (await askConfirm(`Delete trip ${r.place}? Old LRs keep their rates.`)) && run(() => api.transporters.removeRate(t.id, r.id))} />
          ))}
          <RateRow key={`new-${ownRates.length}`} onSave={(v) => run(() => api.transporters.addRate(t.id, v))} />
        </div>
      </div>
      )}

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

const KINDS = [
  { value: "local", label: "Local" },
  { value: "line", label: "Line" },
];
const TRUCK_TYPES = [
  { value: "", label: "Type" },
  { value: "SXL", label: "SXL" },
  { value: "MXL", label: "MXL" },
];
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
  const blank = { name: "", owner_name: "", phone: "", gst_pct: "0", kind: "local" };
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
      <label className="flex flex-col gap-1 w-28">
        <span className={label}>Type</span>
        <Select value={f.kind} onChange={(v) => setF({ ...f, kind: v })} options={KINDS} />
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

// ---------- Line rate list (shared by all Line transporters) ----------

const AXLES = [
  { value: "", label: "Any truck" },
  { value: "single", label: "SXL" },
  { value: "multi", label: "MXL" },
];
const routeOption = (r) => ({
  value: String(r.id),
  label: `${r.client_name.split(" ")[0]} · ${r.from_location} → ${r.to_location}${r.axle ? ` (${r.axle === "multi" ? "MXL" : "SXL"})` : ""}`,
  hint: rupees(r.rate),
});

function LineRates({ onError, onChange }) {
  const [data, setData] = useState(null);
  useEffect(() => {
    api.transporters.line().then(setData).catch((e) => onError(e.message));
  }, []);
  async function run(fn) {
    onError("");
    try {
      setData(await fn());
      onChange(); // transporter cards and New LR read the same list
      return true;
    } catch (e) {
      onError(e.message);
      return false;
    }
  }
  if (!data) return null;
  const routes = [{ value: "", label: "No client rate yet", hint: "rate missing" }, ...data.routes.map(routeOption)];
  return (
    <section className="bg-surface rounded-xl border border-hairline p-lg space-y-md">
      <div>
        <h2 className="font-semibold text-ink-secondary">Line rate list</h2>
        <p className="text-[12.5px] text-on-surface-variant mt-0.5">
          Used by every Line transporter. The client rate comes from the client's rate card in Billing (change it there);
          the driver only sees trips for his truck type. Weight limit: heavier loads use the "above" rate (e.g. up to 15 t / above 15 t).
        </p>
      </div>
      <div className="space-y-3">
        {data.rates.map((r) => (
          <LineRateRow key={r.id} rate={r} routes={routes} onSave={(v) => run(() => api.transporters.updateLineRate(r.id, v))}
            onDelete={async () => (await askConfirm(`Delete trip ${r.place}? Old LRs keep their rates.`)) && run(() => api.transporters.removeLineRate(r.id))} />
        ))}
        <LineRateRow key={`new-${data.rates.length}`} routes={routes} onSave={(v) => run(() => api.transporters.addLineRate(v))} />
      </div>
    </section>
  );
}

const str = (v) => (v == null ? "" : String(v));

function LineRateRow({ rate, routes, onSave, onDelete }) {
  const keys = ["place", "from_location", "to_location", "axle", "route_id", "pay_rate", "slab_kg", "route_id_above", "pay_rate_above"];
  const start = (r) => Object.fromEntries(keys.map((k) => [k, str(r?.[k])]));
  const [f, setF] = useState(start(rate));
  const changed = !rate || keys.some((k) => f[k] !== str(rate[k]));
  const set = (k) => (e) => setF({ ...f, [k]: e.target.value });
  const pick = (k) => (v) => setF({ ...f, [k]: v });
  const slab = f.slab_kg.trim() !== "";
  // Money of the saved row (client rate from its route), up to / above the weight limit.
  const money = (above) => {
    if (!rate) return null;
    const m = tripRates(rate, above ? Number(rate.slab_kg) + 1 : 0);
    const client = m.clientRate == null ? "client rate missing" : `client ${rupees(m.clientRate)}`;
    const pay = m.payRate == null ? "our pay missing" : `we pay ${rupees(m.payRate)}`;
    return m.clientRate == null || m.payRate == null ? `${client} · ${pay}` : `${client} − ${pay} = profit ${rupees(m.clientRate - m.payRate)}`;
  };
  return (
    <form
      className={`rounded-lg border p-3 space-y-2 ${rate ? "border-hairline" : "border-dashed border-hairline"}`}
      onSubmit={async (e) => {
        e.preventDefault();
        if ((await onSave({ ...f, unit: "trip" })) && !rate) setF(start(null));
      }}
    >
      <div className="grid grid-cols-2 md:grid-cols-[1.3fr_1.1fr_1.1fr_0.8fr_2fr_0.8fr_auto] gap-2 items-center">
        <input className="input-sm col-span-2 md:col-span-1 font-semibold" placeholder={rate ? "" : "New trip name"} value={f.place} onChange={set("place")} />
        <input className="input-sm" placeholder="From" value={f.from_location} onChange={set("from_location")} />
        <input className="input-sm" placeholder="To" value={f.to_location} onChange={set("to_location")} />
        <Select size="sm" value={f.axle} onChange={pick("axle")} options={AXLES} />
        <div className="col-span-2 md:col-span-1">
          <Select size="sm" value={f.route_id} onChange={pick("route_id")} options={routes} placeholder="Client rate (Billing)" />
        </div>
        <input className="input-sm" inputMode="decimal" placeholder="We pay ₹" title="What we pay the transporter" value={f.pay_rate} onChange={set("pay_rate")} />
        <div className="flex gap-1">
          {changed && (rate || f.place) && <button className="h-8 px-3 rounded-md bg-primary text-white text-[12.5px] font-semibold">{rate ? "Save" : "Add"}</button>}
          {rate && (
            <button type="button" title="Delete trip" onClick={onDelete} className="h-8 px-2 rounded-md text-ink-mute hover:text-error">
              <X className="w-4 h-4" />
            </button>
          )}
        </div>
      </div>
      <div className="flex flex-wrap items-center gap-2 text-[12.5px] text-on-surface-variant">
        <span>Weight limit (kg)</span>
        <input className="input-sm w-24" inputMode="numeric" placeholder="none" value={f.slab_kg} onChange={set("slab_kg")} />
        {slab && (
          <>
            <span>above it: client rate</span>
            <div className="w-72">
              <Select size="sm" value={f.route_id_above} onChange={pick("route_id_above")} options={routes} placeholder="Client rate above" />
            </div>
            <span>we pay</span>
            <input className="input-sm w-24" inputMode="decimal" placeholder="₹" value={f.pay_rate_above} onChange={set("pay_rate_above")} />
          </>
        )}
        {rate && (
          <span className="ml-auto font-medium text-ink-secondary">
            {rate.slab_kg != null ? `Up to ${rate.slab_kg} kg: ${money(false)} · Above: ${money(true)}` : money(false)}
          </span>
        )}
      </div>
    </form>
  );
}
