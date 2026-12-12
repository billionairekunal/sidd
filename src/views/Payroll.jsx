"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { Plus, Trash2, Pencil, ChevronDown, ChevronRight, AlertTriangle, Undo2, Wallet, Truck, Users, Route } from "lucide-react";
import { api } from "../lib/api";
import OfficeHeader from "../components/OfficeHeader";
import { rupees } from "../lib/expenses";
import { todayIST } from "../lib/papers";
import { KINDS, monthLabel } from "../lib/payroll";
import { axleLabel } from "../lib/billing";
import { Modal } from "./Fleet";
import { askConfirm } from "../components/confirm";

const card = "bg-surface rounded-xl border border-hairline";
const th = "py-2 px-2.5 text-left text-[11px] font-semibold uppercase tracking-wider text-on-surface-variant whitespace-nowrap";
const td = "py-1.5 px-2.5 align-middle";
const btn = "inline-flex items-center gap-1.5 h-9 px-4 rounded-md text-sm font-semibold transition-colors disabled:opacity-50";
const primaryBtn = `${btn} bg-primary hover:bg-primary-press text-white`;
const outlineBtn = `${btn} border border-hairline bg-white text-ink-secondary hover:bg-surface-container`;
const smallBtn = "inline-flex items-center gap-1 h-8 px-3 rounded-md text-[12.5px] font-semibold disabled:opacity-50";
const dmy = (d) => (d ? d.split("-").reverse().join("/") : "");
const PAYERS = ["Vinod Sir", "Rohini Mam", "Shinde Mam"]; // most common "Paid by" in the expense book

function Segmented({ value, onChange, options }) {
  return (
    <div className="inline-flex flex-wrap rounded-lg border border-hairline p-0.5 bg-surface-container-low">
      {options.map((o) => (
        <button
          key={o.value}
          type="button"
          onClick={() => onChange(o.value)}
          aria-pressed={value === o.value}
          className={`flex items-center gap-1.5 px-3.5 py-1.5 rounded-md text-sm font-semibold whitespace-nowrap ${
            value === o.value ? "bg-primary text-white" : "text-on-surface-variant hover:text-ink-secondary"
          }`}
        >
          {o.icon && <o.icon className="w-4 h-4" />}
          {o.label}
        </button>
      ))}
    </div>
  );
}

// Which month to pay by default: last month in the first 10 days, else this month.
function defaultMonth() {
  const t = todayIST();
  if (Number(t.slice(8)) > 10) return t.slice(0, 7);
  const [y, m] = t.split("-").map(Number);
  return m === 1 ? `${y - 1}-12` : `${y}-${String(m - 1).padStart(2, "0")}`;
}

export default function Payroll() {
  // ?tab=line (from In-Transit "Give advance"): this month's line trips.
  const fromLink = useSearchParams().get("tab") === "line";
  const [tab, setTab] = useState(fromLink ? "line" : "pay");
  const [month, setMonth] = useState(() => (fromLink ? todayIST().slice(0, 7) : defaultMonth()));
  return (
    <div className="flex-1 flex flex-col min-w-0">
      <OfficeHeader />
      <div className="p-lg md:p-xxl space-y-lg max-w-[1400px] w-full">
        <header className="flex flex-wrap items-end justify-between gap-md">
          <div>
            <h1 className="text-3xl font-semibold text-ink-secondary">Salaries &amp; Trips</h1>
            <p className="text-on-surface-variant text-sm mt-xs">
              Monthly pay of drivers and office staff, and what each line trip is given. Paying writes it into the Expenses book.
            </p>
          </div>
          <Segmented
            value={tab}
            onChange={setTab}
            options={[
              { value: "pay", label: "Monthly pay", icon: Wallet },
              { value: "line", label: "Line trips", icon: Truck },
              { value: "people", label: "People", icon: Users },
              { value: "norms", label: "Trip list", icon: Route },
            ]}
          />
        </header>
        {(tab === "pay" || tab === "line") && (
          <section className={`${card} p-md flex flex-wrap items-center gap-md`}>
            <input type="month" value={month} onChange={(e) => e.target.value && setMonth(e.target.value)} className="input w-auto" aria-label="Month" />
            <span className="text-sm text-on-surface-variant">{monthLabel(month)}</span>
          </section>
        )}
        {tab === "pay" && <MonthlyPay month={month} />}
        {tab === "line" && <LineTrips month={month} />}
        {tab === "people" && <People />}
        {tab === "norms" && <Norms />}
      </div>
    </div>
  );
}

function Stat({ label, value, hint, warn }) {
  return (
    <div className={`${card} p-md`}>
      <p className="text-[11px] font-semibold uppercase tracking-wider text-on-surface-variant">{label}</p>
      <p className="text-xl font-bold text-ink-secondary mt-1">{value}</p>
      <p className={`text-[12px] mt-0.5 ${warn ? "text-[#b45309] font-semibold" : "text-on-surface-variant"}`}>{hint}</p>
    </div>
  );
}

function Flash({ error, notice }) {
  return (
    <>
      {error && <p className="text-error bg-error-container/40 px-md py-sm rounded-lg">{error}</p>}
      {notice && <p className="text-[#15803d] bg-[#e8f7ee] px-md py-sm rounded-lg text-sm font-medium">{notice}</p>}
    </>
  );
}

