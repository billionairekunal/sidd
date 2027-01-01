"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { Minus, Plus, Phone, Mail, ArrowRight, Truck, RefreshCw, ScanLine, CalendarPlus, ClipboardList } from "lucide-react";
import { api, swr } from "../lib/api";
import Skeleton from "../components/Skeleton";
import OfficeHeader from "../components/OfficeHeader";
import Select from "../components/Select";
import { fitsLr, tripNote } from "../lib/lrFields";
import DriverPick, { driverBody, ownDriver, pickFor } from "../components/DriverPick";
import { askConfirm } from "../components/confirm";

// Truck Booking: the client asks for N trucks → we give the next LR no. + truck + driver by email first;
// their invoice comes later: "Scan invoice" on the booking opens New LR with everything ready. Server: src/server/routes/bookings.js.

const REASONS = ["Truck breakdown", "Driver sick", "Driver on leave", "Driver changed", "Truck needed elsewhere"];
const when = (t) =>
  t ? new Date(`${String(t).replace(" ", "T")}Z`).toLocaleString("en-IN", { timeZone: "Asia/Kolkata", day: "2-digit", month: "short", hour: "2-digit", minute: "2-digit" }) : "";

const emptyRow = () => ({ vehicleId: "", pick: "", name: "", phone: "" });
const toBody = (r) => ({ vehicleId: Number(r.vehicleId) || null, ...driverBody(r) });

export default function TruckBooking() {
  const [d, setD] = useState(null);
  const [error, setError] = useState("");
  const [msg, setMsg] = useState("");
  const [rows, setRows] = useState([emptyRow()]);
  const [saving, setSaving] = useState(false);
  const [tab, setTab] = useState(null); // "new" | "booked"; until one is tapped: booked when a truck is waiting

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
      setTab("booked");
      document.querySelector("main")?.scrollTo(0, 0);
      await load();
    } catch (e) {
      setError(e.message);
    } finally {
      setSaving(false);
    }
  }

  const waiting = d.bookings.filter((b) => b.status === "booked").reverse(); // lowest LR no. first
  const made = d.bookings.filter((b) => b.status !== "booked");

  const open = tab || (waiting.length ? "booked" : "new");

  return (
    <Shell>
      <section className="btn-blue rounded-[24px] px-5 py-4 flex items-center justify-between gap-4">
        <div>
          <p className="text-[13px] font-semibold text-white/80">Next LR No.</p>
          <p className="text-[42px] leading-none font-extrabold">{d.next[0]}</p>
        </div>
        <div className="text-right">
          <p className="text-[13px] font-semibold text-white/80">Waiting for invoice</p>
          <p className="text-[26px] leading-tight font-extrabold">{waiting.length}</p>
        </div>
      </section>

      <div role="tablist" className="grid grid-cols-2 gap-3">
        {[
          ["new", "Book a truck", CalendarPlus],
          ["booked", `Booked LRs (${waiting.length})`, ClipboardList],
        ].map(([key, label, Icon]) => (
          <button
            key={key}
            type="button"
            role="tab"
            aria-selected={open === key}
            onClick={() => (setTab(key), setMsg(""), setError(""))}
            className={`min-h-[56px] px-2 rounded-[18px] flex items-center justify-center gap-2 text-[15px] font-bold transition active:scale-[0.98] ${
              open === key ? "bg-primary text-white" : "bg-white border border-hairline text-ink-secondary"
            }`}
          >
            <Icon className="w-5 h-5 shrink-0" strokeWidth={2.2} /> {label}
          </button>
        ))}
      </div>
      {msg && <p role="status" className="text-[#14532d] bg-[#dcfce7] px-md py-md rounded-lg text-[15px] font-semibold">✓ {msg}</p>}

      {open === "new" ? (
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
              taken={(t) => (t.booked ? `already booked, LR ${t.booked}` : rows.some((x, j) => j !== i && x.vehicleId === String(t.id)) && "picked above or below")}
              allTrucks={d.trucks}
              drivers={d.drivers}
              typed={d.typed}
              onChange={(p) => setRow(i, p)}
            />
          ))}
        </div>
        {error && <p className="text-error bg-error-container/40 px-md py-sm rounded-lg text-sm">{error}</p>}
        <div className="flex flex-wrap items-center justify-end gap-md">
          {!d.mailOn && <p className="mr-auto text-[13px] text-[#9a3412]">Email is OFF in Settings → LR email.</p>}
          <button type="button" onClick={save} disabled={saving} className="btn-blue w-full sm:w-auto min-h-[54px] px-xl rounded-[18px] text-[16px] font-bold disabled:opacity-60 flex items-center justify-center gap-2">
            <Mail className="w-4 h-4" />
            {saving ? "Saving…" : `Book ${rows.length} truck${rows.length === 1 ? "" : "s"} & email`}
          </button>
        </div>
      </section>
      ) : (
        <>
          <List title="Waiting for invoice" empty="No truck is waiting." list={waiting} d={d} reload={load} />
          <List title="LR made" empty="" list={made} d={d} reload={load} />
        </>
      )}
    </Shell>
  );
}

function Shell({ children }) {
  return (
    <div className="flex-1 flex flex-col">
      <OfficeHeader />
      <div className="p-lg md:p-xxl space-y-lg max-w-5xl">
        <header>
          <h1 className="text-3xl font-semibold text-ink-secondary">Truck Booking</h1>
        </header>
        {children}
      </div>
    </div>
  );
}

