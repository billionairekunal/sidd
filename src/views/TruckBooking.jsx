"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { Minus, Plus, Phone, Mail, ArrowRight, Truck, RefreshCw } from "lucide-react";
import { api, swr } from "../lib/api";
import Skeleton from "../components/Skeleton";
import OfficeHeader from "../components/OfficeHeader";
import Select from "../components/Select";
import { askConfirm } from "../components/confirm";

// Truck Booking: the client asks for N trucks → we give LR no. (own series) + truck + driver by email
// first; their invoice / e-way bill comes later and New LR uses the booking. Server: src/server/routes/bookings.js.

const REASONS = ["Truck breakdown", "Driver sick", "Driver on leave", "Driver changed", "Truck needed elsewhere"];
const OTHER = "other";
const when = (t) =>
  t ? new Date(`${String(t).replace(" ", "T")}Z`).toLocaleString("en-IN", { timeZone: "Asia/Kolkata", day: "2-digit", month: "short", hour: "2-digit", minute: "2-digit" }) : "";

// A truck's own driver (Salaries & Trips), else the name typed on the truck.
function ownDriver(truck, drivers) {
  const p = drivers.find((d) => d.id === truck?.driver_id);
  return p ? { pick: String(p.id), name: p.name, phone: p.phone || "" } : { pick: OTHER, name: truck?.driver_name || "", phone: truck?.driver_phone || "" };
}
const emptyRow = () => ({ vehicleId: "", pick: "", name: "", phone: "" });
const toBody = (r) => ({ vehicleId: Number(r.vehicleId) || null, driverId: r.pick && r.pick !== OTHER ? Number(r.pick) : null, driverName: r.name, driverPhone: r.phone });

