"use client";

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { BadgeCheck, Fuel, HandCoins, Hourglass, Phone, RefreshCw, Search, TriangleAlert, Truck, X } from "lucide-react";
import { api, swr } from "../lib/api";
import Skeleton from "../components/Skeleton";
import { claimValue } from "../lib/claims";
import { rupees } from "../lib/expenses";
import { fmtDate } from "../lib/papers";
import { DieselBar, litres } from "../components/DieselCard";
import Arrivals from "../components/Arrivals";
import OfficeHeader from "../components/OfficeHeader";
import PhoneAlertsCard, { ClaimAlertsCard } from "../components/PhoneAlerts";
import DriverPayments from "./DriverPayments";
import { Plate } from "./Fleet";
import { PayDialog } from "./Payroll";

// A trip on the road longer than this many days gets a warning.
const LONG = { line: 10, local: 2 };
const daysOn = (from, today) => Math.max(1, Math.round((Date.parse(today) - Date.parse(from)) / 864e5) + 1);

// Office: one page to run the drivers' money. Check and pay what drivers ask for, pay diesel savings,
// and see every own truck on the road with its advance, spends and diesel.
export default function InTransit() {
  const [data, setData] = useState(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [paying, setPaying] = useState(null); // diesel saving being paid

  async function load() {
    setBusy(true);
    try {
      await swr(() => api.inTransit(), setData);
      setError("");
    } catch (e) {
      setError(e.message);
    }
    setBusy(false);
  }
  useEffect(() => {
    load();
  }, []);

  const s = useMemo(() => {
    if (!data) return null;
    const pending = data.claims.filter((c) => c.status === "pending");
    const toPay = data.claims.filter((c) => c.status === "approved" && !c.paid_on);
    const sum = (list) => list.reduce((t, c) => t + claimValue(c), 0);
    const dieselDue = data.dieselToPay.reduce((t, d) => t + d.amount, 0);
    const line = data.onRoad.filter((l) => l.category === "line").length;
    return {
      pending: pending.length,
      asked: sum(pending),
      payCount: toPay.length + data.dieselToPay.length,
      payDue: sum(toPay) + dieselDue,
      line,
      local: data.onRoad.length - line,
    };
  }, [data]);

  return (
    <div className="flex-1 flex flex-col min-w-0">
      <OfficeHeader />
      <div className="p-4 md:px-xxl md:py-xl space-y-5">
        <header className="flex flex-wrap items-end justify-between gap-3">
          <div>
            <h1 className="text-[22px] md:text-[26px] font-bold text-ink-secondary tracking-tight">In-Transit & Driver Approvals</h1>
            <p className="text-[13.5px] text-ink-mute mt-0.5">Every truck on the road, and everything drivers ask to be paid for, on one page.</p>
          </div>
          <button onClick={load} disabled={busy} className="h-10 px-4 inline-flex items-center gap-2 rounded-md border border-hairline bg-white text-[14px] font-semibold text-ink-secondary disabled:opacity-60">
            <RefreshCw className={`w-4 h-4 ${busy ? "animate-spin" : ""}`} /> Refresh
          </button>
        </header>

        <Arrivals />
        <PhoneAlertsCard />
        <ClaimAlertsCard />
        {error && <p className="text-error text-sm">{error}</p>}
        {!data ? (
          !error && <Skeleton />
        ) : (
          <>
            <div className="grid grid-cols-2 xl:grid-cols-4 gap-3">
              <Stat icon={Hourglass} tone={s.pending ? "red" : "green"} label="Waiting for your OK" value={s.pending} hint={s.pending ? `Drivers asked ${rupees(s.asked)}` : "All checked"} />
              <Stat icon={HandCoins} tone={s.payCount ? "amber" : "green"} label="Ready to pay" value={rupees(s.payDue)} hint={s.payCount ? `${s.payCount} payment${s.payCount > 1 ? "s" : ""}` : "Nothing to pay"} />
              <Stat icon={Truck} tone="blue" label="Trucks on the road" value={new Set(data.onRoad.map((l) => l.vehicle_id)).size} hint={`${s.line} line · ${s.local} local · ${data.idle.length} standing idle`} />
              <Stat icon={BadgeCheck} tone="teal" label="Paid to drivers this month" value={rupees(data.paid.total)}
                hint={`Advance ${rupees(data.paid.advance)} · Spends ${rupees(data.paid.claims)} · Diesel ${rupees(data.paid.diesel)}`} />
            </div>

            <div className="grid xl:grid-cols-[minmax(0,1fr)_minmax(0,440px)] gap-6 items-start">
              <div className="space-y-6 min-w-0">
                <DriverPayments claims={data.claims} onChanged={load} />
                {data.dieselToPay.length > 0 && (
                  <section className="space-y-2 max-w-3xl">
                    <h2 className="text-[16px] font-bold text-ink-secondary">Diesel saved, to pay ({rupees(data.dieselToPay.reduce((t, d) => t + d.amount, 0))})</h2>
                    {data.dieselToPay.map((d) => (
                      <div key={d.id} className="bg-white rounded-xl border border-hairline p-3 flex flex-wrap items-center justify-between gap-3">
                        <div className="flex gap-3 min-w-0">
                          <span className="w-8 h-8 rounded-lg bg-[#e8f7ee] text-[#16a34a] flex items-center justify-center shrink-0"><Fuel className="w-4 h-4" /></span>
                          <div className="min-w-0">
                            <p className="text-[14px] font-semibold text-ink-secondary">{d.driver || "No driver"} · {rupees(d.amount)}</p>
                            <p className="text-[12.5px] text-ink-mute">
                              {d.lr_no} to {d.to_location} · saved {litres(d.litres - d.used)} × ₹{d.rate} · finished {fmtDate(d.closed_on)}
                            </p>
                          </div>
                        </div>
                        <button onClick={() => setPaying(d)} className="h-9 px-4 rounded-lg bg-emerald-600 text-white text-[13px] font-semibold">Pay {rupees(d.amount)}</button>
                      </div>
                    ))}
                  </section>
                )}
              </div>
              <Trucks onRoad={data.onRoad} idle={data.idle} claims={data.claims} today={data.today} />
            </div>
          </>
        )}
      </div>
      {paying && (
        <PayDialog
          title={`Pay ${paying.driver || paying.vehicle_no}`}
          amount={paying.amount}
          onClose={() => setPaying(null)}
          onConfirm={async (p) => {
            await api.diesel.act({ lr_id: paying.id, action: "pay", ...p });
            setPaying(null);
            load();
          }}
        />
      )}
    </div>
  );
}

// A trip "on the road" longer than this looks like a wrong LR date, not a real trip.
const WRONG_DATE = 60;
// A truck standing longer than this many days gets a warning.
const IDLE_WARN = 3;
const SHOW = [["road", "On the road"], ["idle", "Standing idle"], ["all", "All trucks"]];
// How the trucks list is ordered; "driver" and "truck" also put that name first on each card.
const SORTS = [["attention", "Needs attention first"], ["driver", "Driver name (A–Z)"], ["truck", "Truck number"], ["days", "Most days first"]];
const abc = (a, b) => (a || "\uffff").localeCompare(b || "\uffff", "en", { numeric: true, sensitivity: "base" });
const ORDER = {
  attention: (a, b) => b.issues.length - a.issues.length || (b.days ?? 1e9) - (a.days ?? 1e9),
  driver: (a, b) => abc(a.driver, b.driver) || abc(a.vehicle_no, b.vehicle_no),
  truck: (a, b) => abc(a.vehicle_no, b.vehicle_no),
  days: (a, b) => (b.days ?? 1e9) - (a.days ?? 1e9),
};
const compactKey = (s) => (s || "").toLowerCase().replace(/[\s-]/g, "");

// Own trucks: on the road (with advance, spends, diesel) and standing idle (with their last trip), in the order picked.
function Trucks({ onRoad, idle, claims, today }) {
  const [show, setShow] = useState("road");
  const [view, setView] = useState("detailed");
  const [sort, setSort] = useState("attention");
  const [q, setQ] = useState("");
  const [onlyIssues, setOnlyIssues] = useState(false);
  useEffect(() => {
    const v = localStorage.getItem("transit_view");
    if (v === "compact") setView(v);
    const o = localStorage.getItem("transit_sort");
    if (ORDER[o]) setSort(o);
  }, []);
  const pickView = (v) => {
    setView(v);
    localStorage.setItem("transit_view", v);
  };
  const pickSort = (o) => {
    setSort(o);
    localStorage.setItem("transit_sort", o);
  };
  const byDriver = sort === "driver";

  const all = useMemo(() => {
    const road = onRoad.map((t) => {
      const mine = claims.filter((c) => c.lr_id === t.id && c.status !== "rejected");
      const days = daysOn(t.lr_date, today);
      const issues = [
        t.category === "line" && !t.given_on && "Advance not given",
        t.diesel?.left < 0 && `Diesel over by ${litres(-t.diesel.left)}`,
        days > WRONG_DATE ? "LR date looks wrong, check it" : days > LONG[t.category] && `${days} days on the road`,
        mine.some((c) => c.status === "pending") && "Spend to check",
      ].filter(Boolean);
      return { ...t, key: `r${t.id}`, road: true, days, issues, spends: mine.reduce((s, c) => s + claimValue(c), 0) };
    });
    const stand = idle.map((v) => {
      const days = v.last_date ? daysOn(v.last_date, today) - 1 : null;
      const issues = [
        days == null ? "No trip yet" : days > IDLE_WARN && `Standing ${days} days`,
        v.vehicle_status === "Maintenance" && "In maintenance",
        !v.driver && "No driver set",
      ].filter(Boolean);
      return { ...v, key: `i${v.vehicle_id}`, road: false, days, issues };
    });
    return { road, idle: stand };
  }, [onRoad, idle, claims, today]);

  const list = show === "road" ? all.road : show === "idle" ? all.idle : [...all.road, ...all.idle];
  const needle = compactKey(q);
  const shown = list
    .filter(
      (t) =>
        (!onlyIssues || t.issues.length) &&
        (!needle || [t.vehicle_no, t.driver, t.lr_no, t.to_location, t.to_place, t.from_location, t.last_lr_no, t.last_to].some((v) => compactKey(v).includes(needle)))
    )
    .sort(ORDER[sort]);
  const withIssues = list.filter((t) => t.issues.length).length;
  const counts = { road: all.road.length, idle: all.idle.length, all: all.road.length + all.idle.length };
  const select = "h-10 px-2.5 rounded-lg border border-hairline bg-white text-[13.5px] text-ink-secondary min-w-0";

  return (
    <section className="bg-white rounded-xl border border-hairline xl:sticky xl:top-4">
      <div className="p-4 border-b border-hairline space-y-3">
        <div className="grid grid-cols-3 gap-1 p-1 rounded-lg bg-surface-container" role="tablist">
          {SHOW.map(([k, label]) => (
            <button key={k} role="tab" aria-selected={show === k} onClick={() => setShow(k)}
              className={`h-9 rounded-md text-[12.5px] font-semibold ${show === k ? "bg-white text-ink-secondary shadow-sm" : "text-ink-mute"}`}>
              {label} <span className="opacity-70">{counts[k]}</span>
            </button>
          ))}
        </div>
        <label className="flex items-center gap-2 h-10 px-3 rounded-lg border border-hairline focus-within:border-primary">
          <Search className="w-4 h-4 text-ink-mute" />
          <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search truck, driver, LR or place" className="flex-1 min-w-0 bg-transparent text-[14px] focus:outline-none" />
          {q && <button onClick={() => setQ("")} aria-label="Clear search" className="text-ink-mute"><X className="w-4 h-4" /></button>}
        </label>
        <div className="grid grid-cols-2 gap-2">
          <select value={sort} onChange={(e) => pickSort(e.target.value)} aria-label="Sort by" className={select}>
            {SORTS.map(([k, label]) => <option key={k} value={k}>Sort: {label}</option>)}
          </select>
          <select value={view} onChange={(e) => pickView(e.target.value)} aria-label="View" className={select}>
            <option value="detailed">Detailed view</option>
            <option value="compact">Compact: numbers only</option>
          </select>
        </div>
        <button onClick={() => setOnlyIssues(!onlyIssues)} aria-pressed={onlyIssues}
          className={`h-9 px-3 rounded-full text-[12.5px] font-semibold border inline-flex items-center gap-1.5 ${onlyIssues ? "bg-[#b45309] border-[#b45309] text-white" : "border-hairline text-ink-secondary"}`}>
          <TriangleAlert className="w-3.5 h-3.5" /> Only needs attention ({withIssues})
        </button>
      </div>
      {!shown.length ? (
        <p className="py-10 text-center text-[13px] text-ink-mute">{list.length ? "No truck matches." : show === "idle" ? "Every truck is on the road." : "No own truck is on the road."}</p>
      ) : view === "compact" ? (
        <div className="p-3 grid grid-cols-2 sm:grid-cols-3 xl:grid-cols-2 gap-2 xl:max-h-[calc(100dvh-300px)] xl:overflow-y-auto">
          {shown.map((t) => (
            <button key={t.key} onClick={() => { setQ(t.vehicle_no); pickView("detailed"); }} title={t.issues.join(", ") || "All fine"}
              className={`relative text-left rounded-lg border p-2.5 ${t.issues.length ? "border-[#f3df9c] bg-[#fffbec]" : "border-hairline bg-white"}`}>
              <span className={`absolute -top-1.5 -right-1.5 min-w-6 h-6 px-1.5 rounded-full text-[11.5px] font-bold flex items-center justify-center ${t.issues.length ? "bg-[#dc2626] text-white" : "bg-[#e8f7ee] text-[#16a34a]"}`}>
                {t.issues.length || "✓"}
              </span>
              <span className={`block text-[13.5px] font-bold truncate pr-3 ${byDriver && !t.driver ? "text-[#b45309]" : "text-ink-secondary"} ${byDriver ? "" : "tracking-wide"}`}>
                {byDriver ? t.driver || "No driver" : t.vehicle_no}
              </span>
              <span className="block text-[11.5px] text-ink-secondary truncate">{byDriver ? t.vehicle_no : t.driver || "No driver"}</span>
              <span className="block text-[11.5px] text-ink-mute truncate">
                {t.road ? `→ ${t.to_location} · day ${t.days}` : t.days == null ? "Idle · no trip" : `Idle ${t.days} d`}
              </span>
            </button>
          ))}
        </div>
      ) : (
        <ul className="divide-y divide-hairline xl:max-h-[calc(100dvh-300px)] xl:overflow-y-auto">
          {shown.map((t) => (
            <li key={t.key} className="p-4 space-y-2.5">
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0 space-y-1">
                  {byDriver && <p className={`text-[16px] font-bold ${t.driver ? "text-ink-secondary" : "text-[#b45309]"}`}>{t.driver || "No driver set"}</p>}
                  <div className="flex items-center gap-2 flex-wrap">
                    <Plate no={t.vehicle_no} small />
                    {t.category && <span className={`h-6 px-2 rounded-md text-[11px] font-bold uppercase flex items-center ${t.category === "line" ? "bg-[#e8f0fe] text-[#1d4ed8]" : "bg-[#f3e8ff] text-[#7e22ce]"}`}>{t.category}</span>}
                    {!t.road && <span className="h-6 px-2 rounded-md text-[11px] font-bold uppercase flex items-center bg-surface-container text-ink-mute">Idle</span>}
                  </div>
                  {t.road ? (
                    <>
                      <p className="text-[14.5px] font-semibold text-ink-secondary truncate">{t.from_location} → {t.to_location}</p>
                      <p className="text-[12.5px] text-ink-mute">
                        <Link href={`/lrs/${t.id}`} className="font-semibold text-primary">{t.lr_no}</Link> · since {fmtDate(t.lr_date)} · day {t.days}
                      </p>
                    </>
                  ) : t.last_id ? (
                    <p className="text-[12.5px] text-ink-mute">
                      Last trip <Link href={`/lrs/${t.last_id}`} className="font-semibold text-primary">{t.last_lr_no}</Link> · {t.last_from} → {t.last_to} · {fmtDate(t.last_date)} ({t.last_status})
                    </p>
                  ) : (
                    <p className="text-[12.5px] text-ink-mute">No trip yet</p>
                  )}
                </div>
                {t.driver_phone && (
                  <a href={`tel:${t.driver_phone}`} aria-label={`Call ${t.driver}`} className="w-10 h-10 rounded-full bg-[#e8f7ee] text-[#16a34a] flex items-center justify-center shrink-0">
                    <Phone className="w-4 h-4" />
                  </a>
                )}
              </div>
              {!byDriver && <p className="text-[13px] text-ink-secondary">{t.driver || <span className="text-[#b45309]">No driver set</span>}</p>}
              {t.road && (
                <div className="grid grid-cols-2 gap-2 text-[12px]">
                  <Money label="Trip advance" value={t.given_on ? rupees((t.advance || 0) + (t.maintenance || 0)) : t.category === "line" ? "Not given" : "—"} warn={t.category === "line" && !t.given_on} />
                  <Money label="Driver spends" value={rupees(t.spends)} />
                </div>
              )}
              {t.diesel && (
                <div className="space-y-1">
                  <DieselBar t={t.diesel} />
                  <p className="text-[11.5px] text-ink-mute">Diesel {litres(t.diesel.used)} used of {litres(t.diesel.litres)}</p>
                </div>
              )}
              {t.issues.length > 0 && (
                <div className="flex flex-wrap gap-1.5">
                  {t.issues.map((i) => (
                    <span key={i} className="h-7 px-2.5 rounded-full bg-[#fffbec] border border-[#f3df9c] text-[#854d0e] text-[11.5px] font-semibold inline-flex items-center gap-1">
                      <TriangleAlert className="w-3.5 h-3.5" /> {i}
                    </span>
                  ))}
                  {t.issues.includes("Advance not given") && (
                    <Link href="/payouts?tab=line" className="h-7 px-2.5 rounded-full bg-primary text-white text-[11.5px] font-semibold inline-flex items-center">Give advance</Link>
                  )}
                </div>
              )}
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}


const Money = ({ label, value, warn }) => (
  <div className="rounded-lg bg-surface-container px-2.5 py-1.5">
    <p className="text-ink-mute">{label}</p>
    <p className={`text-[14px] font-bold ${warn ? "text-[#b45309]" : "text-ink-secondary"}`}>{value}</p>
  </div>
);

const TONES = {
  blue: "bg-[#e8f0fe] text-[#2563eb]",
  green: "bg-[#e8f7ee] text-[#16a34a]",
  red: "bg-[#fdecec] text-[#dc2626]",
  amber: "bg-[#fff4dc] text-[#b45309]",
  teal: "bg-[#e3f2f6] text-[#13829f]",
};

function Stat({ icon: Icon, tone, label, value, hint }) {
  return (
    <div className="bg-surface rounded-lg border border-hairline shadow-[0_1px_2px_rgba(16,24,40,0.04)] p-3.5 md:p-5 flex flex-col sm:flex-row items-start sm:items-center gap-2.5 sm:gap-4">
      <div className={`w-10 h-10 md:w-12 md:h-12 rounded-lg flex items-center justify-center shrink-0 ${TONES[tone]}`}>
        <Icon className="w-5 h-5 md:w-6 md:h-6" strokeWidth={1.8} />
      </div>
      <div className="min-w-0 w-full">
        <p className="text-[13px] text-ink-mute">{label}</p>
        <p className="text-[22px] md:text-[24px] leading-tight font-bold text-ink-secondary">{value}</p>
        <p className="text-[11.5px] text-ink-mute truncate" title={hint}>{hint}</p>
      </div>
    </div>
  );
}