// Field that saves when it loses focus (only if changed).
function BlurInput({ value, onSave, className = "", ...props }) {
  const [v, setV] = useState(value ?? "");
  useEffect(() => setV(value ?? ""), [value]);
  return (
    <input
      {...props}
      value={v}
      onChange={(e) => setV(e.target.value)}
      onBlur={() => String(v) !== String(value ?? "") && onSave(v)}
      className={`input-sm ${className}`}
    />
  );
}

// Date + paid by + mode, used to pay a month or hand over a trip's cash.
export function PayDialog({ title, amount, onClose, onConfirm, withMode = true }) {
  const [paidOn, setPaidOn] = useState(todayIST());
  const [paidBy, setPaidBy] = useState(PAYERS[0]);
  const [mode, setMode] = useState("Cash");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  async function go() {
    setBusy(true);
    setError("");
    try {
      await onConfirm({ paid_on: paidOn, paid_by: paidBy, mode });
    } catch (err) {
      setError(err.message);
      setBusy(false);
    }
  }
  return (
    <Modal title={title} onClose={onClose}>
      <div className="space-y-md">
        {error && <p className="text-error text-sm">{error}</p>}
        <p className="text-2xl font-bold text-ink-secondary">{rupees(amount)}</p>
        <label className="flex flex-col gap-1 text-sm">
          <span className="font-medium text-on-surface-variant">Date</span>
          <input type="date" className="input" value={paidOn} onChange={(e) => setPaidOn(e.target.value)} />
        </label>
        <label className="flex flex-col gap-1 text-sm">
          <span className="font-medium text-on-surface-variant">Paid by</span>
          <input className="input" list="payers" value={paidBy} onChange={(e) => setPaidBy(e.target.value)} />
          <datalist id="payers">{PAYERS.map((p) => <option key={p} value={p} />)}</datalist>
        </label>
        {withMode && (
          <label className="flex flex-col gap-1 text-sm">
            <span className="font-medium text-on-surface-variant">Mode</span>
            <select className="input" value={mode} onChange={(e) => setMode(e.target.value)}>
              {["Cash", "UPI", "Bank transfer", "Cheque"].map((m) => <option key={m}>{m}</option>)}
            </select>
          </label>
        )}
        <p className="text-[12px] text-on-surface-variant">This also adds the payment to the Expenses book.</p>
        <div className="flex justify-end gap-2">
          <button onClick={onClose} className={outlineBtn}>Cancel</button>
          <button onClick={go} disabled={busy || !paidOn || !paidBy.trim()} className={primaryBtn}>{busy ? "Saving…" : "Confirm"}</button>
        </div>
      </div>
    </Modal>
  );
}

// ---------------- Monthly pay ----------------

