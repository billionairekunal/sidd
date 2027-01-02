"use client";

import { Pencil, Printer, Route } from "lucide-react";
import { useEffect, useState } from "react";
import Link from "next/link";
import { useParams, useRouter } from "next/navigation";
import { api, swr } from "../lib/api";
import Skeleton from "../components/Skeleton";
import { useAuth } from "../lib/AuthContext";
import StatusBadge from "../components/StatusBadge";
import { CategoryBadge } from "../components/LRCategory";
import { routeLabel } from "../lib/billing";
import { lrCanCancel, lrCanChange, paperOf } from "../lib/lrFields";
import { clock } from "../lib/attendance";
import OfficeHeader from "../components/OfficeHeader";
import { LrEmailStatus } from "../components/LrEmail";
import ShareTracking from "../components/ShareTracking";
import CancelLR from "../components/CancelLR";
import { lrTripMoney, sumWeightKg, rupees, UNIT_LABEL } from "../lib/transporters";

// Saved times are UTC text; people read India time.
const dayIST = (utc) => new Date(`${utc.replace(" ", "T")}Z`).toLocaleDateString("en-CA", { timeZone: "Asia/Kolkata" });
// When the LR was made, beside its date. LR dated another day: that day is shown too.
const madeAt = (lr) => (dayIST(lr.created_at) === lr.lr_date ? "" : `Made ${dayIST(lr.created_at)}, `) + clock(lr.created_at);

const NEXT_STATUS = {
  Draft: ["In Transit"],
  "In Transit": [],
  Delivered: ["Paid", "Disputed"],
  Paid: [],
  Disputed: ["In Transit", "Delivered"],
  Cancelled: [],
};

