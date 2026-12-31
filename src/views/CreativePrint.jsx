"use client";

// "Creative" print design for the Way Bill and the billing pages (bill summary, freight / returnable
// bills). The "Classic" design stays in LRInvoice.jsx / BillPrint.jsx; the toolbar switch picks one.
import { useEffect, useState } from "react";
import { amountInWords } from "../lib/amountInWords";
import BrandLogo from "../components/BrandLogo";
import { routeLabel, billTitle } from "../lib/billing";

export const C = {
  ink: "#111827",
  ink2: "#1f2937",
  amber: "#f5a524",
  teal: "#13829f",
  mute: "#6b7280",
  line: "#e5e7eb",
  soft: "#f4f6f8",
};

// Contact details from the paper bill.
const CONTACT = {
  address: "A/p Kuruli, Tal. Khed, Dist. Pune - 410501",
  phone: "9822434005 / 9881777014",
  email: "siddheshwartransport05@gmail.com",
  gstin: "27AWVPM0141M1Z2",
  sac: "996511",
};

const money = (n) => Number(n || 0).toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const num = (n) => Number(n || 0).toLocaleString("en-IN", { maximumFractionDigits: 2 });
const dmy = (d) => (d ? String(d).slice(0, 10).split("-").reverse().join("/") : "");

// One A4 page; bills are exactly one page, the summary may run over.
const page = (fixed, last) =>
  `invoice-sheet relative bg-white mx-auto w-[210mm] ${fixed ? "h-[297mm] overflow-hidden" : "min-h-[297mm]"} flex flex-col shadow-xl print:shadow-none ${
    last ? "" : "[break-after:page]"
  }`;

// ---------- Print design choice (remembered on this device) ----------

const DESIGNS = [
  ["creative", "Creative"],
  ["classic", "Classic"],
];

// key / options: the LR print has its own extra design (Consignment Note).
export function useDesign(key = "print-design", options = DESIGNS) {
  const [design, setDesign] = useState("creative");
  useEffect(() => {
    try {
      const v = localStorage.getItem(key);
      if (options.some(([o]) => o === v)) setDesign(v);
    } catch {}
  }, []);
  const choose = (v) => {
    setDesign(v);
    try {
      localStorage.setItem(key, v);
    } catch {}
  };
  return [design, choose];
}

export function DesignSwitch({ value, onChange, options = DESIGNS }) {
  return (
    <div className="inline-flex rounded-[6px] border border-[#cbd5e1] bg-white p-0.5" role="group" aria-label="Print design">
      {options.map(([v, label]) => (
        <button
          key={v}
          onClick={() => onChange(v)}
          aria-pressed={value === v}
          className={`px-3.5 h-8 rounded-[4px] text-sm font-semibold ${value === v ? "bg-[#111827] text-white" : "text-[#374151] hover:bg-[#f3f4f6]"}`}
        >
          {label}
        </button>
      ))}
    </div>
  );
}

// ---------- Building blocks ----------

export const Logo = ({ size = 56 }) => <BrandLogo size={size} ring />;

function Stripes({ className = "" }) {
  return (
    <div className={`absolute top-0 h-full pointer-events-none ${className}`} aria-hidden="true">
      <div className="absolute top-0 h-full w-[46mm] right-[-14mm]" style={{ background: C.amber, transform: "skewX(-28deg)" }} />
      <div className="absolute top-0 h-full w-[7mm] right-[36mm]" style={{ background: C.teal, transform: "skewX(-28deg)" }} />
      <div className="absolute top-0 h-full w-[2.5mm] right-[46mm]" style={{ background: "rgba(255,255,255,0.35)", transform: "skewX(-28deg)" }} />
    </div>
  );
}

function Header({ name }) {
  return (
    <header className="relative text-white shrink-0" style={{ background: C.ink, clipPath: "polygon(0 0, 100% 0, 100% 78%, 0 100%)" }}>
      <Stripes className="right-0 w-[70mm]" />
      <div className="relative px-[14mm] pt-[9mm] pb-[14mm] flex items-center gap-4">
        <Logo size={62} />
        <div className="min-w-0">
          <p className="text-[24px] font-extrabold tracking-[0.07em] leading-none">{name}</p>
          <p className="text-[9px] font-bold tracking-[0.34em] uppercase mt-2" style={{ color: C.amber }}>
            Goods Transport Services
          </p>
          <p className="text-[10px] text-white/75 mt-1.5">{CONTACT.address}</p>
          <p className="text-[10px] text-white/75">
            GSTIN <b className="text-white">{CONTACT.gstin}</b> · SAC {CONTACT.sac}
          </p>
        </div>
      </div>
    </header>
  );
}

