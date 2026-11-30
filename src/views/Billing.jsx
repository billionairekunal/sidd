"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { Printer, Pencil, Trash2, Plus, AlertTriangle, PackageOpen, FileStack, Clock } from "lucide-react";
import { api } from "../lib/api";
import OfficeHeader from "../components/OfficeHeader";
import Select from "../components/Select";
import { rupees } from "../lib/expenses";
import { todayIST } from "../lib/papers";
import { fortnight, routeLabel, returnRate, billTitle, RETURNABLE_EVERY } from "../lib/billing";
import { Modal } from "./Fleet";

const card = "bg-surface rounded-xl border border-hairline";
const th = "py-2 px-2.5 text-left text-[11px] font-semibold uppercase tracking-wider text-on-surface-variant whitespace-nowrap";
const td = "py-1.5 px-2.5 align-middle";
const btn = "inline-flex items-center gap-1.5 h-9 px-4 rounded-md text-sm font-semibold transition-colors disabled:opacity-50";
const primaryBtn = `${btn} bg-primary hover:bg-primary-press text-white`;
const outlineBtn = `${btn} border border-hairline bg-white text-ink-secondary hover:bg-surface-container`;
const dmy = (d) => (d ? d.split("-").reverse().join("/") : "");
const num = (n) => Number(n || 0).toLocaleString("en-IN", { maximumFractionDigits: 2 });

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
    <div className="flex-1 flex flex-col min-w-0">
      <OfficeHeader />
      <div className="p-lg md:p-xxl space-y-lg max-w-[1400px] w-full">
        <header className="flex flex-wrap items-end justify-between gap-md">
          <div>
            <h1 className="text-3xl font-semibold text-ink-secondary">Billing</h1>
            <p className="text-on-surface-variant text-sm mt-xs">
              Fortnightly tax invoices (1–15 and 16–month end): one invoice per bill group, trips counted per route,
              plus the return-trip bill and Pending-POD bills.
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
            <Select value={client} onChange={setClient} options={clients.map((c) => ({ value: c.name, label: c.name }))} placeholder="Client" />
          </div>
          {tab === "bills" && (
            <>
              <input type="month" value={month} onChange={(e) => e.target.value && setMonth(e.target.value)} className="input w-auto" aria-label="Month" />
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

const tripAmount = (t) => (t.route ? t.route.rate + (t.route.mathadi || 0) : 0);

function FortnightBills({ client, month, half }) {
  const [data, setData] = useState(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [billDate, setBillDate] = useState("");
  const [lateIds, setLateIds] = useState(() => new Set());
  const [editing, setEditing] = useState(null);
  const [notice, setNotice] = useState("");

  const load = useCallback(() => {
    setError("");
    return api.billing
      .period(client, month, half)
      .then((d) => {
        setData(d);
        setBillDate((b) => b || d.bills[0]?.bill_date || todayIST());
      })
      .catch((err) => setError(err.message));
  }, [client, month, half]);

  useEffect(() => {
    setData(null);
    setNotice("");
    setLateIds(new Set());
    setBillDate("");
    load();
  }, [load]);

  const stats = useMemo(() => {
    if (!data) return null;
    const run = data.trips.filter((t) => t.billable);
    return {
      run: run.length,
      billed: run.filter((t) => t.bill_id).length,
      ready: run.filter((t) => t.ready).length,
      noRoute: run.filter((t) => !t.bill_id && !t.route).length,
      pod: [...run, ...data.late].filter((t) => t.pod_pending).length,
      drafts: data.trips.filter((t) => !t.billable),
      total: data.bills.reduce((s, b) => s + b.total, 0),
      subtotal: data.bills.reduce((s, b) => s + b.subtotal, 0),
    };
  }, [data]);

  async function saveTrip(lrId, fields) {
    setError("");
    try {
      await api.billing.updateTrip(lrId, fields);
      await load();
    } catch (err) {
      setError(err.message);
    }
  }

  async function generate() {
    setBusy(true);
    setError("");
    try {
      const d = await api.billing.generate({ client, month, half, billDate, lateIds: [...lateIds] });
      setData(d);
      setLateIds(new Set());
      setNotice(`${d.made} tax invoice${d.made === 1 ? "" : "s"} made or updated; return-trip bill recalculated.`);
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  }

  if (error && !data) return <p className="text-error">{error}</p>;
  if (!data) return <p className="text-on-surface-variant">Loading…</p>;

  const { period, trips, routes, groups, late, returnPreview, bills } = data;
  const groupName = (id) => groups.find((g) => g.id === id)?.name || "No group";
  const printQs = (h) => `/billing/print?${new URLSearchParams({ client, month, half: h })}`;
  const routeOptions = [
    { value: "", label: "No route", hint: "Not billed" },
    ...routes.map((r) => ({ value: String(r.id), label: routeLabel(r), hint: rupees(r.rate) })),
  ];
  const groupOptions = (t) => [
    { value: "", label: `Route's group${t.route?.bill_group_id ? ` (${groupName(t.route.bill_group_id)})` : ""}` },
    ...groups.map((g) => ({ value: String(g.id), label: g.name, hint: g.po_no ? `PO ${g.po_no}` : "" })),
  ];
  const lateReady = late.filter((t) => lateIds.has(t.id) && t.ready).length;
  const canGenerate = stats.ready + lateReady > 0 || returnPreview.length > 0;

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
        <Stat label={`Trips · ${period.label}`} value={stats.run} hint={`${stats.billed} billed · ${stats.ready} ready`} />
        <Stat label="Need attention" value={stats.noRoute} hint={stats.noRoute ? "trips without a route" : "All trips have a route"} warn={stats.noRoute > 0} />
        <Stat label="POD pending" value={stats.pod} hint="kept out of bills until POD comes" warn={stats.pod > 0} />
        <Stat label={`Bills · ${bills.length}`} value={rupees(stats.total)} hint={`${rupees(stats.subtotal)} + GST`} />
      </section>

      <section className={`${card} p-md flex flex-wrap items-end gap-md`}>
        <label className="flex flex-col gap-1 text-sm">
          <span className="font-medium text-on-surface-variant">Bill date</span>
          <input type="date" value={billDate} onChange={(e) => setBillDate(e.target.value)} className="input w-auto" />
        </label>
        <button onClick={generate} disabled={busy || !billDate || !canGenerate} className={primaryBtn}>
          <FileStack className="w-4 h-4" />
          {busy ? "Generating…" : `Generate bills${stats.ready + lateReady ? ` (${stats.ready + lateReady} trips)` : ""}`}
        </button>
        <div className="flex flex-wrap gap-2 sm:ml-auto">
          <Link href={printQs(half)} target="_blank" className={outlineBtn}>
            <Printer className="w-4 h-4" /> Print {period.label.replace(/ \d{4}$/, "")} bunch
          </Link>
          <Link href={printQs("both")} target="_blank" className={outlineBtn}>
            <Printer className="w-4 h-4" /> Print whole month
          </Link>
        </div>
        <p className="basis-full text-[12px] text-on-surface-variant">
          One tax invoice per bill group (trips counted per route, Mathadi / Unloading added). Generating again adds new
          trips to the same invoices and recalculates the return-trip bill. Trips marked <b>POD pending</b> stay out.
        </p>
      </section>

      {/* Trips */}
      <section className={`${card} overflow-hidden`}>
        <div className="px-md py-3 border-b border-hairline flex flex-wrap items-center justify-between gap-2">
          <h2 className="font-semibold text-ink-secondary">Trips · {period.label}</h2>
          <span className="text-[12px] text-on-surface-variant">Route sets the rate · bill group sets the invoice</span>
        </div>
        <div className="overflow-x-auto">
          <TripTable
            trips={trips.filter((t) => t.billable)}
            routeOptions={routeOptions}
            groupOptions={groupOptions}
            groupName={groupName}
            onSave={saveTrip}
            empty={`No dispatched trips for ${client} in ${period.label}.`}
          />
        </div>
        {stats.drafts.length > 0 && (
          <p className="px-md py-3 border-t border-hairline text-[12.5px] text-[#92400e] bg-[#fff8ed] flex gap-2">
            <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
            <span>
              Not billed — still Draft (no vehicle yet): {stats.drafts.map((t) => t.lr_no).join(", ")}. Assign a vehicle and mark them
              In Transit to bill them.
            </span>
          </p>
        )}
      </section>

      {/* Earlier trips: POD pending / came late */}
      <section className={`${card} overflow-hidden`}>
        <div className="px-md py-3 border-b border-hairline flex flex-wrap items-center justify-between gap-2">
          <h2 className="font-semibold text-ink-secondary flex items-center gap-2">
            <Clock className="w-4 h-4 text-[#b45309]" /> Pending PODs &amp; earlier unbilled trips
          </h2>
          <span className="text-[12px] text-on-surface-variant">
            Tick trips whose POD has come — they are billed as <b>Pending PODs</b> invoices with their own dates
          </span>
        </div>
        {late.length ? (
          <div className="overflow-x-auto">
            <table className="w-full text-sm border-collapse">
              <thead className="bg-canvas-soft border-b border-hairline">
                <tr>
                  <th className={th}>Bill now</th>
                  <th className={th}>LR / Date</th>
                  <th className={th}>Vehicle</th>
                  <th className={th}>Invoice No</th>
                  <th className={th}>From → To</th>
                  <th className={th}>Rate-card route</th>
                  <th className={`${th} text-right`}>Amount</th>
                  <th className={th}>POD</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-hairline">
                {late.map((t) => (
                  <tr key={t.id} className={t.pod_pending ? "bg-[#fff8ed]" : ""}>
                    <td className={td}>
                      <input
                        type="checkbox"
                        className="w-4 h-4 accent-[#13829f]"
                        disabled={!t.ready}
                        checked={lateIds.has(t.id)}
                        onChange={(e) =>
                          setLateIds((s) => {
                            const n = new Set(s);
                            e.target.checked ? n.add(t.id) : n.delete(t.id);
                            return n;
                          })
                        }
                        title={t.ready ? "Bill with this fortnight" : t.pod_pending ? "POD still pending" : "Needs a route"}
                      />
                    </td>
                    <td className={`${td} whitespace-nowrap`}>
                      <Link href={`/lrs/${t.id}`} className="text-primary font-medium hover:underline">{t.lr_no}</Link>
                      <span className="block text-[11.5px] text-on-surface-variant">{dmy(t.lr_date)}</span>
                    </td>
                    <td className={`${td} whitespace-nowrap`}>{t.vehicle_no || "—"}</td>
                    <td className={`${td} text-[12px]`}>{t.invoice_no || "—"}</td>
                    <td className={`${td} text-on-surface-variant`}>{t.from_location} → {t.to_location}</td>
                    <td className={`${td} min-w-[190px]`}>
                      <Select size="sm" value={t.route ? String(t.route.id) : ""} onChange={(v) => saveTrip(t.id, { route_id: v ? Number(v) : null })} options={routeOptions} />
                    </td>
                    <td className={`${td} text-right whitespace-nowrap`}>{t.route ? rupees(tripAmount(t)) : "—"}</td>
                    <td className={td}>
                      <PodButton pending={t.pod_pending} onToggle={() => saveTrip(t.id, { pod_pending: !t.pod_pending })} />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <p className="px-md py-4 text-sm text-on-surface-variant">No earlier unbilled trips.</p>
        )}
      </section>

      {/* Return trips preview */}
      <section className={`${card} overflow-hidden`}>
        <div className="px-md py-3 border-b border-hairline flex flex-wrap items-center justify-between gap-2">
          <h2 className="font-semibold text-ink-secondary flex items-center gap-2">
            <PackageOpen className="w-4 h-4 text-[#b45309]" /> Return-trip bill
          </h2>
          <span className="text-[12px] text-on-surface-variant">
            Returnable routes: return trips = trips ÷ {RETURNABLE_EVERY} (fractions kept, e.g. 15 trips = 3.75)
          </span>
        </div>
        {returnPreview.length ? (
          <table className="w-full text-sm border-collapse">
            <thead className="bg-canvas-soft border-b border-hairline">
              <tr>
                <th className={th}>Route</th>
                <th className={`${th} text-right`}>Trips</th>
                <th className={`${th} text-right`}>Return trips</th>
                <th className={`${th} text-right`}>Return rate</th>
                <th className={`${th} text-right`}>Amount</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-hairline">
              {returnPreview.map((l) => {
                const r = routes.find((x) => x.id === l.route_id);
                return (
                  <tr key={l.route_id}>
                    <td className={`${td} font-medium`}>{routeLabel(r)}</td>
                    <td className={`${td} text-right`}>{l.trips}</td>
                    <td className={`${td} text-right font-semibold`}>{num(l.qty)}</td>
                    <td className={`${td} text-right`}>{rupees(returnRate(r))}</td>
                    <td className={`${td} text-right font-semibold`}>{rupees(l.qty * l.rate)}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        ) : (
          <p className="px-md py-4 text-sm text-on-surface-variant">No trips on returnable routes this fortnight.</p>
        )}
      </section>

      {/* Bills */}
      <section className={`${card} overflow-hidden`}>
        <div className="px-md py-3 border-b border-hairline">
          <h2 className="font-semibold text-ink-secondary">Tax invoices · {period.label}</h2>
        </div>
        {bills.length ? (
          <div className="overflow-x-auto">
            <table className="w-full text-sm border-collapse">
              <thead className="bg-canvas-soft border-b border-hairline">
                <tr>
                  <th className={th}>Bill no</th>
                  <th className={th}>Bill</th>
                  <th className={th}>Lines</th>
                  <th className={`${th} text-right`}>Subtotal</th>
                  <th className={`${th} text-right`}>Total (with GST)</th>
                  <th className={th}></th>
                </tr>
              </thead>
              <tbody className="divide-y divide-hairline">
                {bills.map((b) => (
                  <tr key={b.id} className="align-top">
                    <td className={`${td} font-bold whitespace-nowrap`}>{b.bill_no || "—"}</td>
                    <td className={td}>
                      <span className="font-medium">
                        {b.kind === "returnable" ? "Return trips" : b.kind === "trip" ? "Single trip (old)" : groupName(b.group_id)}
                      </span>
                      {b.note && <span className="ml-2 inline-block rounded bg-[#fff4e5] text-[#b45309] text-[10.5px] font-bold uppercase px-1.5 py-0.5">{b.note}</span>}
                      <span className="block text-[11.5px] text-on-surface-variant">
                        {dmy(b.bill_date)}
                        {b.period_label && ` · ${b.period_label}`}
                        {b.po_no && ` · PO ${b.po_no}`}
                      </span>
                    </td>
                    <td className={`${td} text-[12px] text-on-surface-variant`}>
                      {b.lines.map((l) => (
                        <span key={l.id} className="block">
                          {l.particulars.split(" · ")[0]}: {num(l.qty)} × {rupees(l.rate)}
                        </span>
                      ))}
                    </td>
                    <td className={`${td} text-right whitespace-nowrap`}>{rupees(b.subtotal)}</td>
                    <td className={`${td} text-right whitespace-nowrap font-semibold`}>{rupees(b.total)}</td>
                    <td className={`${td} text-right`}>
                      <button onClick={() => setEditing(b)} className="inline-flex items-center gap-1 text-primary text-[13px] font-semibold hover:underline">
                        <Pencil className="w-3.5 h-3.5" /> Edit
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <p className="px-md py-4 text-sm text-on-surface-variant">No bills yet for this fortnight — press Generate bills.</p>
        )}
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

function PodButton({ pending, onToggle }) {
  return (
    <button
      onClick={onToggle}
      title={pending ? "POD pending — click when POD is received" : "POD received — click if POD is still pending"}
      className={`text-[11px] font-bold uppercase tracking-wide rounded px-2 py-1 whitespace-nowrap ${
        pending ? "bg-[#fdecec] text-[#b91c1c]" : "bg-[#e8f7ee] text-[#15803d]"
      }`}
    >
      {pending ? "Pending" : "Received"}
    </button>
  );
}

// Text / date field that saves when it loses focus (and only if changed).
function SaveOnBlur({ value, onSave, type = "text", className = "", placeholder }) {
  const [v, setV] = useState(value || "");
  useEffect(() => setV(value || ""), [value]);
  return (
    <input
      type={type}
      value={v}
      placeholder={placeholder}
      onChange={(e) => setV(e.target.value)}
      onBlur={() => v !== (value || "") && onSave(v)}
      className={`input-sm ${className}`}
    />
  );
}

function TripTable({ trips, routeOptions, groupOptions, groupName, onSave, empty }) {
  return (
    <table className="w-full text-sm border-collapse">
      <thead className="bg-canvas-soft border-b border-hairline">
        <tr>
          <th className={th}>LR / Date</th>
          <th className={th}>Vehicle</th>
          <th className={th}>Invoice No</th>
          <th className={`${th} text-right`}>Qty</th>
          <th className={th}>From → To</th>
          <th className={th}>Route</th>
          <th className={th}>Bill group</th>
          <th className={th}>Unloading</th>
          <th className={th}>Hold / Express</th>
          <th className={th}>POD</th>
          <th className={th}>Bill</th>
        </tr>
      </thead>
      <tbody className="divide-y divide-hairline">
        {trips.map((t) => {
          const locked = !!t.bill_id;
          return (
            <tr key={t.id} className={!t.route && !locked ? "bg-[#fff8ed]" : t.pod_pending ? "bg-[#fdf4f4]" : ""}>
              <td className={`${td} whitespace-nowrap`}>
                <Link href={`/lrs/${t.id}`} className="text-primary font-medium hover:underline">{t.lr_no}</Link>
                <span className="block text-[11.5px] text-on-surface-variant">{dmy(t.lr_date)}</span>
              </td>
              <td className={`${td} whitespace-nowrap`}>{t.vehicle_no || "—"}</td>
              <td className={`${td} text-[12px] max-w-[130px] break-all`}>{t.invoice_no || "—"}</td>
              <td className={`${td} text-right`}>{t.qty ? num(t.qty) : "—"}</td>
              <td className={`${td} text-on-surface-variant text-[12.5px]`}>{t.from_location} → {t.to_location}</td>
              <td className={`${td} min-w-[200px]`}>
                {locked ? (
                  <span className="text-[12.5px]">{routeLabel(t.route) || "—"}</span>
                ) : (
                  <div className="flex items-center gap-1.5">
                    <div className="flex-1">
                      <Select size="sm" value={t.route ? String(t.route.id) : ""} onChange={(v) => onSave(t.id, { route_id: v ? Number(v) : null })} options={routeOptions} />
                    </div>
                    {t.routeAuto && <span className="text-[9.5px] font-bold uppercase text-ink-mute" title="Matched from the place names">auto</span>}
                  </div>
                )}
              </td>
              <td className={`${td} min-w-[170px]`}>
                {locked ? (
                  <span className="text-[12.5px]">{groupName(t.group_id)}</span>
                ) : (
                  <Select
                    size="sm"
                    value={t.bill_group_id ? String(t.bill_group_id) : ""}
                    onChange={(v) => onSave(t.id, { bill_group_id: v ? Number(v) : null })}
                    options={groupOptions(t)}
                  />
                )}
              </td>
              <td className={td}>
                <SaveOnBlur type="date" value={t.unloading_date} onSave={(v) => onSave(t.id, { unloading_date: v })} className="w-[132px]" />
              </td>
              <td className={td}>
                <SaveOnBlur value={t.bill_note} onSave={(v) => onSave(t.id, { bill_note: v })} className="w-[110px]" placeholder="—" />
              </td>
              <td className={td}>
                {locked ? <span className="text-[11px] font-bold uppercase text-[#15803d]">Received</span> : <PodButton pending={t.pod_pending} onToggle={() => onSave(t.id, { pod_pending: !t.pod_pending })} />}
              </td>
              <td className={`${td} whitespace-nowrap`}>
                {t.bill_no ? (
                  <span className="font-semibold text-ink-secondary">{t.bill_no}</span>
                ) : (
                  <span className={`text-[12px] font-semibold ${t.route ? "text-on-surface-variant" : "text-[#b45309]"}`}>
                    {!t.route ? "Pick a route" : t.pod_pending ? "Waiting POD" : "Ready"}
                  </span>
                )}
              </td>
            </tr>
          );
        })}
        {!trips.length && (
          <tr>
            <td colSpan={11} className="py-lg text-center text-on-surface-variant">{empty}</td>
          </tr>
        )}
      </tbody>
    </table>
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
  const [poNo, setPoNo] = useState(bill.po_no || "");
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
        po_no: poNo,
        lines: lines.map(({ id, particulars, qty, rate }) => ({ id, particulars, qty: Number(qty), rate: Number(rate) })),
      });
      await onSaved();
    } catch (err) {
      setError(err.message);
      setBusy(false);
    }
  }

  async function remove() {
    if (!window.confirm(`Delete bill ${bill.bill_no || ""}? Its trips can be billed again.`)) return;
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
    <Modal title="Edit tax invoice" onClose={onClose} wide>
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
          <label className="flex flex-col gap-1 text-sm">
            <span className="font-medium text-on-surface-variant">Bill title (printed at the top)</span>
            <input className="input" value={title} maxLength={60} placeholder={`${billTitle({ title: "" })} (default)`} onChange={(e) => setTitle(e.target.value)} />
          </label>
          <label className="flex flex-col gap-1 text-sm">
            <span className="font-medium text-on-surface-variant">PO no.</span>
            <input className="input" value={poNo} maxLength={40} placeholder="—" onChange={(e) => setPoNo(e.target.value)} />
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
                <span className="font-medium text-on-surface-variant">Qty (trips)</span>
                <input type="number" min="0" step="0.01" className="input" value={l.qty} onChange={(e) => setLine(i, "qty", e.target.value)} />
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
          Subtotal <b className="text-ink-secondary">{rupees(subtotal)}</b> + GST {bill.gst_rate}%. Generating again rebuilds the lines from the trips.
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

// ---------------- Rate card, bill groups & client billing settings ----------------

function RateCard({ client }) {
  const [data, setData] = useState(null);
  const [settings, setSettings] = useState(null);
  const [error, setError] = useState("");
  const [saved, setSaved] = useState("");

  const load = useCallback(() => {
    return api.billing
      .rates(client)
      .then((d) => {
        setData(d);
        setSettings({
          legal_name: d.client.legal_name || "",
          gst_rate: d.client.gst_rate,
          bill_prefix: d.client.bill_prefix || "",
          next_bill_no: d.client.next_bill_no ?? "",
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
  const field = (label, k, props = {}) => (
    <label className="flex flex-col gap-1 text-sm">
      <span className="font-medium text-on-surface-variant">{label}</span>
      <input className="input" value={settings[k]} onChange={set(k)} {...props} />
    </label>
  );

  return (
    <div className="space-y-lg">
      {error && <p className="text-error bg-error-container/40 px-md py-sm rounded-lg">{error}</p>}
      {saved && <p className="text-[#15803d] bg-[#e8f7ee] px-md py-sm rounded-lg text-sm font-medium">{saved}</p>}

      <section className={`${card} p-md space-y-md`}>
        <h2 className="font-semibold text-ink-secondary">Bill details for {client}</h2>
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-md">
          {field("Bill-to name (printed)", "legal_name", { placeholder: client })}
          {field("Client GSTIN", "gstin", { maxLength: 15, className: "input uppercase" })}
          {field("GST %", "gst_rate", { type: "number", min: 0, max: 28, step: 0.5 })}
          {field("Bill number prefix (optional)", "bill_prefix", { placeholder: "none — plain numbers" })}
          {field("Next bill number", "next_bill_no", { type: "number", min: 1, placeholder: "e.g. 3166" })}
          <label className="flex flex-col gap-1 text-sm">
            <span className="font-medium text-on-surface-variant">Bill-to address</span>
            <textarea className="input" rows={2} value={settings.address} onChange={set("address")} />
          </label>
        </div>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <p className="text-[12px] text-on-surface-variant">
            Same state as us (GSTIN starting 27, or none) → CGST + SGST. Other state → IGST. New bills continue from the
            highest bill number used, never below "Next bill number".
          </p>
          <button onClick={saveSettings} className={primaryBtn}>Save details</button>
        </div>
      </section>

      <BillGroups client={client} groups={data.groups} onChanged={load} onError={setError} />

      <section className={`${card} overflow-hidden`}>
        <div className="px-md py-3 border-b border-hairline">
          <h2 className="font-semibold text-ink-secondary">Rate card — fixed rate per trip</h2>
          <p className="text-[12px] text-on-surface-variant mt-0.5">
            Bill group: which tax invoice the route's trips go on. Axle: different rates by truck (MXL = multi, SXL =
            single). Extra charge (Mathadi / Unloading) is added per trip as its own line. Returnable: return trips =
            trips ÷ {RETURNABLE_EVERY} at the return rate.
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
                <th className={`${th} text-right`}>Rate (₹)</th>
                <th className={th}>Bill group</th>
                <th className={th}>Extra charge</th>
                <th className={th}>Returnable</th>
                <th className={`${th} text-right`}>Return rate (₹)</th>
                <th className={th}></th>
              </tr>
            </thead>
            <tbody className="divide-y divide-hairline">
              {data.routes.map((r, i) => (
                <RateRow key={r.id} n={i + 1} route={r} groups={data.groups} onChanged={load} onError={setError} />
              ))}
              <RateRow client={client} groups={data.groups} onChanged={load} onError={setError} />
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
}

function BillGroups({ client, groups, onChanged, onError }) {
  const [draft, setDraft] = useState({ name: "", po_no: "", sort: "" });
  async function add() {
    onError("");
    try {
      await api.billing.createGroup({ client, ...draft, sort: draft.sort || groups.length + 1 });
      setDraft({ name: "", po_no: "", sort: "" });
      await onChanged();
    } catch (err) {
      onError(err.message);
    }
  }
  return (
    <section className={`${card} overflow-hidden`}>
      <div className="px-md py-3 border-b border-hairline">
        <h2 className="font-semibold text-ink-secondary">Bill groups — one tax invoice each</h2>
        <p className="text-[12px] text-on-surface-variant mt-0.5">
          e.g. "Kia" = Kia Multi + Single + Kia→Kalyani. PO no. prints on the invoice. Order = order of bill numbers.
        </p>
      </div>
      <table className="w-full text-sm border-collapse">
        <thead className="bg-canvas-soft border-b border-hairline">
          <tr>
            <th className={th}>Order</th>
            <th className={th}>Name</th>
            <th className={th}>PO no.</th>
            <th className={th}></th>
          </tr>
        </thead>
        <tbody className="divide-y divide-hairline">
          {groups.map((g) => (
            <GroupRow key={g.id} group={g} onChanged={onChanged} onError={onError} />
          ))}
          <tr className="bg-canvas-soft">
            <td className={td}><input type="number" className="input-sm w-16" placeholder={String(groups.length + 1)} value={draft.sort} onChange={(e) => setDraft((d) => ({ ...d, sort: e.target.value }))} /></td>
            <td className={td}><input className="input-sm min-w-[180px]" placeholder="New group name" value={draft.name} onChange={(e) => setDraft((d) => ({ ...d, name: e.target.value }))} /></td>
            <td className={td}><input className="input-sm w-40" placeholder="PO no. (optional)" value={draft.po_no} onChange={(e) => setDraft((d) => ({ ...d, po_no: e.target.value }))} /></td>
            <td className={`${td} text-right`}>
              {draft.name && (
                <button onClick={add} className={`${btn} h-8 px-3 bg-primary text-white`}>
                  <Plus className="w-4 h-4" /> Add
                </button>
              )}
            </td>
          </tr>
        </tbody>
      </table>
    </section>
  );
}

function GroupRow({ group, onChanged, onError }) {
  const [v, setV] = useState({ name: group.name, po_no: group.po_no || "", sort: group.sort });
  const dirty = v.name !== group.name || v.po_no !== (group.po_no || "") || Number(v.sort) !== group.sort;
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
  return (
    <tr>
      <td className={td}><input type="number" className="input-sm w-16" value={v.sort} onChange={set("sort")} /></td>
      <td className={td}><input className="input-sm min-w-[180px]" value={v.name} onChange={set("name")} /></td>
      <td className={td}><input className="input-sm w-40" value={v.po_no} placeholder="—" onChange={set("po_no")} /></td>
      <td className={`${td} text-right whitespace-nowrap`}>
        {dirty ? (
          <button onClick={() => run(() => api.billing.updateGroup(group.id, v))} className={`${btn} h-8 px-3 bg-primary text-white`}>Save</button>
        ) : (
          <button
            onClick={() => window.confirm(`Delete bill group "${group.name}"? Its routes become ungrouped.`) && run(() => api.billing.removeGroup(group.id))}
            aria-label="Delete group"
            className="w-8 h-8 inline-flex items-center justify-center rounded-md text-ink-mute hover:text-error hover:bg-error-container/40"
          >
            <Trash2 className="w-4 h-4" />
          </button>
        )}
      </td>
    </tr>
  );
}

const FIELDS = ["from_location", "to_location", "axle", "rate", "mathadi", "mathadi_label", "returnable", "return_rate", "bill_group_id"];
const asForm = (r) => ({
  ...r,
  axle: r.axle || "",
  mathadi: r.mathadi || "",
  mathadi_label: r.mathadi_label || "Mathadi",
  return_rate: r.return_rate ?? "",
  bill_group_id: r.bill_group_id ? String(r.bill_group_id) : "",
});

// One editable rate-card row; without `route` it's the "add a route" row.
function RateRow({ n, route, client, groups, onChanged, onError }) {
  const blank = { from_location: "", to_location: "", axle: "", rate: "", mathadi: "", mathadi_label: "Mathadi", returnable: false, return_rate: "", bill_group_id: "" };
  const [v, setV] = useState(route ? asForm(route) : blank);
  const [busy, setBusy] = useState(false);
  const orig = route ? asForm(route) : null;
  const dirty = route ? FIELDS.some((k) => String(v[k]) !== String(orig[k])) : v.from_location || v.to_location || v.rate;

  async function save() {
    setBusy(true);
    onError("");
    try {
      const body = { ...v, axle: v.axle || null, bill_group_id: v.bill_group_id ? Number(v.bill_group_id) : null };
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
      <td className={td}><input className="input-sm min-w-[90px]" placeholder={route ? "" : "from"} value={v.from_location} onChange={set("from_location")} /></td>
      <td className={td}><input className="input-sm min-w-[160px]" placeholder={route ? "" : "to"} value={v.to_location} onChange={set("to_location")} /></td>
      <td className={td}>
        <select className="input-sm w-20" value={v.axle} onChange={set("axle")} aria-label="Axle">
          <option value="">Any</option>
          <option value="single">Single</option>
          <option value="multi">Multi</option>
        </select>
      </td>
      <td className={td}><input type="number" min="0" className="input-sm w-24 text-right ml-auto block" placeholder="0" value={v.rate} onChange={set("rate")} /></td>
      <td className={td}>
        <select className="input-sm w-40" value={v.bill_group_id} onChange={set("bill_group_id")} aria-label="Bill group">
          <option value="">— none —</option>
          {groups.map((g) => (
            <option key={g.id} value={g.id}>{g.name}</option>
          ))}
        </select>
      </td>
      <td className={td}>
        <div className="flex gap-1">
          <input className="input-sm w-24" value={v.mathadi_label} onChange={set("mathadi_label")} aria-label="Extra charge name" />
          <input type="number" min="0" className="input-sm w-20 text-right" placeholder="0" value={v.mathadi} onChange={set("mathadi")} aria-label="Extra charge per trip" />
        </div>
      </td>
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
