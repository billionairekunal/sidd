"use client";

import { useState } from "react";
import {
  ArrowDownRight, ArrowUpRight, BadgeIndianRupee, CheckCircle2, ChevronDown, CircleHelp, FileText, Fuel, HandCoins,
  PackageOpen, Route, Satellite, ShieldAlert, TicketCheck, Truck, UserRound, Users, Wallet, Wrench,
} from "lucide-react";
import { Plate } from "../views/Fleet";
import { catColor, expenseChecks, groupSum, rupees, sumAmount } from "../lib/expenses";

const ICON = {
  "Diesel & Fuel": Fuel,
  "Mathadi & Loading": PackageOpen,
  "Driver Payment": UserRound,
  "Trip Payment": Route,
  "Maintenance & Repairs": Wrench,
  "FASTag & Toll": TicketCheck,
  "RTO & Papers": FileText,
  Salary: BadgeIndianRupee,
  "GPS & Office": Satellite,
  "Personal & Owner": Wallet,
  Other: CircleHelp,
};
const TRUCK_CATS = ["Diesel & Fuel", "Maintenance & Repairs", "FASTag & Toll", "RTO & Papers"];
const PEOPLE_CATS = ["Driver Payment", "Trip Payment", "Salary", "Mathadi & Loading"];

const pct = (n, all) => (all ? `${Math.round((n / all) * 100)}%` : "0%");
const shortDate = (s) => new Date(`${s}T00:00:00Z`).toLocaleDateString("en-IN", { timeZone: "UTC", day: "numeric", month: "short" });
const monthName = (m, o) => new Date(`${m}-01T00:00:00Z`).toLocaleDateString("en-IN", { timeZone: "UTC", ...o });
// Every month from the first to the last: a month with no entries still gets its place.
const allMonths = (list) => {
  const out = [];
  if (!list.length) return out;
  const last = list[list.length - 1].month;
  for (let m = list[0].month; m <= last; ) {
    out.push(list.find((x) => x.month === m) || { month: m, total: 0, count: 0 });
    m = new Date(Date.UTC(+m.slice(0, 4), +m.slice(5, 7), 1)).toISOString().slice(0, 7);
  }
  return out;
};

