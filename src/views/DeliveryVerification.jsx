"use client";

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { useParams, useRouter } from "next/navigation";
import { api } from "../lib/api";
import Skeleton from "../components/Skeleton";
import Select from "../components/Select";
import { paperOf } from "../lib/lrFields";

const CONDITIONS = ["OK", "Damaged", "Shortage"];

export default function DeliveryVerification() {
  const { id } = useParams();
  const router = useRouter();
  const [lr, setLr] = useState(null);
  const [rows, setRows] = useState([]);
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    api.lrs
      .get(id)
      .then((data) => {
        setLr(data);
        setRows(
          data.items.map((item) => ({
            id: item.id,
            noOfPkgs: item.no_of_pkgs,
            saidToContain: item.said_to_contain,
            weightKg: item.weight_kg,
            ratePerKg: item.rate_per_kg,
            freightAmount: item.freight_amount,
            senderRemarks: item.remarks,
            receivedQty: item.received_qty || item.no_of_pkgs || "",
            itemCondition: item.item_condition || "OK",
            receivingRemarks: item.receiving_remarks || "",
          }))
        );
      })
      .catch((err) => setError(err.message));
  }, [id]);

  const hasIssue = useMemo(() => rows.some((r) => r.itemCondition !== "OK"), [rows]);

  function updateRow(rowId, field, value) {
    setRows((rs) => rs.map((r) => (r.id === rowId ? { ...r, [field]: value } : r)));
  }

  async function complete(status) {
    setSaving(true);
    setError("");
    try {
      await api.lrs.updateItems(id, rows);
      await api.lrs.setStatus(id, status);
      router.push("/delivery");
    } catch (err) {
      setError(err.message);
    } finally {
      setSaving(false);
    }
  }

  if (error && !lr) {
    return (
      <div className="p-xxl">
        <p className="text-error">{error}</p>
        <Link href="/delivery" className="text-primary underline">
          Back to Incoming Deliveries
        </Link>
      </div>
    );
  }
  if (!lr) return <div className="p-lg md:p-xxl"><Skeleton rows={6} /></div>;

  return (
    <div className="p-lg md:p-xxl space-y-xl max-w-4xl">
      <button onClick={() => router.push("/delivery")} className="text-sm text-primary hover:underline">
        ← Back to Incoming Deliveries
      </button>

      <header>
        <div className="flex items-center gap-sm mb-xs">
          <span className="px-md py-xs bg-primary-bg-subdued text-primary-deep rounded-full text-xs font-bold uppercase tracking-wide">
            In Transit
          </span>
          <span className="text-on-surface-variant text-sm">LR {lr.lr_no}</span>
        </div>
        <h1 className="text-3xl font-semibold text-ink-secondary">Delivery Verification</h1>
        <p className="text-on-surface-variant text-sm mt-xs">
          Verify material arrival and condition for {lr.lr_no}
        </p>
      </header>

      {error && <p className="text-error">{error}</p>}

      <section className="bg-surface rounded-xl border border-hairline p-lg grid grid-cols-1 md:grid-cols-2 gap-lg">
        <div>
          <h3 className="text-xs uppercase tracking-wider text-on-surface-variant font-semibold mb-xs">
            Vehicle
          </h3>
          <p className="font-medium">{lr.vehicle?.vehicle_no || "Not assigned"}</p>
          <p className="text-sm text-on-surface-variant">{lr.driver?.name || lr.vehicle?.driver_name}</p>
        </div>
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
        </div>
        <div>
          <h3 className="text-xs uppercase tracking-wider text-on-surface-variant font-semibold mb-xs">
            {lr.doc_no ? "Returnable Doc" : `${paperOf(lr)} / E-way Bill`}
          </h3>
          <p className="text-sm">{lr.doc_no ? `No. ${lr.doc_no}${lr.seal_no ? ` · Seal ${lr.seal_no}` : ""}` : `${lr.invoice_no || "—"} / ${lr.eway_bill_no || "—"}`}</p>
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

      <section className="bg-surface rounded-xl border border-hairline overflow-hidden">
        <div className="px-lg py-md border-b border-hairline flex justify-between items-center bg-surface-bright">
          <h3 className="font-semibold text-ink-secondary">Material Information</h3>
          {hasIssue && (
            <span className="text-xs font-semibold text-ruby">⚠ Discrepancy flagged below</span>
          )}
        </div>
        <table className="w-full text-left border-collapse text-sm">
          <thead>
            <tr className="text-xs text-on-surface-variant uppercase tracking-wider border-b border-hairline">
              <th className="px-lg py-sm">Material</th>
              <th className="px-lg py-sm">Sent Qty</th>
              <th className="px-lg py-sm">Weight</th>
              <th className="px-lg py-sm">Rate/Kg</th>
              <th className="px-lg py-sm">Freight</th>
              <th className="px-lg py-sm">Sender Remarks</th>
              <th className="px-lg py-sm">Received Qty</th>
              <th className="px-lg py-sm">Condition</th>
              <th className="px-lg py-sm">Recv. Remarks</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-hairline">
            {rows.map((row) => (
              <tr key={row.id}>
                <td className="px-lg py-md font-medium">{row.saidToContain || "—"}</td>
                <td className="px-lg py-md text-on-surface-variant">{row.noOfPkgs || "—"}</td>
                <td className="px-lg py-md text-on-surface-variant">{row.weightKg || "—"}</td>
                <td className="px-lg py-md text-on-surface-variant">{row.ratePerKg || "—"}</td>
                <td className="px-lg py-md text-on-surface-variant">{row.freightAmount || "—"}</td>
                <td className="px-lg py-md text-on-surface-variant">{row.senderRemarks || "—"}</td>
                <td className="px-lg py-md">
                  <input
                    className={`input-sm w-24 ${row.itemCondition !== "OK" ? "border-ruby text-ruby" : ""}`}
                    value={row.receivedQty}
                    onChange={(e) => updateRow(row.id, "receivedQty", e.target.value)}
                  />
                </td>
                <td className="px-lg py-md">
                  <Select
                    size="sm"
                    className="w-36"
                    value={row.itemCondition}
                    onChange={(c) => updateRow(row.id, "itemCondition", c)}
                    options={CONDITIONS.map((c) => ({ value: c, label: c === "OK" ? "✓ OK" : `⚠ ${c}` }))}
                  />
                </td>
                <td className="px-lg py-md">
                  <input
                    className="input-sm"
                    placeholder="Optional note"
                    value={row.receivingRemarks}
                    onChange={(e) => updateRow(row.id, "receivingRemarks", e.target.value)}
                  />
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </section>

      <div className="flex justify-end gap-md">
        <button
          disabled={saving}
          onClick={() => complete("Disputed")}
          className="px-xl py-md rounded-full border border-ruby text-ruby font-medium disabled:opacity-60"
        >
          ⚠ Report Issue (Disputed)
        </button>
        <button
          disabled={saving}
          onClick={() => complete("Delivered")}
          className="px-xl py-md rounded-full bg-primary hover:bg-primary-press text-on-primary font-medium disabled:opacity-60"
        >
          {saving ? "Saving…" : "✓ Complete Verification"}
        </button>
      </div>
    </div>
  );
}
