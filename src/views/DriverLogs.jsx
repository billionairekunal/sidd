"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { ArrowLeft, Fuel, Wrench, Milestone, Image as ImageIcon } from "lucide-react";
import { api } from "../lib/api";
import { fuelQty, isCng } from "../lib/diesel";
import OfficeHeader from "../components/OfficeHeader";
import LogPhoto from "../components/LogPhoto";
import ClaimLine from "../components/ClaimLine";

const ICONS = { fuel: Fuel, maintenance: Wrench, km: Milestone };
const LABELS = { fuel: "Fuel Receipt", maintenance: "Part Change", km: "KM Reading" };

export default function DriverLogs() {
  const [logs, setLogs] = useState({ fuel: [], maintenance: [], km: [] });
  const [claims, setClaims] = useState([]);
  const [error, setError] = useState("");

  useEffect(() => {
    api.driver.logs().then(setLogs).catch((e) => setError(e.message));
    api.driver.claims().then((d) => setClaims(d.claims)).catch((e) => setError(e.message));
  }, []);

  const all = [
    ...logs.fuel.map((r) => ({ ...r, kind: "fuel", label: "Fuel", when: r.logged_date })),
    ...logs.maintenance.map((r) => ({ ...r, kind: "maintenance", label: LABELS[r.part_name] || "Part", when: r.changed_date })),
    ...logs.km.map((r) => ({ ...r, kind: "km", when: r.reading_date })),
    ...claims.map((c) => ({ claim: c, when: c.spent_on })),
  ].sort((a, b) => b.when.localeCompare(a.when));

  return (
    <div className="flex-1 flex flex-col">
      <OfficeHeader />
      <div className="flex-1 overflow-y-auto p-4 md:px-xxl md:py-xl space-y-5">
        <h1 className="text-[22px] md:text-[26px] font-bold text-ink-secondary tracking-tight">History</h1>
        {error && <p className="text-error text-sm">{error}</p>}
        {all.length === 0 ? (
          <p className="text-ink-mute text-sm py-10 text-center">No submissions yet.</p>
        ) : (
          <ul className="space-y-2">
            {all.map((r) => {
              if (r.claim) return <li key={`claim_${r.claim.id}`} className="bg-white rounded-lg border border-hairline px-3.5"><ul><ClaimLine c={r.claim} /></ul></li>;
              const Icon = ICONS[r.kind] || ImageIcon;
              return (
                <li key={`${r.kind}_${r.id}`} className="bg-white rounded-lg border border-hairline p-3.5 flex gap-3">
                  <span className="w-10 h-10 rounded-xl bg-surface-container flex items-center justify-center shrink-0 text-ink-mute"><Icon className="w-5 h-5" /></span>
                  <div className="min-w-0 flex-1">
                    <p className="text-[14px] font-semibold text-ink-secondary">{r.kind === "maintenance" ? r.part_name : isCng(r) ? "CNG Receipt" : LABELS[r.kind]}</p>
                    <p className="text-[12.5px] text-ink-mute">{r.when} {r.kind === "fuel" && r.litres && `· ${fuelQty(r)}`} {r.kind === "fuel" && r.amount && `· ₹${Number(r.amount).toLocaleString("en-IN")}`} {r.kind === "maintenance" && r.km_at_change && `· ${Number(r.km_at_change).toLocaleString("en-IN")} km`} {r.kind === "km" && `· ${Number(r.km_reading).toLocaleString("en-IN")} km`} {r.tyre_no && `· ${r.tyre_no}`}</p>
                    {r.driver_note && <p className="text-[12px] text-ink-mute mt-0.5">{r.driver_note}</p>}
                  </div>
                  {r.has_photo && <LogPhoto kind={r.kind} id={r.id} />}
                </li>
              );
            })}
          </ul>
        )}
      </div>
    </div>
  );
}