function MonthlyPay({ month }) {
  const [data, setData] = useState(null);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [open, setOpen] = useState(() => new Set());
  const [paying, setPaying] = useState(null);

  const load = useCallback(() => {
    setError("");
    return api.payroll.month(month).then(setData).catch((err) => setError(err.message));
  }, [month]);
  useEffect(() => {
    setData(null);
    setNotice("");
    load();
  }, [load]);

  const stats = useMemo(() => {
    if (!data) return null;
    const paid = data.rows.filter((r) => r.saved?.paid_on);
    const due = data.rows.filter((r) => !r.saved?.paid_on && r.net > 0);
    return {
      paid: paid.reduce((s, r) => s + r.net, 0),
      paidCount: paid.length,
      due: due.reduce((s, r) => s + r.net, 0),
      dueCount: due.length,
      unpriced: data.rows.reduce((s, r) => s + (r.saved?.paid_on ? 0 : r.unpriced), 0),
    };
  }, [data]);

  async function saveInputs(r, patch) {
    setError("");
    try {
      await api.payroll.saveInputs({
        month,
        payee_id: r.payee.id,
        advance_taken: r.advance,
        adjustment: r.adjustment,
        note: r.saved?.note || "",
        ...patch,
      });
      await load();
    } catch (err) {
      setError(err.message);
    }
  }

  async function undo(r) {
    if (!await askConfirm(`Undo ${r.payee.name}'s payment for ${data.label}? The Expenses book entry is removed too.`)) return;
    setError("");
    try {
      await api.payroll.pay({ month, payee_id: r.payee.id, undo: true });
      await load();
    } catch (err) {
      setError(err.message);
    }
  }

  if (error && !data) return <p className="text-error">{error}</p>;
  if (!data) return <p className="text-on-surface-variant">Loading…</p>;

  return (
    <div className="space-y-lg">
      <Flash error={error} notice={notice} />
      <section className="grid grid-cols-2 lg:grid-cols-4 gap-md">
        <Stat label={`To pay · ${data.label}`} value={rupees(stats.due)} hint={`${stats.dueCount} people`} />
        <Stat label="Paid" value={rupees(stats.paid)} hint={`${stats.paidCount} people`} />
        <Stat label="Trips without a rate" value={stats.unpriced} hint={stats.unpriced ? "add the company to the driver's rates" : "All trips priced"} warn={stats.unpriced > 0} />
        <Stat label="Trips without a driver" value={data.unassigned} hint={data.unassigned ? "set the driver's truck under People" : "Every trip has a driver"} warn={data.unassigned > 0} />
      </section>

      {KINDS.map((k) => {
        const rows = data.rows.filter((r) => r.payee.kind === k.key);
        if (!rows.length) return null;
        const isLine = k.key === "line_driver";
        const isStaff = k.key === "staff";
        return (
          <section key={k.key} className={`${card} overflow-hidden`}>
            <div className="px-md py-3 border-b border-hairline flex flex-wrap items-center justify-between gap-2">
              <h2 className="font-semibold text-ink-secondary">{k.label}s · {rows.length}</h2>
              <span className="text-[12px] text-on-surface-variant">
                {isStaff
                  ? "Fixed monthly salary"
                  : isLine
                    ? "Paid per trip as the trip advance (Line trips tab); salary / bhatta here if any"
                    : "Fixed salary + bhatta (per month) + trips × rate for the company"}
              </span>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-sm border-collapse">
                <thead className="bg-canvas-soft border-b border-hairline">
                  <tr>
                    <th className={th}>Name</th>
                    <th className={`${th} text-right`}>Fixed</th>
                    {!isStaff && <th className={`${th} text-right`}>Bhatta</th>}
                    {!isStaff && <th className={`${th} text-right`}>Trips</th>}
                    {!isStaff && <th className={`${th} text-right`}>{isLine ? "Trip advances given" : "Trip pay"}</th>}
                    <th className={`${th} text-right`}>Advance taken (−)</th>
                    <th className={`${th} text-right`}>Adjustment (±)</th>
                    <th className={`${th} text-right`}>Net pay</th>
                    <th className={th}></th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-hairline">
                  {rows.map((r) => {
                    const paid = !!r.saved?.paid_on;
                    const isOpen = open.has(r.payee.id);
                    const toggle = () =>
                      setOpen((s) => {
                        const n = new Set(s);
                        n.has(r.payee.id) ? n.delete(r.payee.id) : n.add(r.payee.id);
                        return n;
                      });
                    return [
                      <tr key={r.payee.id} className={paid ? "bg-[#f3faf5]" : ""}>
                        <td className={td}>
                          <span className="font-semibold text-ink-secondary">{r.payee.name}</span>
                          {!r.payee.active && <span className="ml-1.5 text-[10px] font-bold uppercase text-ink-mute">left</span>}
                          <span className="block text-[11.5px] text-on-surface-variant">{r.payee.vehicle_no || (isStaff ? "Office" : "No truck set")}</span>
                        </td>
                        <td className={`${td} text-right`}>{rupees(paid ? r.saved.fixed_salary : r.fixed)}</td>
                        {!isStaff && <td className={`${td} text-right`}>{rupees(paid ? r.saved.bhatta : r.bhatta)}</td>}
                        {!isStaff && (
                          <td className={`${td} text-right`}>
                            <button onClick={toggle} className="inline-flex items-center gap-1 font-semibold text-primary hover:underline disabled:text-ink-mute" disabled={!r.tripCount}>
                              {r.tripCount ? (isOpen ? <ChevronDown className="w-3.5 h-3.5" /> : <ChevronRight className="w-3.5 h-3.5" />) : null}
                              {r.tripCount}
                            </button>
                            {r.unpriced > 0 && !paid && <span className="block text-[10.5px] font-bold text-[#b45309]">{r.unpriced} no rate</span>}
                          </td>
                        )}
                        {!isStaff && <td className={`${td} text-right`}>{rupees(isLine ? r.tripAdvances : paid ? r.saved.trip_pay : r.tripPay)}</td>}
                        <td className={`${td} text-right`}>
                          {paid ? rupees(r.saved.advance_taken) : (
                            <BlurInput type="number" min="0" value={r.advance || ""} placeholder="0" className="w-24 text-right ml-auto block" onSave={(v) => saveInputs(r, { advance_taken: v })} />
                          )}
                        </td>
                        <td className={`${td} text-right`}>
                          {paid ? rupees(r.saved.adjustment) : (
                            <div className="flex flex-col items-end gap-1">
                              <BlurInput type="number" value={r.adjustment || ""} placeholder="0" className="w-24 text-right" onSave={(v) => saveInputs(r, { adjustment: v })} />
                              <BlurInput value={r.saved?.note || ""} placeholder="reason" className="w-32 text-[11.5px]" onSave={(v) => saveInputs(r, { note: v })} />
                            </div>
                          )}
                          {paid && r.saved.note && <span className="block text-[11px] text-on-surface-variant">{r.saved.note}</span>}
                        </td>
                        <td className={`${td} text-right font-bold text-ink-secondary whitespace-nowrap`}>{rupees(r.net)}</td>
                        <td className={`${td} text-right whitespace-nowrap`}>
                          {paid ? (
                            <span className="inline-flex items-center gap-2">
                              <span className="text-[11.5px] text-[#15803d] font-semibold text-left">
                                Paid {dmy(r.saved.paid_on)}
                                <span className="block font-normal text-on-surface-variant">{r.saved.paid_by}{r.saved.mode ? ` · ${r.saved.mode}` : ""}</span>
                              </span>
                              <button onClick={() => undo(r)} title="Undo payment" className="text-ink-mute hover:text-error"><Undo2 className="w-4 h-4" /></button>
                            </span>
                          ) : (
                            <button onClick={() => setPaying(r)} disabled={!(r.net > 0)} className={`${smallBtn} bg-primary text-white`}>Pay</button>
                          )}
                        </td>
                      </tr>,
                      isOpen && (
                        <tr key={`${r.payee.id}-trips`} className="bg-canvas-soft">
                          <td colSpan={9} className="px-md py-2">
                            <TripsDetail r={r} isLine={isLine} />
                          </td>
                        </tr>
                      ),
                    ];
                  })}
                </tbody>
              </table>
            </div>
          </section>
        );
      })}

      {!data.rows.length && (
        <p className={`${card} p-md text-sm text-on-surface-variant`}>No people yet — add drivers and staff in the People tab.</p>
      )}

      {paying && (
        <PayDialog
          title={`Pay ${paying.payee.name} · ${data.label}`}
          amount={paying.net}
          onClose={() => setPaying(null)}
          onConfirm={async (p) => {
            await api.payroll.pay({ month, payee_id: paying.payee.id, ...p });
            setNotice(`${paying.payee.name} paid ${rupees(paying.net)} — added to the Expenses book.`);
            setPaying(null);
            await load();
          }}
        />
      )}
    </div>
  );
}

