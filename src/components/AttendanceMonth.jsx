"use client";

import { ChevronLeft, ChevronRight } from "lucide-react";
import { STATUS } from "../lib/attendance";
import { fmtDate } from "../lib/papers";

const TOTALS = [["present", "Present"], ["late", "Late"], ["half", "Half day"], ["absent", "Absent"], ["leave", "Leave"], ["fix", "No check-out"]];
export const StatusBadge = ({ status }) => <span className={`h-7 px-2.5 rounded-[999px] inline-flex items-center text-[12.5px] font-bold whitespace-nowrap ${STATUS[status].tone}`}>{STATUS[status].label}</span>;

export function Totals({ total }) {
  return (
    <dl className="grid grid-cols-3 sm:grid-cols-6 gap-2">
      {TOTALS.map(([k, label]) => (
        <div key={k} className={`rounded-lg px-2 py-2 text-center ${total[k] ? STATUS[k].tone : "bg-surface-container text-ink-mute"}`}>
          <dd className="text-[19px] font-extrabold leading-tight">{total[k]}</dd>
          <dt className="text-[11.5px] font-semibold">{label}</dt>
        </div>
      ))}
    </dl>
  );
}

// Previous / next stepper for a month or a day.
export function Stepper({ label, onPrev, onNext, nextOff }) {
  const arrow = "w-11 h-11 rounded-xl bg-white border border-hairline flex items-center justify-center text-ink-secondary disabled:opacity-30 shrink-0";
  return (
    <div className="flex items-center justify-between gap-3">
      <button onClick={onPrev} aria-label="Previous" className={arrow}><ChevronLeft className="w-5 h-5" /></button>
      <div className="text-[16px] font-bold text-ink-secondary text-center">{label}</div>
      <button onClick={onNext} disabled={nextOff} aria-label="Next" className={arrow}><ChevronRight className="w-5 h-5" /></button>
    </div>
  );
}

// Calendar of one person's month. onPick(day): the office taps a day to fix it.
export default function AttendanceMonth({ days, today, onPick }) {
  const blanks = (new Date(`${days[0].day}T00:00:00Z`).getUTCDay() + 6) % 7; // weeks start on Monday
  const Cell = onPick ? "button" : "div";
  return (
    <div className="grid grid-cols-7 gap-1">
      {["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"].map((d) => <div key={d} className="text-center text-[11px] font-semibold text-ink-mute py-1">{d}</div>)}
      {Array.from({ length: blanks }, (_, i) => <div key={i} />)}
      {days.map(({ day, status }) => (
        <Cell
          key={day}
          onClick={onPick && (() => onPick(day))}
          aria-label={`${fmtDate(day)}: ${STATUS[status].label}`}
          className={`h-[52px] rounded-lg flex flex-col items-center justify-center ${STATUS[status].tone} ${day === today ? "ring-2 ring-primary" : ""}`}
        >
          <span className="text-[14px] font-bold leading-tight">{Number(day.slice(8))}</span>
          <span className="text-[11px] font-bold leading-tight h-[14px]">{STATUS[status].short}</span>
        </Cell>
      ))}
    </div>
  );
}
