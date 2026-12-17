import { CircleEllipsis, Handshake, MapPin, Route, Truck } from "lucide-react";

// LR types. local / line = our own trucks (vehicles.category). Hired trucks are category "transporter"
// in the database, shown as Local Transporter or Line Transporter by the transporter's kind
// (see src/lib/transporters.js).
// strip = New LR's top strip for that type; tile = its light card on the "what kind of LR" page.
export const LR_CATEGORIES = [
  { value: "local", label: "Local", hint: "Local trips with local vehicles", Icon: MapPin, cls: "bg-[#fff4e5] text-[#b45309]", strip: "bg-[#7c4a21] text-white [--back:rgba(255,255,255,0.16)]", tile: "bg-[#e6f2fe] border-[#b3d7fb]", tileIcon: "bg-[#c0e2fe] text-[#0055ff]" },
  { value: "line", label: "Line", hint: "Long-route trips with line trucks", Icon: Route, cls: "bg-primary-container text-primary", strip: "bg-[#bbf7d0] text-[#14532d] [--back:rgba(255,255,255,0.7)]", tile: "bg-[#eefaef] border-[#c3e9ca]", tileIcon: "bg-[#d8f3d3] text-[#079a4f]" },
  { value: "transporter-local", label: "Local Transporter", hint: "Hired trucks of local transporters", Icon: Handshake, cls: "bg-[#f3e8ff] text-[#7e22ce]", strip: "bg-[#7e22ce] text-white [--back:rgba(255,255,255,0.16)]", tile: "bg-[#f4e8fe] border-[#dcbcf6]", tileIcon: "bg-[#e5c9fb] text-[#6a0bc9]" },
  { value: "transporter-line", label: "Line Transporter", hint: "Hired SXL / MXL trucks for long routes", Icon: Truck, cls: "bg-[#e0e7ff] text-[#4338ca]", strip: "bg-[#1e3a8a] text-white [--back:rgba(255,255,255,0.16)]", tile: "bg-[#fff0e6] border-[#fdcdb0]", tileIcon: "bg-[#ffd3b0] text-[#f96a12]" },
  { value: "other", label: "Other", hint: "Outside truck when ours are busy: type its company, number and driver", Icon: CircleEllipsis, cls: "bg-[#fde7ef] text-[#be185d]", strip: "bg-[#b91c1c] text-white [--back:rgba(255,255,255,0.16)]", tile: "bg-[#e6f8f9] border-[#b0e6e8]", tileIcon: "bg-[#ccf1f1] text-[#00a9b8]" },
];

// "Other" asks Local or Line next (lrs.other_kind); older Other LRs have no kind.
const other = LR_CATEGORIES.find((c) => c.value === "other");
const tileOf = (v) => (({ tile, tileIcon, Icon }) => ({ tile, tileIcon, Icon }))(LR_CATEGORIES.find((c) => c.value === v));
export const OTHER_KINDS = [
  { ...other, ...tileOf("local"), value: "other-local", label: "Local Other" },
  { ...other, ...tileOf("line"), value: "other-line", label: "Line Other" },
];
export const typeInfo = (type) => [...LR_CATEGORIES, ...OTHER_KINDS].find((c) => c.value === type);

// Type of an LR: its category, and the kind of a hired truck's transporter or of an Other LR.
export const lrType = (category, kind) =>
  category === "transporter" ? `transporter-${kind === "line" ? "line" : "local"}` : category === "other" && kind ? `other-${kind}` : category;

export function CategoryBadge({ value, kind }) {
  const c = typeInfo(lrType(value, kind));
  if (!c) return null;
  return (
    <span className={`inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-[11px] font-bold uppercase tracking-wide ${c.cls}`}>
      <c.Icon className="w-3 h-3" strokeWidth={2.2} />
      {c.label}
    </span>
  );
}
