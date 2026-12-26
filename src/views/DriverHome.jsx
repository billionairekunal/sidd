"use client";

import { useEffect, useState, useMemo } from "react";
import { useRouter } from "next/navigation";
import {
  LayoutDashboard, Truck as TruckIcon, Fuel, Wrench, Milestone, ClipboardList,
  ArrowRight, Camera, FileText, AlertTriangle, CheckCircle2, Receipt, IndianRupee,
} from "lucide-react";
import { api, swr } from "../lib/api";
import Skeleton from "../components/Skeleton";
import OfficeHeader from "../components/OfficeHeader";
import { rupees } from "./DriverSalary";
import { todayIST } from "../lib/papers";
import { isCng } from "../lib/diesel";
import DieselCard from "../components/DieselCard";

export default function DriverHome() {
  const router = useRouter();
  const [data, setData] = useState(null);
  const [error, setError] = useState("");

  const [salary, setSalary] = useState(null);
  useEffect(() => { api.driver.salary(todayIST().slice(0, 7)).then(setSalary).catch(() => {}); }, []);
  useEffect(() => { swr(() => api.driver.me(), setData).catch((e) => setError(e.message)); }, []);

  if (!data) return <div className="flex-1 p-lg">{error ? <p className="text-ink-mute text-center">{error}</p> : <Skeleton rows={5} />}</div>;
  if (!data.vehicle) return <NoTruck />;

  const { vehicle, km, parts } = data;
  const dueParts = parts.filter((p) => p.status === "due");
  const soonParts = parts.filter((p) => p.status === "soon");
  const month = new Date().toISOString().slice(0, 7);

  return (
    <div className="flex-1 flex flex-col">
      <OfficeHeader />
      <div className="flex-1 overflow-y-auto p-4 md:px-xxl md:py-xl space-y-5">
        <header className="flex items-center gap-4">
          <div className="w-14 h-14 rounded-2xl bg-gradient-to-br from-[#0f2a35] to-primary text-white flex items-center justify-center text-xl font-bold shadow-lg">
            {vehicle.driver_name?.[0] || "D"}
          </div>
          <div>
            <h1 className="text-[22px] md:text-[26px] font-bold text-ink-secondary tracking-tight">Good morning</h1>
            <p className="text-[14px] text-ink-mute">{vehicle.driver_name} · <span className="font-semibold text-ink-secondary">{vehicle.vehicle_no}</span></p>
            <p className="text-[12.5px] text-ink-mute">{vehicle.category === "local" ? "Local" : "Line"} {vehicle.fuel_type && `· ${vehicle.fuel_type}`}</p>
          </div>
        </header>

        <DieselCard />

        {/* Action buttons */}
        <div className="grid grid-cols-3 gap-3">
          <button onClick={() => router.push("/driver/fuel")} className="rounded-2xl border border-hairline bg-white p-4 flex flex-col items-center gap-2 active:scale-[0.97] transition">
            <span className={`w-12 h-12 rounded-xl ${isCng(vehicle) ? "bg-emerald-50 text-emerald-600" : "bg-orange-50 text-orange-600"} flex items-center justify-center`}><Fuel className="w-6 h-6" /></span>
            <span className="text-[13px] font-semibold text-ink-secondary text-center">{isCng(vehicle) ? "CNG" : "Fuel"}<br/>Receipt</span>
          </button>
          <button onClick={() => router.push("/driver/maintenance")} className="rounded-2xl border border-hairline bg-white p-4 flex flex-col items-center gap-2 active:scale-[0.97] transition">
            <span className="w-12 h-12 rounded-xl bg-purple-50 text-purple-600 flex items-center justify-center"><Wrench className="w-6 h-6" /></span>
            <span className="text-[13px] font-semibold text-ink-secondary text-center">Repair<br/>&amp; Parts</span>
          </button>
          <button onClick={() => router.push("/driver/km")} className="rounded-2xl border border-hairline bg-white p-4 flex flex-col items-center gap-2 active:scale-[0.97] transition">
            <span className="w-12 h-12 rounded-xl bg-teal-50 text-teal-600 flex items-center justify-center"><Milestone className="w-6 h-6" /></span>
            <span className="text-[13px] font-semibold text-ink-secondary text-center">Daily<br/>KM</span>
          </button>
        </div>

        {/* KM card */}
        <section className="bg-white rounded-xl border border-hairline p-4">
          <div className="flex items-center justify-between">
            <div>
              <p className="text-[11px] font-bold uppercase tracking-[0.1em] text-ink-mute">Current KM</p>
              <p className="text-[32px] font-extrabold text-ink-secondary leading-none mt-1">{km?.km_reading?.toLocaleString("en-IN") || "—"}</p>
              <p className="text-[12px] text-ink-mute mt-1">Updated {km?.reading_date || "never"}</p>
            </div>
            <button onClick={() => router.push("/driver/km")} className="h-10 px-4 rounded-xl bg-primary text-white text-[13px] font-semibold flex items-center gap-1.5">
              <Camera className="w-4 h-4" /> Update
            </button>
          </div>
        </section>

        {/* Parts needing attention */}
        {(dueParts.length > 0 || soonParts.length > 0) && (
          <section className="space-y-2">
            <h2 className="text-[15px] font-bold text-ink-secondary flex items-center gap-2">
              <AlertTriangle className="w-4 h-4 text-amber-500" /> Parts to check
            </h2>
            {dueParts.map((p) => (
              <div key={p.id} className="rounded-lg border border-[#f5c2c2] bg-[#fdf3f3] px-4 py-3 flex items-center justify-between">
                <div>
                  <p className="text-[14px] font-semibold text-[#991b1b]">{p.name}</p>
                  <p className="text-[11.5px] text-ink-mute">
                    {p.remaining <= 0 ? `${Math.abs(p.remaining).toLocaleString("en-IN")} km overdue` : `${p.remaining?.toLocaleString("en-IN")} km left`}
                    {p.lastChange && ` · last: ${p.lastChange.changed_date}`}
                  </p>
                </div>
                <button onClick={() => router.push("/driver/maintenance")} className="h-8 px-3 rounded-md bg-white border border-[#f5c2c2] text-[#b91c1c] text-[12px] font-semibold">Report</button>
              </div>
            ))}
            {soonParts.map((p) => (
              <div key={p.id} className="rounded-lg border border-[#f3df9c] bg-[#fffbec] px-4 py-3 flex items-center justify-between">
                <div>
                  <p className="text-[14px] font-semibold text-[#a16207]">{p.name}</p>
                  <p className="text-[11.5px] text-ink-mute">{p.remaining?.toLocaleString("en-IN")} km left · change every {p.change_km.toLocaleString("en-IN")} km</p>
                </div>
                <span className="text-[11px] rounded-[999px] px-2 py-0.5 font-semibold bg-[#fff7df] text-[#a16207] border border-[#f3df9c]">Soon</span>
              </div>
            ))}
          </section>
        )}

        {dueParts.length === 0 && soonParts.length === 0 && (
          <div className="flex items-center gap-2 rounded-lg border border-emerald-200 bg-emerald-50 px-4 py-3 text-emerald-800 text-[13px]">
            <CheckCircle2 className="w-4 h-4" /> All parts are within service interval.
          </div>
        )}

        {/* Quick links */}
        <section className="grid grid-cols-2 gap-3">
          <button onClick={() => router.push("/driver/trips")} className="rounded-xl border border-hairline bg-white p-4 flex items-center gap-3 active:scale-[0.97] transition">
            <TruckIcon className="w-5 h-5 text-primary" />
            <span className="text-[14px] font-semibold text-ink-secondary">My Trips</span>
          </button>
          <button onClick={() => router.push("/driver/logs")} className="rounded-xl border border-hairline bg-white p-4 flex items-center gap-3 active:scale-[0.97] transition">
            <ClipboardList className="w-5 h-5 text-primary" />
            <span className="text-[14px] font-semibold text-ink-secondary">History</span>
          </button>
        </section>

        <button onClick={() => router.push("/driver/salary")} className="w-full rounded-xl border border-hairline bg-white p-4 flex items-center gap-3 text-left active:scale-[0.98] transition">
          <span className="w-11 h-11 rounded-xl bg-emerald-50 text-emerald-600 flex items-center justify-center"><IndianRupee className="w-5 h-5" /></span>
          <span className="flex-1">
            <span className="block text-[14px] font-semibold text-ink-secondary">My Salary</span>
            <span className="block text-[12px] text-ink-mute">This month{salary && (salary.paidOn ? " · Paid" : " · Not paid yet")}</span>
          </span>
          <span className="text-[18px] font-extrabold text-ink-secondary">{salary ? rupees(salary.net) : ""}</span>
          <ArrowRight className="w-4 h-4 text-ink-mute" />
        </button>
      </div>
    </div>
  );
}

function NoTruck() {
  return (
    <div className="flex-1 flex flex-col items-center justify-center px-8 text-center gap-3">
      <div className="w-16 h-16 rounded-2xl bg-amber-50 text-amber-600 flex items-center justify-center"><TruckIcon className="w-7 h-7" /></div>
      <p className="text-[18px] font-bold text-ink-secondary">No truck assigned yet</p>
      <p className="text-[13.5px] text-ink-mute">Tell the office to assign a truck to your account.</p>
    </div>
  );
}
