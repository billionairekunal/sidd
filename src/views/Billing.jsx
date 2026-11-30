"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { Printer, Pencil, Trash2, Plus, AlertTriangle, PackageOpen, FileStack } from "lucide-react";
import { api } from "../lib/api";
import OfficeHeader from "../components/OfficeHeader";
import Select from "../components/Select";
import { rupees } from "../lib/expenses";
import { todayIST } from "../lib/papers";
import { fortnight, routeLabel, returnRate, billTitle, RETURNABLE_EVERY } from "../lib/billing";
import { Modal } from "./Fleet";

const card = "bg-surface rounded-xl border border-hairline";
const th = "py-2 px-3 text-left text-[11px] font-semibold uppercase tracking-wider text-on-surface-variant whitespace-nowrap";
const td = "py-2 px-3 align-middle";
const btn = "inline-flex items-center gap-1.5 h-9 px-4 rounded-md text-sm font-semibold transition-colors disabled:opacity-50";
const primaryBtn = `${btn} bg-primary hover:bg-primary-press text-white`;
const outlineBtn = `${btn} border border-hairline bg-white text-ink-secondary hover:bg-surface-container`;

function Segmented({ value, onChange, options }) {
  return (
    <div className="inline-flex rounded-lg border border-hairline p-0.5 bg-surface-container-low">
      {options.map((o) => (
        <button
          key={o.value}
          type="button"
          onClick={() => onChange(o.value)}
          aria-pressed={value === o.value}
          className={`px-4 py-1.5 rounded-md text-sm font-semibold whitespace-nowrap ${
            value === o.value ? "bg-primary text-white" : "text-on-surface-variant hover:text-ink-secondary"
          }`}
        >
          {o.label}
        </button>
      ))}
    </div>
  );
}

export default function Billing() {
  const today = todayIST();
  const [tab, setTab] = useState("bills");
  const [clients, setClients] = useState([]);
  const [client, setClient] = useState("");
  const [month, setMonth] = useState(today.slice(0, 7));
  const [half, setHalf] = useState(Number(today.slice(8)) <= 15 ? 1 : 2);

  useEffect(() => {
    api.clients.list().then((list) => {
      // Kalyani (main client) first.
      const sorted = [...list].sort((a, b) => (/^kalyani/i.test(b.name) ? 1 : 0) - (/^kalyani/i.test(a.name) ? 1 : 0));
      setClients(sorted);
      setClient((c) => c || sorted[0]?.name || "");
    });
  }, []);

  return (
    <div className="flex-1 flex flex-col">
      <OfficeHeader />
      <div className="p-lg md:p-xxl space-y-lg max-w-6xl">
        <header className="flex flex-wrap items-end justify-between gap-md">
          <div>
            <h1 className="text-3xl font-semibold text-ink-secondary">Billing</h1>
            <p className="text-on-surface-variant text-sm mt-xs">
              Fortnightly client bills: 1–15 and 16–month end. One bill per trip, plus one returnable bill.
            </p>
          </div>
          <Segmented
            value={tab}
            onChange={setTab}
            options={[
              { value: "bills", label: "Fortnight bills" },
              { value: "rates", label: "Rate card & settings" },
            ]}
          />
        </header>

        <section className={`${card} p-md flex flex-wrap items-center gap-md`}>
          <div className="w-full sm:w-72">
            <Select
              value={client}
              onChange={setClient}
              options={clients.map((c) => ({ value: c.name, label: c.name }))}
              placeholder="Client"
            />
          </div>
          {tab === "bills" && (
            <>
              <input
                type="month"
                value={month}
                onChange={(e) => e.target.value && setMonth(e.target.value)}
                className="input w-auto"
                aria-label="Month"
              />
              <Segmented
                value={half}
                onChange={setHalf}
                options={[1, 2].map((h) => ({ value: h, label: fortnight(month, h).label.replace(/ \d{4}$/, "") }))}
              />
            </>
          )}
        </section>

        {client && (tab === "bills" ? <FortnightBills client={client} month={month} half={half} /> : <RateCard client={client} />)}
      </div>
    </div>
  );
}

// ---------------- Fortnight bills ----------------