function TripsDetail({ r, isLine }) {
  return (
    <table className="w-full text-[12.5px]">
      <thead>
        <tr className="text-[10.5px] uppercase tracking-wider text-on-surface-variant">
          <th className="text-left py-1 pr-3">LR</th>
          <th className="text-left py-1 pr-3">Date</th>
          <th className="text-left py-1 pr-3">To · Consignee</th>
          {!isLine && <th className="text-left py-1 pr-3">Rate used</th>}
          {!isLine && <th className="text-right py-1">Pay</th>}
        </tr>
      </thead>
      <tbody>
        {r.trips.map((t) => (
          <tr key={t.id}>
            <td className="py-1 pr-3"><Link href={`/lrs/${t.id}`} className="text-primary hover:underline">{t.lr_no}</Link></td>
            <td className="py-1 pr-3">{dmy(t.lr_date)}</td>
            <td className="py-1 pr-3">{t.to_location}{t.consignee_name ? ` · ${t.consignee_name}` : ""}</td>
            {!isLine && (
              <td className="py-1 pr-3">
                {t.pay.how === "rate" ? t.pay.place : t.pay.how === "default" ? "Default rate" : (
                  <span className="text-[#b45309] font-semibold inline-flex items-center gap-1">
                    <AlertTriangle className="w-3.5 h-3.5" />
                    {t.pay.unclear ? `Unclear: ${t.pay.unclear.join(" / ")}` : "No rate for this company"}
                  </span>
                )}
              </td>
            )}
            {!isLine && <td className="py-1 text-right font-semibold">{rupees(t.pay.rate)}</td>}
          </tr>
        ))}
      </tbody>
    </table>
  );
}

// ---------------- Line trips: advance / diesel / AdBlue per trip ----------------

const SHEET_FIELDS = [
  ["advance", "Advance ₹", "w-24"],
  ["diesel_litres", "Diesel L", "w-20"],
  ["diesel_amount", "Diesel ₹", "w-24"],
  ["adblue", "AdBlue", "w-16"],
  ["maintenance", "Maint. ₹", "w-24"],
];