// Truck + driver pickers (new booking and the change form).
// Every truck is listed, free ones first; taken(truck) = why it can't be picked (shown grey), else nothing.
function DriverFields({ row, trucks, taken, allTrucks, drivers, typed, onChange, truckLabel = "Truck" }) {
  const truck = allTrucks.find((t) => String(t.id) === row.vehicleId);
  const list = trucks.map((t) => ({ t, why: taken(t), free: t.status === "Available" })).sort((a, b) => !!a.why - !!b.why || b.free - a.free);
  function pickTruck(id) {
    const t = allTrucks.find((x) => String(x.id) === id);
    onChange({ vehicleId: id, ...ownDriver(t, drivers) });
  }
  return (
    <div className="grid grid-cols-1 md:grid-cols-4 gap-sm">
      <label className="flex flex-col gap-1 text-[12.5px] font-medium text-on-surface-variant">
        {truckLabel}
        <Select
          value={row.vehicleId}
          onChange={pickTruck}
          find="Type truck number"
          placeholder="Pick the truck"
          options={list.map(({ t, why, free }) => ({
            value: String(t.id),
            label: t.vehicle_no,
            hint: [t.category === "local" ? "Local" : "Line", t.vehicle_type, why || tripNote(t) || (free ? "free" : t.status.toLowerCase())].filter(Boolean).join(" · "),
            disabled: !!why,
          }))}
        />
      </label>
      <DriverPick crew={{ trucks: allTrucks, drivers, typed }} truck={truck} value={row} onChange={onChange} className="md:col-span-3 grid grid-cols-1 md:grid-cols-3 gap-sm" />
    </div>
  );
}

function BookRow({ i, no, row, taken, allTrucks, drivers, typed, onChange }) {
  return (
    <div className="rounded-lg border border-hairline bg-surface-container-low p-md space-y-sm">
      <p className="text-[13px] font-semibold text-ink-secondary flex items-center gap-2">
        <Truck className="w-4 h-4" /> Truck {i + 1}
        <span className="ml-auto rounded-full bg-[#dbeafe] text-[#1e3a8a] px-3 py-0.5 text-[13px] font-bold">LR {no || "…"}</span>
      </p>
      <DriverFields row={row} trucks={allTrucks} taken={taken} allTrucks={allTrucks} drivers={drivers} typed={typed} onChange={onChange} />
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
  const [label, cls] = b.status === "lr" && !b.canChange ? [b.lr_status === "Cancelled" ? "LR cancelled" : "LR done", STATUS.left[1]] : STATUS[b.status];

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
          <p className="text-[32px] font-extrabold text-[#1e3a8a] leading-none">{b.lr_no}</p>
        </div>
        <span className={`ml-auto rounded-full px-3 py-1 text-[12px] font-bold ${cls}`}>{label}</span>
      </div>
      <div className="text-[14px] space-y-0.5">
        <p className="text-[16px] font-bold text-ink-secondary">{b.vehicle_no}</p>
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
      {b.status === "booked" && !editing && (
        <Link href={`/lrs/new?booking=${b.id}`} className="btn-blue min-h-[56px] rounded-[18px] px-4 flex items-center justify-center gap-2.5 text-[17px] font-bold active:scale-[0.98] transition">
          <ScanLine className="w-6 h-6" strokeWidth={2.4} /> Scan invoice & make LR
        </Link>
      )}
      {editing ? (
        <ChangeForm b={b} d={d} onDone={() => (setEditing(false), reload())} onCancel={() => setEditing(false)} />
      ) : (
        <div className="flex flex-wrap gap-2 pt-1">
          {b.canChange && (
            <button type="button" onClick={() => setEditing(true)} className="px-md min-h-11 rounded-full bg-[#c2410c] text-white text-[13px] font-semibold">
              Change truck / driver
            </button>
          )}
          {b.status === "lr" && b.canChange && (
            <button
              type="button"
              disabled={busy}
              onClick={async () => (await askConfirm(`Truck ${b.vehicle_no} has left loading? After this, LR ${b.lr_no} can't be changed here.`, { okLabel: "Truck left", danger: false })) && run(() => api.bookings.left(b.id))}
              className="px-md min-h-11 rounded-full border border-hairline text-[13px] font-semibold"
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
              className="px-md min-h-11 rounded-full border border-hairline text-error text-[13px] font-semibold"
            >
              Cancel booking
            </button>
          )}
          {d.mailOn && (
            <button type="button" disabled={busy} onClick={() => run(() => api.bookings.mailAgain(b.id))} className="px-md min-h-11 rounded-full border border-hairline text-[13px] font-semibold inline-flex items-center gap-1">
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
  const [row, setRow] = useState({ vehicleId: String(b.vehicle_id), ...pickFor(d.drivers, b.driver_id, b.driver_name, b.driver_phone) });
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  // Every truck not booked for another LR (one that fits the LR once it is made).
  const trucks = d.trucks.filter((t) => !b.lr_id || fitsLr(b, t.category));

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
      <DriverFields row={row} trucks={trucks} taken={(t) => t.id !== b.vehicle_id && t.booked && `already booked, LR ${t.booked}`} allTrucks={d.trucks} drivers={d.drivers} typed={d.typed} onChange={(p) => setRow((r) => ({ ...r, ...p }))} truckLabel="New truck" />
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
        <button type="button" onClick={onCancel} className="px-md min-h-11 rounded-full border border-hairline text-[13px]">
          Back
        </button>
        <button type="button" disabled={busy} onClick={save} className="px-md min-h-11 rounded-full bg-[#c2410c] text-white text-[13px] font-semibold disabled:opacity-60">
          {busy ? "Saving…" : "Save & email change"}
        </button>
      </div>
    </div>
  );
}

