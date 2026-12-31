"use client";

import BrandLogo from "../components/BrandLogo";
import { hiredFrom, isReturn, lrLook, lrParty, paperOf } from "../lib/lrFields";
import ConsignmentNoteBig from "./ConsignmentNoteBig";
import { lrKind } from "./CreativePrint";

// Every LR prints in the design it was first sent in (lrLook): "short" = new LRs (letterhead top: light grey ST logo, name
// and details in the middle, form in the middle of the page; LR no. and date beside their names; goods written once), "named" = the same with the transporter's name, "centred" = 18-22 Dec 2026
// (the same with the number and date below and a second goods description), "old" = LR 01-04 (as first made), "big" = ConsignmentNoteBig.jsx.
// Consignment Note — laid out like the consignment notes Kalyani's other transporters give
// (one boxed form: party blocks on the left, trip / invoice boxes on the right).
const INK = "#111827";
const B = "border-[#111827]";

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
      <span className="font-bold">{k} </span>
      <span>{children}</span>
    </div>
  );
}

// The real place, small beside the rate card's From / To.
export const Small = ({ children }) => (children ? <span className="text-[10px]"> ({children})</span> : null);

function Party({ title, name, address, gstin, children }) {
  return (
    <div className="px-2 py-1.5 text-[12px] leading-snug flex flex-col h-full">
      <p className="font-bold">{title} :</p>
      <p className="uppercase">{name}</p>
      <p className="uppercase whitespace-pre-line">{address}</p>
      <p className="mt-auto pt-2">
        <span className="font-bold">GST No.</span> <span className="uppercase">{gstin}</span>
      </p>
      {children}
    </div>
  );
}

export default function ConsignmentNote(props) {
  const look = lrLook(props.lr);
  return look === "big" ? <ConsignmentNoteBig {...props} /> : <Note {...props} centred={look !== "old"} short={look === "short" || look === "named"} named={look === "named"} />;
}

