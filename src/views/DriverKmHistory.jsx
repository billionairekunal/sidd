"use client";

import { useEffect, useState } from "react";
import { api } from "../lib/api";
import { fmtDate } from "../lib/papers";
import OfficeHeader from "../components/OfficeHeader";
import LogPhoto from "../components/LogPhoto";

const km = (n) => `${Number(n).toLocaleString("en-IN")} km`;

export default function DriverKmHistory() {
  const [rows, setRows] = useState(null);
  const [error, setError] = useState("");

  useEffect(() => { api.driver.kmHistory().then(setRows).catch((e) => setError(e.message)); }, []);

  return (
    <div className="flex-1 flex flex-col">
      <OfficeHeader />
      <div className="flex-1 p-4 md:px-xxl md:py-xl space-y-4">
        <h1 className="text-[22px] md:text-[26px] font-bold text-ink-secondary tracking-tight">KM History</h1>
        {error ? (
          <p className="text-error text-sm">{error}</p>
        ) : !rows ? (
          <p className="text-ink-mute text-sm py-10 text-center">Loading…</p>
        ) : !rows.length ? (
          <p className="text-ink-mute text-sm py-10 text-center">No KM readings yet.</p>
        ) : (
          <ul className="space-y-2">
            {rows.map((r) => (
              <li key={r.id} className="bg-white rounded-lg border border-hairline p-3.5 flex items-center justify-between gap-3">
                <div className="min-w-0">
                  <p className="text-[18px] font-bold text-ink-secondary">{km(r.km_reading)}</p>
                  <p className="text-[12.5px] text-ink-mute">
                    {fmtDate(r.reading_date)}
                    {r.added > 0 && <span className="text-emerald-700 font-semibold"> · +{km(r.added)}</span>}
                  </p>
                </div>
                {r.has_photo && <LogPhoto kind="km" id={r.id} />}
              </li>
            ))}
          </ul>
        )}
      </div>
    </div>
  );
}
