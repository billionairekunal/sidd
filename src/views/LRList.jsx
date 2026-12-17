"use client";

import { Pencil, Truck, IndianRupee, FileText, AlertTriangle, Search, X, RotateCcw } from "lucide-react";
import { useEffect, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { api, swr } from "../lib/api";
import { useAuth } from "../lib/AuthContext";
import StatusBadge from "../components/StatusBadge";
import OfficeHeader from "../components/OfficeHeader";
import { LR_CATEGORIES, CategoryBadge } from "../components/LRCategory";
import { lrCanChange } from "../lib/lrFields";

const STATUS_TABS = ["All", "Draft", "In Transit", "Delivered", "Paid", "Disputed", "Cancelled"];
// Same colours as StatusBadge.
const STATUS_DOT = { Draft: "#94a3b8", "In Transit": "#2563eb", Delivered: "#0e8fa8", Paid: "#16a34a", Disputed: "#dc2626", Cancelled: "#1f2b37" };

// One filter: its name, then its choices (one line that slides sideways on phones).
function FilterRow({ label, wrap, children }) {
  return (
    <div className="space-y-2">
      <p className="text-[13px] font-bold text-ink-secondary">{label}</p>
      <div className={wrap ? "flex" : "flex gap-2 overflow-x-auto no-scrollbar -mx-md px-md md:mx-0 md:px-0 md:flex-wrap"}>{children}</div>
    </div>
  );
}

function Chip({ on, onClick, activeCls, children }) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-pressed={on}
      className={`shrink-0 whitespace-nowrap inline-flex items-center gap-2 h-10 px-4 rounded-full border text-[14px] font-semibold transition active:scale-[0.97] ${
        on ? `${activeCls} shadow-sm` : "bg-surface-bright border-hairline text-on-surface-variant hover:bg-surface-container"
      }`}
    >
      {children}
    </button>
  );
}