// What the owner wants to know at a glance: how much, on what, which truck, to whom, what to check.
export default function OwnerExpenses({ rows, label, prev, prevLabel, months, perDay, onCat, onTruck, onPerson, onPayer, onMonth, onEdit }) {
  const total = sumAmount(rows);
  const cats = groupSum(rows, (r) => r.category);
  const trucks = groupSum(rows.filter((r) => r.vehicle_no), (r) => r.vehicle_no);
  const people = groupSum(rows, (r) => r.paid_to);
  const payers = groupSum(rows, (r) => r.paid_by);
  const checks = expenseChecks(rows);
  // The red tile counts the odd ones; a missing bill or truck is only listed below.
  const odd = new Set(checks.filter((c) => !["bill", "truck"].includes(c.key)).flatMap((c) => c.rows.map((r) => r.id)));
  const inCats = (list) => sumAmount(rows.filter((r) => list.includes(r.category)));
  const onTrucks = inCats(TRUCK_CATS);
  const onPeople = inCats(PEOPLE_CATS);
  const before = Object.fromEntries((prev?.cats || []).map((c) => [c.category, c.total]));
  const change = prev?.total ? ((total - prev.total) / prev.total) * 100 : null;
  const lately = allMonths(months).slice(-12);

  if (!rows.length)
    return <p className="rounded-lg border border-dashed border-hairline bg-white py-12 text-center text-[14px] text-ink-mute">No expenses in {label}. Pick another month above.</p>;

  return (
    <div className="space-y-4">
      <section className="rounded-2xl p-5 md:p-7 text-white bg-gradient-to-br from-[#0b4f63] via-[#1d4ed8] to-[#6d28d9] shadow-lg">
        <p className="text-[13.5px] font-semibold text-white/90">You spent in {label}</p>
        <p className="text-[36px] md:text-[50px] font-extrabold leading-tight tracking-tight">{rupees(total)}</p>
        <div className="mt-2 flex flex-wrap gap-2 text-[13px] font-semibold">
          {change != null && (
            <span className="inline-flex items-center gap-1 rounded-[999px] bg-white px-3 py-1 text-ink-secondary">
              {change > 0 ? <ArrowUpRight className="w-4 h-4 text-[#b91c1c]" /> : <ArrowDownRight className="w-4 h-4 text-[#15803d]" />}
              {Math.abs(change).toFixed(0)}% {change > 0 ? "more" : "less"} than {rupees(prev.total)} {prevLabel}
            </span>
          )}
          <span className="rounded-[999px] bg-black/25 px-3 py-1">{rupees(Math.round(perDay))} a day</span>
          <span className="rounded-[999px] bg-black/25 px-3 py-1">{rows.length} payments</span>
        </div>
      </section>

      <section className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <Tile icon={Truck} bg="from-[#c2410c] to-[#9a3412]" label="Running the trucks" value={rupees(onTrucks)} hint={`${pct(onTrucks, total)} · fuel, repair, toll, papers`} />
        <Tile icon={Users} bg="from-[#6d28d9] to-[#4c1d95]" label="Drivers & labour" value={rupees(onPeople)} hint={`${pct(onPeople, total)} · drivers, trips, mathadi`} />
        <Tile icon={HandCoins} bg="from-[#0f766e] to-[#115e59]" label="Office & other" value={rupees(total - onTrucks - onPeople)} hint={`${pct(total - onTrucks - onPeople, total)} · office, personal, other`} />
        <Tile
          icon={odd.size ? ShieldAlert : CheckCircle2}
          bg={odd.size ? "from-[#be123c] to-[#881337]" : "from-[#15803d] to-[#166534]"}
          label="Please check"
          value={`${odd.size} payment${odd.size === 1 ? "" : "s"}`}
          hint={odd.size ? "Look odd · tap to see why" : checks.length ? "Bills or trucks missing" : "Nothing looks odd"}
          onClick={checks.length ? () => document.getElementById("owner-checks")?.scrollIntoView({ behavior: "smooth" }) : undefined}
        />
      </section>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4 items-start">
        <div className="space-y-4">
        <Card title="Where the money went" hint="Tap one to see its payments">
          {cats.map((c) => {
            const Icon = ICON[c.key] || CircleHelp;
            const was = before[c.key];
            return (
              <BarRow key={c.key} onClick={() => onCat(c.key)} value={c.total} max={cats[0].total} color={catColor(c.key)} share={pct(c.total, total)}
                icon={<span className="w-9 h-9 rounded-lg flex items-center justify-center text-white shrink-0" style={{ backgroundColor: catColor(c.key) }}><Icon className="w-[18px] h-[18px]" /></span>}
                name={c.key} note={was ? `${rupees(was)} ${prevLabel}` : `${c.count} payment${c.count === 1 ? "" : "s"}`} />
            );
          })}
        </Card>

        <Card title="Who paid it" hint="Tap a name to see the payments">
          {payers.map((p) => (
            <BarRow key={p.key} onClick={() => onPayer(p.key)} value={p.total} max={payers[0].total} color="#0d9488" name={p.key} note={`${p.count} payment${p.count === 1 ? "" : "s"}`} share={pct(p.total, total)} />
          ))}
        </Card>

        {lately.length > 1 && (
          <Card title="Month by month" hint="Tap a month to open it">
            {[...lately].reverse().map((m) => (
              <BarRow key={m.month} onClick={() => onMonth(m.month)} value={m.total} max={Math.max(...lately.map((x) => x.total))} color={label === monthName(m.month, { month: "long", year: "numeric" }) ? "#1d4ed8" : "#93b4f5"} name={monthName(m.month, { month: "short", year: "numeric" })} note={m.count ? `${m.count} payments` : "no entries"} />
            ))}
          </Card>
        )}
        </div>

        <div className="space-y-4">
          <Card title="Costliest trucks" hint="Tap a truck to see its payments">
            {trucks.length ? (
              trucks.slice(0, 7).map((t) => (
                <BarRow key={t.key} onClick={() => onTruck(t.key)} value={t.total} max={trucks[0].total} color="#ea580c" name={<Plate no={t.key} small />} note={`mostly ${topCat(t)}`} />
              ))
            ) : (
              <p className="px-2 py-4 text-[13px] text-ink-mute">No payment is linked to a truck.</p>
            )}
          </Card>
          <Card title="Who got the most" hint="Tap a name to see the payments">
            {people.slice(0, 7).map((p) => (
              <BarRow key={p.key} onClick={() => onPerson(p.key)} value={p.total} max={people[0].total} color="#7c3aed" name={p.key} note={`${p.count} payment${p.count === 1 ? "" : "s"} · ${topCat(p)}`} />
            ))}
          </Card>
        </div>
      </div>

      <section id="owner-checks" className="scroll-mt-20 rounded-xl border border-[#fecdd3] bg-[#fff1f2] p-4 md:p-5">
        <h2 className="text-[17px] font-bold text-[#881337] flex items-center gap-2"><ShieldAlert className="w-5 h-5" /> Please check these</h2>
        <p className="text-[13px] text-[#9f1239] mb-3">{checks.length ? "They may be fine. Ask for the bill or the reason, then tap a payment to correct it." : "Nothing looks odd in this period."}</p>
        <div className="space-y-2">
          {checks.map((c) => <Check key={c.key} check={c} onEdit={onEdit} />)}
        </div>
      </section>
    </div>
  );
}

