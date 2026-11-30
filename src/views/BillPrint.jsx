"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { api } from "../lib/api";
import { amountInWords } from "../lib/amountInWords";
import { routeLabel, billTitle } from "../lib/billing";
import { useDesign, DesignSwitch, CreativeBill, CreativeCover, tripSections, TRIP_COLS, tripCells, podAmount } from "./CreativePrint";

// Bill letterhead — as on the paper / Excel tax invoice.
const COMPANY = {
  name: "SIDDHESHWAR TRANSPORT",
  address: "A/p Kuruli, Tal. Khed, Dist. Pune - 410501",
  phone: "9822434005 / 9881777014",
  email: "siddheshwartransport05@gmail.com",
  sac: "996511",
  gstin: "27AWVPM0141M1Z2",
};

const money = (n) => Number(n || 0).toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const num = (n) => Number(n || 0).toLocaleString("en-IN", { maximumFractionDigits: 2 });
const dmy = (d) => (d ? d.split("-").reverse().join("/") : "");
const cell = "border border-black px-2 py-1";
const sheet =
  "invoice-sheet bg-white text-black w-[210mm] min-h-[297mm] mx-auto p-[12mm] shadow-lg print:shadow-none [break-after:page] last:[break-after:auto] text-[12px]";

// A ₹0 return-trip bill has no page.
const printable = (bill) => bill.kind !== "returnable" || (bill.bill_no && bill.total > 0);

