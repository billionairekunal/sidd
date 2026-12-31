"use client";

import { Check, Star } from "lucide-react";
import SolidIcon from "./SolidIcon";

// Parts of the LR forms (New LR, Returnable LR).

// One numbered part of the form; the number turns into a green tick when its main boxes are filled.
export function Step({ n, title, tag, done, vip, children }) {
  return (
    <section aria-label={`Step ${n}: ${title}`} className={`rounded-[24px] scroll-mt-3 md:scroll-mt-[68px] border shadow-[0_14px_34px_-20px_rgb(4_20_92/0.55)] ${vip ? "bg-[#04145c] border-[#04145c]" : "bg-primary-container border-hairline"}`}>
      <div className="flex items-center gap-3 px-lg py-3 min-h-[64px]">
        <span className={`w-10 h-10 shrink-0 rounded-[999px] flex items-center justify-center text-[18px] font-extrabold text-white ${done ? "bg-[#15803d]" : "bg-gradient-to-b from-[#1f6bff] to-[#0b4fd6]"}`}>
          {done ? <Check className="w-5 h-5" strokeWidth={3} aria-label="Filled" /> : n}
        </span>
        <h2 className={`flex-1 min-w-0 text-[18px] max-[359px]:text-[15px] md:text-[20px] leading-tight font-extrabold flex items-center gap-2 flex-wrap ${vip ? "text-white" : "text-ink-secondary"}`}>
          {title}
          {tag}
        </h2>
        {vip && (
          <span className="shrink-0 inline-flex items-center gap-1.5 rounded-[999px] bg-gradient-to-b from-[#ffd84d] to-[#ffb800] text-[#2a1c00] text-[12px] font-bold px-3 py-2 whitespace-nowrap">
            <Star className="w-3.5 h-3.5" fill="currentColor" aria-hidden="true" /> Very Important
          </span>
        )}
      </div>
      <div className="bg-white rounded-[22px] p-lg space-y-lg">{children}</div>
    </section>
  );
}

// The real places, printed small beside From / To (which are the rate card's names).
export function SmallPlaces({ form, set, ai }) {
  return (
    <div className="grid grid-cols-2 gap-2 md:gap-md">
      {[["fromPlace", "From place"], ["toPlace", "To place"]].map(([k, label]) => (
        <Field key={k} icon="pin" label={label} ai={ai.has(k)}>
          <input className="input" value={form[k]} onChange={(e) => set(k, e.target.value)} placeholder="Small on the LR" maxLength={60} />
        </Field>
      ))}
    </div>
  );
}

export function Field({ label, sub, icon, ai = false, children }) {
  return (
    <label className="flex flex-col gap-xs text-sm">
      <span className={`flex items-center gap-x-2 gap-y-1 flex-wrap ${icon ? "text-[15px] font-bold text-ink-secondary" : "font-semibold text-on-surface-variant"}`}>
        {icon && <SolidIcon name={icon} className={icon === "truck" ? "w-7 h-7 text-primary" : "w-[22px] h-[22px] text-primary"} />}
        {label}
        {sub && <span className="text-[13px] font-medium text-on-surface-variant">{sub}</span>}
        {ai && <CheckTag />}
      </span>
      {/* Filled from the scanned photo: highlighted until edited */}
      <div className={ai ? "rounded-lg ring-2 ring-amber-300 bg-amber-50 [&_.input]:bg-amber-50" : ""}>{children}</div>
    </label>
  );
}

export function CheckTag() {
  return (
    <span className="inline-flex items-center rounded bg-amber-100 text-amber-800 text-[10.5px] font-bold uppercase tracking-wide px-1.5 py-0.5">
      From photo · check
    </span>
  );
}