const topCat = (g) => Object.entries(g.cats).sort((a, b) => b[1] - a[1])[0][0];

function Tile({ icon: Icon, bg, label, value, hint, onClick }) {
  const Tag = onClick ? "button" : "div";
  return (
    <Tag onClick={onClick} className={`text-left min-w-0 rounded-xl p-4 text-white bg-gradient-to-br ${bg} shadow-md`}>
      <span className="w-9 h-9 rounded-lg bg-white/20 flex items-center justify-center"><Icon className="w-5 h-5" /></span>
      <p className="mt-2.5 text-[12.5px] font-semibold text-white/90">{label}</p>
      <p className="text-[20px] md:text-[25px] font-extrabold leading-tight">{value}</p>
      <p className="text-[12px] text-white/90 mt-0.5">{hint}</p>
    </Tag>
  );
}

function Card({ title, hint, children }) {
  return (
    <section className="bg-surface rounded-xl border border-hairline p-4 shadow-sm">
      <div className="flex items-baseline justify-between gap-2 mb-2">
        <h2 className="text-[16px] font-bold text-ink-secondary">{title}</h2>
        <span className="text-[11.5px] text-ink-mute text-right">{hint}</span>
      </div>
      {children}
    </section>
  );
}

function BarRow({ icon, name, note, value, max, color, share, onClick }) {
  return (
    <button onClick={onClick} className="w-full flex items-center gap-3 rounded-lg px-2 py-1.5 text-left hover:bg-surface-container-low">
      {icon}
      <span className="flex-1 min-w-0">
        <span className="flex items-center justify-between gap-2">
          <span className="text-[13.5px] font-semibold text-ink-secondary truncate">{name}</span>
          <span className="text-[13.5px] font-bold text-ink-secondary whitespace-nowrap">{rupees(value)}</span>
        </span>
        <span className="block h-2 my-1 rounded-[4px] bg-surface-container overflow-hidden">
          <span className="block h-full rounded-[4px]" style={{ width: `${max ? (value / max) * 100 : 0}%`, backgroundColor: color }} />
        </span>
        <span className="flex justify-between gap-2 text-[11.5px] text-ink-mute"><span className="truncate">{note}</span><span>{share}</span></span>
      </span>
    </button>
  );
}

function Check({ check, onEdit }) {
  const [open, setOpen] = useState(false);
  return (
    <div className="rounded-lg border border-[#fecdd3] bg-white overflow-hidden">
      <button onClick={() => setOpen(!open)} aria-expanded={open} className="w-full flex items-center gap-3 px-3.5 py-3 text-left">
        <span className="flex-1 min-w-0">
          <span className="block text-[14px] font-bold text-ink-secondary">{check.title}</span>
          <span className="block text-[12px] text-ink-mute">{check.why}</span>
        </span>
        <span className="text-right shrink-0">
          <span className="block text-[14px] font-bold text-[#9f1239]">{rupees(sumAmount(check.rows))}</span>
          <span className="block text-[11.5px] text-ink-mute">{check.rows.length} payment{check.rows.length === 1 ? "" : "s"}</span>
        </span>
        <ChevronDown className={`w-4 h-4 text-ink-mute shrink-0 transition-transform ${open ? "rotate-180" : ""}`} />
      </button>
      {open && (
        <ul className="border-t border-hairline divide-y divide-hairline">
          {check.rows.map((r) => (
            <li key={r.id}>
              <button onClick={() => onEdit(r)} className="w-full flex items-center gap-3 px-3.5 py-2 text-left hover:bg-surface-container-low">
                <span className="w-14 shrink-0 text-[12px] text-ink-mute">{shortDate(r.exp_date)}</span>
                <span className="flex-1 min-w-0">
                  <span className="block text-[13.5px] font-semibold text-ink-secondary truncate">{r.paid_to}</span>
                  <span className="block text-[12px] text-ink-mute truncate">{r.reason || "no reason"} · by {r.paid_by}</span>
                </span>
                <span className="text-[13.5px] font-bold text-ink-secondary">{rupees(r.amount)}</span>
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