// One printed fortnight bunch: trip list first, then every tax invoice in bill-number order.
export default function BillPrint() {
  const q = useSearchParams();
  const client = q.get("client") || "";
  const month = q.get("month") || "";
  const halves = q.get("half") === "both" ? [1, 2] : [Number(q.get("half"))];
  const [bunches, setBunches] = useState(null);
  const [error, setError] = useState("");
  const [design, setDesign] = useDesign();

  useEffect(() => {
    Promise.all(halves.map((h) => api.billing.period(client, month, h)))
      .then(setBunches)
      .catch((err) => setError(err.message));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [client, month, q.get("half")]);

  useEffect(() => {
    if (bunches) document.title = `Bills — ${client} — ${bunches.map((b) => b.period.label).join(" & ")}`;
  }, [bunches, client]);

  if (error) return <p className="p-10 text-error">{error}</p>;
  if (!bunches) return <p className="p-10 text-on-surface-variant">Loading bills…</p>;

  return (
    <div className="min-h-screen bg-[#e5e7eb] print:bg-white py-6 print:py-0 overflow-x-auto">
      <div className="print:hidden max-w-[210mm] mx-auto mb-4 px-3 flex flex-wrap items-center justify-between gap-3">
        <Link href="/billing" className="text-sm font-medium text-[#1b2a4a] hover:underline">← Back to Billing</Link>
        <div className="flex flex-wrap items-center gap-3">
          <DesignSwitch value={design} onChange={setDesign} />
          <span className="text-sm text-[#374151]">
            {bunches.reduce((n, b) => n + b.bills.filter(printable).length, 0)} bills
          </span>
          <button onClick={() => window.print()} className="px-5 h-9 rounded-[4px] bg-[#1b2a4a] hover:bg-[#111827] text-white text-sm font-semibold">
            Print
          </button>
        </div>
      </div>
      <div className="space-y-6 print:space-y-0">
        {bunches.map((b, i) => (
          <Bunch key={b.period.start} data={b} creative={design === "creative"} lastBunch={i === bunches.length - 1} />
        ))}
      </div>
    </div>
  );
}

function Bunch({ data, creative, lastBunch }) {
  const bills = data.bills.filter(printable);
  const isLast = (i) => lastBunch && i === bills.length - 1;
  if (creative) {
    return (
      <>
        <CreativeCover data={data} last={lastBunch && !bills.length} />
        {bills.map((b, i) => (
          <CreativeBill key={b.id} bill={b} client={data.client} period={data.period} last={isLast(i)} />
        ))}
      </>
    );
  }
  return (
    <>
      <Cover data={data} />
      {bills.map((b) => (
        <Bill key={b.id} bill={b} client={data.client} period={data.period} />
      ))}
    </>
  );
}

function Letterhead() {
  return (
    <div className="text-center border-b-2 border-black pb-2 mb-3">
      <p className="text-[22px] font-bold tracking-wide underline" style={{ fontFamily: "Georgia, serif" }}>{COMPANY.name}</p>
      <p className="font-semibold">{COMPANY.address}</p>
      <p>
        Phone: {COMPANY.phone} · Email: {COMPANY.email}
      </p>
      <p>
        SAC Code: {COMPANY.sac} · GSTIN: <b>{COMPANY.gstin}</b>
      </p>
    </div>
  );
}

// Trip list, laid out like the client's sheet: one block per route (per bill), then POD pending.
function Cover({ data }) {
  const { client, period, bills } = data;
  const { sections, podPending } = tripSections(data);
  const c = `${cell} px-1.5 align-top`;
  const amount = bills.reduce((s, b) => s + b.subtotal, 0);
  return (
    <section className={sheet}>
      <Letterhead />
      <div className="flex justify-between items-end mb-3">
        <div>
          <p className="text-[16px] font-bold">Trip List</p>
          <p>
            To: <b>{client.legal_name || client.name}</b>
            {client.gstin && <> · GSTIN: {client.gstin}</>}
          </p>
        </div>
        <p>Period: <b>{dmy(period.start)} To {dmy(period.end)}</b></p>
      </div>
      {!sections.length && <p className="border border-black p-4 text-center">No bills generated for this fortnight yet.</p>}
      {sections.map((s) => (
        <div key={`${s.bill.id}-${s.route?.id ?? 0}`} className="mb-4 [break-inside:avoid-page]">
          <p className="text-center font-bold uppercase border border-black border-b-0 py-1 bg-[#f3f4f6]">
            {s.route ? routeLabel(s.route) : "Other trips"} — Bill {s.bill.bill_no}
            {s.bill.note && ` (${s.bill.note})`}
          </p>
          <table className="w-full border-collapse text-[9.5px] leading-snug">
            <thead>
              <tr>
                {TRIP_COLS.map((h) => (
                  <th key={h} className={`${c} text-left`}>{h}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {s.trips.map((t, i) => (
                <tr key={t.id}>
                  {tripCells(t, i).map((v, ci) => (
                    <td key={ci} className={`${c} ${ci === 5 ? "text-right" : ""} ${ci === 4 ? "break-all" : ""}`}>{v}</td>
                  ))}
                </tr>
              ))}
              <tr className="font-bold">
                <td className={c} colSpan={5}>Total Trip = {s.trips.length}</td>
                <td className={`${c} text-right`}>{(() => { const q = s.trips.reduce((a, t) => a + (t.qty || 0), 0); return q ? num(q) : ""; })()}</td>
                <td className={c} colSpan={3} />
              </tr>
            </tbody>
          </table>
        </div>
      ))}
      {podPending.length > 0 && (
        <div className="mb-4 [break-inside:avoid-page]">
          <p className="text-center font-bold uppercase border border-black border-b-0 py-1 bg-[#f3f4f6]">POD Pending</p>
          <table className="w-full border-collapse text-[9.5px]">
            <thead>
              <tr>
                {["Sr", "Date", "LR No", "Vehicle No", "Invoice No", "From", "To", "Amount"].map((h) => (
                  <th key={h} className={`${c} text-left`}>{h}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {podPending.map((t, i) => (
                <tr key={t.id}>
                  <td className={c}>{i + 1}</td>
                  <td className={c}>{dmy(t.lr_date)}</td>
                  <td className={c}>{t.lr_no}</td>
                  <td className={c}>{t.vehicle_no || "—"}</td>
                  <td className={`${c} break-all`}>{t.invoice_no || "—"}</td>
                  <td className={c}>{t.from_location}</td>
                  <td className={c}>{t.to_location}</td>
                  <td className={`${c} text-right`}>{money(podAmount(t))}</td>
                </tr>
              ))}
              <tr className="font-bold">
                <td className={c} colSpan={7}>Total</td>
                <td className={`${c} text-right`}>{money(podPending.reduce((s, t) => s + podAmount(t), 0))}</td>
              </tr>
            </tbody>
          </table>
        </div>
      )}
      {bills.length > 0 && (
        <table className="w-full border-collapse text-[10px] [break-inside:avoid-page]">
          <thead>
            <tr className="bg-[#f3f4f6]">
              <th className={`${c} text-left`}>Bill No</th>
              <th className={`${c} text-left`}>Particulars</th>
              <th className={`${c} text-right`}>Amount (before GST)</th>
            </tr>
          </thead>
          <tbody>
            {bills.map((b) => (
              <tr key={b.id}>
                <td className={`${c} font-semibold`}>{b.bill_no}</td>
                <td className={c}>
                  {b.lines.map((l) => `${l.particulars.split(" · ")[0]} × ${num(l.qty)}`).join(" · ")}
                  {b.note && ` — ${b.note} (${b.period_label})`}
                </td>
                <td className={`${c} text-right`}>{money(b.subtotal)}</td>
              </tr>
            ))}
            <tr className="font-bold">
              <td className={c} colSpan={2}>Total</td>
              <td className={`${c} text-right`}>{money(amount)}</td>
            </tr>
          </tbody>
        </table>
      )}
      <Signature />
    </section>
  );
}

function Signature() {
  return (
    <div className="flex justify-end mt-10">
      <div className="text-center w-60">
        <p className="font-semibold">For Siddheshwar Transport</p>
        <div className="h-14" />
        <p className="border-t border-black pt-1">Authorized Signatory</p>
      </div>
    </div>
  );
}

// A single tax invoice in the paper layout.
function Bill({ bill, client, period }) {
  const half = bill.gst_rate / 2;
  const filler = Math.max(0, 6 - bill.lines.length * 2);
  return (
    <section className={sheet}>
      <div className="border-2 border-black">
        <p className="text-center font-bold text-[14px] border-b border-black py-1 uppercase" style={{ fontFamily: "Georgia, serif" }}>
          {billTitle(bill)}
        </p>
        <div className="px-3 pt-2">
          <Letterhead />
        </div>
        <div className="px-3 pb-3 grid grid-cols-2 gap-4 border-b border-black">
          <div>
            <p className="font-bold">Bill to Party :</p>
            <p className="font-bold text-[13px]">{client.legal_name || client.name}</p>
            {client.address && <p className="whitespace-pre-line">{client.address}</p>}
            {client.gstin && <p className="font-semibold">GSTIN :- {client.gstin}</p>}
          </div>
          <div className="text-right">
            <p>Bill No : <b>{bill.bill_no}</b></p>
            <p>Bill Date: <b>{dmy(bill.bill_date)}</b></p>
            {bill.po_no && <p>PO NO = <b>{bill.po_no}</b></p>}
          </div>
        </div>
        <table className="w-full border-collapse">
          <thead>
            <tr>
              <th className={`${cell} border-l-0 w-14`}>SR.No</th>
              <th className={cell}>PARTICULARS</th>
              <th className={`${cell} w-16`}>QTY</th>
              <th className={`${cell} w-24`}>RATE</th>
              <th className={`${cell} border-r-0 w-32`}>Amt. Rs.</th>
            </tr>
          </thead>
          <tbody>
            <tr>
              <td className={`${cell} border-l-0`} />
              <td className={`${cell} text-center font-semibold`}>
                {bill.period_label || `${dmy(period.start)} To ${dmy(period.end)}`}
                {bill.note && <span className="block">{bill.note}</span>}
              </td>
              <td className={cell} /><td className={cell} /><td className={`${cell} border-r-0`} />
            </tr>
            {bill.lines.map((l, i) => (
              <tr key={l.id}>
                <td className={`${cell} border-l-0 text-center align-top`}>{i + 1}</td>
                <td className={cell}>
                  {l.particulars.replace(/^LR (LR-)/, "$1").split(" · ").map((p) => (
                    <p key={p}>{p}</p>
                  ))}
                </td>
                <td className={`${cell} text-center align-top`}>{num(l.qty)}</td>
                <td className={`${cell} text-right align-top`}>{money(l.rate)}</td>
                <td className={`${cell} border-r-0 text-right align-top`}>{money(l.qty * l.rate)}</td>
              </tr>
            ))}
            {Array.from({ length: filler }, (_, i) => (
              <tr key={`f${i}`} className="h-6">
                <td className={`${cell} border-l-0`} /><td className={cell} /><td className={cell} /><td className={cell} /><td className={`${cell} border-r-0`} />
              </tr>
            ))}
            {[
              ["SUB TOTAL", bill.subtotal],
              [`CGST AMOUNT (${bill.inter ? 0 : half}%)`, bill.cgst],
              [`SGST AMOUNT (${bill.inter ? 0 : half}%)`, bill.sgst],
              [`IGST (${bill.inter ? bill.gst_rate : 0}%)`, bill.igst],
            ].map(([label, value]) => (
              <tr key={label}>
                <td className={`${cell} border-l-0`} />
                <td className={`${cell} text-right font-semibold`} colSpan={3}>{label} =</td>
                <td className={`${cell} border-r-0 text-right`}>{money(value)}</td>
              </tr>
            ))}
            <tr className="font-bold text-[13px]">
              <td className={`${cell} border-l-0`} />
              <td className={`${cell} text-right`} colSpan={3}>TOTAL</td>
              <td className={`${cell} border-r-0 text-right`}>{money(bill.total)}</td>
            </tr>
          </tbody>
        </table>
        <div className="grid grid-cols-[1fr_1fr] border-black">
          <div className="p-3 border-r border-black">
            <p className="font-bold">Total Amount In Words :-</p>
            <p className="mt-1">{amountInWords(bill.total)}</p>
          </div>
          <div className="p-3 text-center">
            <p className="font-semibold">For Siddheshwar Transport</p>
            <div className="h-16" />
            <p className="border-t border-black pt-1">Authorized Signatory</p>
          </div>
        </div>
      </div>
    </section>
  );
}
