import { MapPin, Route } from "lucide-react";

// LR type. Same values as vehicles.category.
export const LR_CATEGORIES = [
  { value: "local", label: "Local", hint: "Local trips with local vehicles", Icon: MapPin, cls: "bg-[#fff4e5] text-[#b45309]" },
  { value: "line", label: "Line", hint: "Long-route trips with line trucks", Icon: Route, cls: "bg-primary-container text-primary" },
];

export function CategoryBadge({ value }) {
  const c = LR_CATEGORIES.find((x) => x.value === value);
  if (!c) return null;
  return (
    <span className={`inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-[11px] font-bold uppercase tracking-wide ${c.cls}`}>
      <c.Icon className="w-3 h-3" strokeWidth={2.2} />
      {c.label}
    </span>
  );
}
