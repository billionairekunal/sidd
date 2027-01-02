"use client";

import { Check, Pencil, Truck, IndianRupee, FileText, AlertTriangle, Search, X, RotateCcw, Layers, CalendarDays, Download, FileSpreadsheet, Loader2, Warehouse, MapPin } from "lucide-react";
import { useEffect, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { api, swr } from "../lib/api";
import { useAuth } from "../lib/AuthContext";
import StatusBadge from "../components/StatusBadge";
import { askConfirm } from "../components/confirm";
import Select from "../components/Select";
import RangeCalendar, { ymd } from "../components/RangeCalendar";
import OfficeHeader from "../components/OfficeHeader";
import { LR_CATEGORIES, COIL_TYPE, CategoryBadge, typeInfo } from "../components/LRCategory";
import LrPhotos from "../components/LrPhotos";
import { billNoOf } from "../lib/lrFields";
import { lrCanChange } from "../lib/lrFields";

const STATUS_TABS = ["All", "Draft", "In Transit", "Delivered", "Paid", "Disputed", "Cancelled"];
// Same colours as StatusBadge.
const STATUS_DOT = { Draft: "#94a3b8", "In Transit": "#2563eb", Delivered: "#0e8fa8", Paid: "#16a34a", Disputed: "#dc2626", Cancelled: "#1f2b37" };

const STATUS_OPTIONS = STATUS_TABS.map((t) => ({
  value: t,
  label: t, // "All" = every status
  icon: <span className="w-6 h-6 rounded-full grid place-items-center shrink-0 bg-surface-container"><span className="w-2.5 h-2.5 rounded-full" style={{ background: STATUS_DOT[t] || "conic-gradient(#2563eb 0 33%, #16a34a 0 66%, #dc2626 0)" }} /></span>,
}));
const OM_TYPE = { value: "om", label: "Om Logistic", Icon: Warehouse, tileIcon: "bg-[#e0e7ff] text-[#3730a3]" }; // the T numbers
const TYPE_OPTIONS = [{ value: "", label: "All types", Icon: Layers, tileIcon: "bg-primary-fixed text-primary-deep" }, ...LR_CATEGORIES, OM_TYPE, COIL_TYPE].map((c) => ({
  value: c.value,
  label: c.label,
  icon: <span className={`w-6 h-6 rounded-full grid place-items-center shrink-0 ${c.tileIcon}`}><c.Icon className="w-3.5 h-3.5" strokeWidth={2.4} /></span>,
}));

const placeIcon = <span className="w-6 h-6 rounded-full grid place-items-center shrink-0 bg-[#ffe4e6] text-[#be123c]"><MapPin className="w-3.5 h-3.5" strokeWidth={2.4} /></span>;
const placeName = (v) => (v.startsWith("~") ? `All “${v.slice(1)}” places` : v);
// Typed "chakan": M & M Chakan and M & M Chakan Nashik in one tap.
const allPlacesWith = (typed, matches) => ({ value: `~${typed}`, label: placeName(`~${typed}`), icon: placeIcon, count: matches.reduce((n, o) => n + o.count, 0) });

// Date filter: quick ranges, or "Pick dates" for any From / To.
function rangeDates(v) {
  const t = new Date();
  const day = (n) => new Date(t.getFullYear(), t.getMonth(), t.getDate() + n);
  return {
    today: [day(0), day(0)],
    yesterday: [day(-1), day(-1)],
    "7d": [day(-6), day(0)],
    month: [new Date(t.getFullYear(), t.getMonth(), 1), day(0)],
    lastmonth: [new Date(t.getFullYear(), t.getMonth() - 1, 1), new Date(t.getFullYear(), t.getMonth(), 0)],
  }[v].map(ymd);
}
const niceDate = (v) => (v ? new Date(`${v}T00:00`).toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric" }) : "");
const calIcon = (cls) => <span className={`w-6 h-6 rounded-full grid place-items-center shrink-0 ${cls}`}><CalendarDays className="w-3.5 h-3.5" strokeWidth={2.4} /></span>;
const RANGE_OPTIONS = [
  ["", "Any date"],
  ["today", "Today"],
  ["yesterday", "Yesterday"],
  ["7d", "Last 7 days"],
  ["month", "This month"],
  ["lastmonth", "Last month"],
  ["custom", "Pick dates…"],
].map(([value, label]) => ({ value, label, icon: calIcon(value ? "bg-primary-fixed text-primary-deep" : "bg-surface-container text-ink-mute") }));

// A big date box: shows "16 Dec 2026"; tapping opens our calendar.
function DateBox({ label, value, onClick }) {
  return (
    <button type="button" onClick={onClick} aria-label={`${label} date`} className={`h-[58px] w-full rounded-[14px] border bg-white px-3 flex items-center gap-2.5 text-left shadow-[0_1px_2px_rgb(8_22_78/0.06)] active:scale-[0.98] transition focus:outline-none focus-visible:ring-2 focus-visible:ring-primary/30 ${value ? "border-primary" : "border-hairline"}`}>
      <span className="w-9 h-9 rounded-[10px] grid place-items-center bg-primary-fixed text-primary-deep shrink-0">
        <CalendarDays className="w-[18px] h-[18px]" />
      </span>
      <span className="min-w-0">
        <span className="block text-[12px] font-semibold text-ink-mute leading-none">{label}</span>
        <span className={`block mt-1 text-[15px] truncate ${value ? "font-bold text-ink-secondary" : "font-medium text-ink-mute"}`}>{value ? niceDate(value) : "Pick a date"}</span>
      </span>
    </button>
  );
}

function Labelled({ label, children }) {
  return (
    <div className="space-y-1.5 min-w-0">
      <p className="text-[13px] font-bold text-ink-secondary">{label}</p>
      {children}
    </div>
  );
}

export default function LRList() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const [status, setStatus] = useState("All");
  const [category, setCategory] = useState(searchParams.get("category") === "coil" ? "coil" : ""); // "" = all types; ?category=coil from Coil Trucks
  const [transporterId, setTransporterId] = useState(""); // Office, a Transporter type picked: "" = all of that kind
  const [transporters, setTransporters] = useState([]);
  const [place, setPlace] = useState(""); // final location on the rate card: "" = all, "Kia" = that one, "~chakan" = every place with chakan in it
  const [places, setPlaces] = useState([]);
  const [dateFrom, setDateFrom] = useState("");
  const [dateTo, setDateTo] = useState("");
  const [range, setRange] = useState(""); // a RANGE_OPTIONS value
  const [cal, setCal] = useState(false); // our calendar open
  const [search, setSearch] = useState(searchParams.get("search") || "");
  const [page, setPage] = useState(1);
  const [result, setResult] = useState({ data: [], total: 0, pageSize: 10 });
  const [summary, setSummary] = useState(null);
  const [error, setError] = useState("");
  const { user } = useAuth();
  const isOffice = user?.role === "owner" || user?.role === "dispatcher";
  const isOm = user?.role === "om"; // only its own LRs, on our and hired trucks, and no money
  const typeOptions = TYPE_OPTIONS.filter((o) => (user?.role === "coil" ? ["", "coil"].includes(o.value) : isOm ? !["other", "returnable", "om", "coil"].includes(o.value) : isOffice || !["om", "coil"].includes(o.value)));

  useEffect(() => {
    const s = searchParams.get("search") || "";
    setSearch(s);
    setPage(1);
  }, [searchParams]);

  useEffect(() => {
    swr(() => api.lrs.list({ status, category, transporterId, place, dateFrom, dateTo, search, page, pageSize: 10 }), setResult).catch((err) => setError(err.message));
  }, [status, category, transporterId, place, dateFrom, dateTo, search, page]);

  // The rate card places of the LRs the other filters show, with how many each.
  useEffect(() => {
    swr(() => api.lrs.places({ status, category, transporterId, dateFrom, dateTo, search }), setPlaces).catch((err) => setError(err.message));
  }, [status, category, transporterId, dateFrom, dateTo, search]);
  const placeOptions = [
    { value: "", label: "All locations", icon: placeIcon, top: true },
    // the picked one stays in the box when the other filters leave it no LRs
    ...(place && !places.some((p) => p.place === place) ? [{ value: place, label: placeName(place), icon: placeIcon, top: true }] : []),
    ...places.map((p) => ({ value: p.place, label: p.place, icon: placeIcon, count: p.count })),
  ];

  // Office: Local / Line Transporter picked → a second box to pick which one.
  const hiredKind = isOffice && category.startsWith("transporter-") ? category.slice(12) : "";
  useEffect(() => {
    if (hiredKind) swr(() => api.transporters.list(), setTransporters).catch((err) => setError(err.message));
  }, [hiredKind]);
  const hired = typeInfo(category);
  const hiredIcon = hiredKind && <span className={`w-6 h-6 rounded-full grid place-items-center shrink-0 ${hired.tileIcon}`}><hired.Icon className="w-3.5 h-3.5" strokeWidth={2.4} /></span>;
  const transporterOptions = [
    { value: "", label: `All ${hiredKind} transporters`, icon: hiredIcon },
    ...transporters.filter((t) => t.kind === hiredKind).map((t) => ({ value: String(t.id), label: t.name, hint: t.active ? undefined : "switched off", icon: hiredIcon })),
  ];

  // Office totals: only Office may read them.
  useEffect(() => {
    if (isOffice) swr(() => api.lrs.summary(), setSummary).catch(() => {});
  }, [result, isOffice]);

  // Office confirmed by phone that the goods arrived: only that LR changes.
  const canDeliver = (lr) => isOffice && lr.status === "In Transit";
  const delivered = (now) => setResult((r) => ({ ...r, data: r.data.map((x) => (x.id === now.id ? now : x)) }));
  const pick = (set) => (v) => (set(v), setPage(1)); // every filter change goes back to page 1
  const pickRange = (v) => {
    setRange(v);
    if (v === "custom") setCal(true);
    else {
      const [f, t] = v ? rangeDates(v) : ["", ""];
      setDateFrom(f);
      setDateTo(t);
    }
    setPage(1);
  };
  const totalPages = Math.max(1, Math.ceil(result.total / result.pageSize));

  return (
    <div className="flex-1 flex flex-col">
      <OfficeHeader />
      <div className="p-lg md:p-xxl space-y-xl">
      <header className="flex items-end justify-between gap-md">
        <div>
          <h1 className="text-3xl font-semibold text-ink-secondary">History</h1>
          <p className="text-on-surface-variant text-sm mt-xs">Every lorry receipt, newest first</p>
        </div>
        <span className="shrink-0 rounded-full bg-primary-fixed text-primary-deep text-sm font-bold px-3.5 py-1.5">
          {result.total} {result.total === 1 ? "LR" : "LRs"}
        </span>
      </header>

      {error && <p className="text-error">{error}</p>}

      <section className="bg-surface rounded-[20px] border border-hairline shadow-[0_1px_3px_rgb(8_22_78/0.06)] p-md md:p-lg space-y-lg">
        <div className="relative">
          <Search className="absolute left-4 top-1/2 -translate-y-1/2 w-5 h-5 text-ink-mute pointer-events-none" aria-hidden="true" />
          <input
            type="search"
            aria-label="Search LRs"
            placeholder="Search LR, truck, company or invoice"
            value={search}
            onChange={(e) => pick(setSearch)(e.target.value)}
            className="w-full h-12 rounded-[14px] border border-hairline bg-surface-container-low pl-12 pr-12 text-[15px] focus:bg-surface-bright focus:outline-none focus:ring-2 focus:ring-primary [&::-webkit-search-cancel-button]:hidden"
          />
          {search && (
            <button type="button" aria-label="Clear search" onClick={() => pick(setSearch)("")} className="absolute right-2 top-1/2 -translate-y-1/2 h-9 w-9 rounded-full grid place-items-center text-ink-mute hover:bg-surface-container">
              <X className="w-[18px] h-[18px]" />
            </button>
          )}
        </div>

        <div className={`grid grid-cols-2 ${hiredKind ? "md:grid-cols-3" : "xl:grid-cols-4"} gap-sm md:gap-md`}>
          <Labelled label="Status">
            <Select size="lg" value={status} onChange={pick(setStatus)} options={STATUS_OPTIONS} />
          </Labelled>
          <Labelled label="LR type">
            <Select size="lg" value={category} onChange={(v) => (pick(setCategory)(v), v !== category && setTransporterId(""))} options={typeOptions} />
          </Labelled>
          {hiredKind && (
            <div className="col-span-2 md:col-span-1">
              <Labelled label="Transporter">
                <Select size="lg" value={transporterId} onChange={pick(setTransporterId)} options={transporterOptions} />
              </Labelled>
            </div>
          )}
          <div className="col-span-2 md:col-span-1">
            <Labelled label="Final location (rate card)">
              <Select size="lg" value={place} onChange={pick(setPlace)} options={placeOptions} find="Type a place name" none="No LR with this rate card place" findAll={allPlacesWith} />
            </Labelled>
          </div>
          <div className="col-span-2 md:col-span-1">
            <Labelled label="Date">
              <Select size="lg" value={range} onChange={pickRange} options={RANGE_OPTIONS} />
            </Labelled>
          </div>
        </div>
        {range === "custom" ? (
          <div className="grid grid-cols-2 gap-sm md:gap-md md:max-w-xl">
            <DateBox label="From" value={dateFrom} onClick={() => setCal(true)} />
            <DateBox label="To" value={dateTo} onClick={() => setCal(true)} />
          </div>
        ) : (
          range && (
            <p className="inline-flex items-center gap-2 rounded-full bg-primary-fixed text-primary-deep text-[14px] font-semibold px-3.5 py-1.5">
              <CalendarDays className="w-4 h-4" /> {dateFrom === dateTo ? niceDate(dateFrom) : `${niceDate(dateFrom)} – ${niceDate(dateTo)}`}
            </p>
          )
        )}

        {(status !== "All" || category || place || dateFrom || dateTo || search) && (
          <button
            type="button"
            onClick={() => (setStatus("All"), setCategory(""), setTransporterId(""), setPlace(""), setRange(""), setDateFrom(""), setDateTo(""), setSearch(""), setPage(1))}
            className="inline-flex items-center gap-1.5 text-sm font-semibold text-primary hover:underline"
          >
            <RotateCcw className="w-4 h-4" /> Clear all filters
          </button>
        )}
        {isOffice && <DownloadAll total={result.total} filters={{ status, category, transporterId, place, dateFrom, dateTo, search }} who={[transporterId && transporterOptions.find((o) => o.value === transporterId)?.label, place.replace("~", "")].filter(Boolean).join(" ")} />}
      </section>
      {cal && (
        <RangeCalendar
          from={dateFrom}
          to={dateTo}
          onClose={() => setCal(false)}
          onDone={(f, t) => (setDateFrom(f), setDateTo(t), setPage(1), setCal(false), !f && setRange(""))}
        />
      )}

      <section className="bg-surface rounded-xl border border-hairline overflow-hidden">
        {/* Phones: card list */}
        <ul className="md:hidden divide-y divide-hairline">
          {result.data.length ? (
            result.data.map((lr) => (
              <li key={lr.id}>
                <button
                  onClick={() => router.push(`/lrs/${lr.id}`)}
                  className="w-full text-left px-4 py-3.5 active:bg-surface-container-low"
                >
                  <div className="flex items-center justify-between gap-3">
                    <span className="flex items-center gap-2">
                      <span className="text-[14.5px] font-bold text-primary">#{lr.lr_no}</span>
                      <CategoryBadge value={lr.category} kind={lr.other_kind || lr.transporter?.kind} />
                    </span>
                    <StatusBadge status={lr.status} />
                  </div>
                  <TruckNo no={lr.vehicle?.vehicle_no} className="mt-1.5 text-[15px]" />
                  <div className="flex items-center justify-between gap-3 mt-1">
                    <span className="text-[13px] text-ink-secondary truncate">{lr.consignor_name}</span>
                    <span className="text-[13.5px] font-bold text-ink-secondary shrink-0">
                      ₹{Number(lr.amount).toLocaleString("en-IN")}
                    </span>
                  </div>
                  <div className="flex items-center justify-between gap-3 mt-1 text-[12px] text-ink-mute">
                    <span className="truncate">
                      {lr.from_location} → {lr.to_location}
                    </span>
                    <span className="shrink-0">{lr.lr_date}</span>
                  </div>
                </button>
                {(lr.photo_count > 0 || lrCanChange(lr, user) || canDeliver(lr)) && (
                  <div className="px-4 pb-3 -mt-1 flex flex-wrap items-start gap-2">
                    <LrPhotos lr={lr} />
                    {lrCanChange(lr, user) && <ChangeButton onClick={() => router.push(`/lrs/${lr.id}/change`)} />}
                    {canDeliver(lr) && <DeliveredButton lr={lr} by={user.name} onDone={delivered} />}
                  </div>
                )}
                {isOffice && <CancelReason lr={lr} className="px-4 pb-3 -mt-1" />}
              </li>
            ))
          ) : (
            <li className="px-4 py-8 text-center text-[13.5px] text-ink-mute">No lorry receipts match these filters.</li>
          )}
        </ul>

        <div className="hidden md:block overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="bg-canvas-soft border-b border-hairline text-xs text-on-surface-variant uppercase tracking-wider">
                <th className="py-sm px-2">LR Number</th>
                <th className="py-sm px-2">Vehicle</th>
                <th className="py-sm px-2">Type</th>
                <th className="py-sm px-2">Date</th>
                <th className="py-sm px-2">Consignor</th>
                <th className="py-sm px-2">Route</th>
                <th className="py-sm px-2">Invoice</th>
                <th className="py-sm px-2">Amount</th>
                <th className="py-sm px-2">Status</th>
              </tr>
            </thead>
            <tbody className="text-sm text-ink-secondary divide-y divide-hairline">
              {result.data.length ? (
                result.data.map((lr) => (
                  <tr
                    key={lr.id}
                    className="hover:bg-surface-container-low transition-colors cursor-pointer"
                    onClick={() => router.push(`/lrs/${lr.id}`)}
                  >
                    <td className="py-sm px-2 font-medium text-primary">
                      <span className="flex items-center gap-2.5">
                        #{lr.lr_no} <LrPhotos lr={lr} />
                      </span>
                      {lrCanChange(lr, user) && (
                        <div className="mt-1" onClick={(e) => e.stopPropagation()}>
                          <ChangeButton onClick={() => router.push(`/lrs/${lr.id}/change`)} />
                        </div>
                      )}
                    </td>
                    <td className="py-sm px-2">
                      <TruckNo no={lr.vehicle?.vehicle_no} />
                    </td>
                    <td className="py-sm px-2">
                      <CategoryBadge value={lr.category} kind={lr.other_kind || lr.transporter?.kind} />
                    </td>
                    <td className="py-sm px-2 text-on-surface-variant">{lr.lr_date}</td>
                    <td className="py-sm px-2">{lr.consignor_name}</td>
                    <td className="py-sm px-2 text-on-surface-variant">
                      {lr.from_location} → {lr.to_location}
                    </td>
                    <td className="py-sm px-2 text-on-surface-variant">{billNoOf(lr) || "—"}</td>
                    <td className="py-sm px-2 font-medium">
                      ₹{Number(lr.amount).toLocaleString("en-IN")}
                    </td>
                    <td className="py-sm px-2">
                      <StatusBadge status={lr.status} />
                      {canDeliver(lr) && (
                        <div className="mt-1" onClick={(e) => e.stopPropagation()}>
                          <DeliveredButton lr={lr} by={user.name} onDone={delivered} />
                        </div>
                      )}
                      {isOffice && <CancelReason lr={lr} className="mt-1 max-w-[190px]" />}
                    </td>
                  </tr>
                ))
              ) : (
                <tr>
                  <td colSpan={9} className="py-lg px-lg text-center text-on-surface-variant">
                    No lorry receipts match these filters.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
        <div className="flex justify-between items-center px-lg py-md border-t border-hairline text-sm text-on-surface-variant">
          <span>
            Showing {(page - 1) * result.pageSize + 1}–
            {Math.min(page * result.pageSize, result.total)} of {result.total}
          </span>
          <div className="flex items-center gap-sm">
            <button
              disabled={page <= 1}
              onClick={() => setPage((p) => p - 1)}
              className="px-md py-xs rounded-lg border border-hairline disabled:opacity-40"
            >
              ‹
            </button>
            <span className="px-md py-xs rounded-lg bg-primary text-on-primary">{page}</span>
            <span>of {totalPages}</span>
            <button
              disabled={page >= totalPages}
              onClick={() => setPage((p) => p + 1)}
              className="px-md py-xs rounded-lg border border-hairline disabled:opacity-40"
            >
              ›
            </button>
          </div>
        </div>
      </section>

      {summary && (
        <section className="grid grid-cols-2 md:grid-cols-4 gap-md">
          <StatCard label="Ongoing Shipments" value={summary.activeTrips} icon={<Truck className="w-5 h-5" strokeWidth={1.8} />} />
          <StatCard
            label="Total Revenue (30d)"
            value={`₹${Number(summary.revenue30d).toLocaleString("en-IN")}`}
            icon={<IndianRupee className="w-5 h-5" strokeWidth={1.8} />}
          />
          <StatCard label="Pending Invoices" value={summary.pendingInvoices} icon={<FileText className="w-5 h-5" strokeWidth={1.8} />} />
          <StatCard label="Disputed LRs" value={summary.disputed} icon={<AlertTriangle className="w-5 h-5" strokeWidth={1.8} />} tone="warn" />
        </section>
      )}
      </div>
    </div>
  );
}

// Office: every LR the filters show, oldest first: ONE PDF for the office file (one page, the Consignor Copy, an LR) or an Excel file.
const dmy = (v) => v.split("-").reverse().join("-");

function DownloadAll({ total, filters, who }) {
  const [busy, setBusy] = useState(""); // "pdf" or "excel" while it is being made
  const [error, setError] = useState("");
  async function download(kind) {
    setBusy(kind);
    setError("");
    try {
      const blob = await api.lrs.download(kind, filters);
      const { dateFrom: f, dateTo: t } = filters;
      const when = f && t ? (f === t ? dmy(f) : `${dmy(f)} to ${dmy(t)}`) : f ? `from ${dmy(f)}` : t ? `till ${dmy(t)}` : "all dates";
      const a = Object.assign(document.createElement("a"), { href: URL.createObjectURL(blob), download: `LRs ${who ? `${who} ` : ""}${when}.${kind === "pdf" ? "pdf" : "xlsx"}` });
      a.click();
      setTimeout(() => URL.revokeObjectURL(a.href), 60_000);
    } catch (e) {
      setError(e.message);
    }
    setBusy("");
  }
  const lrs = `${total} ${total === 1 ? "LR" : "LRs"}`;
  return (
    <div className="border-t border-hairline pt-md space-y-sm">
      <div className="flex flex-col sm:flex-row gap-sm">
        {[
          ["pdf", "PDF", Download, "bg-primary hover:bg-primary-press"],
          ["excel", "Excel", FileSpreadsheet, "bg-[#107c41] hover:bg-[#0b5c30]"],
        ].map(([kind, label, Icon, cls]) => (
          <button
            key={kind}
            type="button"
            onClick={() => download(kind)}
            disabled={Boolean(busy) || !total}
            className={`w-full sm:w-auto h-12 px-6 rounded-[14px] ${cls} text-white text-[16px] font-bold inline-flex items-center justify-center gap-2 disabled:opacity-60`}
          >
            {busy === kind ? <Loader2 className="w-5 h-5 animate-spin" /> : <Icon className="w-5 h-5" strokeWidth={2.4} />}
            {busy === kind ? `Making the ${label}…` : `Download ${lrs} (${label})`}
          </button>
        ))}
      </div>
      <p className="text-[13px] text-ink-mute">Only the LRs shown above. PDF: one page (Consignor Copy) for every LR. Excel: every detail of every LR.</p>
      {error && <p role="alert" className="text-[14px] font-semibold text-error">{error}</p>}
    </div>
  );
}

function TruckNo({ no, className = "" }) {
  return (
    <span className={`flex items-center gap-1.5 whitespace-nowrap ${no ? "font-bold text-ink-secondary" : "text-ink-mute"} ${className}`}>
      <Truck className="w-4 h-4 shrink-0 text-primary" strokeWidth={2} aria-hidden="true" />
      {no || "No truck yet"}
    </span>
  );
}

// Truck, driver, invoice… changed after the LR was made (LRChange.jsx).
function CancelReason({ lr, className }) {
  const note = lr.status === "Cancelled" && lr.statusLog?.findLast((s) => s.status === "Cancelled")?.note;
  return note ? <p className={`text-[13px] text-error break-words ${className}`}>{note}</p> : null;
}

function ChangeButton({ onClick }) {
  return (
    <button type="button" onClick={onClick} className="inline-flex items-center gap-1 whitespace-nowrap rounded-full border border-[#c2410c] text-[#c2410c] px-3 py-1.5 text-[13px] font-semibold hover:bg-[#fff7ed]">
      <Pencil className="w-3.5 h-3.5" /> Change LR
    </button>
  );
}

// Office: In Transit → Delivered for this one LR, after a question.
function DeliveredButton({ lr, by, onDone }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  async function mark() {
    if (!(await askConfirm(`Are the goods of LR ${lr.lr_no} delivered to ${lr.consignee_name}, ${lr.to_location}?`, { okLabel: "Yes, delivered", danger: false }))) return;
    setBusy(true);
    setError("");
    try {
      onDone(await api.lrs.setStatus(lr.id, "Delivered", `Delivery confirmed by ${by}`));
    } catch (e) {
      setError(e.message);
      setBusy(false);
    }
  }
  return (
    <>
      <button type="button" onClick={mark} disabled={busy} className="inline-flex items-center gap-1 whitespace-nowrap rounded-full border border-[#15803d] text-[#15803d] px-3 md:px-2 py-1.5 text-[13px] md:text-[12px] font-semibold hover:bg-[#f0fdf4] disabled:opacity-60">
        <Check className="w-3.5 h-3.5 md:hidden" strokeWidth={2.6} /> {busy ? "Saving…" : "Mark Delivered"}
      </button>
      {error && <p role="alert" className="text-[13px] font-semibold text-error">{error}</p>}
    </>
  );
}

function StatCard({ label, value, icon, tone }) {
  return (
    <div className="bg-surface rounded-xl p-lg border border-hairline flex items-center gap-md">
      <div
        className={`w-10 h-10 rounded-lg flex items-center justify-center text-lg ${
          tone === "warn" ? "bg-error-container text-ruby" : "bg-primary-container text-primary"
        }`}
      >
        {icon}
      </div>
      <div>
        <div className="text-xs text-on-surface-variant uppercase tracking-wider font-semibold">
          {label}
        </div>
        <div className={`text-xl font-semibold ${tone === "warn" ? "text-ruby" : "text-ink-secondary"}`}>
          {value}
        </div>
      </div>
    </div>
  );
}
