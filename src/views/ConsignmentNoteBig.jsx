"use client";

import { BRAND_H, BRAND_NAME, BRAND_ST, BRAND_W } from "../lib/brandName";
import { lrKind } from "./CreativePrint";

// Consignment Note — laid out like the consignment notes Kalyani's other transporters give
// (one boxed form: party blocks on the left, trip / invoice boxes on the right).
const INK = "#000000";
const B = "border-[#000000]";

const dmy = (d) => (d ? String(d).slice(0, 10).split("-").reverse().join("/") : "");
const num = (v) => Number.parseFloat(String(v ?? "").replace(/,/g, "")) || 0;

const COPY_TICKS = [
  ["Consignor Copy", "CONSIGNOR COPY"],
  ["Truck Copy", "TRUCK COPY"],
  ["Consignee Copy", "CONSIGNEE COPY"],
];

function KV({ k, children, className = "" }) {
  return (
    <div className={`px-2 py-[5px] text-[12px] leading-snug ${className}`}>
      <span className="font-extrabold">{k} </span>
      <span>{children}</span>
    </div>
  );
}

function Party({ title, name, address, gstin, children }) {
  return (
    <div className="px-2 py-1.5 text-[12px] leading-snug flex flex-col h-full">
      <p className="font-extrabold">{title} :</p>
      <p className="uppercase">{name}</p>
      <p className="uppercase whitespace-pre-line">{address}</p>
      <p className="mt-auto pt-2">
        <span className="font-extrabold">GST No.</span> <span className="uppercase">{gstin}</span>
      </p>
      {children}
    </div>
  );
}

