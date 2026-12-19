"use client";

import { useState } from "react";
import { UserRound } from "lucide-react";
import Select from "./Select";

// Driver of a truck: its own driver comes by itself; pick another one, or type a new driver (New LR, Change LR, Truck Booking).
// crew = GET /lrs/crew: { trucks, drivers, typed }. value = { pick, name, phone }: pick = payee id | "other" (typing) | "t:<name>" (typed before).
const OTHER = "other";
const digits = (s) => String(s || "").replace(/\D/g, "");

// The truck's own driver; none while he drives another truck (truck.away).
export function ownDriver(truck, drivers) {
  if (!truck || truck.away) return { pick: "", name: "", phone: "" };
  const p = drivers.find((d) => d.id === truck.driver_id);
  if (p) return { pick: String(p.id), name: p.name, phone: p.phone || truck.driver_phone || "" };
  return truck.driver_name ? { pick: OTHER, name: truck.driver_name, phone: truck.driver_phone || "" } : { pick: "", name: "", phone: "" };
}
export const driverBody = (d) => ({ driverId: /^\d+$/.test(d.pick) ? Number(d.pick) : null, driverName: d.name.trim(), driverPhone: d.phone });
// What is missing, or "" when the driver can be saved.
export const driverProblem = (d) => (!d.name.trim() ? "Pick the driver, or type the new driver's name." : digits(d.phone).length < 10 ? `Type ${d.name.trim()}'s 10-digit mobile number.` : "");
// What a new LR sends: the driver picked / typed by hand (or needed, his own being away); null = the truck's own.
export function driverToSend(truck, drivers, value) {
  if (!truck) return null;
  const own = ownDriver(truck, drivers);
  return truck.away || (value && ["pick", "name", "phone"].some((k) => value[k] !== own[k])) ? value || own : null;
}
// The driver saved on an LR / booking → the picker's value.
export function pickFor(drivers, id, name, phone) {
  const p = drivers.find((d) => d.id === id && (!name || d.name === name));
  return p ? { pick: String(p.id), name: p.name, phone: phone || p.phone || "" } : { pick: name ? OTHER : "", name: name || "", phone: phone || "" };
}

// New LR: the truck's own driver with one clear "Change driver" button, or the boxes to pick / type one.
// value = null until it is changed. Give it key={truck.id}: another truck starts closed again.
export function DriverCard({ crew, truck, value, onChange }) {
  const [open, setOpen] = useState(false);
  const own = ownDriver(truck, crew.drivers);
  if (!truck.away && own.name && !open && !value) {
    return (
      <div className="rounded-lg border border-hairline bg-white p-md flex flex-wrap items-center gap-md">
        <span className="w-11 h-11 rounded-[999px] bg-primary-container text-primary flex items-center justify-center shrink-0">
          <UserRound className="w-5 h-5" strokeWidth={2.2} />
        </span>
        <div className="min-w-0 flex-1">
          <p className="text-[12px] font-medium text-on-surface-variant">Driver</p>
          <p className="text-[16px] font-bold text-ink-secondary truncate">{own.name}</p>
          <p className="text-[13px] text-on-surface-variant">{own.phone || "No mobile saved"}</p>
        </div>
        <button type="button" onClick={() => setOpen(true)} className="min-h-11 px-5 rounded-[999px] border-2 border-primary text-primary font-bold text-[14px] hover:bg-primary-container active:scale-95 transition">
          Change driver
        </button>
      </div>
    );
  }
  return (
    <div className="rounded-lg border border-hairline bg-white p-md space-y-sm">
      <DriverPick crew={crew} truck={truck} value={value || own} onChange={onChange} />
      {truck.away ? (
        <p className="text-[12.5px] font-medium text-[#9a3412]">
          {truck.vehicle_no} has no driver now: its driver is on a trip with {truck.away.vehicle_no} (LR {truck.away.lr_no}). Pick or type the driver.
        </p>
      ) : (
        own.name && (
          <button type="button" onClick={() => (onChange(null), setOpen(false))} className="text-[13px] font-semibold text-primary underline">
            Keep {own.name}
          </button>
        )
      )}
    </div>
  );
}

export default function DriverPick({ crew, truck, value, onChange, className = "grid grid-cols-1 md:grid-cols-3 gap-md" }) {
  const own = truck && !truck.away && crew.drivers.find((p) => p.id === truck.driver_id);
  // Every driver, always: the ones of this kind of truck (local / line) first, each with his own truck.
  const kind = truck?.category === "line" ? "line_driver" : "local_driver";
  const rest = crew.drivers.filter((p) => p !== own).sort((a, b) => (b.kind === kind) - (a.kind === kind));
  const opt = (p) => ({
    value: String(p.id),
    label: p.name,
    hint: [
      crew.trucks.find((t) => t.id === p.vehicle_id)?.vehicle_no || "no own truck",
      p === own && "this truck's driver",
      p.out_with && `on trip now${p.out_with.vehicle_id === p.vehicle_id ? "" : ` with ${p.out_with.vehicle_no}`}`,
    ].filter(Boolean).join(" · "),
  });
  function pick(v) {
    if (v === OTHER) return onChange({ pick: OTHER, name: "", phone: "" });
    const p = v.startsWith("t:") ? crew.typed.find((x) => `t:${x.name}` === v) : crew.drivers.find((x) => String(x.id) === v);
    onChange({ pick: v, name: p.name, phone: p.phone || "" });
  }
  const label = "flex flex-col gap-1 text-[12.5px] font-medium text-on-surface-variant";
  return (
    <div className={className}>
      <label className={label}>
        Driver
        <Select
          value={value.pick}
          onChange={pick}
          placeholder="Pick the driver"
          options={[
            ...(own ? [opt(own)] : []),
            { value: OTHER, label: "+ New driver", hint: "Type the name and mobile" },
            ...rest.map(opt),
            ...(crew.typed || []).map((p) => ({ value: `t:${p.name}`, label: p.name, hint: `Typed before · ${p.phone}` })),
          ]}
        />
      </label>
      <label className={label}>
        Driver name
        <input className="input" value={value.name} onChange={(e) => onChange({ ...value, pick: OTHER, name: e.target.value })} readOnly={value.pick !== OTHER && value.pick !== ""} placeholder="Name" maxLength={60} />
      </label>
      <label className={label}>
        Driver mobile
        <input className="input" inputMode="tel" maxLength={14} value={value.phone} onChange={(e) => onChange({ ...value, phone: e.target.value })} placeholder="10-digit mobile" />
      </label>
    </div>
  );
}
