"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { api } from "../lib/api";
import { amountInWords } from "../lib/amountInWords";
import { routeLabel, billTitle } from "../lib/billing";
import { useDesign, DesignSwitch, CreativeBill, CreativeCover } from "./CreativePrint";

// Bill letterhead — copied from the paper bill.
// ponytail: phone 1 is 11 digits on the paper too ("98224344005"); confirm and fix here.
const COMPANY = {
  name: "SIDDHESHWAR TRANSPORT",
  address: "A/p Kuruli, Tal. Khed, Dist. Pune - 410501",
  phone: "98224344005 / 9881777014",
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

// One printed fortnight bunch: cover list, then every trip bill, then the returnable bill.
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
            {bunches.reduce((n, b) => n + 1 + b.bills.filter(printable).length, 0)} pages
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

// A returnable record with ₹0 (trips only carried forward) has no bill page.
const printable = (bill) => bill.kind === "trip" || (bill.bill_no && bill.total > 0);

function Bunch({ data, creative, lastBunch }) {
  const tripBills = data.bills.filter((b) => b.kind === "trip");
  const ret = data.returnableBill && printable(data.returnableBill) ? data.returnableBill : null;
  if (creative) {
    const bills = [...tripBills, ...(ret ? [ret] : [])];
    const isLast = (i) => lastBunch && i === bills.length - 1;
    return (
      <>
        <CreativeCover data={data} tripBills={tripBills} ret={ret} last={lastBunch && !bills.length} />
        {bills.map((b, i) => (
          <CreativeBill key={b.id} bill={b} client={data.client} period={data.period} last={isLast(i)} />
        ))}
      </>
    );
  }
  return (
    <>
      <Cover data={data} tripBills={tripBills} ret={ret} />
      {tripBills.map((b) => (
        <Bill key={b.id} bill={b} client={data.client} period={data.period} />
      ))}
      {ret && <Bill bill={ret} client={data.client} period={data.period} />}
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

function Cover({ data, tripBills, ret }) {
  const { client, period, trips } = data;
  const tripOf = (b) => trips.find((t) => t.id === b.lr_id);
  const all = [...tripBills, ...(ret ? [ret] : [])];
  // Cover list amounts are before GST (each bill behind it shows its own GST).
  const amount = all.reduce((s, b) => s + b.subtotal, 0);
  const goods = tripBills.map(tripOf).filter(Boolean);
  const totalQty = goods.reduce((s, t) => s + (t.qty || 0), 0);
  const totalWeight = goods.reduce((s, t) => s + (t.weight || 0), 0);
  const c = `${cell} px-1.5 align-top`;
  return (
    <section className={sheet}>
      <Letterhead />
      <div className="flex justify-between items-end mb-3">
        <div>
          <p className="text-[16px] font-bold">Bill Summary</p>
          <p>
            To: <b>{client.name}</b>
            {client.gstin && <> · GST No: {client.gstin}</>}
          </p>
        </div>
        <div className="text-right">
          <p>Period: <b>{dmy(period.start)} to {dmy(period.end)}</b></p>
          <p>
            Trips: <b>{tripBills.length}</b> · Bills: <b>{all.length}</b>
            {all[0] && <> · Bill date: <b>{dmy(all[0].bill_date)}</b></>}
          </p>
        </div>
      </div>
      {all.length ? (
        <table className="w-full border-collapse text-[10px] leading-snug">
          <thead>
            <tr className="bg-[#f3f4f6]">
              {["Sr", "Bill No", "LR No / Date", "Vehicle No", "From", "To", "Invoice No", "Material", "Qty", "Amount (₹)"].map((h) => (
                <th key={h} className={`${c} text-left`}>{h}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            {tripBills.map((b, i) => {
              const t = tripOf(b);
              return (
                <tr key={b.id} className="[break-inside:avoid]">
                  <td className={c}>{i + 1}</td>
                  <td className={`${c} font-semibold whitespace-nowrap`}>{b.bill_no}</td>
                  <td className={`${c} whitespace-nowrap`}>
                    {t?.lr_no || "—"}
                    <br />
                    {dmy(t?.lr_date)}
                  </td>
                  <td className={`${c} whitespace-nowrap`}>{t?.vehicle_no || "—"}</td>
                  <td className={c}>{t?.from_location || "—"}</td>
                  <td className={c}>
                    {t?.to_location || "—"}
                    {t?.route && <span className="block text-[8.5px] text-[#4b5563]">Rate: {routeLabel(t.route)}</span>}
                  </td>
                  <td className={`${c} break-all`}>{t?.invoice_no || "—"}</td>
                  <td className={`${c} break-words max-w-[42mm]`}>{t?.material || "—"}</td>
                  <td className={`${c} text-right whitespace-nowrap`}>
                    {t?.qty ? num(t.qty) : "—"}
                    {t?.weight ? <span className="block text-[8.5px] text-[#4b5563]">{num(t.weight)} kg</span> : null}
                  </td>
                  <td className={`${c} text-right whitespace-nowrap font-semibold`}>{money(b.subtotal)}</td>
                </tr>
              );
            })}
            {ret && (
              <tr className="[break-inside:avoid]">
                <td className={c}>{tripBills.length + 1}</td>
                <td className={`${c} font-semibold whitespace-nowrap`}>{ret.bill_no}</td>
                <td className={c} colSpan={6}>
                  Returnable empties (1 paid return trip per 4 trips):{" "}
                  {ret.lines.filter((l) => l.qty > 0).map((l) => {
                    const r = data.routes.find((x) => x.id === l.route_id);
                    return `${r ? routeLabel(r) : "route"} — ${l.qty} paid trip${l.qty === 1 ? "" : "s"}`;
                  }).join("; ")}
                </td>
                <td className={`${c} text-right whitespace-nowrap`}>
                  {(() => {
                    const n = ret.lines.reduce((s, l) => s + l.qty, 0);
                    return `${n} trip${n === 1 ? "" : "s"}`;
                  })()}
                </td>
                <td className={`${c} text-right whitespace-nowrap font-semibold`}>{money(ret.subtotal)}</td>
              </tr>
            )}
            <tr className="font-bold bg-[#f3f4f6] text-[11px]">
              <td className={c} colSpan={8}>Total</td>
              <td className={`${c} text-right whitespace-nowrap`}>
                {totalQty ? num(totalQty) : "—"}
                {totalWeight ? <span className="block text-[8.5px]">{num(totalWeight)} kg</span> : null}
              </td>
              <td className={`${c} text-right whitespace-nowrap`}>{money(amount)}</td>
            </tr>
          </tbody>
        </table>
      ) : (
        <p className="border border-black p-4 text-center">No bills generated for this fortnight yet.</p>
      )}
      {all.length > 0 && <p className="mt-2">Total amount in words: <b>{amountInWords(amount)}</b></p>}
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

// A single bill in the paper layout.
function Bill({ bill, client, period }) {
  const half = bill.gst_rate / 2;
  const filler = Math.max(0, 6 - bill.lines.length * 2);
  return (
    <section className={sheet}>
      <div className="border-2 border-black">
        <p className="text-center font-bold text-[14px] border-b border-black py-1" style={{ fontFamily: "Georgia, serif" }}>
          {billTitle(bill)}
        </p>
        <div className="px-3 pt-2">
          <Letterhead />
        </div>
        <div className="px-3 pb-3 grid grid-cols-2 gap-4 border-b border-black">
          <div>
            <p className="font-bold">Bill to Party :</p>
            <p className="font-bold text-[13px]">{client.name}</p>
            {client.address && <p className="whitespace-pre-line">{client.address}</p>}
            {client.gstin && <p className="font-semibold">GST NO: {client.gstin}</p>}
          </div>
          <div className="text-right">
            <p>Bill No : <b>{bill.bill_no}</b></p>
            <p>Bill Date: <b>{dmy(bill.bill_date)}</b></p>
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
              <td className={`${cell} text-center font-semibold`}>{dmy(period.start)} TO {dmy(period.end)}</td>
              <td className={cell} /><td className={cell} /><td className={`${cell} border-r-0`} />
            </tr>
            {bill.lines.map((l, i) => (
              <tr key={l.id}>
                <td className={`${cell} border-l-0 text-center align-top`}>{i + 1}</td>
                <td className={cell}>
                  {l.particulars.split(" · ").map((p) => (
                    <p key={p}>{p}</p>
                  ))}
                </td>
                <td className={`${cell} text-center align-top`}>{l.qty}</td>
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
