"use client";

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { AlertTriangle, ChevronDown } from "lucide-react";
import { api, swr } from "../lib/api";
import Select from "../components/Select";
import Skeleton from "../components/Skeleton";
import { rupees } from "../lib/expenses";
import { fmtDate } from "../lib/papers";
import { Plate } from "./Fleet";

const today = () => new Date(Date.now() + 5.5 * 3600e3).toISOString().slice(0, 10); // India
const monthName = (m) => new Date(`${m}-01T00:00:00`).toLocaleDateString("en-IN", { month: "long", year: "numeric" });
const sum = (rows, k = "total") => Math.round(rows.reduce((n, t) => n + (t[k] || 0), 0) * 100) / 100;
const count = (n) => `${n} trip${n === 1 ? "" : "s"}`;
const BY = {
  day: ["Day", (t) => t.date],
  route: ["Route", (t) => t.route],
  truck: ["Truck", (t) => t.truck || "No truck"],
  client: ["Company", (t) => t.client],
};

// Revenue page, first tab: every LR earns its rate-card money the moment it is made (routes/billing.js tripRevenue).
export default function TripRevenue() {
  const [month, setMonth] = useState(() => today().slice(0, 7));
  const [d, setD] = useState(null);
  const [error, setError] = useState("");
  const [by, setBy] = useState("day");
  const [open, setOpen] = useState(null); // null = the newest day stands open
  // Read again every minute and when the office comes back to this screen: new LRs show without a refresh.
  useEffect(() => {
    let on = true;
    setD(null);
    const read = () => swr(() => api.revenue.trips(month), (x) => on && (setD(x), setError(""))).catch((e) => on && setError(e.message));
    const again = () => document.visibilityState === "visible" && read();
    read();
    const timer = setInterval(again, 60_000);
    document.addEventListener("visibilitychange", again);
    return () => {
      on = false;
      clearInterval(timer);
      document.removeEventListener("visibilitychange", again);
    };
  }, [month]);

  const groups = useMemo(() => {
    const m = new Map();
    for (const t of d?.trips || []) {
      const k = BY[by][1](t);
      m.set(k, [...(m.get(k) || []), t]);
    }
    const list = [...m];
    return by === "day" ? list : list.sort((a, b) => sum(b[1]) - sum(a[1]));
  }, [d, by]);

  const now = today(), thisMonth = month === now.slice(0, 7);
  const months = [...new Set([now.slice(0, 7), month, ...(d?.months || [])])].sort().reverse();
  const shownOpen = open ?? (by === "day" ? groups[0]?.[0] : null);
  const trips = d?.trips || [];
  const half = (n) => trips.filter((t) => (Number(t.date.slice(8)) <= 15) === (n === 1));
  const lastDay = new Date(Number(month.slice(0, 4)), Number(month.slice(5)), 0).getDate();

  return (
    <>
      <Select className="w-full sm:w-60" value={month} onChange={(m) => (setMonth(m), setOpen(null))} options={months.map((m) => ({ value: m, label: monthName(m) }))} />
      {error && <p role="alert" className="text-[14px] font-semibold text-error">{error}</p>}
      {!d ? !error && <Skeleton /> : (
        <>
          <section className="grid grid-cols-2 lg:grid-cols-[1.7fr_1fr_1fr_1fr] gap-3">
            <div data-total className="col-span-2 lg:col-span-1 rounded-xl border bg-[#e8f7ee] border-[#bfe6cd] p-4">
              <p className="text-[13.5px] font-semibold text-ink-secondary">{monthName(month)} · {count(trips.length)}</p>
              <p className="mt-1 text-[26px] md:text-[30px] font-bold tracking-tight text-[#15803d]">{rupees(sum(trips))}</p>
              <p className="text-[14px] font-semibold text-ink-secondary">With GST {rupees(Math.round(trips.reduce((n, t) => n + t.total * (1 + t.gst / 100), 0)))}</p>
            </div>
            {thisMonth && <Box label="Today" rows={trips.filter((t) => t.date === now)} className="col-span-2 lg:col-span-1" />}
            <Box label="1 to 15" rows={half(1)} />
            <Box label={`16 to ${lastDay}`} rows={half(2)} />
          </section>

          {trips.length > 0 && (
            <dl className="flex flex-wrap gap-x-8 gap-y-2 rounded-xl border border-hairline bg-white px-4 py-3 text-[14px] text-ink-secondary">
              {[["Trip rates", "rate"], ["Mathadi and unloading", "extra"], ["Return trips (4 = 1)", "back"], ...(trips.some((t) => t.coil) ? [["Coil (per ton)", "coil"]] : [])].map(([label, k]) => <div key={k} className="flex gap-2"><dt>{label}</dt><dd className="font-bold">{rupees(sum(trips, k))}</dd></div>)}
            </dl>
          )}

          {d.missed.length > 0 && (
            <section role="alert" className="rounded-xl border border-error bg-[#fef2f2] p-4 space-y-2">
              <h2 className="flex items-center gap-2 text-[15px] font-bold text-error"><AlertTriangle className="w-5 h-5 shrink-0" /> {d.missed.length} LR{d.missed.length === 1 ? " is" : "s are"} not counted</h2>
              <ul className="space-y-1.5 text-[14px] text-ink-secondary">
                {d.missed.map((t) => <li key={t.id}><Link href={`/lrs/${t.id}`} className="font-bold text-primary">LR {t.lr_no}</Link> · {t.truck} · {t.from} to {t.to} · <b className="text-error">{t.why}</b></li>)}
              </ul>
            </section>
          )}

          {trips.length > 0 && (
            <div className="grid grid-cols-4 sm:inline-grid gap-2">
              {Object.entries(BY).map(([k, [label]]) => <button key={k} aria-pressed={by === k} onClick={() => (setBy(k), setOpen(null))} className={`h-10 px-2 sm:px-5 rounded-lg border text-[14px] font-semibold text-ink-secondary ${by === k ? "border-primary bg-primary/10" : "border-hairline bg-white"}`}>{label}</button>)}
            </div>
          )}
          <div className="space-y-2">
            {groups.map(([k, rows]) => {
              const on = shownOpen === k;
              return (
                <section key={k} data-group className="bg-white rounded-xl border border-hairline">
                  <button aria-expanded={on} onClick={() => setOpen(on ? "" : k)} className="w-full text-left p-3 md:px-4 flex items-center gap-3">
                    <span className="min-w-0 flex-1">
                      <span className="block text-[15px] font-semibold text-ink-secondary">{by === "day" ? `${fmtDate(k)}${k === now ? " · Today" : ""}` : k}</span>
                      <span className="block text-[13.5px] text-ink-secondary">{count(rows.length)}</span>
                    </span>
                    <span className="text-[16px] md:text-[18px] font-bold text-[#15803d] whitespace-nowrap">{rupees(sum(rows))}</span>
                    <ChevronDown className={`w-5 h-5 text-ink-mute shrink-0 transition-transform ${on ? "rotate-180" : ""}`} />
                  </button>
                  {on && <ul className="border-t border-hairline divide-y divide-hairline">{rows.map((t) => <Trip key={t.id} t={t} by={by} />)}</ul>}
                </section>
              );
            })}
          </div>
          {!trips.length && !d.missed.length && <p className="text-[14px] text-ink-mute py-6 text-center">No LR in this month yet.</p>}
        </>
      )}
    </>
  );
}

