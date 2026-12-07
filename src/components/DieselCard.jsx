"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { ChevronDown, Fuel, Plus } from "lucide-react";
import { api } from "../lib/api";
import { rupees } from "../lib/expenses";
import { fmtDate } from "../lib/papers";
import LogPhoto from "./LogPhoto";

export const litres = (n) => `${Number(n || 0).toLocaleString("en-IN", { maximumFractionDigits: 2 })} L`;

// Fuel gauge: full at the start, empties as diesel is used; all red once it's more than given.
export function DieselBar({ t, dark }) {
  const pct = t.left < 0 ? 100 : (t.left / t.litres) * 100;
  return (
    <div className={`h-3 rounded-[999px] overflow-hidden ${dark ? "bg-white/20" : "bg-surface-container"}`} role="img" aria-label={`${litres(t.left)} left of ${litres(t.litres)}`}>
      <div className={`h-full rounded-[999px] ${t.left < 0 ? "bg-[#f87171]" : t.left < t.litres * 0.15 ? "bg-[#fbbf24]" : "bg-[#34d399]"}`} style={{ width: `${pct}%` }} />
    </div>
  );
}

// Driver's home: diesel left of his running trip, and the money for diesel saved on finished trips.
export default function DieselCard() {
  const [trips, setTrips] = useState([]);
  const [error, setError] = useState("");
  useEffect(() => {
    api.driver.diesel().then(setTrips).catch((e) => setError(e.message));
  }, []);
  const open = trips.filter((t) => !t.closed).reverse(); // the newest trip on top
  const closed = trips.filter((t) => t.closed).reverse();
  const toGet = closed.filter((t) => t.amount > 0 && !t.paid_on);
  const others = closed.filter((t) => !toGet.includes(t)).slice(0, 1);
  return (
    <>
      {error && <p className="text-error text-sm">Diesel: {error}</p>}
      {open.map((t) => <Running key={t.id} t={t} />)}
      {[...toGet, ...others].map((t) => <Finished key={t.id} t={t} />)}
    </>
  );
}

function Running({ t }) {
  const router = useRouter();
  const [show, setShow] = useState(false);
  const over = t.left < 0;
  return (
    <section className="rounded-2xl p-5 text-white bg-gradient-to-br from-[#0f2a35] to-primary">
      <div className="flex items-center justify-between gap-3">
        <p className="flex items-center gap-2 text-[14px] font-semibold"><Fuel className="w-4 h-4" /> {over ? "Extra diesel used" : "Diesel left"}</p>
        <p className="text-[12.5px] text-white/85 truncate">{t.to_location} · {fmtDate(t.lr_date)}</p>
      </div>
      <p className="mt-1 text-[40px] font-extrabold leading-tight">
        {litres(Math.abs(t.left))} <span className="text-[15px] font-semibold text-white/85">{over ? `more than ${litres(t.litres)}` : `of ${litres(t.litres)}`}</span>
      </p>
      <div className="mt-2"><DieselBar t={t} dark /></div>
      <p className="mt-2 text-[13px] text-white/90">
        {over ? "You have used more than the diesel given for this trip." : "For going and coming back. You get money for the diesel you save."}
      </p>
      <div className="mt-4 grid grid-cols-2 gap-2">
        <button onClick={() => router.push("/driver/fuel")} className="h-11 rounded-xl bg-white text-ink-secondary text-[14px] font-bold inline-flex items-center justify-center gap-1.5">
          <Plus className="w-4 h-4" /> Add receipt
        </button>
        <button onClick={() => setShow(!show)} aria-expanded={show} disabled={!t.receipts.length} className="h-11 rounded-xl bg-white/15 text-[14px] font-semibold inline-flex items-center justify-center gap-1.5 disabled:opacity-60">
          Used {litres(t.used)} {t.receipts.length > 0 && <ChevronDown className={`w-4 h-4 transition ${show ? "rotate-180" : ""}`} />}
        </button>
      </div>
      {show && <Receipts list={t.receipts} />}
    </section>
  );
}

const Receipts = ({ list }) => (
  <ul className="mt-3 rounded-xl bg-white text-ink-secondary px-3 divide-y divide-hairline">
    {list.map((r) => (
      <li key={r.id} className="py-2.5 flex items-center gap-3">
        <div className="flex-1 min-w-0">
          <p className="text-[15px] font-bold">− {litres(r.litres)}</p>
          <p className="text-[12.5px] text-ink-mute truncate">{fmtDate(r.logged_date)}{r.station_name && ` · ${r.station_name}`}</p>
        </div>
        {r.has_photo && <LogPhoto kind="fuel" id={r.id} />}
      </li>
    ))}
  </ul>
);

function Finished({ t }) {
  const saved = t.left > 0;
  return (
    <section className={`rounded-2xl border px-4 py-3.5 flex items-center gap-3 ${saved ? "bg-emerald-50 border-emerald-200" : "bg-white border-hairline"}`}>
      <div className="flex-1 min-w-0">
        <p className={`text-[15px] font-bold ${saved ? "text-emerald-900" : "text-ink-secondary"}`}>{saved ? `You saved ${litres(t.left)} diesel` : t.left < 0 ? `${litres(-t.left)} extra diesel used` : "All diesel used"}</p>
        <p className="text-[12.5px] text-[#46525c]">
          Trip to {t.to_location} · used {litres(t.used)} of {litres(t.litres)}
          {saved && t.rate && <> · {litres(t.left)} × ₹{t.rate}</>}
        </p>
      </div>
      {t.amount > 0 && (
        <p className="text-right shrink-0">
          <span className="block text-[19px] font-extrabold text-emerald-800">{rupees(t.amount)}</span>
          <span className="block text-[12px] font-semibold text-emerald-800">{t.paid_on ? `Paid ${fmtDate(t.paid_on)}` : "You will get this"}</span>
        </p>
      )}
    </section>
  );
}
