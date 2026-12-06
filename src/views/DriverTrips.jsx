"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { ArrowLeft, Truck, IndianRupee, Calendar } from "lucide-react";
import { api } from "../lib/api";
import OfficeHeader from "../components/OfficeHeader";

export default function DriverTrips() {
  const [trips, setTrips] = useState([]);
  const [error, setError] = useState("");

  useEffect(() => {
    const month = new Date().toISOString().slice(0, 7);
    api.driver.trips(month).then(setTrips).catch((e) => setError(e.message));
  }, []);

  const total = trips.reduce((s, t) => s + (Number(t.amount) || 0), 0);

  return (
    <div className="flex-1 flex flex-col">
      <OfficeHeader />
      <div className="flex-1 overflow-y-auto p-4 md:px-xxl md:py-xl space-y-5">
        <h1 className="text-[22px] md:text-[26px] font-bold text-ink-secondary tracking-tight">My Trips</h1>

        <div className="grid grid-cols-2 gap-3">
          <div className="bg-white rounded-xl border border-hairline p-4">
            <p className="text-[11px] font-bold uppercase tracking-[0.1em] text-ink-mute">Trips this month</p>
            <p className="text-[28px] font-extrabold text-ink-secondary mt-1">{trips.length}</p>
          </div>
          <div className="bg-white rounded-xl border border-hairline p-4">
            <p className="text-[11px] font-bold uppercase tracking-[0.1em] text-ink-mute">Total freight</p>
            <p className="text-[28px] font-extrabold text-ink-secondary mt-1">{total > 0 ? `₹${total.toLocaleString("en-IN")}` : "—"}</p>
          </div>
        </div>

        {error && <p className="text-error text-sm">{error}</p>}

        {trips.length === 0 ? (
          <p className="text-ink-mute text-sm py-10 text-center">No trips this month yet.</p>
        ) : (
          <ul className="space-y-2">
            {trips.map((t) => (
              <li key={t.id} className="bg-white rounded-lg border border-hairline p-3.5 flex items-center justify-between gap-3">
                <div className="min-w-0">
                  <p className="text-[14px] font-semibold text-ink-secondary">{t.lr_no}</p>
                  <p className="text-[12.5px] text-ink-mute">{t.from_location} → {t.to_location} · {t.lr_date}</p>
                  <p className="text-[11.5px] text-ink-mute mt-0.5">{t.client_name || "—"} · <span className="capitalize">{t.status}</span></p>
                </div>
                <div className="text-right shrink-0">
                  <p className="text-[14px] font-bold text-ink-secondary">{t.amount > 0 ? `₹${Number(t.amount).toLocaleString("en-IN")}` : "—"}</p>
                </div>
              </li>
            ))}
          </ul>
        )}
      </div>
    </div>
  );
}