const Box = ({ label, rows, className = "" }) => (
  <div className={`rounded-xl border border-hairline bg-white p-4 min-w-0 ${className}`}>
    <p className="text-[13.5px] font-semibold text-ink-secondary">{label} · {count(rows.length)}</p>
    <p className="mt-1 text-[20px] md:text-[22px] font-bold tracking-tight text-ink-secondary">{rupees(sum(rows))}</p>
  </div>
);

function Trip({ t, by }) {
  const parts = [[t.rate, "rate"], [t.extra, t.extraLabel.toLowerCase()], [t.back, "return trip share"]].filter(([n]) => n);
  return (
    <li>
      <Link href={`/lrs/${t.id}`} className="flex items-center gap-3 p-3 md:px-4 hover:bg-surface-container-low">
        <span className="min-w-0 flex-1 md:flex md:items-center md:gap-4">
          <span className="flex items-center gap-2 md:w-60 shrink-0"><b className="text-[14.5px] text-primary whitespace-nowrap">LR {t.lr_no}</b>{t.truck && <Plate no={t.truck} small />}</span>
          <span className="block min-w-0 mt-1 md:mt-0">
            <span className="block text-[14px] text-ink-secondary">{by === "route" ? fmtDate(t.date) : t.route}{!["day", "route"].includes(by) && ` · ${fmtDate(t.date)}`}</span>
            {t.tons > 0 && <span className="block text-[13px] text-ink-mute">{t.tons} tons × {rupees(t.perTon)}</span>}
            {parts.length > 1 && <span className="block text-[13px] text-ink-mute">{parts.map(([n, label]) => `${rupees(n)} ${label}`).join(" + ")}</span>}
          </span>
        </span>
        <span className="text-[15px] font-bold text-ink-secondary whitespace-nowrap">{rupees(t.total)}</span>
      </Link>
    </li>
  );
}
