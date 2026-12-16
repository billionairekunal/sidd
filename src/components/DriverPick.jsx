"use client";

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
// The driver saved on an LR / booking → the picker's value.
export function pickFor(drivers, id, name, phone) {
  const p = drivers.find((d) => d.id === id && (!name || d.name === name));
  return p ? { pick: String(p.id), name: p.name, phone: phone || p.phone || "" } : { pick: name ? OTHER : "", name: name || "", phone: phone || "" };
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