export default function LRList() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const [status, setStatus] = useState("All");
  const [category, setCategory] = useState(""); // "" = Local and Line
  const [dateFrom, setDateFrom] = useState("");
  const [dateTo, setDateTo] = useState("");
  const [search, setSearch] = useState(searchParams.get("search") || "");
  const [page, setPage] = useState(1);
  const [result, setResult] = useState({ data: [], total: 0, pageSize: 10 });
  const [summary, setSummary] = useState(null);
  const [error, setError] = useState("");
  const { user } = useAuth();
  const isOffice = user?.role === "owner" || user?.role === "dispatcher";

  useEffect(() => {
    const s = searchParams.get("search") || "";
    setSearch(s);
    setPage(1);
  }, [searchParams]);

  useEffect(() => {
    swr(() => api.lrs.list({ status, category, dateFrom, dateTo, search, page, pageSize: 10 }), setResult).catch((err) => setError(err.message));
  }, [status, category, dateFrom, dateTo, search, page]);

  // Office totals: only Office may read them.
  useEffect(() => {
    if (isOffice) swr(() => api.lrs.summary(), setSummary).catch(() => {});
  }, [result, isOffice]);

  const pick = (set) => (v) => (set(v), setPage(1)); // every filter change goes back to page 1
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
            placeholder="Search LR no., company or invoice"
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

        <FilterRow label="Status">
          {STATUS_TABS.map((tab) => (
            <Chip key={tab} on={status === tab} onClick={() => pick(setStatus)(tab)} activeCls="btn-blue border-transparent">
              {tab !== "All" && <span className="w-2 h-2 rounded-full" style={{ background: status === tab ? "#fff" : STATUS_DOT[tab] }} />}
              {tab}
            </Chip>
          ))}
        </FilterRow>

        <FilterRow label="LR type">
          {[{ value: "", label: "All types" }, ...LR_CATEGORIES].map((c) => (
            <Chip key={c.value} on={category === c.value} onClick={() => pick(setCategory)(c.value)} activeCls={c.tile ? `${c.tile} text-ink-secondary` : "btn-blue border-transparent"}>
              {c.Icon && (
                <span className={`w-6 h-6 -ml-1.5 rounded-full grid place-items-center ${category === c.value ? c.tileIcon : "bg-surface-container text-ink-mute"}`}>
                  <c.Icon className="w-3.5 h-3.5" strokeWidth={2.4} />
                </span>
              )}
              {c.label}
            </Chip>
          ))}
        </FilterRow>

        <FilterRow label="Date" wrap>
          <div className="grid grid-cols-2 gap-sm w-full md:max-w-md">
            {[["From", dateFrom, setDateFrom], ["To", dateTo, setDateTo]].map(([l, v, set]) => (
              <label key={l} className={`flex flex-col justify-center h-[58px] rounded-[14px] border px-3 ${v ? "border-primary bg-primary-fixed/40" : "border-hairline bg-surface-container-low"}`}>
                <span className="text-[12px] font-semibold text-ink-mute leading-none">{l}</span>
                <input type="date" aria-label={`${l} date`} value={v} onChange={(e) => pick(set)(e.target.value)} className="w-full min-w-0 mt-1 bg-transparent text-[15px] font-medium text-ink-secondary focus:outline-none" />
              </label>
            ))}
          </div>
        </FilterRow>

        {(status !== "All" || category || dateFrom || dateTo || search) && (
          <button
            type="button"
            onClick={() => (setStatus("All"), setCategory(""), setDateFrom(""), setDateTo(""), setSearch(""), setPage(1))}
            className="inline-flex items-center gap-1.5 text-sm font-semibold text-primary hover:underline"
          >
            <RotateCcw className="w-4 h-4" /> Clear all filters
          </button>
        )}
      </section>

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
                {lrCanChange(lr, user) && (
                  <div className="px-4 pb-3 -mt-1">
                    <ChangeButton onClick={() => router.push(`/lrs/${lr.id}/change`)} />
                  </div>
                )}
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
                <th className="py-sm px-3">LR Number</th>
                <th className="py-sm px-3">Vehicle</th>
                <th className="py-sm px-3">Type</th>
                <th className="py-sm px-3">Date</th>
                <th className="py-sm px-3">Consignor</th>
                <th className="py-sm px-3">Route</th>
                <th className="py-sm px-3">Invoice</th>
                <th className="py-sm px-3">Amount</th>
                <th className="py-sm px-3">Status</th>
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
                    <td className="py-sm px-3 font-medium text-primary">
                      #{lr.lr_no}
                      {lrCanChange(lr, user) && (
                        <div className="mt-1" onClick={(e) => e.stopPropagation()}>
                          <ChangeButton onClick={() => router.push(`/lrs/${lr.id}/change`)} />
                        </div>
                      )}
                    </td>
                    <td className="py-sm px-3">
                      <TruckNo no={lr.vehicle?.vehicle_no} />
                    </td>
                    <td className="py-sm px-3">
                      <CategoryBadge value={lr.category} kind={lr.other_kind || lr.transporter?.kind} />
                    </td>
                    <td className="py-sm px-3 text-on-surface-variant">{lr.lr_date}</td>
                    <td className="py-sm px-3">{lr.consignor_name}</td>
                    <td className="py-sm px-3 text-on-surface-variant">
                      {lr.from_location} → {lr.to_location}
                    </td>
                    <td className="py-sm px-3 text-on-surface-variant">{lr.invoice_no || "—"}</td>
                    <td className="py-sm px-3 font-medium">
                      ₹{Number(lr.amount).toLocaleString("en-IN")}
                    </td>
                    <td className="py-sm px-3">
                      <StatusBadge status={lr.status} />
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

function TruckNo({ no, className = "" }) {
  return (
    <span className={`flex items-center gap-1.5 whitespace-nowrap ${no ? "font-bold text-ink-secondary" : "text-ink-mute"} ${className}`}>
      <Truck className="w-4 h-4 shrink-0 text-primary" strokeWidth={2} aria-hidden="true" />
      {no || "No truck yet"}
    </span>
  );
}

// Truck, driver, invoice… changed after the LR was made (LRChange.jsx).
function ChangeButton({ onClick }) {
  return (
    <button type="button" onClick={onClick} className="inline-flex items-center gap-1 whitespace-nowrap rounded-full border border-[#c2410c] text-[#c2410c] px-3 py-1.5 text-[13px] font-semibold hover:bg-[#fff7ed]">
      <Pencil className="w-3.5 h-3.5" /> Change LR
    </button>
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