function Footer() {
  return (
    <footer className="relative mt-auto text-white shrink-0 overflow-hidden" style={{ background: C.ink }}>
      <div className="h-[3px]" style={{ background: `linear-gradient(90deg, ${C.amber} 0 62%, ${C.teal} 62% 100%)` }} />
      <div className="absolute right-0 bottom-0 h-full w-[40mm]" aria-hidden="true">
        <div className="absolute bottom-0 h-full w-[18mm] right-[-6mm]" style={{ background: C.amber, transform: "skewX(-28deg)" }} />
        <div className="absolute bottom-0 h-full w-[4mm] right-[14mm]" style={{ background: C.teal, transform: "skewX(-28deg)" }} />
      </div>
      <div className="relative px-[14mm] py-[4.5mm] grid grid-cols-[1fr_1.25fr_1.4fr] gap-4 text-[9px] pr-[42mm]">
        {[
          ["Phone", CONTACT.phone],
          ["Email", CONTACT.email],
          ["Office", CONTACT.address],
        ].map(([k, v]) => (
          <div key={k}>
            <p className="font-bold uppercase tracking-[0.18em] text-[8px]" style={{ color: C.amber }}>{k}</p>
            <p className="text-white/85 mt-0.5 leading-snug">{v}</p>
          </div>
        ))}
      </div>
    </footer>
  );
}

const Label = ({ children, className = "" }) => (
  <p className={`text-[8.5px] font-bold uppercase tracking-[0.2em] ${className}`} style={{ color: C.mute }}>{children}</p>
);

function Title({ text, badge }) {
  return (
    <div className="text-right">
      <p className="text-[30px] leading-none font-light tracking-[0.2em] uppercase" style={{ color: C.ink }}>{text}</p>
      {badge && (
        <span className="inline-block mt-2.5 px-3 py-1 text-[12px] font-extrabold text-[#111827]" style={{ background: C.amber }}>
          {badge}
        </span>
      )}
    </div>
  );
}

function Meta({ rows }) {
  return (
    <dl className="mt-3 grid grid-cols-[auto_auto] justify-end gap-x-3 gap-y-1 text-[10.5px]">
      {rows.filter(([, v]) => v).map(([k, v]) => (
        <div key={k} className="contents">
          <dt className="text-right" style={{ color: C.mute }}>{k}</dt>
          <dd className="font-bold text-right" style={{ color: C.ink }}>{v}</dd>
        </div>
      ))}
    </dl>
  );
}

function BillTo({ client, extra }) {
  return (
    <div className="pl-3 border-l-[3px]" style={{ borderColor: C.amber }}>
      <Label>Bill to</Label>
      <p className="text-[15px] font-extrabold mt-1 leading-tight" style={{ color: C.ink }}>{client.legal_name || client.name}</p>
      {client.address && <p className="text-[10.5px] text-[#374151] mt-1 whitespace-pre-line leading-snug">{client.address}</p>}
      {client.gstin && (
        <p className="text-[10.5px] mt-1">
          GSTIN <b>{client.gstin}</b>
        </p>
      )}
      {extra}
    </div>
  );
}

function Signatory({ name }) {
  return (
    <div className="text-center w-[62mm]">
      <p className="text-[10.5px] font-bold" style={{ color: C.ink }}>For {name}</p>
      <div className="h-[16mm]" />
      <p className="border-t pt-1 text-[9.5px]" style={{ borderColor: C.ink, color: C.mute }}>Authorised Signatory</p>
    </div>
  );
}

function Words({ amount, label = "Amount in words" }) {
  return (
    <div className="px-3.5 py-2.5 border-l-[3px]" style={{ background: C.soft, borderColor: C.teal }}>
      <Label>{label}</Label>
      <p className="text-[11px] font-semibold mt-1 italic" style={{ color: C.ink }}>{amountInWords(amount)}</p>
    </div>
  );
}

// ---------- Freight / returnable bill ----------