export default function LRDetail() {
  const { id } = useParams();
  const router = useRouter();
  const { user } = useAuth();
  // LR Creator can view LRs but not change their status (the API enforces this too).
  const canChangeStatus = !["creator", "transporter", "om", "coil"].includes(user?.role);
  const [lr, setLr] = useState(null);
  const [error, setError] = useState("");
  const [updating, setUpdating] = useState(false);

  function reload() {
    swr(() => api.lrs.get(id), setLr).catch((err) => setError(err.message));
  }

  useEffect(reload, [id]);

  async function transition(status) {
    setUpdating(true);
    setError("");
    const before = lr;
    setLr({ ...lr, status }); // shows at once; the server's answer follows
    try {
      const updated = await api.lrs.setStatus(id, status, `Marked ${status} from LR detail screen`);
      setLr(updated);
    } catch (err) {
      setLr(before);
      setError(err.message);
    } finally {
      setUpdating(false);
    }
  }

  if (error && !lr) {
    return (
      <div className="p-xxl">
        <p className="text-error">{error}</p>
        <Link href="/lrs" className="text-primary underline">
          Back to Lorry Receipts
        </Link>
      </div>
    );
  }

  if (!lr) return <div className="p-lg md:p-xxl"><Skeleton rows={6} /></div>;

  const nextOptions = canChangeStatus ? NEXT_STATUS[lr.status] || [] : [];

  return (
    <div className="flex-1 flex flex-col">
      <OfficeHeader />
      <div className="p-lg md:p-xxl space-y-xl max-w-4xl">
      <button onClick={() => router.push("/lrs")} className="text-sm text-primary hover:underline">
        ← Back to Lorry Receipts
      </button>

      <header className="flex justify-between items-start flex-wrap gap-md">
        <div>
          <h1 className="text-3xl font-semibold text-ink-secondary flex items-center gap-3">
            {lr.lr_no} <CategoryBadge value={lr.category} kind={lr.other_kind || lr.transporter?.kind} />
          </h1>
          <p className="text-on-surface-variant text-sm mt-xs">
            {lr.lr_date}
            {lr.created_at && <> · <span className="font-semibold text-ink-secondary">{madeAt(lr)}</span></>}
          </p>
        </div>
        <div className="flex items-center gap-md">
          <StatusBadge status={lr.status} />
          {["owner", "dispatcher"].includes(user?.role) && lr.vehicle?.category === "line" && !lr.vehicle.transporter_id && ["line", "returnable"].includes(lr.category) && !lr.om_trip && (
            <Link href={`/trip-report?lr=${lr.id}`} className="inline-flex items-center gap-1.5 px-lg py-sm rounded-full border border-hairline text-ink-secondary text-sm font-medium">
              <Route className="w-4 h-4" strokeWidth={1.8} /> Trip Report
            </Link>
          )}
          {lrCanChange(lr, user) && (
            <Link href={`/lrs/${lr.id}/change`} className="inline-flex items-center gap-1.5 px-lg py-sm rounded-full border border-[#c2410c] text-[#c2410c] text-sm font-medium hover:bg-[#fff7ed]">
              <Pencil className="w-4 h-4" strokeWidth={1.8} /> Change LR
            </Link>
          )}
          <Link
            href={`/lrs/${lr.id}/invoice`}
            className="inline-flex items-center gap-1.5 px-lg py-sm rounded-full bg-primary hover:bg-primary-press text-on-primary text-sm font-medium"
          >
            <Printer className="w-4 h-4" strokeWidth={1.8} /> Print Invoice
          </Link>
        </div>
      </header>

      {error && <p className="text-error">{error}</p>}

      <LrEmailStatus id={lr.id} />
      {["owner", "dispatcher"].includes(user?.role) && <ShareTracking lr={lr} />}

      <section className="bg-surface rounded-xl border border-hairline p-lg grid grid-cols-1 md:grid-cols-2 gap-lg">
        <div>
          <h3 className="text-xs uppercase tracking-wider text-on-surface-variant font-semibold mb-xs">
            Consignor
          </h3>
          <p className="font-medium">{lr.consignor_name}</p>
          <p className="text-sm text-on-surface-variant">{lr.consignor_address}</p>
        </div>
        <div>
          <h3 className="text-xs uppercase tracking-wider text-on-surface-variant font-semibold mb-xs">
            Consignee
          </h3>
          <p className="font-medium">{lr.consignee_name}</p>
          <p className="text-sm text-on-surface-variant">{lr.consignee_address}</p>
        </div>
        <div>
          <h3 className="text-xs uppercase tracking-wider text-on-surface-variant font-semibold mb-xs">
            Route
          </h3>
          <p className="font-medium">
            {lr.from_location} → {lr.to_location}
          </p>
          {(lr.from_place || lr.to_place) && <p className="text-sm text-on-surface-variant">Place: {lr.from_place || lr.from_location} → {lr.to_place || lr.to_location}</p>}
          {lr.category === "coil" ? (
            lr.coil_rate != null && <p className="text-sm text-on-surface-variant">{rupees(lr.coil_rate)} per ton</p>
          ) : lr.category === "transporter" ? (
            <p className="text-sm text-on-surface-variant">Trip: {lr.t_place || "—"} ({UNIT_LABEL[lr.t_unit] || "—"})</p>
          ) : (
          <p className="text-sm text-on-surface-variant">
            Rate card: {lr.rateRoute ? routeLabel(lr.rateRoute) : "not set (picked at billing)"}
          </p>
          )}
        </div>
        <div>
          <h3 className="text-xs uppercase tracking-wider text-on-surface-variant font-semibold mb-xs">
            Vehicle
          </h3>
          <p className="font-medium">{lr.vehicle?.vehicle_no || "Not assigned"}</p>
          <p className="text-sm text-on-surface-variant">
            {lr.transporter && lr.category !== "coil" ? [lr.transporter.name, lr.transporter.owner_name].filter(Boolean).join(" · ") : [lr.driver?.name || lr.vehicle?.driver_name, lr.driver?.phone || lr.vehicle?.driver_phone].filter(Boolean).join(" · ")}
          </p>
        </div>
        <div>
          <h3 className="text-xs uppercase tracking-wider text-on-surface-variant font-semibold mb-xs">
            {lr.doc_no ? "Returnable Doc" : `${paperOf(lr)} / E-way Bill`}
          </h3>
          <p className="text-sm">{lr.doc_no ? `No. ${lr.doc_no}${lr.seal_no ? ` · Seal ${lr.seal_no}` : ""}` : `${lr.invoice_no || "—"} / ${lr.eway_bill_no || "—"}`}</p>
          {lr.invoice_total != null && (
            <p className="text-xs text-on-surface-variant mt-xs">
              Value ₹{Number(lr.invoice_value || 0).toLocaleString("en-IN")} + Taxes ₹{Number(lr.invoice_tax || 0).toLocaleString("en-IN")} = <strong>₹{Number(lr.invoice_total).toLocaleString("en-IN")}</strong>
            </p>
          )}
        </div>
        <div>
          <h3 className="text-xs uppercase tracking-wider text-on-surface-variant font-semibold mb-xs">
            Freight
          </h3>
          <p className="text-sm">
            {lr.freight_terms} — ₹{Number(lr.amount).toLocaleString("en-IN")}
          </p>
        </div>
      </section>

      {lr.category === "transporter" && lr.t_client_rate != null && <TransporterMoney lr={lr} />}

      <section className="bg-surface rounded-xl border border-hairline overflow-hidden">
        <div className="p-lg border-b border-hairline">
          <h3 className="font-semibold text-ink-secondary">Goods</h3>
        </div>
        <table className="w-full text-left border-collapse text-sm">
          <thead>
            <tr className="text-xs text-on-surface-variant uppercase tracking-wider border-b border-hairline">
              <th className="py-sm px-lg">Qty</th>
              <th className="py-sm px-lg">Contents</th>
              <th className="py-sm px-lg">{paperOf(lr)} No.</th>
              <th className="py-sm px-lg">Trans. Value</th>
              <th className="py-sm px-lg">Weight</th>
              <th className="py-sm px-lg">Rate/Kg</th>
              <th className="py-sm px-lg">Freight</th>
              <th className="py-sm px-lg">Remarks</th>
              {lr.items.some((item) => item.received_qty) && (
                <>
                  <th className="py-sm px-lg">Received Qty</th>
                  <th className="py-sm px-lg">Condition</th>
                </>
              )}
            </tr>
          </thead>
          <tbody className="divide-y divide-hairline">
            {lr.items.map((item) => (
              <tr key={item.id}>
                <td className="py-sm px-lg">{item.no_of_pkgs}</td>
                <td className="py-sm px-lg">{item.said_to_contain}</td>
                <td className="py-sm px-lg">{item.invoice_no || "—"}</td>
                <td className="py-sm px-lg">{item.invoice_value ? `₹${Number(item.invoice_value).toLocaleString("en-IN")}` : "—"}</td>
                <td className="py-sm px-lg">{item.weight_kg}</td>
                <td className="py-sm px-lg">{item.rate_per_kg}</td>
                <td className="py-sm px-lg">{item.freight_amount}</td>
                <td className="py-sm px-lg">{item.remarks}</td>
                {lr.items.some((i) => i.received_qty) && (
                  <>
                    <td className="py-sm px-lg">{item.received_qty || "—"}</td>
                    <td className="py-sm px-lg">
                      {item.item_condition && item.item_condition !== "OK" ? (
                        <span className="text-ruby font-medium">⚠ {item.item_condition}</span>
                      ) : (
                        item.item_condition || "—"
                      )}
                    </td>
                  </>
                )}
              </tr>
            ))}
          </tbody>
        </table>
      </section>

      <section className="bg-surface rounded-xl border border-hairline p-lg space-y-md">
        <h3 className="font-semibold text-ink-secondary">Status Timeline</h3>
        <ol className="space-y-md">
          {lr.statusLog.map((log) => (
            <li key={log.id} className="flex items-start gap-md">
              <div className="w-2 h-2 mt-1.5 rounded-full bg-primary flex-shrink-0" />
              <div>
                <p className="font-medium text-sm">{log.status}</p>
                <p className="text-xs text-on-surface-variant">
                  {dayIST(log.changed_at)}, {clock(log.changed_at)} {log.note ? `— ${log.note}` : ""}
                </p>
              </div>
            </li>
          ))}
        </ol>

        {lr.status === "Draft" && (
          <p className="text-xs text-on-surface-variant bg-surface-container rounded-lg px-md py-sm">
            {canChangeStatus
              ? "This LR hasn't been dispatched yet. Mark it In Transit when the vehicle leaves."
              : "This LR hasn't been dispatched yet. The office will mark it In Transit when the vehicle leaves."}
          </p>
        )}

        {lr.status === "In Transit" && (
          <p className="text-xs text-on-surface-variant bg-surface-container rounded-lg px-md py-sm">
            Waiting on the receiving warehouse to confirm delivery. Only the Receiver role can
            mark this Delivered or Disputed — dispatchers can't confirm their own delivery.
          </p>
        )}

        {nextOptions.length > 0 && (
          <div className="flex flex-wrap gap-sm pt-md border-t border-hairline">
            {nextOptions.map((statusOption) => (
              <button
                key={statusOption}
                disabled={updating}
                onClick={() => transition(statusOption)}
                className="px-lg py-sm rounded-full bg-primary hover:bg-primary-press text-on-primary text-sm font-medium disabled:opacity-60"
              >
                Mark {statusOption}
              </button>
            ))}
          </div>
        )}
      </section>

      {/* Last on the page, so nobody taps it by mistake */}
      {lrCanCancel(lr, user) && <div className="pt-xl"><CancelLR lr={lr} onDone={setLr} /></div>}
      </div>
    </div>
  );
}