export default function ConsignmentNote({ lr, copyLabel, company, fit, last }) {
  const v = lr.vehicle || {};
  const items = lr.items || [];
  const pkgs = items.reduce((s, i) => s + num(i.no_of_pkgs), 0);
  const kg = items.reduce((s, i) => s + num(i.weight_kg), 0);
  const value = lr.invoice_total ?? lr.invoice_value;
  const what = [...new Set(items.map((i) => i.said_to_contain).filter(Boolean))].join(", ");
  const pan = company.gstin ? company.gstin.slice(2, 12) : "";
  const rs = (n) => `Rs.${Number(n).toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
  const tax = num(lr.invoice_tax);
  const freight = num(lr.amount) || items.reduce((s, i) => s + num(i.freight_amount), 0);

  return (
    <article
      className={`invoice-sheet bg-white mx-auto w-[210mm] min-h-[297mm] shadow-xl print:shadow-none font-medium px-[10mm] py-[10mm] ${last ? "" : "print:break-after-page"}`}
      style={{ color: INK, zoom: fit }}
    >
      <div className={`border-2 ${B}`}>
        {/* Header */}
        <header className={`border-b ${B}`}>
          <svg viewBox={`0 0 ${BRAND_W} ${BRAND_H}`} role="img" aria-label={company.name} className="block w-full px-3 pt-3.5 pb-2.5 box-border">
            <circle cx="56" cy="56" r="56" fill="#000000" />
            <path d={BRAND_ST} fill="#ffffff" />
            <path d={BRAND_NAME} fill="#000000" />
          </svg>
          <div className={`flex justify-between gap-3 border-t ${B} px-3 py-[6px] text-[12.5px] font-semibold`}>
            <span>{company.address}</span>
            {company.cell && <span>{company.cell}</span>}
            {pan && <span><b className="font-extrabold">PAN :</b> {pan}</span>}
            <span><b className="font-extrabold">GSTIN :</b> {company.gstin}</span>
          </div>
          <div className={`flex justify-between items-center gap-3 border-t ${B} px-3 py-[6px] text-[12px] font-extrabold`}>
            {COPY_TICKS.map(([key, label]) => (
              <span key={key} className="flex items-center gap-1.5">
                <span className={`inline-flex w-[13px] h-[13px] border-[1.5px] ${B} items-center justify-center text-[11px] leading-none`}>
                  {copyLabel === key ? "✓" : ""}
                </span>
                {label}
              </span>
            ))}
            {lrKind(lr) && <span className={`border-2 ${B} px-2.5 py-px uppercase`}>{lrKind(lr)}</span>}
          </div>
          <div className={`flex justify-between gap-3 border-t ${B} px-3 py-[6px] text-[12px] font-semibold`}>
            <span><b className="font-extrabold">TRANSIT INSURANCE</b> AT OWNER'S RISK</span>
            <span>
              <b className="font-extrabold">Freight :</b> <span className="uppercase">{lr.freight_terms}</span>
              {freight > 0 && ` ${rs(freight)}`}
            </span>
          </div>
        </header>

        {/* Note no. / date | From, To */}
        <div className={`grid grid-cols-[1fr_1fr_62mm] border-b ${B} text-[12px]`}>
          <div className={`border-r ${B}`}>
            <p className={`px-2 py-[5px] font-extrabold border-b ${B}`}>LR No.</p>
            <p className="px-2 py-[5px] font-extrabold text-[17px] leading-none">{lr.lr_no}</p>
          </div>
          <div className={`border-r ${B}`}>
            <p className={`px-2 py-[5px] font-extrabold border-b ${B}`}>Consignment Note Date</p>
            <p className="px-2 py-[5px]">{dmy(lr.lr_date)}</p>
          </div>
          <div>
            <KV k="From :" className={`border-b ${B}`}>{lr.from_location}{lr.from_place && <span className="text-[10px]"> ({lr.from_place})</span>}</KV>
            <KV k="To :">{lr.to_location}{lr.to_place && <span className="text-[10px]"> ({lr.to_place})</span>}</KV>
          </div>
        </div>

        {/* Consignor | vehicle & driver */}
        <div className={`grid grid-cols-[1fr_62mm] border-b ${B}`}>
          <div className={`border-r ${B}`}>
            <Party title="Consignor" name={lr.consignor_name} address={lr.consignor_address} gstin={lr.consignor_gstin} />
          </div>
          <div className={`divide-y divide-[#000000]`}>
            <KV k="Vehicle No :">{v.vehicle_no}</KV>
            <KV k="Vehicle Type :">{v.vehicle_type}</KV>
            <div>
              <KV k="Driver Name :" className="pb-0">{lr.driver?.name || v.driver_name}</KV>
              <KV k="Mob No. :">{lr.driver?.phone || v.driver_phone}</KV>
            </div>
            <KV k="PO No. :">{lr.ref_no}</KV>
          </div>
        </div>

        {/* Consignee | invoice */}
        <div className={`grid grid-cols-[1fr_62mm] border-b ${B}`}>
          <div className={`border-r ${B}`}>
            <Party title="Consignee" name={lr.consignee_name} address={lr.consignee_address} gstin={lr.consignee_gstin} />
          </div>
          <div className="flex flex-col">
            <div className="flex-1">
              <KV k="Invoice Dt. :" className="pb-0">{dmy(lr.invoice_date)}</KV>
              <KV k="Invoice No. :" className="pb-0">{lr.invoice_no}</KV>
              <KV k="Eway Bill No. :">
                <br />
                {lr.eway_bill_no}
              </KV>
            </div>
            <div className={`border-t ${B}`}>
              <KV k="No. of Packages :" className="pb-0">{pkgs || ""}</KV>
              <KV k="Invoice Value :" className={tax ? "pb-0" : ""}>{value != null ? rs(value) : ""}</KV>
              {tax > 0 && <KV k="incl. GST :">{rs(tax)}</KV>}
            </div>
          </div>
        </div>

        {/* Customer | seal */}
        <div className={`grid grid-cols-[1fr_62mm] border-b ${B}`}>
          <KV k="Customer :" className={`border-r ${B}`}><span className="uppercase">{lr.consignor_name}</span></KV>
          <KV k="Vehicle Seal No. :">{lr.seal_no}</KV>
        </div>

        {/* Weight, description | packing, GST by */}
        <div className={`grid grid-cols-[1fr_62mm] border-b ${B}`}>
          <div className={`border-r ${B}`}>
            <div className={`grid grid-cols-[42%_1fr] border-b ${B} text-[12px]`}>
              <p className={`px-2 py-[5px] font-extrabold border-r ${B}`}>Weight as per Invoice</p>
              <p className="px-2 py-[5px]">{kg ? `${(kg / 1000).toFixed(3)} Ton` : ""}</p>
            </div>
            <div className="px-2 py-1.5 text-[12px] min-h-[64px]">
              <p className="font-extrabold">DESCRIPTION (Said to Contain)</p>
              <p>{what}</p>
            </div>
          </div>
          <div className="flex flex-col text-[12px]">
            <div className="px-2 py-1.5 flex-1">
              <p className="font-extrabold">Method of Packing</p>
              <p>{lr.packing}</p>
            </div>
            <KV k="GST By" className={`border-t ${B}`}>CONSIGNOR / CONSIGNEE</KV>
          </div>
        </div>

        {/* Goods, line by line (as filled on the LR) */}
        {items.length > 0 && (
          <table className={`w-full text-[11px] border-collapse border-b ${B}`}>
            <thead>
              <tr className={`border-b ${B} text-left`}>
                {["Sr", "Said to Contain", "Pkgs", "Weight (Kg)", "Invoice No.", "Invoice Value", "Rate/Kg", "Freight", "Remarks"].map((h) => (
                  <th key={h} className={`px-1.5 py-1 font-extrabold border-r ${B} last:border-r-0`}>{h}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {items.map((i, n) => (
                <tr key={i.id ?? n} className="border-b border-[#000000] last:border-b-0 align-top">
                  {[n + 1, i.said_to_contain, i.no_of_pkgs, i.weight_kg, i.invoice_no, i.invoice_value ? rs(i.invoice_value) : "", i.rate_per_kg, i.freight_amount ? rs(i.freight_amount) : "", i.remarks].map((c, k) => (
                    <td key={k} className={`px-1.5 py-1 border-r ${B} last:border-r-0 break-words`}>{c}</td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        )}

        {lr.remarks && (
          <KV k="Remarks :" className={`border-b ${B}`}>{lr.remarks}</KV>
        )}
        <p className={`text-center font-extrabold text-[12px] py-[5px] border-b ${B}`}>SUBJECT TO PUNE JURISDICTION ONLY</p>

        {/* Signature */}
        <div className="grid grid-cols-[1fr_62mm] min-h-[34mm]">
          <div />
          <div className="px-2 py-1.5 flex flex-col justify-between text-[12px]">
            <p className="font-extrabold">For {company.name}</p>
            <p className="text-center">Authorised Signatory</p>
          </div>
        </div>
      </div>
    </article>
  );
}
