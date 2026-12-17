"use client";

import { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import { ChevronLeft, ChevronRight, X } from "lucide-react";

// Our own From → To calendar (phones: sheet from the bottom; computers: centred card).
// Tap the first day, then the last day. Days after today can't be picked (no LR is dated later).
export const ymd = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
const WEEK = ["Mo", "Tu", "We", "Th", "Fr", "Sa", "Su"];
const nice = (v) => (v ? new Date(`${v}T00:00`).toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric" }) : "");

export default function RangeCalendar({ from, to, onDone, onClose }) {
  const [a, setA] = useState(from);
  const [b, setB] = useState(to);
  const first = a ? new Date(`${a}T00:00`) : new Date();
  const [view, setView] = useState(new Date(first.getFullYear(), first.getMonth(), 1));
  const today = ymd(new Date());

  useEffect(() => {
    const key = (e) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", key);
    document.body.style.overflow = "hidden";
    return () => {
      window.removeEventListener("keydown", key);
      document.body.style.overflow = "";
    };
  }, [onClose]);

  const y = view.getFullYear();
  const m = view.getMonth();
  const lead = (new Date(y, m, 1).getDay() + 6) % 7; // weeks start on Monday
  const cells = [...Array(lead).fill(null), ...Array.from({ length: new Date(y, m + 1, 0).getDate() }, (_, i) => ymd(new Date(y, m, i + 1)))];
  const atNow = ymd(new Date(y, m + 1, 1)) > today; // next month is still to come
  const end = b || a;

  function tap(d) {
    if (!a || b) return setA(d), setB("");
    if (d < a) return setB(a), setA(d);
    setB(d);
  }

  // On <body>: a moving page wrapper would otherwise hold the fixed layer inside itself.
  return createPortal(
    <div data-theme={document.querySelector("[data-theme]")?.dataset.theme} className="fixed inset-0 z-[1000] flex items-end md:items-center justify-center bg-[rgb(8_22_78/0.4)]" onPointerDown={(e) => e.target === e.currentTarget && onClose()}>
      <div role="dialog" aria-modal="true" aria-label="Pick dates" className="w-full md:w-[380px] bg-white rounded-t-[26px] md:rounded-[24px] shadow-2xl px-5 pt-3 pb-[calc(env(safe-area-inset-bottom)+20px)] md:pb-5 animate-[sheetUp_.22s_ease-out]">
        <div className="mx-auto mb-3 h-1.5 w-11 rounded-full bg-hairline md:hidden" />
        <div className="flex items-start justify-between gap-3">
          <div className="grid grid-cols-2 gap-2 flex-1">
            {[["From", a], ["To", end && b ? b : ""]].map(([l, v], i) => (
              <div key={l} className={`rounded-[14px] px-3 py-2 border ${(i === 0 ? !a || b : a && !b) ? "border-primary bg-primary-fixed/50" : "border-hairline"}`}>
                <p className="text-[12px] font-semibold text-ink-mute leading-none">{l}</p>
                <p className={`mt-1 text-[15px] ${v ? "font-bold text-ink-secondary" : "font-medium text-ink-mute"}`}>{v ? nice(v) : i ? "Tap last day" : "Tap first day"}</p>
              </div>
            ))}
          </div>
          <button type="button" aria-label="Close" onClick={onClose} className="h-9 w-9 -mr-1 rounded-full grid place-items-center text-ink-mute hover:bg-surface-container">
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="flex items-center justify-between mt-4 mb-2">
          <button type="button" aria-label="Previous month" onClick={() => setView(new Date(y, m - 1, 1))} className="h-10 w-10 rounded-full grid place-items-center text-ink-secondary hover:bg-surface-container active:scale-95">
            <ChevronLeft className="w-5 h-5" />
          </button>
          <p className="text-[16px] font-bold text-ink-secondary">{view.toLocaleDateString("en-IN", { month: "long", year: "numeric" })}</p>
          <button type="button" aria-label="Next month" disabled={atNow} onClick={() => setView(new Date(y, m + 1, 1))} className="h-10 w-10 rounded-full grid place-items-center text-ink-secondary hover:bg-surface-container active:scale-95 disabled:opacity-30 disabled:pointer-events-none">
            <ChevronRight className="w-5 h-5" />
          </button>
        </div>

        <div className="grid grid-cols-7 text-center text-[12.5px] font-semibold text-ink-mute mb-1">
          {WEEK.map((w) => <span key={w} className="py-1">{w}</span>)}
        </div>
        <div className="grid grid-cols-7 gap-y-1">
          {cells.map((d, i) => {
            if (!d) return <span key={`x${i}`} />;
            const edge = d === a || d === end;
            const inside = a && end && d > a && d < end;
            const later = d > today;
            return (
              <div key={d} className={`h-11 flex items-center justify-center ${inside || (edge && a !== end) ? "bg-primary-fixed" : ""} ${d === a && a !== end ? "rounded-l-full" : ""} ${d === end && a !== end ? "rounded-r-full" : ""}`}>
                <button
                  type="button"
                  disabled={later}
                  aria-pressed={edge}
                  aria-label={nice(d)}
                  onClick={() => tap(d)}
                  className={`h-10 w-10 rounded-full text-[15px] transition active:scale-90 disabled:text-ink-mute/40 ${
                    edge ? "btn-blue font-bold" : d === today ? "ring-[1.5px] ring-inset ring-primary text-primary font-bold" : "text-ink-secondary font-medium hover:bg-surface-container"
                  }`}
                >
                  {Number(d.slice(8))}
                </button>
              </div>
            );
          })}
        </div>

        <div className="flex gap-3 mt-5">
          <button type="button" onClick={() => (setA(""), setB(""))} className="h-12 px-5 rounded-[14px] border border-hairline text-[15px] font-semibold text-ink-secondary hover:bg-surface-container">
            Clear
          </button>
          <button type="button" onClick={() => onDone(a, end || "")} className="btn-blue flex-1 h-12 rounded-[14px] text-[15px] font-bold active:scale-[0.98]">
            {a ? `Show ${a === end ? nice(a) : "these dates"}` : "Show all dates"}
          </button>
        </div>
      </div>
    </div>,
    document.body
  );
}
