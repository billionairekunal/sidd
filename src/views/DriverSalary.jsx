"use client";

import { useEffect, useState } from "react";
import { ChevronLeft, ChevronRight, CheckCircle2, Clock } from "lucide-react";
import { api } from "../lib/api";
import { fmtDate, todayIST } from "../lib/papers";
import { monthLabel } from "../lib/payroll";
import OfficeHeader from "../components/OfficeHeader";

export const rupees = (n) => `${n < 0 ? "−" : ""}₹${Math.abs(n || 0).toLocaleString("en-IN")}`;

const shift = (month, by) => {
  const [y, m] = month.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1 + by, 1)).toISOString().slice(0, 7);
};

export default function DriverSalary() {
  const thisMonth = todayIST().slice(0, 7);
  const [month, setMonth] = useState(thisMonth);
  const [data, setData] = useState(null);
  const [first, setFirst] = useState(thisMonth); // month the driver was added: nothing to show before it
  const [error, setError] = useState("");

  useEffect(() => {
    let stale = false;
    setData(null);
    setError("");
    api.driver
      .salary(month)
      .then((d) => {
        if (stale) return;
        setData(d);
        setFirst(d.since);
      })
      .catch((e) => !stale && setError(e.message));
    return () => {
      stale = true;
    };
  }, [month]);

  const arrow = "w-11 h-11 rounded-xl bg-white border border-hairline flex items-center justify-center text-ink-secondary disabled:opacity-30";

  return (
    <div className="flex-1 flex flex-col">
      <OfficeHeader />
      <div className="flex-1 p-4 md:px-xxl md:py-xl space-y-4 w-full max-w-xl">
        <h1 className="text-[22px] md:text-[26px] font-bold text-ink-secondary tracking-tight">My Salary</h1>

        <div className="flex items-center justify-between gap-3">
          <button onClick={() => setMonth(shift(month, -1))} disabled={month <= first} aria-label="Previous month" className={arrow}><ChevronLeft className="w-5 h-5" /></button>
          <p className="text-[16px] font-bold text-ink-secondary">{monthLabel(month)}</p>
          <button onClick={() => setMonth(shift(month, 1))} disabled={month >= thisMonth} aria-label="Next month" className={arrow}><ChevronRight className="w-5 h-5" /></button>
        </div>

        {error ? (
          <p className="text-error text-sm">{error}</p>
        ) : !data ? (
          <p className="text-ink-mute text-sm py-10 text-center">Loading…</p>
        ) : (
          <>
            <section className="rounded-2xl p-5 text-white bg-gradient-to-br from-[#0f2a35] to-primary">
              <p className="text-[13px] text-white/75">{data.paidOn ? "Salary paid" : month === thisMonth ? "Estimated salary" : "Salary to receive"}</p>
              <p className="text-[36px] font-extrabold leading-tight">{rupees(data.net)}</p>
              <p className="mt-1 text-[13px] font-semibold flex items-center gap-1.5">
                {data.paidOn ? <CheckCircle2 className="w-4 h-4" /> : <Clock className="w-4 h-4" />}
                {data.paidOn ? `Paid on ${fmtDate(data.paidOn)}${data.mode ? ` · ${data.mode}` : ""}` : "Not paid yet"}
              </p>
            </section>

            <section className="bg-white rounded-xl border border-hairline px-4">
              <Row label="Fixed salary" value={data.fixed} />
              <Row label="Bhatta" value={data.bhatta} />
              {data.kind === "local_driver" ? <Row label={`Trip pay (${data.tripCount} trips)`} value={data.tripPay} /> : null}
              <Row label="Advance taken" value={-data.advance} />
              {data.adjustment ? <Row label="Other (added / cut)" value={data.adjustment} /> : null}
              <Row label="Total" value={data.net} bold />
            </section>

            {data.kind === "line_driver" && (
              <section className="bg-white rounded-xl border border-hairline px-4">
                <Row label="Trips this month" text={data.tripCount} />
                <Row label="Trip money already given" value={data.tripAdvances} />
              </section>
            )}
            {!data.paidOn && data.unpriced > 0 && (
              <p className="text-[12.5px] text-[#a16207]">Office has not set the rate for {data.unpriced} trip{data.unpriced === 1 ? "" : "s"} yet, so the total may change.</p>
            )}
            <p className="text-[12.5px] text-ink-mute">Something wrong? Please call the office.</p>
          </>
        )}
      </div>
    </div>
  );
}

function Row({ label, value, text, bold }) {
  return (
    <div className={`flex items-center justify-between gap-3 py-3 border-b border-hairline last:border-b-0 text-[15px] ${bold ? "font-bold text-ink-secondary" : "text-[#46525c]"}`}>
      <span>{label}</span>
      <span className="font-semibold text-ink-secondary">{text ?? rupees(value)}</span>
    </div>
  );
}