function FortnightBills({ client, month, half }) {
  const [data, setData] = useState(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [billDate, setBillDate] = useState("");
  const [carry, setCarry] = useState({}); // routeId → carried-in trips (editable)
  const [editing, setEditing] = useState(null);
  const [notice, setNotice] = useState("");

  const load = useCallback(() => {
    setError("");
    return api.billing
      .period(client, month, half)
      .then((d) => {
        setData(d);
        setCarry(Object.fromEntries(d.returnables.map((x) => [x.route.id, x.carryIn])));
        setBillDate((d.returnableBill || d.bills[0])?.bill_date || d.period.end);
      })
      .catch((err) => setError(err.message));
  }, [client, month, half]);

  useEffect(() => {
    setData(null);
    setNotice("");
    load();
  }, [load]);

  const stats = useMemo(() => {
    if (!data) return null;
    const billable = data.trips.filter((t) => t.billable);
    const tripBills = data.bills.filter((b) => b.kind === "trip");
    const sum = (bills, k) => bills.reduce((s, b) => s + b[k], 0);
    return {
      billable: billable.length,
      billed: billable.filter((t) => t.bill).length,
      toBill: billable.filter((t) => !t.bill && t.route).length,
      noRoute: billable.filter((t) => !t.bill && !t.route),
      drafts: data.trips.filter((t) => !t.billable),
      tripTotal: sum(tripBills, "total"),
      tripSub: sum(tripBills, "subtotal"),
      retTotal: data.returnableBill?.total || 0,
    };
  }, [data]);

  async function generate() {
    setBusy(true);
    setError("");
    try {
      const d = await api.billing.generate({ client, month, half, billDate, carryIn: carry });
      setData(d);
      setNotice(
        `${d.made} trip bill${d.made === 1 ? "" : "s"} created${d.returnableBill ? "; returnable bill recalculated" : ""}.`
      );
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  }

  async function pickRoute(lrId, routeId) {
    try {
      await api.billing.setLrRoute(lrId, routeId ? Number(routeId) : null);
      await load();
    } catch (err) {
      setError(err.message);
    }
  }

  if (error && !data) return <p className="text-error">{error}</p>;
  if (!data) return <p className="text-on-surface-variant">Loading…</p>;

  const { period, trips, routes, returnables, returnableBill } = data;
  const printQs = (h) => `/billing/print?${new URLSearchParams({ client, month, half: h })}`;
  const routeOptions = [
    { value: "", label: "No route", hint: "Not billed" },
    ...routes.map((r) => ({ value: String(r.id), label: routeLabel(r), hint: rupees(r.rate) + (r.mathadi ? ` + ${rupees(r.mathadi)} mathadi` : "") + (r.returnable ? " · returnable" : "") })),
  ];

  return (
    <div className="space-y-lg">
      {error && <p className="text-error bg-error-container/40 px-md py-sm rounded-lg">{error}</p>}
      {notice && <p className="text-[#15803d] bg-[#e8f7ee] px-md py-sm rounded-lg text-sm font-medium">{notice}</p>}

      {!routes.length && (
        <p className="bg-[#fff4e5] text-[#92400e] px-md py-sm rounded-lg text-sm">
          {client} has no rate card yet — add routes and rates under <b>Rate card &amp; settings</b> first.
        </p>
      )}

      <section className="grid grid-cols-2 lg:grid-cols-4 gap-md">
        <Stat label={`Trips · ${period.label}`} value={stats.billable} hint={`${stats.billed} billed`} />
        <Stat label="Ready to bill" value={stats.toBill} hint={stats.noRoute.length ? `${stats.noRoute.length} need a route` : "All have a route"} warn={stats.noRoute.length > 0} />
        <Stat label="Trip bills total" value={rupees(stats.tripTotal)} hint={`${rupees(stats.tripSub)} + GST`} />
        <Stat label="Returnable bill" value={rupees(stats.retTotal)} hint={returnableBill?.bill_no || "Not generated"} />
      </section>

      {/* Generate + print */}
      <section className={`${card} p-md flex flex-wrap items-end gap-md`}>
        <label className="flex flex-col gap-1 text-sm">
          <span className="font-medium text-on-surface-variant">Bill date</span>
          <input type="date" value={billDate} onChange={(e) => setBillDate(e.target.value)} className="input w-auto" />
        </label>
        <button onClick={generate} disabled={busy || !billDate || !routes.length} className={primaryBtn}>
          <FileStack className="w-4 h-4" />
          {busy ? "Generating…" : stats.toBill ? `Generate ${stats.toBill} trip bill${stats.toBill === 1 ? "" : "s"} + returnable` : "Recalculate returnable bill"}
        </button>
        <div className="flex flex-wrap gap-2 sm:ml-auto">
          <Link href={printQs(half)} target="_blank" className={outlineBtn}>
            <Printer className="w-4 h-4" /> Print {period.label.replace(/ \d{4}$/, "")} bunch
          </Link>
          <Link href={printQs("both")} target="_blank" className={outlineBtn}>
            <Printer className="w-4 h-4" /> Print whole month (2 bunches)
          </Link>
        </div>
        <p className="basis-full text-[12px] text-on-surface-variant">
          Generating bills only adds bills for trips not billed yet (late LRs can be billed later), and recalculates the
          returnable bill. Every bill can be edited or deleted below.
        </p>
      </section>

      {/* Trips */}
      <section className={`${card} overflow-hidden`}>
        <div className="px-md py-3 border-b border-hairline flex items-center justify-between">
          <h2 className="font-semibold text-ink-secondary">Trips &amp; trip bills</h2>
          <span className="text-[12px] text-on-surface-variant">Route decides the rate · change it if the match is wrong</span>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-sm border-collapse">
            <thead className="bg-canvas-soft border-b border-hairline">
              <tr>
                <th className={th}>LR</th>
                <th className={th}>Date</th>
                <th className={th}>Vehicle</th>
                <th className={th}>From → To (LR)</th>
                <th className={th}>Rate-card route</th>
                <th className={`${th} text-right`}>Rate</th>
                <th className={th}>Bill</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-hairline">
              {trips.filter((t) => t.billable).map((t) => (
                <tr key={t.id} className={!t.route && !t.bill ? "bg-[#fff8ed]" : ""}>
                  <td className={`${td} font-medium`}>
                    <Link href={`/lrs/${t.id}`} className="text-primary hover:underline whitespace-nowrap">{t.lr_no}</Link>
                  </td>
                  <td className={`${td} whitespace-nowrap text-on-surface-variant`}>{t.lr_date.split("-").reverse().join("/")}</td>
                  <td className={`${td} whitespace-nowrap`}>{t.vehicle_no || "—"}</td>
                  <td className={`${td} text-on-surface-variant`}>{t.from_location} → {t.to_location}</td>
                  <td className={`${td} min-w-[210px]`}>
                    {t.bill ? (
                      <span className="whitespace-nowrap">{routeLabel(t.route)}</span>
                    ) : (
                      <div className="flex items-center gap-2">
                        <div className="flex-1">
                          <Select size="sm" value={t.route ? String(t.route.id) : ""} onChange={(v) => pickRoute(t.id, v)} options={routeOptions} />
                        </div>
                        {t.routeAuto && <span className="text-[10px] font-bold uppercase text-ink-mute" title="Matched from the place names">auto</span>}
                      </div>
                    )}
                    {t.route?.returnable && <span className="text-[10.5px] font-bold uppercase text-[#b45309]">Returnable route</span>}
                  </td>
                  <td className={`${td} text-right whitespace-nowrap`}>
                    {t.bill ? rupees(t.bill.subtotal) : t.route ? rupees(t.route.rate + t.route.mathadi) : "—"}
                    {!t.bill && t.route?.mathadi > 0 && <span className="block text-[11px] text-on-surface-variant">incl. {rupees(t.route.mathadi)} mathadi</span>}
                  </td>
                  <td className={td}>
                    {t.bill ? (
                      <button onClick={() => setEditing(t.bill)} className="inline-flex items-center gap-1.5 text-left hover:underline">
                        <span className="font-semibold text-ink-secondary whitespace-nowrap">{t.bill.bill_no}</span>
                        <span className="text-on-surface-variant whitespace-nowrap">{rupees(t.bill.total)}</span>
                        <Pencil className="w-3.5 h-3.5 text-ink-mute" />
                      </button>
                    ) : (
                      <span className={`text-[12px] font-semibold ${t.route ? "text-on-surface-variant" : "text-[#b45309]"}`}>
                        {t.route ? "Not billed yet" : "Pick a route"}
                      </span>
                    )}
                  </td>
                </tr>
              ))}
              {!stats.billable && (
                <tr>
                  <td colSpan={7} className="py-lg text-center text-on-surface-variant">No dispatched trips for {client} in {period.label}.</td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
        {stats.drafts.length > 0 && (
          <p className="px-md py-3 border-t border-hairline text-[12.5px] text-[#92400e] bg-[#fff8ed] flex gap-2">
            <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
            <span>
              Not billed — still Draft (no vehicle yet): {stats.drafts.map((t) => t.lr_no).join(", ")}. Assign a vehicle
              and mark them In Transit to bill them.
            </span>
          </p>
        )}
      </section>

      {/* Returnables */}
      <section className={`${card} overflow-hidden`}>
        <div className="px-md py-3 border-b border-hairline flex flex-wrap items-center justify-between gap-2">
          <h2 className="font-semibold text-ink-secondary flex items-center gap-2">
            <PackageOpen className="w-4 h-4 text-[#b45309]" /> Returnable empties
          </h2>
          <span className="text-[12px] text-on-surface-variant">
            Every {RETURNABLE_EVERY} trips on a returnable route = 1 paid trip · leftover trips carry to the next fortnight
          </span>
        </div>
        {returnables.length ? (
          <div className="overflow-x-auto">
            <table className="w-full text-sm border-collapse">
              <thead className="bg-canvas-soft border-b border-hairline">
                <tr>
                  <th className={th}>Route</th>
                  <th className={`${th} text-right`}>Trips this fortnight</th>
                  <th className={`${th} text-right`}>Carried in</th>
                  <th className={`${th} text-right`}>Paid trips</th>
                  <th className={`${th} text-right`}>Carry forward</th>
                  <th className={`${th} text-right`}>Return-trip rate</th>
                  <th className={`${th} text-right`}>Amount</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-hairline">
                {returnables.map((x) => {
                  const cin = Number(carry[x.route.id]) || 0;
                  const counted = x.trips + cin;
                  const paid = Math.floor(counted / RETURNABLE_EVERY);
                  return (
                    <tr key={x.route.id}>
                      <td className={`${td} whitespace-nowrap font-medium`}>{routeLabel(x.route)}</td>
                      <td className={`${td} text-right`}>{x.trips}</td>
                      <td className={`${td} text-right`}>
                        <input
                          type="number"
                          min="0"
                          step="1"
                          value={carry[x.route.id] ?? 0}
                          onChange={(e) => setCarry((c) => ({ ...c, [x.route.id]: e.target.value }))}
                          className="input-sm w-16 text-right"
                          title={`Last fortnight left ${x.suggestedCarryIn}`}
                        />
                      </td>
                      <td className={`${td} text-right font-semibold`}>{paid}</td>
                      <td className={`${td} text-right`}>{counted - paid * RETURNABLE_EVERY}</td>
                      <td className={`${td} text-right`}>{rupees(returnRate(x.route))}</td>
                      <td className={`${td} text-right font-semibold`}>{rupees(paid * returnRate(x.route))}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        ) : (
          <p className="px-md py-4 text-sm text-on-surface-variant">No returnable routes on this client's rate card.</p>
        )}
        {returnableBill && (
          <div className="px-md py-3 border-t border-hairline flex flex-wrap items-center gap-3 text-sm">
            <span className="text-on-surface-variant">Returnable bill:</span>
            <button onClick={() => setEditing(returnableBill)} className="inline-flex items-center gap-1.5 hover:underline">
              <b>{returnableBill.bill_no || "no number (₹0)"}</b> · {rupees(returnableBill.total)}
              <Pencil className="w-3.5 h-3.5 text-ink-mute" />
            </button>
          </div>
        )}
        <p className="px-md pb-3 text-[12px] text-on-surface-variant">
          Change "Carried in" if needed, then press Generate / Recalculate to update the returnable bill.
        </p>
      </section>

      {editing && (
        <BillEditor
          bill={editing}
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

function Stat({ label, value, hint, warn }) {
  return (
    <div className={`${card} p-md`}>
      <p className="text-[11px] font-semibold uppercase tracking-wider text-on-surface-variant">{label}</p>
      <p className="text-xl font-bold text-ink-secondary mt-1">{value}</p>
      <p className={`text-[12px] mt-0.5 ${warn ? "text-[#b45309] font-semibold" : "text-on-surface-variant"}`}>{hint}</p>
    </div>
  );
}

function BillEditor({ bill, onClose, onSaved }) {
  const [billNo, setBillNo] = useState(bill.bill_no || "");
  const [billDate, setBillDate] = useState(bill.bill_date);
  const [title, setTitle] = useState(bill.title || "");
  const [lines, setLines] = useState(bill.lines.map((l) => ({ ...l })));
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  const setLine = (i, k, v) => setLines((ls) => ls.map((l, j) => (j === i ? { ...l, [k]: v } : l)));
  const subtotal = lines.reduce((s, l) => s + (Number(l.qty) || 0) * (Number(l.rate) || 0), 0);

  async function save() {
    setBusy(true);
    setError("");
    try {
      await api.billing.updateBill(bill.id, {
        bill_no: billNo,
        bill_date: billDate,
        title,
        lines: lines.map(({ id, particulars, qty, rate }) => ({ id, particulars, qty: Number(qty), rate: Number(rate) })),
      });
      await onSaved();
    } catch (err) {
      setError(err.message);
      setBusy(false);
    }
  }

  async function remove() {
    if (!window.confirm(`Delete bill ${bill.bill_no || ""}? ${bill.kind === "trip" ? "The trip can be billed again." : "Recalculate to make it again."}`)) return;
    setBusy(true);
    try {
      await api.billing.removeBill(bill.id);
      await onSaved();
    } catch (err) {
      setError(err.message);
      setBusy(false);
    }
  }

  return (
    <Modal title={bill.kind === "trip" ? "Edit trip bill" : "Edit returnable bill"} onClose={onClose} wide>
      <div className="space-y-md">
        {error && <p className="text-error text-sm">{error}</p>}
        <div className="grid grid-cols-2 gap-md">
          <label className="flex flex-col gap-1 text-sm">
            <span className="font-medium text-on-surface-variant">Bill no.</span>
            <input className="input" value={billNo} onChange={(e) => setBillNo(e.target.value)} />
          </label>
          <label className="flex flex-col gap-1 text-sm">
            <span className="font-medium text-on-surface-variant">Bill date</span>
            <input type="date" className="input" value={billDate} onChange={(e) => setBillDate(e.target.value)} />
          </label>
          <label className="flex flex-col gap-1 text-sm col-span-2">
            <span className="font-medium text-on-surface-variant">Bill title (printed at the top)</span>
            <input
              className="input"
              value={title}
              maxLength={60}
              placeholder={`${billTitle({ ...bill, title: "" })} (default)`}
              onChange={(e) => setTitle(e.target.value)}
            />
          </label>
        </div>
        {lines.map((l, i) => (
          <div key={l.id} className="rounded-lg border border-hairline p-3 space-y-2">
            <label className="flex flex-col gap-1 text-sm">
              <span className="font-medium text-on-surface-variant">Particulars</span>
              <textarea className="input" rows={2} value={l.particulars} onChange={(e) => setLine(i, "particulars", e.target.value)} />
            </label>
            <div className="grid grid-cols-3 gap-2 text-sm">
              <label className="flex flex-col gap-1">
                <span className="font-medium text-on-surface-variant">{l.trips != null ? "Paid trips" : "Qty"}</span>
                <input type="number" min="0" className="input" value={l.qty} onChange={(e) => setLine(i, "qty", e.target.value)} />
              </label>
              <label className="flex flex-col gap-1">
                <span className="font-medium text-on-surface-variant">Rate (₹)</span>
                <input type="number" min="0" className="input" value={l.rate} onChange={(e) => setLine(i, "rate", e.target.value)} />
              </label>
              <div className="flex flex-col gap-1">
                <span className="font-medium text-on-surface-variant">Amount</span>
                <span className="h-[38px] flex items-center font-semibold">{rupees((Number(l.qty) || 0) * (Number(l.rate) || 0))}</span>
              </div>
            </div>
          </div>
        ))}
        <p className="text-sm text-on-surface-variant">
          Subtotal <b className="text-ink-secondary">{rupees(subtotal)}</b> + GST {bill.gst_rate}%
        </p>
        <div className="flex items-center justify-between gap-2 pt-2">
          <button onClick={remove} disabled={busy} className={`${btn} text-error hover:bg-error-container/40`}>
            <Trash2 className="w-4 h-4" /> Delete bill
          </button>
          <div className="flex gap-2">
            <button onClick={onClose} className={outlineBtn}>Cancel</button>
            <button onClick={save} disabled={busy} className={primaryBtn}>{busy ? "Saving…" : "Save"}</button>
          </div>
        </div>
      </div>
    </Modal>
  );
}

// ---------------- Rate card & client billing settings ----------------

function RateCard({ client }) {
  const [data, setData] = useState(null);
  const [settings, setSettings] = useState(null);
  const [error, setError] = useState("");
  const [saved, setSaved] = useState("");

  const load = useCallback(() => {
    api.billing
      .rates(client)
      .then((d) => {
        setData(d);
        setSettings({
          gst_rate: d.client.gst_rate,
          bill_prefix: d.client.bill_prefix,
          address: d.client.address || "",
          gstin: d.client.gstin || "",
        });
      })
      .catch((err) => setError(err.message));
  }, [client]);

  useEffect(() => {
    setData(null);
    load();
  }, [load]);

  async function saveSettings() {
    setError("");
    setSaved("");
    try {
      await api.billing.updateClient({ client, ...settings });
      setSaved("Billing details saved.");
    } catch (err) {
      setError(err.message);
    }
  }

  if (error && !data) return <p className="text-error">{error}</p>;
  if (!data) return <p className="text-on-surface-variant">Loading…</p>;
  const set = (k) => (e) => setSettings((s) => ({ ...s, [k]: e.target.value }));

  return (
    <div className="space-y-lg">
      {error && <p className="text-error bg-error-container/40 px-md py-sm rounded-lg">{error}</p>}
      {saved && <p className="text-[#15803d] bg-[#e8f7ee] px-md py-sm rounded-lg text-sm font-medium">{saved}</p>}

      <section className={`${card} p-md space-y-md`}>
        <h2 className="font-semibold text-ink-secondary">Bill details for {client}</h2>
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-md">
          <label className="flex flex-col gap-1 text-sm">
            <span className="font-medium text-on-surface-variant">GST %</span>
            <input type="number" min="0" max="28" step="0.5" className="input" value={settings.gst_rate} onChange={set("gst_rate")} />
          </label>
          <label className="flex flex-col gap-1 text-sm">
            <span className="font-medium text-on-surface-variant">Bill number prefix</span>
            <input className="input" value={settings.bill_prefix} onChange={set("bill_prefix")} placeholder="e.g. STKM-" />
          </label>
          <label className="flex flex-col gap-1 text-sm">
            <span className="font-medium text-on-surface-variant">Client GSTIN</span>
            <input className="input uppercase" value={settings.gstin} onChange={set("gstin")} maxLength={15} />
          </label>
          <label className="flex flex-col gap-1 text-sm lg:col-span-1 sm:col-span-2">
            <span className="font-medium text-on-surface-variant">Bill-to address</span>
            <textarea className="input" rows={1} value={settings.address} onChange={set("address")} />
          </label>
        </div>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <p className="text-[12px] text-on-surface-variant">
            Same state as us (GSTIN starting 27, or none) → CGST + SGST halves. Other state → IGST. Next bill gets the
            prefix + the next number.
          </p>
          <button onClick={saveSettings} className={primaryBtn}>Save details</button>
        </div>
      </section>

      <section className={`${card} overflow-hidden`}>
        <div className="px-md py-3 border-b border-hairline">
          <h2 className="font-semibold text-ink-secondary">Rate card — fixed rate per trip</h2>
          <p className="text-[12px] text-on-surface-variant mt-0.5">
            Axle: for routes with different rates by truck — picked from the truck type (MXL = multi, SXL = single).
            Mathadi is added to each trip bill as its own line. Tick "Returnable" where empties come back (every{" "}
            {RETURNABLE_EVERY} trips = 1 paid return trip at the return-trip rate). New rates apply to bills generated
            after the change; existing bills keep their rate.
          </p>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-sm border-collapse">
            <thead className="bg-canvas-soft border-b border-hairline">
              <tr>
                <th className={th}>#</th>
                <th className={th}>From</th>
                <th className={th}>To</th>
                <th className={th}>Axle</th>
                <th className={`${th} text-right`}>Rate per trip (₹)</th>
                <th className={`${th} text-right`}>Mathadi (₹)</th>
                <th className={th}>Returnable</th>
                <th className={`${th} text-right`}>Return-trip rate (₹)</th>
                <th className={th}></th>
              </tr>
            </thead>
            <tbody className="divide-y divide-hairline">
              {data.routes.map((r, i) => (
                <RateRow key={r.id} n={i + 1} route={r} onChanged={load} onError={setError} />
              ))}
              <RateRow client={client} onChanged={load} onError={setError} />
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
}

// One editable rate-card row; without `route` it's the "add a route" row.
const FIELDS = ["from_location", "to_location", "axle", "rate", "mathadi", "returnable", "return_rate"];
const asForm = (r) => ({ ...r, axle: r.axle || "", mathadi: r.mathadi || "", return_rate: r.return_rate ?? "" });

function RateRow({ n, route, client, onChanged, onError }) {
  const blank = { from_location: "", to_location: "", axle: "", rate: "", mathadi: "", returnable: false, return_rate: "" };
  const [v, setV] = useState(route ? asForm(route) : blank);
  const [busy, setBusy] = useState(false);
  const orig = route ? asForm(route) : null;
  const dirty = route
    ? FIELDS.some((k) => String(v[k]) !== String(orig[k]))
    : v.from_location || v.to_location || v.rate;

  async function save() {
    setBusy(true);
    onError("");
    try {
      const body = { ...v, axle: v.axle || null };
      if (route) await api.billing.updateRate(route.id, body);
      else {
        await api.billing.createRate({ client, ...body });
        setV(blank);
      }
      await onChanged();
    } catch (err) {
      onError(err.message);
    } finally {
      setBusy(false);
    }
  }

  async function remove() {
    if (!window.confirm(`Delete route ${routeLabel(route)}? Existing bills are not changed.`)) return;
    try {
      await api.billing.removeRate(route.id);
      await onChanged();
    } catch (err) {
      onError(err.message);
    }
  }

  const set = (k) => (e) => setV((x) => ({ ...x, [k]: e.target.value }));
  return (
    <tr className={route ? "" : "bg-canvas-soft"}>
      <td className={`${td} text-on-surface-variant`}>{n || "New"}</td>
      <td className={td}><input className="input-sm min-w-[100px]" placeholder={route ? "" : "from"} value={v.from_location} onChange={set("from_location")} /></td>
      <td className={td}><input className="input-sm min-w-[170px]" placeholder={route ? "" : "to"} value={v.to_location} onChange={set("to_location")} /></td>
      <td className={td}>
        <select className="input-sm w-24" value={v.axle} onChange={set("axle")} aria-label="Axle">
          <option value="">Any</option>
          <option value="single">Single</option>
          <option value="multi">Multi</option>
        </select>
      </td>
      <td className={td}><input type="number" min="0" className="input-sm w-24 text-right ml-auto block" placeholder="0" value={v.rate} onChange={set("rate")} /></td>
      <td className={td}><input type="number" min="0" className="input-sm w-20 text-right ml-auto block" placeholder="0" value={v.mathadi} onChange={set("mathadi")} /></td>
      <td className={td}>
        <label className="inline-flex items-center gap-2 cursor-pointer">
          <input type="checkbox" checked={!!v.returnable} onChange={(e) => setV((x) => ({ ...x, returnable: e.target.checked }))} className="w-4 h-4 accent-[#13829f]" />
          <span className="text-[12.5px]">{v.returnable ? "Yes" : "No"}</span>
        </label>
      </td>
      <td className={td}>
        <input
          type="number"
          min="0"
          disabled={!v.returnable}
          className="input-sm w-24 text-right ml-auto block disabled:opacity-40"
          placeholder={v.returnable ? String(v.rate || 0) : "—"}
          title="Empty = same as the trip rate"
          value={v.returnable ? v.return_rate : ""}
          onChange={set("return_rate")}
        />
      </td>
      <td className={`${td} text-right whitespace-nowrap`}>
        {dirty && (
          <button onClick={save} disabled={busy} className={`${btn} h-8 px-3 bg-primary text-white`}>
            {route ? "Save" : <><Plus className="w-4 h-4" /> Add</>}
          </button>
        )}
        {route && !dirty && (
          <button onClick={remove} aria-label="Delete route" className="w-8 h-8 inline-flex items-center justify-center rounded-md text-ink-mute hover:text-error hover:bg-error-container/40">
            <Trash2 className="w-4 h-4" />
          </button>
        )}
      </td>
    </tr>
  );
}