export default function TruckBooking() {
  const [d, setD] = useState(null);
  const [error, setError] = useState("");
  const [msg, setMsg] = useState("");
  const [rows, setRows] = useState([emptyRow()]);
  const [saving, setSaving] = useState(false);

  const load = () => swr(() => api.bookings.list(), setD).catch((e) => setError(e.message));
  useEffect(() => {
    load();
  }, []);
  // Emails go just after saving: look again once so the ✓ shows.
  useEffect(() => {
    if (!d?.bookings.some((b) => b.mail_ok == null && !b.mail_error && d.mailOn)) return;
    const t = setTimeout(load, 5000);
    return () => clearTimeout(t);
  }, [d]);

  if (!d) return <Shell>{error ? <p className="text-error">{error}</p> : <Skeleton />}</Shell>;

  const freeTrucks = d.trucks.filter((t) => t.status === "Available" && !t.booked);
  const setCount = (n) => setRows((r) => (n > r.length ? [...r, ...Array.from({ length: n - r.length }, emptyRow)] : r.slice(0, Math.max(1, n))));
  const setRow = (i, patch) => setRows((r) => r.map((x, j) => (j === i ? { ...x, ...patch } : x)));

  async function save() {
    setError("");
    setMsg("");
    const bad = rows.findIndex((r) => !r.vehicleId || !r.name.trim() || r.phone.replace(/\D/g, "").length < 10);
    if (bad >= 0) return setError(`Truck ${bad + 1}: pick the truck, and fill the driver's name and 10-digit mobile.`);
    setSaving(true);
    try {
      const made = await api.bookings.create(rows.map(toBody));
      setMsg(`Booked ${made.length} truck${made.length === 1 ? "" : "s"}: LR ${made.map((b) => b.lr_no).join(", ")}.${d.mailOn ? " Email is going to the client." : " Email is OFF (Settings → LR email), so nothing was emailed."}`);
      setRows([emptyRow()]);
      await load();
    } catch (e) {
      setError(e.message);
    } finally {
      setSaving(false);
    }
  }

  const waiting = d.bookings.filter((b) => b.status === "booked");
  const made = d.bookings.filter((b) => b.status !== "booked");

  return (
    <Shell>
      <section className="bg-surface rounded-xl border border-hairline p-lg space-y-md">
        <div className="flex flex-wrap items-center gap-md justify-between">
          <div>
            <h2 className="text-lg font-semibold text-ink-secondary">New booking</h2>
            <p className="text-[12.5px] text-on-surface-variant">How many trucks did the client ask for?</p>
          </div>
          <div className="flex items-center gap-2">
            <button type="button" aria-label="One truck less" onClick={() => setCount(rows.length - 1)} className="w-11 h-11 rounded-full border border-hairline flex items-center justify-center disabled:opacity-40" disabled={rows.length <= 1}>
              <Minus className="w-5 h-5" />
            </button>
            <span className="w-12 text-center text-2xl font-bold text-ink-secondary">{rows.length}</span>
            <button type="button" aria-label="One truck more" onClick={() => setCount(rows.length + 1)} className="w-11 h-11 rounded-full bg-primary text-on-primary flex items-center justify-center disabled:opacity-40" disabled={rows.length >= 30}>
              <Plus className="w-5 h-5" />
            </button>
          </div>
        </div>

        <div className="space-y-sm">
          {rows.map((r, i) => (
            <BookRow
              key={i}
              i={i}
              no={d.next[i]}
              row={r}
              trucks={freeTrucks.filter((t) => String(t.id) === r.vehicleId || !rows.some((x) => x.vehicleId === String(t.id)))}
              allTrucks={d.trucks}
              drivers={d.drivers}
              onChange={(p) => setRow(i, p)}
            />
          ))}
        </div>
        {error && <p className="text-error bg-error-container/40 px-md py-sm rounded-lg text-sm">{error}</p>}
        {msg && <p className="text-[#166534] bg-[#ecfdf5] px-md py-sm rounded-lg text-sm">{msg}</p>}
        <div className="flex flex-wrap items-center justify-between gap-md">
          <p className="text-[12px] text-on-surface-variant">
            LR numbers of this series start at {d.start}. The final numbers are given when you save.{!d.mailOn && " Email is OFF in Settings → LR email."}
          </p>
          <button type="button" onClick={save} disabled={saving} className="px-xl py-md rounded-full bg-primary hover:bg-primary-press text-on-primary font-semibold disabled:opacity-60 flex items-center gap-2">
            <Mail className="w-4 h-4" />
            {saving ? "Saving…" : `Book ${rows.length} truck${rows.length === 1 ? "" : "s"} & email`}
          </button>
        </div>
      </section>

      <List title="Waiting for invoice" empty="No truck is waiting." list={waiting} d={d} reload={load} />
      <List title="LR made" empty="" list={made} d={d} reload={load} />
    </Shell>
  );
}

function Shell({ children }) {
  return (
    <div className="flex-1 flex flex-col">
      <OfficeHeader />
      <div className="p-lg md:p-xxl space-y-xl max-w-5xl">
        <header>
          <h1 className="text-3xl font-semibold text-ink-secondary">Truck Booking</h1>
          <p className="text-on-surface-variant text-sm mt-xs">
            Give the client the LR no., truck and driver first. When their invoice and e-way bill come, scan them in New LR — the truck no. finds the booking.
          </p>
        </header>
        {children}
      </div>
    </div>
  );
}