function Note({ lr, copyLabel, company, fit, last, centred, short, named }) {
  const v = lr.vehicle || {};
  const items = lr.items || [];
  const pkgs = items.reduce((s, i) => s + num(i.no_of_pkgs), 0);
  const kg = items.reduce((s, i) => s + num(i.weight_kg), 0);
  const value = lr.invoice_total ?? lr.invoice_value;
  const what = [...new Set(items.map((i) => i.said_to_contain).filter(Boolean))].join(", ");
  const pan = company.gstin ? company.gstin.slice(2, 12) : "";
  const rs = (n) => `Rs.${Number(n).toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
  const tax = num(lr.invoice_tax);
  const ret = isReturn(lr); // Returnable LR: its document and total quantity, no invoice, e-way bill, value, weight or packing
  const freight = num(lr.amount) || items.reduce((s, i) => s + num(i.freight_amount), 0);

  return (
    <article
      className={`invoice-sheet bg-white mx-auto w-[210mm] min-h-[297mm] ${centred ? "flex flex-col justify-center" : ""} shadow-xl print:shadow-none px-[10mm] py-[10mm] ${last ? "" : "print:break-after-page"}`}
      style={{ color: INK, zoom: fit }}
    >
      <div className={`border-[1.5px] ${B}`}>
        {/* Header */}
        {centred ? (
          // Like a company letterhead: light grey ST circle on the left (stands out, little ink), name and details in the
          // middle of the page; then one line of copy ticks + LR type and one of insurance + freight. Same as lrPdf.js.
          <header className={`border-b ${B}`}>
            <div className="relative flex items-center justify-center min-h-[96px] px-[88px] py-3">
              <svg viewBox="0 0 100 100" width={68} height={68} role="img" aria-label={company.name} className="absolute left-4 top-1/2 -translate-y-1/2">
                <circle cx="50" cy="50" r="50" fill="#cccccc" />
                <text x="50" y="51" textAnchor="middle" dominantBaseline="central" fill={INK} fontSize="42" fontWeight="900" fontFamily="Arial, Helvetica, sans-serif">ST</text>
              </svg>
              <div className="text-center text-[12.5px] leading-[1.6]">
                <p className="text-[21px] font-black tracking-wide leading-tight mb-1">{company.name}</p>
                <p>{company.address}</p>
                {company.cell && <p>{company.cell}</p>}
                <p>
                  {pan && (
                    <>
                      <span className="font-bold">PAN :</span> {pan}
                      <span className="inline-block w-8" />
                    </>
                  )}
                  <span className="font-bold">GSTIN :</span> {company.gstin}
                </p>
              </div>
            </div>
            <div className={`flex justify-between items-center gap-3 border-t ${B} px-3 py-[6px] text-[12px] font-bold`}>
              {COPY_TICKS.map(([key, label]) => (
                <span key={key} className="flex items-center gap-1.5">
                  <span className={`inline-flex w-[12px] h-[12px] border ${B} items-center justify-center text-[10px] leading-none`}>
                    {copyLabel === key ? "✓" : ""}
                  </span>
                  {label}
                </span>
              ))}
              {lrKind(lr) && <span className={`border-2 ${B} px-2.5 py-px font-black uppercase`}>{lrKind(lr)}</span>}
            </div>
            <div className={`flex justify-between gap-3 border-t ${B} px-3 py-[6px] text-[12px]`}>
              <span>
                <span className="font-bold">TRANSIT INSURANCE</span> AT OWNER'S RISK
              </span>
              {!ret && (
                <span>
                  <span className="font-bold">Freight :</span> <span className="uppercase">{lr.freight_terms}</span>
                  {freight > 0 && ` ${rs(freight)}`}
                </span>
              )}
            </div>
          </header>
        ) : (
        <header className={`grid grid-cols-[1fr_62mm] border-b ${B}`}>
          <div className="flex gap-3 px-3 pt-3 pb-2">
            <BrandLogo size={64} />
            <div className="min-w-0 text-[11.5px] leading-[1.55]">
              <p className="text-[15px] font-black tracking-wide">{company.name}</p>
              <p>{company.address}</p>
              {company.cell && <p>{company.cell}</p>}
              <p className="mt-2 text-[12px]">
                {pan && (
                  <>
                    <span className="font-bold">PAN :</span> {pan}
                    <span className="inline-block w-6" />
                  </>
                )}
                <span className="font-bold">GSTIN:</span> {company.gstin}
              </p>
            </div>
          </div>
          <div className="px-3 pt-3 pb-2 text-[12px] leading-[1.7]">
            {COPY_TICKS.map(([key, label]) => (
              <p key={key} className="font-bold flex items-center gap-1.5">
                <span className={`inline-flex w-[11px] h-[11px] border ${B} items-center justify-center text-[10px] leading-none`}>
                  {copyLabel === key ? "✓" : ""}
                </span>
                {label}
              </p>
            ))}
            {lrKind(lr) && <p className={`mt-1.5 inline-block border-2 ${B} px-2 font-black uppercase`}>{lrKind(lr)}</p>}
            <p className="font-bold mt-1.5">TRANSIT INSURANCE</p>
            <p>AT OWNER'S RISK</p>
            <p className="mt-1">
              <span className="font-bold">Freight :</span> <span className="uppercase">{lr.freight_terms}</span>
              {freight > 0 && <span className="block">{rs(freight)}</span>}
            </p>
          </div>
        </header>
        )}

        {/* Note no. / date | From, To */}
        <div className={`grid grid-cols-[1fr_1fr_62mm] border-b ${B} text-[12px]`}>
          {short ? (
          <>
            <p className={`border-r ${B} px-2 flex items-center gap-2 font-bold text-[13.5px]`}>LR No. : <span className="text-[19px] leading-none">{lr.lr_no}</span></p>
            <p className={`border-r ${B} px-2 flex items-center gap-2 font-bold text-[13.5px]`}>Date : <span className="text-[15px] leading-none">{dmy(lr.lr_date)}</span></p>
          </>
          ) : (
          <>
          <div className={`border-r ${B}`}>
            <p className={`px-2 py-[5px] font-bold border-b ${B}`}>LR No.</p>
            <p className="px-2 py-[5px] font-bold text-[13px]">{lr.lr_no}</p>
          </div>
          <div className={`border-r ${B}`}>
            <p className={`px-2 py-[5px] font-bold border-b ${B}`}>{centred ? "Date" : "Consignment Note Date"}</p>
            <p className="px-2 py-[5px]">{dmy(lr.lr_date)}</p>
          </div>
          </>
          )}
          <div>
            <KV k="From :" className={`border-b ${B}`}>{lr.from_location}<Small>{lr.from_place}</Small></KV>
            <KV k="To :">{lr.to_location}<Small>{lr.to_place}</Small></KV>
          </div>
        </div>

        {/* Consignor | vehicle & driver */}
        <div className={`grid grid-cols-[1fr_62mm] border-b ${B}`}>
          <div className={`border-r ${B}`}>
            <Party title="Consignor" name={lr.consignor_name} address={lr.consignor_address} gstin={lr.consignor_gstin} />
          </div>
          <div className={`divide-y divide-[#111827]`}>
            <KV k="Vehicle No :">{v.vehicle_no}</KV>
            <KV k="Vehicle Type :">{v.vehicle_type}</KV>
            {named && hiredFrom(lr) && <KV k="Transporter :"><span className="uppercase">{hiredFrom(lr)}</span></KV>}
            <div>
              <KV k="Driver Name :" className="pb-0">{lr.driver?.name || v.driver_name}</KV>
              <KV k="Mob No. :">{lr.driver?.phone || v.driver_phone}</KV>
            </div>
            {!ret && <KV k="PO No. :">{lr.ref_no}</KV>}
          </div>
        </div>

        {/* Consignee | invoice */}
        <div className={`grid grid-cols-[1fr_62mm] border-b ${B}`}>
          <div className={`border-r ${B}`}>
            <Party title="Consignee" name={lr.consignee_name} address={lr.consignee_address} gstin={lr.consignee_gstin} />
          </div>
          {ret ? (
          <div className="divide-y divide-[#111827]">
            <KV k="Returnable Doc No. :"><b>{lr.doc_no}</b></KV>
            <KV k="Doc Date :">{dmy(lr.invoice_date)}</KV>
            <KV k="Total Quantity :">{pkgs ? `${pkgs.toLocaleString("en-IN")} Nos` : ""}</KV>
          </div>
          ) : (
          <div className="flex flex-col">
            <div className="flex-1">
              <KV k={`${paperOf(lr)} Dt. :`} className="pb-0">{dmy(lr.invoice_date)}</KV>
              <KV k={`${paperOf(lr)} No. :`} className="pb-0">{lr.invoice_no}</KV>
              <KV k="Eway Bill No. :">
                <br />
                {lr.eway_bill_no}
              </KV>
            </div>
            <div className={`border-t ${B}`}>
              <KV k="No. of Packages :" className="pb-0">{pkgs || ""}</KV>
              <KV k={`${paperOf(lr)} Value :`} className={tax ? "pb-0" : ""}>{value != null ? rs(value) : ""}</KV>
              {tax > 0 && <KV k="incl. GST :">{rs(tax)}</KV>}
            </div>
          </div>
          )}
        </div>

        {/* Customer | seal */}
        <div className={`grid grid-cols-[1fr_62mm] border-b ${B}`}>
          <KV k="Customer :" className={`border-r ${B}`}><span className="uppercase">{lrParty(lr)}</span></KV>
          <KV k="Vehicle Seal No. :">{lr.seal_no}</KV>
        </div>

        {/* Weight, description | packing, GST by. "short": the goods lines below already say what and how much. */}
        {short && !ret && (
        <div className={`grid grid-cols-[1fr_62mm] border-b ${B}`}>
          <KV k="GST By :" className={`border-r ${B}`}>CONSIGNOR / CONSIGNEE</KV>
          <KV k="Method of Packing :">{lr.packing}</KV>
        </div>
        )}
        {!short && !ret && (
        <div className={`grid grid-cols-[1fr_62mm] border-b ${B}`}>
          <div className={`border-r ${B}`}>
            <div className={`grid grid-cols-[42%_1fr] border-b ${B} text-[12px]`}>
              <p className={`px-2 py-[5px] font-bold border-r ${B}`}>Weight as per Invoice</p>
              <p className="px-2 py-[5px]">{kg ? `${(kg / 1000).toFixed(3)} Ton` : ""}</p>
            </div>
            <div className="px-2 py-1.5 text-[12px] min-h-[64px]">
              <p className="font-bold">DESCRIPTION (Said to Contain)</p>
              <p>{what}</p>
            </div>
          </div>
          <div className="flex flex-col text-[12px]">
            <div className="px-2 py-1.5 flex-1">
              <p className="font-bold">Method of Packing</p>
              <p>{lr.packing}</p>
            </div>
            <KV k="GST By" className={`border-t ${B}`}>CONSIGNOR / CONSIGNEE</KV>
          </div>
        </div>
        )}

        {/* Goods, line by line (as filled on the LR) */}
        {ret && (
          <table className={`w-full text-[12px] border-collapse border-b ${B}`}>
            <thead>
              <tr className={`border-b ${B}`}>
                <th className={`px-2 py-1.5 w-[12mm] text-left border-r ${B}`}>Sr</th>
                <th className={`px-2 py-1.5 text-left border-r ${B}`}>Returnable Material</th>
                <th className="px-2 py-1.5 w-[62mm] text-right">Quantity (Nos)</th>
              </tr>
            </thead>
            <tbody>
              {items.map((i, n) => (
                <tr key={i.id ?? n} className="border-b border-[#9ca3af] align-top">
                  <td className={`px-2 py-1.5 border-r ${B}`}>{n + 1}</td>
                  <td className={`px-2 py-1.5 border-r ${B} break-words`}>{i.said_to_contain}</td>
                  <td className="px-2 py-1.5 text-right">{i.no_of_pkgs}</td>
                </tr>
              ))}
              <tr className={`border-t ${B} font-bold`}>
                <td className={`px-2 py-1.5 border-r ${B}`} />
                <td className={`px-2 py-1.5 border-r ${B}`}>TOTAL</td>
                <td className="px-2 py-1.5 text-right">{pkgs.toLocaleString("en-IN")}</td>
              </tr>
            </tbody>
          </table>
        )}
        {!ret && items.length > 0 && (
          <table className={`w-full text-[11px] border-collapse border-b ${B}`}>
            <thead>
              <tr className={`border-b ${B} text-left`}>
                {["Sr", "Said to Contain", "Pkgs", "Weight (Kg)", `${paperOf(lr)} No.`, `${paperOf(lr)} Value`, "Rate/Kg", "Freight", "Remarks"].map((h) => (
                  <th key={h} className={`px-1.5 py-1 font-bold border-r ${B} last:border-r-0`}>{h}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {items.map((i, n) => (
                <tr key={i.id ?? n} className="border-b border-[#9ca3af] last:border-b-0 align-top">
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
        <p className={`text-center font-bold text-[12px] py-[5px] border-b ${B}`}>SUBJECT TO PUNE JURISDICTION ONLY</p>

        {/* Signature */}
        <div className="grid grid-cols-[1fr_62mm] min-h-[34mm]">
          <div />
          <div className="px-2 py-1.5 flex flex-col justify-between text-[12px]">
            <p className="font-bold">For {company.name}</p>
            <p className="text-center">Authorised Signatory</p>
          </div>
        </div>
      </div>
    </article>
  );
}