// Office only (the API sends the client rate only to Office): this hired trip's money.
function TransporterMoney({ lr }) {
  const m = lrTripMoney(lr, sumWeightKg(lr.items));
  const unit = lr.t_unit === "ton" ? "/ton" : "/trip";
  const cell = (label, value, sub) => (
    <div>
      <p className="text-xs uppercase tracking-wider text-on-surface-variant font-semibold">{label}</p>
      <p className="font-semibold text-ink-secondary mt-0.5">{value}</p>
      {sub && <p className="text-xs text-on-surface-variant">{sub}</p>}
    </div>
  );
  return (
    <section className="bg-[#faf5ff] rounded-xl border border-[#e9d5ff] p-lg grid grid-cols-2 md:grid-cols-4 gap-lg">
      {cell("Quantity", lr.t_unit === "ton" ? `${m.qty} ton` : "1 trip")}
      {cell("Client pays us", rupees(m.get), `₹${lr.t_client_rate}${unit}`)}
      {m.pay == null
        ? cell("We pay transporter", "Rate missing", "Set it on the Transporters page")
        : cell("We pay transporter", rupees(m.payTotal), `₹${lr.t_pay_rate}${unit}${m.gst ? ` + ${lr.t_gst_pct}% GST ${rupees(m.gst)}` : ""}`)}
      {cell("Our profit", m.profit == null ? "—" : rupees(m.profit), m.gst ? "before GST" : null)}
    </section>
  );
}