// Truck + driver pickers (new booking and the change form).
function DriverFields({ row, trucks, allTrucks, drivers, onChange, truckLabel = "Truck" }) {
  const truck = allTrucks.find((t) => String(t.id) === row.vehicleId);
  const own = drivers.find((p) => p.id === truck?.driver_id);
  function pickTruck(id) {
    const t = allTrucks.find((x) => String(x.id) === id);
    onChange({ vehicleId: id, ...ownDriver(t, drivers) });
  }
  function pickDriver(v) {
    if (v === OTHER) return onChange({ pick: OTHER, name: "", phone: "" });
    const p = drivers.find((x) => String(x.id) === v);
    onChange({ pick: v, name: p.name, phone: p.phone || "" });
  }
  return (
    <div className="grid grid-cols-1 md:grid-cols-4 gap-sm">
      <label className="flex flex-col gap-1 text-[12.5px] font-medium text-on-surface-variant">
        {truckLabel}
        <Select
          value={row.vehicleId}
          onChange={pickTruck}
          placeholder="Pick a free truck"
          options={trucks.map((t) => ({ value: String(t.id), label: t.vehicle_no, hint: [t.category === "local" ? "Local" : "Line", t.vehicle_type].filter(Boolean).join(" · ") }))}
        />
      </label>
      <label className="flex flex-col gap-1 text-[12.5px] font-medium text-on-surface-variant">
        Driver
        <Select
          value={row.pick}
          onChange={pickDriver}
          placeholder={row.vehicleId ? "Pick the driver" : "Pick the truck first"}
          options={[
            ...drivers.map((p) => ({ value: String(p.id), label: p.name, hint: p.id === truck?.driver_id ? "This truck's driver" : p.phone || "" })),
            { value: OTHER, label: "Someone else (replacement)", hint: own ? `Driving for ${own.name}` : "Type name and mobile" },
          ]}
        />
      </label>
      <label className="flex flex-col gap-1 text-[12.5px] font-medium text-on-surface-variant">
        Driver name
        <input className="input" value={row.name} onChange={(e) => onChange({ name: e.target.value })} readOnly={row.pick !== OTHER} placeholder="Name" />
      </label>
      <label className="flex flex-col gap-1 text-[12.5px] font-medium text-on-surface-variant">
        Driver mobile
        <input className="input" inputMode="tel" maxLength={14} value={row.phone} onChange={(e) => onChange({ phone: e.target.value })} placeholder="10-digit mobile" />
      </label>
    </div>
  );
}

function BookRow({ i, no, row, trucks, allTrucks, drivers, onChange }) {
  return (
    <div className="rounded-lg border border-hairline bg-surface-container-low p-md space-y-sm">
      <p className="text-[13px] font-semibold text-ink-secondary flex items-center gap-2">
        <Truck className="w-4 h-4" /> Truck {i + 1}
        <span className="ml-auto rounded-full bg-[#dbeafe] text-[#1e3a8a] px-3 py-0.5 text-[13px] font-bold">LR {no || "…"}</span>
      </p>
      <DriverFields row={row} trucks={trucks} allTrucks={allTrucks} drivers={drivers} onChange={onChange} />
    </div>
  );
}

function MailLine({ ok, error, on }) {
  if (ok) return <span className="text-[#166534]">✓ Emailed</span>;
  if (ok === false) return <span className="text-error">✗ Email failed: {error}</span>;
  if (error) return <span className="text-on-surface-variant">{error.startsWith("Nobody") ? "Not emailed (nobody chosen in Settings)" : "Not emailed (email is OFF)"}</span>;
  return <span className="text-on-surface-variant">{on ? "Sending email…" : "Not emailed"}</span>;
}

function List({ title, empty, list, d, reload }) {
  if (!list.length && !empty) return null;
  return (
    <section className="space-y-sm">
      <h2 className="text-lg font-semibold text-ink-secondary">
        {title} <span className="text-on-surface-variant font-normal">({list.length})</span>
      </h2>
      {!list.length && <p className="text-sm text-on-surface-variant">{empty}</p>}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-md">
        {list.map((b) => (
          <Card key={b.id} b={b} d={d} reload={reload} />
        ))}
      </div>
    </section>
  );
}

const STATUS = {
  booked: ["Waiting for invoice", "bg-[#fef3c7] text-[#92400e]"],
  lr: ["LR made · loading", "bg-[#dbeafe] text-[#1e3a8a]"],
  left: ["Left", "bg-surface-container text-on-surface-variant"],
};