function LineTrips({ month }) {
  const [data, setData] = useState(null);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const load = useCallback(() => {
    setError("");
    return api.payroll.lineTrips(month).then(setData).catch((err) => setError(err.message));
  }, [month]);
  useEffect(() => {
    setData(null);
    setNotice("");
    load();
  }, [load]);

  if (error && !data) return <p className="text-error">{error}</p>;
  if (!data) return <p className="text-on-surface-variant">Loading…</p>;
  const given = data.trips.filter((t) => t.sheet?.given_on);
  const sum = (k) => given.reduce((s, t) => s + (t.sheet[k] || 0), 0);

  return (
    <div className="space-y-lg">
      <Flash error={error} notice={notice} />
      <section className="grid grid-cols-2 lg:grid-cols-4 gap-md">
        <Stat label="Line trips" value={data.trips.length} hint={`${given.length} given`} />
        <Stat label="Advance given" value={rupees(sum("advance") + sum("maintenance"))} hint="incl. maintenance" />
        <Stat label="Diesel" value={`${sum("diesel_litres").toLocaleString("en-IN")} L`} hint={rupees(sum("diesel_amount"))} />
        <Stat label="AdBlue" value={`${sum("adblue")} buckets`} hint="given this month" />
      </section>
      <section className={`${card} overflow-hidden`}>
        <div className="px-md py-3 border-b border-hairline flex flex-wrap items-center justify-between gap-2">
          <h2 className="font-semibold text-ink-secondary">Line trips · {monthLabel(month)}</h2>
          <span className="text-[12px] text-on-surface-variant">Filled from the Trip list by destination + truck (SXL / MXL) · change before giving</span>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-sm border-collapse">
            <thead className="bg-canvas-soft border-b border-hairline">
              <tr>
                <th className={th}>LR / Date</th>
                <th className={th}>Truck · Driver</th>
                <th className={th}>To · Trip</th>
                {SHEET_FIELDS.map(([, l]) => <th key={l} className={`${th} text-right`}>{l}</th>)}
                <th className={th}>Diesel paid</th>
                <th className={th}></th>
              </tr>
            </thead>
            <tbody className="divide-y divide-hairline">
              {data.trips.map((t) => (
                <SheetRow key={t.id} t={t} onChanged={load} onError={setError} onNotice={setNotice} />
              ))}
              {!data.trips.length && (
                <tr><td colSpan={10} className="py-lg text-center text-on-surface-variant">No line trips in {monthLabel(month)}.</td></tr>
              )}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
}

function SheetRow({ t, onChanged, onError, onNotice }) {
  const from = t.sheet || t.norm || {};
  const init = () => ({
    ...Object.fromEntries(SHEET_FIELDS.map(([k]) => [k, from[k] ?? ""])),
    diesel_paid: t.sheet?.diesel_paid || "credit",
  });
  const [v, setV] = useState(init);
  const [giving, setGiving] = useState(false);
  useEffect(() => setV(init()), [t.sheet, t.norm]); // eslint-disable-line react-hooks/exhaustive-deps
  const given = !!t.sheet?.given_on;
  const cash = (Number(v.advance) || 0) + (Number(v.maintenance) || 0) + (v.diesel_paid === "cash" ? Number(v.diesel_amount) || 0 : 0);

  async function run(fn) {
    onError("");
    try {
      await fn();
      await onChanged();
    } catch (err) {
      onError(err.message);
    }
  }
  return (
    <tr className={given ? "bg-[#f3faf5]" : ""}>
      <td className={`${td} whitespace-nowrap`}>
        <Link href={`/lrs/${t.id}`} className="text-primary font-medium hover:underline">{t.lr_no}</Link>
        <span className="block text-[11.5px] text-on-surface-variant">{dmy(t.lr_date)}</span>
      </td>
      <td className={`${td} whitespace-nowrap`}>
        {t.vehicle_no || "—"} <span className="text-[11px] text-on-surface-variant">{t.vehicle_type}</span>
        <span className="block text-[11.5px] text-on-surface-variant">{t.driver || "No driver"}</span>
      </td>
      <td className={td}>
        {t.to_location}
        <span className={`block text-[11px] ${t.norm ? "text-on-surface-variant" : "text-[#b45309] font-semibold"}`}>
          {t.norm ? `${t.norm.trip}${t.norm.axle ? ` · ${axleLabel(t.norm.axle)}` : ""}` : "Not in trip list"}
        </span>
      </td>
      {SHEET_FIELDS.map(([k, , w]) => (
        <td key={k} className={`${td} text-right`}>
          {given ? (
            <span>{Number(t.sheet[k] || 0).toLocaleString("en-IN")}</span>
          ) : (
            <input type="number" min="0" className={`input-sm ${w} text-right ml-auto block`} value={v[k]} placeholder="0" onChange={(e) => setV((x) => ({ ...x, [k]: e.target.value }))} />
          )}
        </td>
      ))}
      <td className={td}>
        {given ? (
          <span className="text-[12px]">{t.sheet.diesel_paid === "cash" ? "Cash" : "Credit pump"}</span>
        ) : (
          <select className="input-sm w-28" value={v.diesel_paid} onChange={(e) => setV((x) => ({ ...x, diesel_paid: e.target.value }))}>
            <option value="credit">Credit pump</option>
            <option value="cash">Cash</option>
          </select>
        )}
      </td>
      <td className={`${td} text-right whitespace-nowrap`}>
        {given ? (
          <span className="inline-flex items-center gap-2">
            <span className="text-[11.5px] text-[#15803d] font-semibold text-left">
              Given {dmy(t.sheet.given_on)}
              <span className="block font-normal text-on-surface-variant">{t.sheet.paid_by}</span>
            </span>
            <button
              title="Take back (removes the Expenses entries)"
              onClick={async () => await askConfirm(`Undo what was given for ${t.lr_no}?`) && run(() => api.payroll.saveSheet({ lr_id: t.id, undo: true }))}
              className="text-ink-mute hover:text-error"
            >
              <Undo2 className="w-4 h-4" />
            </button>
          </span>
        ) : (
          <span className="inline-flex gap-1.5">
            <button onClick={() => run(() => api.payroll.saveSheet({ lr_id: t.id, ...v }))} className={`${smallBtn} border border-hairline bg-white`}>Save</button>
            <button onClick={() => setGiving(true)} disabled={!(cash > 0)} className={`${smallBtn} bg-primary text-white`}>Give</button>
          </span>
        )}
        {giving && (
          <PayDialog
            title={`Give for ${t.lr_no} · ${t.driver || t.vehicle_no}`}
            amount={cash}
            withMode={false}
            onClose={() => setGiving(false)}
            onConfirm={async (p) => {
              await api.payroll.saveSheet({ lr_id: t.id, ...v, give: { given_on: p.paid_on, paid_by: p.paid_by } });
              setGiving(false);
              onNotice(`${rupees(cash)} given for ${t.lr_no} — added to the Expenses book.`);
              await onChanged();
            }}
          />
        )}
      </td>
    </tr>
  );
}

// ---------------- People ----------------

function People() {
  const [people, setPeople] = useState(null);
  const [vehicles, setVehicles] = useState([]);
  const [error, setError] = useState("");
  const [editing, setEditing] = useState(null);
  const [showLeft, setShowLeft] = useState(false);
  const load = useCallback(() => api.payroll.people().then(setPeople).catch((err) => setError(err.message)), []);
  useEffect(() => {
    load();
    api.vehicles.list().then(setVehicles).catch(() => {});
  }, [load]);

  if (error && !people) return <p className="text-error">{error}</p>;
  if (!people) return <p className="text-on-surface-variant">Loading…</p>;
  const shown = people.filter((p) => showLeft || p.active);

  return (
    <div className="space-y-lg">
      <Flash error={error} />
      <div className="flex flex-wrap items-center justify-between gap-2">
        <label className="inline-flex items-center gap-2 text-sm text-on-surface-variant">
          <input type="checkbox" className="w-4 h-4 accent-[#13829f]" checked={showLeft} onChange={(e) => setShowLeft(e.target.checked)} />
          Show people who left
        </label>
        <button onClick={() => setEditing({ kind: "local_driver", name: "", rates: [], active: true })} className={primaryBtn}>
          <Plus className="w-4 h-4" /> Add person
        </button>
      </div>
      {KINDS.map((k) => {
        const rows = shown.filter((p) => p.kind === k.key);
        return (
          <section key={k.key} className={`${card} overflow-hidden`}>
            <div className="px-md py-3 border-b border-hairline">
              <h2 className="font-semibold text-ink-secondary">{k.label}s · {rows.length}</h2>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-sm border-collapse">
                <thead className="bg-canvas-soft border-b border-hairline">
                  <tr>
                    <th className={th}>Name</th>
                    <th className={th}>{k.key === "staff" ? "Phone" : "Truck"}</th>
                    <th className={`${th} text-right`}>Fixed salary</th>
                    {k.key !== "staff" && <th className={`${th} text-right`}>Bhatta / month</th>}
                    {k.key === "local_driver" && <th className={th}>Per-trip rates</th>}
                    <th className={th}></th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-hairline">
                  {rows.map((p) => (
                    <tr key={p.id} className={p.active ? "" : "opacity-60"}>
                      <td className={td}>
                        <span className="font-semibold text-ink-secondary">{p.name}</span>
                        {!p.active && <span className="ml-1.5 text-[10px] font-bold uppercase text-ink-mute">left</span>}
                        {p.notes && <span className="block text-[11px] text-on-surface-variant">{p.notes}</span>}
                      </td>
                      <td className={td}>{k.key === "staff" ? p.phone || "—" : p.vehicle_no || <span className="text-[#b45309] text-[12px] font-semibold">No truck</span>}</td>
                      <td className={`${td} text-right`}>{rupees(p.fixed_salary)}</td>
                      {k.key !== "staff" && <td className={`${td} text-right`}>{rupees(p.bhatta)}</td>}
                      {k.key === "local_driver" && (
                        <td className={`${td} text-[12px] text-on-surface-variant max-w-[420px]`}>
                          {p.rates.map((r) => `${r.place} ${r.rate}`).join(" · ") || "—"}
                          {p.default_rate != null && <span className="block">Other companies: {p.default_rate}</span>}
                        </td>
                      )}
                      <td className={`${td} text-right`}>
                        <button onClick={() => setEditing(p)} className="inline-flex items-center gap-1 text-primary text-[13px] font-semibold hover:underline">
                          <Pencil className="w-3.5 h-3.5" /> Edit
                        </button>
                      </td>
                    </tr>
                  ))}
                  {!rows.length && <tr><td colSpan={6} className="py-3 px-md text-on-surface-variant text-[13px]">None yet.</td></tr>}
                </tbody>
              </table>
            </div>
          </section>
        );
      })}
      {editing && (
        <PersonEditor
          person={editing}
          vehicles={vehicles}
          onClose={() => setEditing(null)}
          onSaved={async () => {
            setEditing(null);
            await load();
          }}
        />
      )}
    </div>
  );
}

function PersonEditor({ person, vehicles, onClose, onSaved }) {
  const [v, setV] = useState({
    kind: person.kind,
    name: person.name || "",
    phone: person.phone || "",
    vehicle_id: person.vehicle_id ? String(person.vehicle_id) : "",
    fixed_salary: person.fixed_salary ?? "",
    bhatta: person.bhatta ?? "",
    default_rate: person.default_rate ?? "",
    active: person.active !== false,
    notes: person.notes || "",
  });
  const [rates, setRates] = useState((person.rates || []).map((r) => ({ place: r.place, rate: r.rate })));
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const set = (k) => (e) => setV((x) => ({ ...x, [k]: e.target.value }));
  const isDriver = v.kind !== "staff";

  async function save() {
    setBusy(true);
    setError("");
    try {
      const body = { ...v, vehicle_id: v.vehicle_id ? Number(v.vehicle_id) : null, rates: v.kind === "local_driver" ? rates : [] };
      if (person.id) await api.payroll.updatePerson(person.id, body);
      else await api.payroll.createPerson(body);
      await onSaved();
    } catch (err) {
      setError(err.message);
      setBusy(false);
    }
  }
  async function remove() {
    if (!await askConfirm(`Remove ${person.name}? Someone with paid months is kept as "left" so the pay history stays.`)) return;
    setBusy(true);
    try {
      await api.payroll.removePerson(person.id);
      await onSaved();
    } catch (err) {
      setError(err.message);
      setBusy(false);
    }
  }
  const field = (label, k, props = {}) => (
    <label className="flex flex-col gap-1 text-sm">
      <span className="font-medium text-on-surface-variant">{label}</span>
      <input className="input" value={v[k]} onChange={set(k)} {...props} />
    </label>
  );

  return (
    <Modal title={person.id ? `Edit ${person.name}` : "Add person"} onClose={onClose} wide>
      <div className="space-y-md">
        {error && <p className="text-error text-sm">{error}</p>}
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-md">
          <label className="flex flex-col gap-1 text-sm">
            <span className="font-medium text-on-surface-variant">Type</span>
            <select className="input" value={v.kind} onChange={set("kind")}>
              {KINDS.map((k) => <option key={k.key} value={k.key}>{k.label}</option>)}
            </select>
          </label>
          {field("Name", "name")}
          {field("Phone", "phone", { inputMode: "tel" })}
          {isDriver && (
            <label className="flex flex-col gap-1 text-sm">
              <span className="font-medium text-on-surface-variant">Truck (trips on this truck count for this driver)</span>
              <select className="input" value={v.vehicle_id} onChange={set("vehicle_id")}>
                <option value="">— none —</option>
                {vehicles
                  .filter((x) => (v.kind === "line_driver" ? x.category === "line" : x.category === "local") || String(x.id) === v.vehicle_id)
                  .map((x) => <option key={x.id} value={x.id}>{x.vehicle_no}{x.driver_name ? ` (${x.driver_name})` : ""}</option>)}
              </select>
            </label>
          )}
          {field("Fixed salary / month", "fixed_salary", { type: "number", min: 0 })}
          {isDriver && field("Bhatta / month", "bhatta", { type: "number", min: 0 })}
          {v.kind === "local_driver" && field("Rate for other companies (per trip)", "default_rate", { type: "number", min: 0, placeholder: "blank = no pay unless listed" })}
          {field("Notes", "notes")}
        </div>

        {v.kind === "local_driver" && (
          <div className="rounded-lg border border-hairline p-3 space-y-2">
            <p className="text-sm font-semibold text-ink-secondary">Per-trip rates (company / place → ₹ per trip)</p>
            {rates.map((r, i) => (
              <div key={i} className="flex gap-2">
                <input className="input-sm flex-1" placeholder="e.g. Tata Motors" value={r.place} onChange={(e) => setRates((rs) => rs.map((x, j) => (j === i ? { ...x, place: e.target.value } : x)))} />
                <input type="number" min="0" className="input-sm w-28 text-right" placeholder="₹" value={r.rate} onChange={(e) => setRates((rs) => rs.map((x, j) => (j === i ? { ...x, rate: e.target.value } : x)))} />
                <button onClick={() => setRates((rs) => rs.filter((_, j) => j !== i))} aria-label="Remove rate" className="w-8 h-8 inline-flex items-center justify-center rounded-md text-ink-mute hover:text-error">
                  <Trash2 className="w-4 h-4" />
                </button>
              </div>
            ))}
            <button onClick={() => setRates((rs) => [...rs, { place: "", rate: "" }])} className="text-primary text-sm font-semibold inline-flex items-center gap-1">
              <Plus className="w-4 h-4" /> Add rate
            </button>
            <p className="text-[11.5px] text-on-surface-variant">A trip uses the rate whose name matches the LR's To or consignee (Tata Motor = Tata Motors).</p>
          </div>
        )}

        {person.id && (
          <label className="inline-flex items-center gap-2 text-sm">
            <input type="checkbox" className="w-4 h-4 accent-[#13829f]" checked={v.active} onChange={(e) => setV((x) => ({ ...x, active: e.target.checked }))} />
            Still working here
          </label>
        )}
        <div className="flex items-center justify-between gap-2 pt-2">
          {person.id ? (
            <button onClick={remove} disabled={busy} className={`${btn} text-error hover:bg-error-container/40`}>
              <Trash2 className="w-4 h-4" /> Remove
            </button>
          ) : <span />}
          <div className="flex gap-2">
            <button onClick={onClose} className={outlineBtn}>Cancel</button>
            <button onClick={save} disabled={busy} className={primaryBtn}>{busy ? "Saving…" : "Save"}</button>
          </div>
        </div>
      </div>
    </Modal>
  );
}

// ---------------- Trip norms ----------------

const NORM_FIELDS = ["trip", "destination", "axle", "advance", "diesel_litres", "adblue", "maintenance", "sort"];

export function Norms() {
  const [adding, setAdding] = useState(false);
  const [norms, setNorms] = useState(null);
  const [error, setError] = useState("");
  const load = useCallback(() => api.payroll.norms().then(setNorms).catch((err) => setError(err.message)), []);
  useEffect(() => {
    load();
  }, [load]);
  if (error && !norms) return <p className="text-error">{error}</p>;
  if (!norms) return <p className="text-on-surface-variant">Loading…</p>;
  return (
    <section className={`${card} overflow-hidden`}>
      <Flash error={error} />
      <div className="px-md py-3 border-b border-hairline flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="font-semibold text-ink-secondary">Trip list: what each round trip gets</h2>
          <p className="text-[12.5px] text-on-surface-variant mt-0.5">
            When an LR goes to this place, the driver gets this diesel and advance by itself.
          </p>
        </div>
        <button onClick={() => setAdding(true)} className={primaryBtn}><Plus className="w-4 h-4" /> Add trip</button>
      </div>
      {adding && (
        <AddTrip
          next={norms.length + 1}
          onClose={() => setAdding(false)}
          onSaved={() => {
            setAdding(false);
            load();
          }}
        />
      )}
      {!norms.length && <p className="p-6 text-center text-sm text-on-surface-variant">No trips yet. Press Add trip.</p>}
      <div className="overflow-x-auto">
        <table className="w-full text-sm border-collapse">
          <thead className="bg-canvas-soft border-b border-hairline">
            <tr>
              <th className={th}>#</th>
              <th className={th}>Trip</th>
              <th className={th}>Goes to</th>
              <th className={th}>Truck</th>
              <th className={`${th} text-right`}>Advance ₹</th>
              <th className={`${th} text-right`}>Diesel L</th>
              <th className={`${th} text-right`}>AdBlue</th>
              <th className={`${th} text-right`}>Maint. ₹</th>
              <th className={th}></th>
            </tr>
          </thead>
          <tbody className="divide-y divide-hairline">
            {norms.map((n) => <NormRow key={n.id} norm={n} onChanged={load} onError={setError} />)}
          </tbody>
        </table>
      </div>
    </section>
  );
}

function AddTrip({ next, onClose, onSaved }) {
  const [v, setV] = useState({ destination: "", axle: "", advance: "", diesel_litres: "", adblue: "", maintenance: "", sort: next });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  async function save(e) {
    e.preventDefault();
    if (v.axle === "") return setError("Choose the truck type");
    setBusy(true);
    setError("");
    try {
      await api.payroll.createNorm({ ...v, trip: `Pune to ${v.destination.trim()} roundtrip` });
      onSaved();
    } catch (err) {
      setError(err.message);
      setBusy(false);
    }
  }
  const field = (k, label, extra) => (
    <label className="block">
      <span className="block text-[13px] font-semibold text-ink-secondary mb-1">{label}</span>
      <input className="input" inputMode="decimal" placeholder="0" value={v[k]} {...extra} onChange={(e) => setV((x) => ({ ...x, [k]: extra ? e.target.value : e.target.value.replace(/[^\d.]/g, "") }))} />
    </label>
  );
  return (
    <Modal title="Add round trip" onClose={onClose}>
      <form onSubmit={save} className="space-y-4">
        {field("destination", "Pune to which place?", { inputMode: "text", placeholder: "Example: Nagpur", required: true, autoFocus: true })}
        <div>
          <span className="block text-[13px] font-semibold text-ink-secondary mb-1">Truck</span>
          <div className="grid grid-cols-3 gap-2">
            {[["single", "SXL"], ["multi", "MXL"], ["any", "Any"]].map(([k, l]) => (
              <button type="button" key={k} aria-pressed={v.axle === k} onClick={() => setV((x) => ({ ...x, axle: k }))} className={`h-11 rounded-lg text-sm font-semibold border ${v.axle === k ? "bg-primary text-white border-primary" : "bg-white border-hairline text-ink-secondary"}`}>{l}</button>
            ))}
          </div>
        </div>
        <div className="grid grid-cols-2 gap-3">
          {field("diesel_litres", "Diesel (litres)")}
          {field("advance", "Advance (₹)")}
          {field("adblue", "AdBlue (buckets)")}
          {field("maintenance", "Maintenance (₹)")}
        </div>
        {error && <p className="text-error text-sm">{error}</p>}
        <button disabled={busy} className="w-full h-12 rounded-lg bg-primary text-white font-semibold disabled:opacity-60">{busy ? "Saving…" : "Save trip"}</button>
      </form>
    </Modal>
  );
}

function NormRow({ norm, onChanged, onError }) {
  const asForm = (n) => ({ ...n, axle: n.axle || "" });
  const [v, setV] = useState(asForm(norm));
  const dirty = NORM_FIELDS.some((k) => String(v[k] ?? "") !== String(asForm(norm)[k] ?? ""));
  const set = (k) => (e) => setV((x) => ({ ...x, [k]: e.target.value }));
  async function run(fn) {
    onError("");
    try {
      await fn();
      await onChanged();
    } catch (err) {
      onError(err.message);
    }
  }
  const numIn = (k, w = "w-24") => <input type="number" min="0" className={`input-sm ${w} text-right ml-auto block`} placeholder="0" value={v[k]} onChange={set(k)} />;
  return (
    <tr>
      <td className={td}><input type="number" className="input-sm w-14" value={v.sort} onChange={set("sort")} /></td>
      <td className={td}><input className="input-sm min-w-[200px]" value={v.trip} onChange={set("trip")} /></td>
      <td className={td}><input className="input-sm min-w-[110px]" value={v.destination} onChange={set("destination")} /></td>
      <td className={td}>
        <select className="input-sm w-24" value={v.axle} onChange={set("axle")}>
          <option value="">Any</option>
          <option value="single">SXL</option>
          <option value="multi">MXL</option>
        </select>
      </td>
      <td className={td}>{numIn("advance")}</td>
      <td className={td}>{numIn("diesel_litres", "w-20")}</td>
      <td className={td}>{numIn("adblue", "w-16")}</td>
      <td className={td}>{numIn("maintenance")}</td>
      <td className={`${td} text-right whitespace-nowrap`}>
        {dirty && (
          <button
            onClick={() => run(() => api.payroll.updateNorm(norm.id, v))}
            className={`${smallBtn} bg-primary text-white`}
          >
            Save
          </button>
        )}
        {!dirty && (
          <button
            onClick={async () => await askConfirm(`Delete trip "${norm.trip}"?`) && run(() => api.payroll.removeNorm(norm.id))}
            aria-label="Delete trip"
            className="w-8 h-8 inline-flex items-center justify-center rounded-md text-ink-mute hover:text-error"
          >
            <Trash2 className="w-4 h-4" />
          </button>
        )}
      </td>
    </tr>
  );
}
