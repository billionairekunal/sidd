import { Container, Handshake, MapPin, Route, Truck } from "lucide-react";

// LR types. local / line = our own trucks (vehicles.category). Hired trucks are category "transporter"
// in the database, shown as Local Transporter or Line Transporter by the transporter's kind
// (see src/lib/transporters.js).
export const LR_CATEGORIES = [
  { value: "local", label: "Local", hint: "Local trips with local vehicles", Icon: MapPin, cls: "bg-[#fff4e5] text-[#b45309]" },
  { value: "line", label: "Line", hint: "Long-route trips with line trucks", Icon: Route, cls: "bg-primary-container text-primary" },
  { value: "transporter-local", label: "Local Transporter", hint: "Hired trucks of local transporters", Icon: Handshake, cls: "bg-[#f3e8ff] text-[#7e22ce]" },
  { value: "transporter-line", label: "Line Transporter", hint: "Hired SXL / MXL trucks for long routes", Icon: Truck, cls: "bg-[#e0e7ff] text-[#4338ca]" },
  { value: "other", label: "Other", hint: "Outside truck when ours are busy: type its company, number and driver", Icon: Container, cls: "bg-[#fde7ef] text-[#be185d]" },
];

// Type of an LR: its category, and for hired trucks the transporter's kind.
export const lrType = (category, kind) => (category === "transporter" ? `transporter-${kind === "line" ? "line" : "local"}` : category);

export function CategoryBadge({ value, kind }) {
  const c = LR_CATEGORIES.find((x) => x.value === lrType(value, kind));
  if (!c) return null;
  return (
    <span className={`inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-[11px] font-bold uppercase tracking-wide ${c.cls}`}>
      <c.Icon className="w-3 h-3" strokeWidth={2.2} />
      {c.label}
    </span>
  );
}