function Card({ b, d, reload }) {
  const [editing, setEditing] = useState(false);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const paid = d.drivers.find((p) => p.id === b.driver_id);
  const replacement = paid && paid.name !== b.driver_name;
  const last = b.changes[0];
  const [label, cls] = b.status === "lr" && !b.canChange ? ["LR done", STATUS.left[1]] : STATUS[b.status];

  async function run(fn) {
    setBusy(true);
    setErr("");
    try {
      await fn();
      await reload();
    } catch (e) {
      setErr(e.message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="bg-surface rounded-xl border border-hairline p-md space-y-sm">
      <div className="flex items-start gap-sm">
        <div className="min-w-0">
          <p className="text-[12px] text-on-surface-variant">LR No.</p>
          <p className="text-2xl font-bold text-[#1e3a8a] leading-none">{b.lr_no}</p>
        </div>
        <span className={`ml-auto rounded-full px-3 py-1 text-[12px] font-bold ${cls}`}>{label}</span>
      </div>
      <div className="text-[14px] space-y-0.5">
        <p className="font-bold text-ink-secondary">{b.vehicle_no}</p>
        <p>
          {b.driver_name}
          {replacement && <span className="ml-2 rounded bg-[#fae8ff] text-[#86198f] text-[11px] font-bold px-1.5 py-0.5">Replacement for {paid.name}</span>}
        </p>
        <a href={`tel:${b.driver_phone}`} className="inline-flex items-center gap-1 text-primary font-semibold">
          <Phone className="w-3.5 h-3.5" /> {b.driver_phone}
        </a>
      </div>
      <p className="text-[12.5px]">
        {last ? (
          <>
            Change emailed: <MailLine ok={last.mail_ok} error={last.mail_error} on={d.mailOn} />
          </>
        ) : (
          <MailLine ok={b.mail_ok} error={b.mail_error} on={d.mailOn} />
        )}
        {b.lr_id && (
          <Link href={`/lrs/${b.lr_id}`} className="ml-3 text-primary font-semibold">
            Open LR →
          </Link>
        )}
      </p>
      {b.changes.length > 0 && (
        <ul className="text-[12px] text-on-surface-variant space-y-1 border-t border-hairline pt-sm">
          {b.changes.map((c) => {
            const was = JSON.parse(c.before);
            const now = JSON.parse(c.after);
            return (
              <li key={c.id} className="flex flex-wrap items-center gap-1">
                <span>{when(c.created_at)}:</span>
                <span className="line-through text-error">{was.vehicle_no !== now.vehicle_no ? was.vehicle_no : was.driver_name}</span>
                <ArrowRight className="w-3 h-3" />
                <span className="font-semibold text-[#166534]">{was.vehicle_no !== now.vehicle_no ? now.vehicle_no : now.driver_name}</span>
                <span>· {c.reason}</span>
              </li>
            );
          })}
        </ul>
      )}
      {err && <p className="text-error text-[12.5px]">{err}</p>}
      {editing ? (
        <ChangeForm b={b} d={d} onDone={() => (setEditing(false), reload())} onCancel={() => setEditing(false)} />
      ) : (
        <div className="flex flex-wrap gap-2 pt-1">
          {b.canChange && (
            <button type="button" onClick={() => setEditing(true)} className="px-md py-1.5 rounded-full bg-[#c2410c] text-white text-[13px] font-semibold">
              Change truck / driver
            </button>
          )}
          {b.status === "lr" && b.canChange && (
            <button
              type="button"
              disabled={busy}
              onClick={async () => (await askConfirm(`Truck ${b.vehicle_no} has left loading? After this, LR ${b.lr_no} can't be changed here.`, { okLabel: "Truck left", danger: false })) && run(() => api.bookings.left(b.id))}
              className="px-md py-1.5 rounded-full border border-hairline text-[13px] font-semibold"
            >
              Truck left
            </button>
          )}
          {b.status === "booked" && (
            <button
              type="button"
              disabled={busy}
              onClick={async () =>
                (await askConfirm(`Cancel booking LR ${b.lr_no} (${b.vehicle_no})?${b.mail_ok ? " The client gets a cancel email." : ""} The number will be used again.`, { okLabel: "Cancel booking" })) &&
                run(() => api.bookings.cancel(b.id))
              }
              className="px-md py-1.5 rounded-full border border-hairline text-error text-[13px] font-semibold"
            >
              Cancel booking
            </button>
          )}
          {d.mailOn && (
            <button type="button" disabled={busy} onClick={() => run(() => api.bookings.mailAgain(b.id))} className="px-md py-1.5 rounded-full border border-hairline text-[13px] font-semibold inline-flex items-center gap-1">
              <RefreshCw className="w-3.5 h-3.5" /> Email again
            </button>
          )}
        </div>
      )}
    </div>
  );
}

// The emergency change: new truck and / or driver + reason → emailed as BEFORE → AFTER.
function ChangeForm({ b, d, onDone, onCancel }) {
  const own = d.drivers.find((p) => p.id === b.driver_id);
  const [row, setRow] = useState({
    vehicleId: String(b.vehicle_id),
    pick: own && own.name === b.driver_name ? String(own.id) : OTHER,
    name: b.driver_name || "",
    phone: b.driver_phone || "",
  });
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  // The booked truck stays in the list; other trucks must be free (same LR type once the LR is made).
  const trucks = d.trucks.filter((t) => t.id === b.vehicle_id || (t.status === "Available" && !t.booked && (!b.lr_id || t.category === b.category)));

  async function save() {
    setBusy(true);
    setErr("");
    try {
      await api.bookings.change(b.id, { ...toBody(row), reason });
      onDone();
    } catch (e) {
      setErr(e.message);
    } finally {
      setBusy(false);
    }
  }
  return (
    <div className="rounded-lg border-2 border-[#fdba74] bg-[#fff7ed] p-md space-y-sm">
      <p className="text-[13px] font-bold text-[#9a3412]">Change for LR {b.lr_no} — the client gets a before / after email{b.lr_id ? " with the revised LR" : ""}.</p>
      <DriverFields row={row} trucks={trucks} allTrucks={d.trucks} drivers={d.drivers} onChange={(p) => setRow((r) => ({ ...r, ...p }))} truckLabel="New truck" />
      <div className="flex flex-wrap gap-1.5">
        {REASONS.map((r) => (
          <button
            key={r}
            type="button"
            onClick={() => setReason(r)}
            className={`px-3 py-1 rounded-full text-[12.5px] border ${reason === r ? "bg-[#c2410c] text-white border-[#c2410c]" : "bg-white border-hairline"}`}
          >
            {r}
          </button>
        ))}
      </div>
      <input className="input" value={reason} onChange={(e) => setReason(e.target.value)} placeholder="Reason (pick above or type)" maxLength={120} />
      {err && <p className="text-error text-[12.5px]">{err}</p>}
      <div className="flex gap-2 justify-end">
        <button type="button" onClick={onCancel} className="px-md py-1.5 rounded-full border border-hairline text-[13px]">
          Back
        </button>
        <button type="button" disabled={busy} onClick={save} className="px-md py-1.5 rounded-full bg-[#c2410c] text-white text-[13px] font-semibold disabled:opacity-60">
          {busy ? "Saving…" : "Save & email change"}
        </button>
      </div>
    </div>
  );
}

// Settings (owner): where the booking LR numbers start.
export function BookingSeriesPanel() {
  const [start, setStart] = useState("");
  const [msg, setMsg] = useState("");
  useEffect(() => {
    api.bookings.series().then((x) => setStart(String(x.start))).catch(() => {});
  }, []);
  async function save() {
    setMsg("");
    try {
      const x = await api.bookings.saveSeries(Number(start));
      setMsg(`Saved. Next booking numbers start from ${x.start} (numbers already used are skipped).`);
    } catch (e) {
      setMsg(e.message);
    }
  }
  return (
    <section className="bg-surface rounded-xl border border-hairline p-lg space-y-sm">
      <h2 className="text-lg font-semibold text-ink-secondary">Truck Booking LR numbers</h2>
      <p className="text-[13px] text-on-surface-variant">Booked trucks get LR numbers from this series, separate from the LR book numbers.</p>
      <div className="flex flex-wrap gap-sm items-center">
        <input className="input max-w-[180px]" inputMode="numeric" value={start} onChange={(e) => setStart(e.target.value.replace(/\D/g, ""))} />
        <button type="button" onClick={save} className="px-lg py-sm rounded-full bg-primary text-on-primary font-medium">
          Save
        </button>
      </div>
      {msg && <p className="text-[13px]">{msg}</p>}
    </section>
  );
}
