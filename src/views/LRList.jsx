"use client";

import { Pencil, Truck, IndianRupee, FileText, AlertTriangle } from "lucide-react";
import { useEffect, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { api, swr } from "../lib/api";
import { useAuth } from "../lib/AuthContext";
import StatusBadge from "../components/StatusBadge";
import OfficeHeader from "../components/OfficeHeader";
import { LR_CATEGORIES, CategoryBadge } from "../components/LRCategory";
import { lrCanChange } from "../lib/lrFields";

const STATUS_TABS = ["All", "Draft", "In Transit", "Delivered", "Paid", "Disputed", "Cancelled"];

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

  const totalPages = Math.max(1, Math.ceil(result.total / result.pageSize));

  return (
    <div className="flex-1 flex flex-col">
      <OfficeHeader />
      <div className="p-lg md:p-xxl space-y-xl">
      <header>
        <h1 className="text-3xl font-semibold text-ink-secondary">History</h1>
        <p className="text-on-surface-variant text-sm mt-xs">({result.total} total records found)</p>
      </header>

      {error && <p className="text-error">{error}</p>}

      <section className="bg-surface rounded-xl border border-hairline p-lg space-y-md">
        <div className="flex gap-sm overflow-x-auto no-scrollbar -mx-lg px-lg md:mx-0 md:px-0 md:flex-wrap">
          {STATUS_TABS.map((tab) => (
            <button
              key={tab}
              onClick={() => {
                setStatus(tab);
                setPage(1);
              }}
              className={`shrink-0 whitespace-nowrap px-md py-xs rounded-full text-sm font-medium border transition-colors ${
                status === tab
                  ? "bg-primary-fixed border-primary text-primary-deep"
                  : "border-hairline text-on-surface-variant hover:bg-surface-container"
              }`}
            >
              {tab}
            </button>
          ))}
        </div>
        <div className="flex flex-wrap gap-md items-center">
          <div className="inline-flex flex-wrap rounded-lg border border-hairline p-0.5 bg-surface-container-low">
            {[{ value: "", label: "All types" }, ...LR_CATEGORIES].map((c) => (
              <button
                key={c.value}
                onClick={() => {
                  setCategory(c.value);
                  setPage(1);
                }}
                aria-pressed={category === c.value}
                className={`px-md py-1.5 rounded-md text-sm font-medium ${
                  category === c.value ? "bg-primary text-on-primary" : "text-on-surface-variant hover:text-ink-secondary"
                }`}
              >
                {c.label}
              </button>
            ))}
          </div>
          <input
            type="text"
            placeholder="Search by LR, Consignor, or Invoice…"
            value={search}
            onChange={(e) => {
              setSearch(e.target.value);
              setPage(1);
            }}
            className="basis-full md:basis-auto flex-1 md:min-w-[220px] h-11 md:h-auto border border-hairline rounded-lg py-sm px-md text-sm focus:outline-none focus:ring-2 focus:ring-primary"
          />
          <input
            type="date"
            value={dateFrom}
            onChange={(e) => {
              setDateFrom(e.target.value);
              setPage(1);
            }}
            className="flex-1 min-w-0 md:flex-none border border-hairline rounded-lg py-sm px-md text-sm"
          />
          <span className="text-on-surface-variant text-sm">to</span>
          <input
            type="date"
            value={dateTo}
            onChange={(e) => {
              setDateTo(e.target.value);
              setPage(1);
            }}
            className="flex-1 min-w-0 md:flex-none border border-hairline rounded-lg py-sm px-md text-sm"
          />
        </div>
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