export function CreativeBill({ bill, client, period, last }) {
  const half = bill.gst_rate / 2;
  const taxes = bill.inter
    ? [[`IGST @ ${bill.gst_rate}%`, bill.igst]]
    : [[`CGST @ ${half}%`, bill.cgst], [`SGST @ ${half}%`, bill.sgst]];
  const th = "py-2.5 px-3 text-[9.5px] font-bold uppercase tracking-[0.16em]";
  return (
    <section className={page(true, last)}>
      <Header name="SIDDHESHWAR TRANSPORT" />

      <div className="px-[14mm] pt-[4mm] grid grid-cols-[1fr_auto] gap-8 items-start">
        <BillTo
          client={client}
          extra={
            <p className="text-[10.5px] mt-2">
              Period <b>{bill.period_label || `${dmy(period.start)} To ${dmy(period.end)}`}</b>
              {bill.note && (
                <span className="ml-2 inline-block px-1.5 py-0.5 text-[9px] font-extrabold uppercase tracking-[0.12em] text-white" style={{ background: C.teal }}>
                  {bill.note}
                </span>
              )}
            </p>
          }
        />
        <div>
          <Title text={billTitle(bill)} badge={bill.bill_no ? `# ${bill.bill_no}` : null} />
          <Meta rows={[["Bill date", dmy(bill.bill_date)], ["PO No", bill.po_no], ["SAC", CONTACT.sac]]} />
        </div>
      </div>

      <div className="px-[14mm] mt-[7mm]">
        <table className="w-full border-collapse text-[11px]">
          <thead>
            <tr>
              <th className={`${th} text-left w-[10mm] text-white`} style={{ background: C.ink }}>#</th>
              <th className={`${th} text-left text-[#111827]`} style={{ background: C.amber }}>Particulars</th>
              <th className={`${th} text-center w-[16mm] text-white`} style={{ background: C.ink }}>Qty</th>
              <th className={`${th} text-right w-[28mm] text-white`} style={{ background: C.ink }}>Rate (₹)</th>
              <th className={`${th} text-right w-[32mm] text-white`} style={{ background: C.ink }}>Amount (₹)</th>
            </tr>
          </thead>
          <tbody>
            {bill.lines.map((l, i) => {
              // Older bills say "LR LR-2611-102": drop the doubled "LR".
              const [head, ...rest] = l.particulars.replace(/^LR (LR-)/, "$1").split(" · ");
              return (
                <tr key={l.id} style={{ background: i % 2 ? C.soft : "#fff" }} className="align-top">
                  <td className="py-3 px-3 font-bold" style={{ color: C.mute }}>{String(i + 1).padStart(2, "0")}</td>
                  <td className="py-3 px-3">
                    <p className="font-bold" style={{ color: C.ink }}>{head}</p>
                    {rest.length > 0 && <p className="text-[10px] mt-0.5" style={{ color: C.mute }}>{rest.join(" · ")}</p>}
                  </td>
                  <td className="py-3 px-3 text-center">{l.qty}</td>
                  <td className="py-3 px-3 text-right">{money(l.rate)}</td>
                  <td className="py-3 px-3 text-right font-bold" style={{ color: C.ink }}>{money(l.qty * l.rate)}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
        <div className="h-[2px]" style={{ background: C.ink }} />
      </div>

      <div className="px-[14mm] mt-[6mm] grid grid-cols-[1fr_76mm] gap-8 items-start">
        <div className="space-y-4">
          <Words amount={bill.total} />
          <div>
            <Label>Terms</Label>
            <ul className="mt-1.5 space-y-1 text-[10px] text-[#374151]">
              <li className="flex gap-2"><span className="w-1.5 h-1.5 mt-[5px] shrink-0" style={{ background: C.amber }} />Payment due within {client.payment_terms_days || 21} days of the bill date.</li>
              <li className="flex gap-2"><span className="w-1.5 h-1.5 mt-[5px] shrink-0" style={{ background: C.teal }} />Please quote the bill number with your payment.</li>
              <li className="flex gap-2"><span className="w-1.5 h-1.5 mt-[5px] shrink-0" style={{ background: C.ink }} />Subject to Pune jurisdiction.</li>
            </ul>
          </div>
        </div>
        <div>
          <dl className="text-[11px]">
            {[["Sub total", bill.subtotal], ...taxes].map(([k, v]) => (
              <div key={k} className="flex justify-between py-1.5 border-b" style={{ borderColor: C.line }}>
                <dt style={{ color: C.mute }}>{k}</dt>
                <dd className="font-semibold">₹ {money(v)}</dd>
              </div>
            ))}
          </dl>
          <div className="mt-2 flex justify-between items-center px-3.5 py-3" style={{ background: C.amber }}>
            <span className="text-[11px] font-extrabold uppercase tracking-[0.16em] text-[#111827]">Grand total</span>
            <span className="text-[16px] font-extrabold text-[#111827]">₹ {money(bill.total)}</span>
          </div>
        </div>
      </div>

      <div className="px-[14mm] mt-auto mb-[7mm] flex items-end justify-between">
        <p className="text-[18px] font-extrabold" style={{ color: C.ink }}>
          Thank you<span style={{ color: C.amber }}>.</span>
          <span className="block text-[10px] font-medium mt-0.5" style={{ color: C.mute }}>We value your business.</span>
        </p>
        <Signatory name="Siddheshwar Transport" />
      </div>
      <Footer />
    </section>
  );
}

// ---------- Trip list (first pages of a fortnight bunch) ----------

// Trips of a bunch: per bill (bill-number order) one section per route, plus trips still waiting
// for POD. Shared by the Creative and Classic print designs.
export function tripSections(data) {
  const all = [...data.trips, ...(data.lateBilled || [])];
  const sections = [];
  for (const b of data.bills) {
    if (b.kind === "returnable") continue;
    const byRoute = new Map();
    for (const t of all.filter((x) => x.bill_id === b.id)) {
      const k = t.route?.id ?? 0;
      if (!byRoute.has(k)) byRoute.set(k, { route: t.route, trips: [] });
      byRoute.get(k).trips.push(t);
    }
    for (const s of [...byRoute.values()].sort((a, c) => (a.route?.id ?? 0) - (c.route?.id ?? 0))) sections.push({ bill: b, ...s });
  }
  const podPending = [...data.trips, ...data.late].filter((t) => t.billable && t.pod_pending && !t.bill_id);
  return { sections, podPending };
}

// Columns of the trip list, as on the client's sheet.
export const TRIP_COLS = ["Sr", "Date", "LR No", "Vehicle No", "Invoice No", "Qty", "From", "To", "Unloading Date"];
export const tripCells = (t, i) => [
  i + 1,
  dmy(t.lr_date),
  t.lr_no,
  t.vehicle_no || "—",
  t.invoice_no || "—",
  t.qty ? num(t.qty) : "—",
  t.from_location,
  t.to_location,
  dmy(t.unloaded_on), // set when the Receiver marks the LR Delivered
];
export const podAmount = (t) => (t.route ? t.route.rate + (t.route.mathadi || 0) : 0);

export function CreativeCover({ data, last }) {
  const { client, period, bills } = data;
  const { sections, podPending } = tripSections(data);
  const tripCount = sections.reduce((s, x) => s + x.trips.length, 0);
  const amount = bills.reduce((s, b) => s + b.subtotal, 0);
  const th = "py-1.5 px-1.5 text-[8px] font-bold uppercase tracking-[0.1em] text-left";
  const td = "py-1.5 px-1.5 align-top";

  return (
    <section className={page(false, last)}>
      <Header name="SIDDHESHWAR TRANSPORT" />
      <div className="px-[14mm] pt-[4mm] grid grid-cols-[1fr_auto] gap-8 items-start">
        <BillTo client={client} />
        <div>
          <Title text="Trip List" />
          <Meta
            rows={[
              ["Period", `${dmy(period.start)} To ${dmy(period.end)}`],
              ["Trips billed", String(tripCount)],
              ["Bills", String(bills.length)],
              ["POD pending", podPending.length ? String(podPending.length) : null],
            ]}
          />
        </div>
      </div>

      <div className="px-[10mm] mt-[5mm] space-y-[4mm]">
        {!sections.length && <p className="p-6 text-center text-[12px]" style={{ background: C.soft }}>No bills generated for this fortnight yet.</p>}
        {sections.map((s, si) => (
          <div key={`${s.bill.id}-${s.route?.id ?? 0}`} className="[break-inside:avoid-page]">
            <div className="flex items-center justify-between px-2.5 py-1.5 text-white" style={{ background: C.ink }}>
              <p className="text-[10px] font-extrabold uppercase tracking-[0.12em]">
                <span style={{ color: C.amber }}>{String(si + 1).padStart(2, "0")}</span>&nbsp; {s.route ? routeLabel(s.route) : "Other trips"}
              </p>
              <p className="text-[9px] font-bold">
                Bill <span style={{ color: C.amber }}>{s.bill.bill_no}</span>
                {s.bill.note && <span className="ml-1.5 uppercase tracking-[0.1em]" style={{ color: "#7dd3e3" }}>· {s.bill.note}</span>}
              </p>
            </div>
            <table className="w-full border-collapse text-[8.8px] leading-snug">
              <thead>
                <tr style={{ background: "#fff7e6" }}>
                  {TRIP_COLS.map((h) => (
                    <th key={h} className={`${th} ${h === "Qty" ? "text-right" : ""}`} style={{ color: C.ink }}>{h}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {s.trips.map((t, i) => (
                  <tr key={t.id} style={{ background: i % 2 ? C.soft : "#fff" }}>
                    {tripCells(t, i).map((v, ci) => (
                      <td key={ci} className={`${td} ${ci === 5 ? "text-right" : ""} ${ci === 2 || ci === 3 ? "whitespace-nowrap font-semibold" : ""} ${ci === 4 ? "break-all" : ""}`}>{v}</td>
                    ))}
                  </tr>
                ))}
              </tbody>
              <tfoot>
                <tr className="font-bold" style={{ borderTop: `1.5px solid ${C.ink}` }}>
                  <td className={td} colSpan={5}>Total trips = {s.trips.length}</td>
                  <td className={`${td} text-right`}>{(() => { const q = s.trips.reduce((a, t) => a + (t.qty || 0), 0); return q ? num(q) : "—"; })()}</td>
                  <td className={td} colSpan={3} />
                </tr>
              </tfoot>
            </table>
          </div>
        ))}

        {podPending.length > 0 && (
          <div className="[break-inside:avoid-page]">
            <div className="px-2.5 py-1.5 text-[10px] font-extrabold uppercase tracking-[0.12em] text-[#111827]" style={{ background: C.amber }}>
              POD pending — not billed yet
            </div>
            <table className="w-full border-collapse text-[8.8px] leading-snug">
              <thead>
                <tr style={{ background: C.soft }}>
                  {["Sr", "Date", "LR No", "Vehicle No", "Invoice No", "From", "To", "Route", "Amount (₹)"].map((h) => (
                    <th key={h} className={`${th} ${h.startsWith("Amount") ? "text-right" : ""}`} style={{ color: C.ink }}>{h}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {podPending.map((t, i) => (
                  <tr key={t.id} style={{ background: i % 2 ? C.soft : "#fff" }}>
                    <td className={td}>{i + 1}</td>
                    <td className={td}>{dmy(t.lr_date)}</td>
                    <td className={`${td} font-semibold whitespace-nowrap`}>{t.lr_no}</td>
                    <td className={`${td} whitespace-nowrap`}>{t.vehicle_no || "—"}</td>
                    <td className={`${td} break-all`}>{t.invoice_no || "—"}</td>
                    <td className={td}>{t.from_location}</td>
                    <td className={td}>{t.to_location}</td>
                    <td className={td}>{t.route ? routeLabel(t.route) : "—"}</td>
                    <td className={`${td} text-right font-semibold`}>{money(podAmount(t))}</td>
                  </tr>
                ))}
              </tbody>
              <tfoot>
                <tr className="font-bold" style={{ borderTop: `1.5px solid ${C.ink}` }}>
                  <td className={td} colSpan={8}>Total pending</td>
                  <td className={`${td} text-right`}>{money(podPending.reduce((s, t) => s + podAmount(t), 0))}</td>
                </tr>
              </tfoot>
            </table>
          </div>
        )}

        {bills.length > 0 && (
          <div className="[break-inside:avoid-page]">
            <div className="px-2.5 py-1.5 text-[10px] font-extrabold uppercase tracking-[0.12em] text-white" style={{ background: C.teal }}>
              Bills in this bunch
            </div>
            <table className="w-full border-collapse text-[9.5px]">
              <tbody>
                {bills.map((b, i) => (
                  <tr key={b.id} style={{ background: i % 2 ? C.soft : "#fff" }}>
                    <td className={`${td} font-bold w-[22mm]`}>{b.bill_no}</td>
                    <td className={td}>
                      {b.lines.map((l) => `${l.particulars.split(" · ")[0]} × ${num(l.qty)}`).join(" · ")}
                      {b.note && <b> — {b.note} ({b.period_label})</b>}
                    </td>
                    <td className={`${td} text-right font-bold whitespace-nowrap w-[30mm]`}>{money(b.subtotal)}</td>
                  </tr>
                ))}
              </tbody>
              <tfoot>
                <tr>
                  <td colSpan={2} className="py-2 px-2 text-[10px] font-extrabold uppercase tracking-[0.14em] text-white" style={{ background: C.ink }}>Total (before GST)</td>
                  <td className="py-2 px-1.5 text-right text-[11px] font-extrabold text-[#111827]" style={{ background: C.amber }}>₹ {money(amount)}</td>
                </tr>
              </tfoot>
            </table>
          </div>
        )}
      </div>

      <div className="px-[14mm] mt-auto mb-[7mm] pt-[8mm] flex items-end justify-between [break-inside:avoid]">
        <p className="text-[10px] max-w-[90mm]" style={{ color: C.mute }}>Each tax invoice behind this list shows its own GST.</p>
        <Signatory name="Siddheshwar Transport" />
      </div>
      <Footer />
    </section>
  );
}

// ---------- Way Bill (LR), one copy per page ----------

const DECLARATION =
  "We confirm that neither credit on input/capital goods nor the benefit of notification 12/2017 has been availed by us.";

function TruckIcon() {
  return (
    <svg viewBox="0 0 40 24" className="w-[11mm] h-[6.5mm]" aria-hidden="true">
      <rect x="1" y="3" width="23" height="14" rx="1.5" fill={C.ink} />
      <path d="M24 7h8l5 5v5H24z" fill={C.teal} />
      <rect x="27" y="8.5" width="5" height="3.5" fill="#fff" />
      <circle cx="8" cy="19" r="3.2" fill="#fff" stroke={C.ink} strokeWidth="2" />
      <circle cx="31" cy="19" r="3.2" fill="#fff" stroke={C.ink} strokeWidth="2" />
    </svg>
  );
}

import { isReturn, lrKind, lrDetails, paperOf } from "../lib/lrFields";
export { lrKind, lrDetails };

export function CreativeWayBill({ lr, copyLabel, fit = 1, last, companyName }) {
  const items = lr.items || [];
  const n = (v) => Number.parseFloat(v) || 0;
  const paid = lr.freight_terms === "Paid";
  const weight = items.reduce((s, i) => s + n(i.weight_kg), 0);
  const total = n(lr.amount) || items.reduce((s, i) => s + n(i.freight_amount), 0);
  const blank = Math.max(0, 4 - items.length);
  const th = "py-2 px-2.5 text-[8.5px] font-bold uppercase tracking-[0.14em] text-white";
  const td = "py-2 px-2.5 align-top";

  return (
    <article className={page(true, last)} style={{ zoom: fit }}>
      <Header name={companyName} />

      <div className="px-[14mm] pt-[3mm] flex items-start justify-between gap-6">
        <div>
          <p className="text-[30px] leading-none font-light tracking-[0.2em] uppercase" style={{ color: C.ink }}>Way Bill</p>
          <span className="inline-block mt-2.5 px-2.5 py-1 text-[9.5px] font-extrabold uppercase tracking-[0.18em] text-white" style={{ background: C.teal }}>
            {copyLabel}
          </span>
          {lrKind(lr) && (
            <span className="inline-block mt-2.5 ml-2 px-2.5 py-[3px] text-[9.5px] font-extrabold uppercase tracking-[0.18em] border-2" style={{ borderColor: C.ink, color: C.ink }}>
              {lrKind(lr)}
            </span>
          )}
        </div>
        <div className="text-right">
          <Label>LR No.</Label>
          <p className="text-[22px] font-extrabold leading-tight" style={{ color: C.ink }}>{lr.lr_no}</p>
          <p className="text-[11px] mt-0.5">
            Date <b>{dmy(lr.lr_date)}</b>
          </p>
        </div>
      </div>

      {/* Route */}
      <div className="mx-[14mm] mt-[5mm] px-5 py-3.5 grid grid-cols-[1fr_auto_1fr] items-center gap-4" style={{ background: C.soft }}>
        <div>
          <Label>From</Label>
          <p className="text-[15px] font-extrabold mt-0.5" style={{ color: C.ink }}>{lr.from_location}{lr.from_place && <span className="text-[10px] font-medium"> ({lr.from_place})</span>}</p>
        </div>
        <div className="flex items-center gap-2">
          <span className="w-2.5 h-2.5 rounded-full" style={{ background: C.amber }} />
          <span className="w-[16mm] border-t-2 border-dashed" style={{ borderColor: C.mute }} />
          <TruckIcon />
          <span className="w-[16mm] border-t-2 border-dashed" style={{ borderColor: C.mute }} />
          <span className="w-2.5 h-2.5 rounded-full" style={{ background: C.teal }} />
        </div>
        <div className="text-right">
          <Label>To</Label>
          <p className="text-[15px] font-extrabold mt-0.5" style={{ color: C.ink }}>{lr.to_location}{lr.to_place && <span className="text-[10px] font-medium"> ({lr.to_place})</span>}</p>
        </div>
      </div>

      {/* Facts */}
      <div className={`mx-[14mm] mt-[3mm] grid ${isReturn(lr) ? "grid-cols-4" : "grid-cols-5"} gap-[3mm]`}>
        {[
          ["Lorry No.", lr.vehicle?.vehicle_no],
          ...(isReturn(lr)
            ? [
                ["Returnable Doc No.", lr.doc_no],
                ["Doc Date", dmy(lr.invoice_date)],
                ["Total Quantity", num(items.reduce((s, i) => s + (Number(i.no_of_pkgs) || 0), 0))],
              ]
            : [
                [`${paperOf(lr)} No.`, lr.invoice_no],
                [`${paperOf(lr)} Value`, lr.invoice_total != null ? `₹${Number(lr.invoice_total).toLocaleString("en-IN")}` : ""],
                ["E-way Bill No.", lr.eway_bill_no],
              ]),
          ["Freight", lr.freight_terms],
        ].filter(([k]) => k !== "Freight" || !isReturn(lr)).map(([k, v]) => (
          <div key={k} className="px-3 py-2 border-t-[3px]" style={{ borderColor: k === "Freight" ? C.amber : C.ink, background: "#fff", boxShadow: `inset 0 0 0 1px ${C.line}` }}>
            <Label>{k}</Label>
            <p className="text-[11.5px] font-bold mt-0.5 break-all" style={{ color: C.ink }}>{v || "—"}</p>
          </div>
        ))}
      </div>

      <div className="mx-[14mm] mt-[2mm] grid grid-cols-5 gap-x-[3mm] gap-y-[1.5mm]">
        {lrDetails(lr).filter(([k]) => !["E-way Bill No.", "Returnable Doc No.", "Doc Date"].includes(k)).map(([k, v]) => (
          <div key={k} className="px-3 py-1.5" style={{ boxShadow: `inset 0 0 0 1px ${C.line}` }}>
            <Label>{k}</Label>
            <p className="text-[10.5px] font-bold mt-0.5 break-all" style={{ color: C.ink }}>{v || "—"}</p>
          </div>
        ))}
      </div>

      {/* Parties */}
      <div className="mx-[14mm] mt-[4mm] grid grid-cols-2 gap-[6mm]">
        {[
          ["Consignor", lr.consignor_name, lr.consignor_address, C.amber, lr.consignor_gstin],
          ["Consignee", lr.consignee_name, lr.consignee_address, C.teal, lr.consignee_gstin],
        ].map(([k, name, addr, color, gstin]) => (
          <div key={k} className="pl-3 border-l-[3px]" style={{ borderColor: color }}>
            <Label>{k}</Label>
            <p className="text-[13px] font-extrabold mt-0.5 leading-tight" style={{ color: C.ink }}>{name}</p>
            <p className="text-[10px] text-[#374151] mt-1 whitespace-pre-line leading-snug min-h-[8mm]">{addr}</p>
            <p className="text-[10px] mt-1"><span style={{ color: C.mute }}>GSTIN:</span> <b className="uppercase">{gstin || "—"}</b></p>
          </div>
        ))}
      </div>

      {/* Goods */}
      <div className="mx-[14mm] mt-[4mm]">
        {isReturn(lr) ? (
          <table className="w-full border-collapse text-[10.5px]">
            <thead>
              <tr style={{ background: C.ink }}>
                <th className={`${th} text-left text-[#111827]`} style={{ background: C.amber }}>Returnable Material</th>
                <th className={`${th} text-right w-[32mm]`}>Quantity (Nos)</th>
              </tr>
            </thead>
            <tbody>
              {items.map((it, i) => (
                <tr key={it.id} style={{ background: i % 2 ? C.soft : "#fff" }}>
                  <td className={`${td} font-semibold break-words`} style={{ color: C.ink }}>{it.said_to_contain}</td>
                  <td className={`${td} text-right font-semibold`}>{it.no_of_pkgs}</td>
                </tr>
              ))}
            </tbody>
            <tfoot>
              <tr style={{ background: C.ink }}>
                <td className="py-2 px-2.5 text-[9.5px] font-extrabold uppercase tracking-[0.16em] text-white">Total</td>
                <td className="py-2 px-2.5 text-right font-extrabold text-[#111827]" style={{ background: C.amber }}>{num(items.reduce((s, i) => s + (Number(i.no_of_pkgs) || 0), 0))}</td>
              </tr>
            </tfoot>
          </table>
        ) : (
        <table className="w-full border-collapse text-[10.5px]">
          <thead>
            <tr style={{ background: C.ink }}>
              <th className={`${th} text-left text-[#111827]`} style={{ background: C.amber }}>Said to contain</th>
              <th className={`${th} text-right w-[14mm]`}>Qty</th>
              <th className={`${th} text-right w-[20mm]`}>Weight (kg)</th>
              <th className={`${th} text-right w-[16mm]`}>Rate/kg</th>
              <th className={`${th} text-right w-[24mm]`}>To pay (₹)</th>
              <th className={`${th} text-right w-[22mm]`}>Paid (₹)</th>
              <th className={`${th} text-left w-[26mm]`}>Remarks</th>
            </tr>
          </thead>
          <tbody>
            {items.map((it, i) => (
              <tr key={it.id} style={{ background: i % 2 ? C.soft : "#fff" }}>
                <td className={`${td} font-semibold break-words`} style={{ color: C.ink }}>
                  {it.said_to_contain}
                  {(it.invoice_no || it.invoice_value) && (
                  <span className="block font-medium text-[9px] text-[#6b7280]">
                    {[it.invoice_no && `${paperOf(lr).replace("Invoice", "Inv")} ${it.invoice_no}`, it.invoice_value && `Value ₹${Number(it.invoice_value).toLocaleString("en-IN")}`].filter(Boolean).join(" · ")}
                  </span>
                )}
                </td>
                <td className={`${td} text-right`}>{it.no_of_pkgs}</td>
                <td className={`${td} text-right`}>{it.weight_kg}</td>
                <td className={`${td} text-right`}>{it.rate_per_kg}</td>
                <td className={`${td} text-right`}>{!paid && it.freight_amount ? money(it.freight_amount) : ""}</td>
                <td className={`${td} text-right`}>{paid && it.freight_amount ? money(it.freight_amount) : ""}</td>
                <td className={`${td} text-[9.5px]`} style={{ color: C.mute }}>{it.remarks}</td>
              </tr>
            ))}
            {Array.from({ length: blank }, (_, i) => (
              <tr key={`b${i}`} className="h-[7mm]" style={{ background: (items.length + i) % 2 ? C.soft : "#fff" }}>
                <td colSpan={7} />
              </tr>
            ))}
          </tbody>
          <tfoot>
            <tr>
              <td className="py-2 px-2.5 text-[9.5px] font-extrabold uppercase tracking-[0.16em] text-white" style={{ background: C.ink }} colSpan={2}>Total</td>
              <td className="py-2 px-2.5 text-right font-bold text-white" style={{ background: C.ink }}>{weight ? num(weight) : ""}</td>
              <td style={{ background: C.ink }} />
              <td className="py-2 px-2.5 text-right font-extrabold text-[#111827]" style={{ background: C.amber }} colSpan={2}>
                {total ? `₹ ${money(total)}` : ""}
                <span className="block text-[8px] font-bold uppercase tracking-[0.14em]">{lr.freight_terms}</span>
              </td>
              <td style={{ background: C.ink }} />
            </tr>
          </tfoot>
        </table>
        )}
      </div>

      <div className="mx-[14mm] mt-[4mm] grid grid-cols-2 gap-[6mm]">
        {total ? <Words amount={total} label="Freight in words" /> : <div />}
        <div className="px-3.5 py-2.5" style={{ boxShadow: `inset 0 0 0 1px ${C.line}` }}>
          <Label>Remarks</Label>
          <p className="text-[10.5px] mt-1 min-h-[5mm]">{lr.remarks}</p>
        </div>
      </div>

      <div className="px-[14mm] mt-auto mb-[6mm] flex items-end justify-between gap-8">
        <div className="max-w-[100mm]">
          <p className="text-[8.5px] leading-relaxed pl-2.5 border-l-2" style={{ color: C.mute, borderColor: C.line }}>{DECLARATION}</p>
          <p className="text-[8.5px] font-bold uppercase tracking-[0.18em] mt-2" style={{ color: C.mute }}>Subject to Pune jurisdiction</p>
        </div>
        <Signatory name={companyName.replace(/\b(\w)(\w*)/g, (_, a, b) => a + b.toLowerCase())} />
      </div>
      <Footer />
    </article>
  );
}
