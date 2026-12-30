"use client";

import { useEffect, useState } from "react";
import { CalendarClock, Pencil, RotateCcw } from "lucide-react";
import { api } from "../lib/api";
import { clock } from "../lib/attendance";
import { todayIST } from "../lib/papers";
import { askConfirm } from "./confirm";

export const niceDate = (d) => new Date(`${d}T00:00:00Z`).toLocaleDateString("en-GB", { timeZone: "UTC", day: "numeric", month: "short", year: "numeric" });
export const daysAway = (d) => Math.round(Math.abs(Date.parse(d) - Date.parse(todayIST())) / 864e5);

// The LR's date: locked on today and the time now. value "" = locked: nothing is sent and the server puts the day the LR is
// saved. Only a tap on Change opens it; a photo never sets it (LR 145 was saved as 2025 from a blurry photo and "vanished").
export function LrDate({ value, onChange }) {
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    const t = setInterval(() => setNow(new Date()), 15000);
    return () => clearInterval(t);
  }, []);
  const btn = "shrink-0 inline-flex items-center gap-1.5 h-9 px-3 rounded-lg border border-hairline bg-white text-[14px] font-semibold text-primary";
  return (
    <div className="flex flex-col gap-xs text-sm">
      <span className="font-semibold text-on-surface-variant">LR Date</span>
      {value ? (
        <div className="flex items-center gap-2">
          <input type="date" aria-label="LR Date" className="input flex-1 min-w-0" value={value} onChange={(e) => e.target.value && onChange(e.target.value)} />
          <button type="button" className={btn} onClick={() => onChange("")}>
            <RotateCcw className="w-4 h-4" /> Today
          </button>
        </div>
      ) : (
        <div className="input flex items-center gap-2 bg-surface-container !py-1 !pr-1.5" data-lrdate>
          <CalendarClock className="w-5 h-5 text-primary shrink-0" aria-hidden="true" />
          <span className="flex-1 min-w-0 font-semibold text-ink-secondary">
            {niceDate(todayIST())}, <span className="whitespace-nowrap">{clock(now.toISOString().slice(0, 19))}</span>
          </span>
          <button type="button" className={btn} onClick={() => onChange(todayIST())}>
            <Pencil className="w-4 h-4" /> Change
          </button>
        </div>
      )}
    </div>
  );
}

// Saves a new LR. Asks first when the date typed is far from today, or the invoice already has an LR.
export async function createLr({ lrDate, ...body }) {
  if (lrDate) {
    body.lrDate = lrDate;
    if (daysAway(lrDate) > 3 && !(await askConfirm(`The LR date is ${niceDate(lrDate)}, but today is ${niceDate(todayIST())}. Is this date right?`, { okLabel: "Yes, it is right", careful: true })))
      throw new Error("Not saved. Please check the LR date.");
  }
  try {
    return await api.lrs.create(body);
  } catch (e) {
    const t = e.data?.sameAs;
    if (!t) throw e;
    const link = { href: `/lrs/${t.id}`, label: `Open LR ${t.lr_no}` };
    if (!(await askConfirm(`${e.message} Make one more LR for the same invoice?`, { okLabel: "Make one more", careful: true, link }))) throw new Error(`Not saved. ${e.message}`);
    return api.lrs.create({ ...body, sameInvoice: true });
  }
}
