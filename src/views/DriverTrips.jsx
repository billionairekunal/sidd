"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { CheckCircle2, Plus, Truck } from "lucide-react";
import { api } from "../lib/api";
import { claimValue, tripDone } from "../lib/claims";
import { rupees } from "../lib/expenses";
import { fmtDate, todayIST } from "../lib/papers";
import { askConfirm } from "../components/confirm";
import ClaimLine from "../components/ClaimLine";
import OfficeHeader from "../components/OfficeHeader";

const sum = (list) => list.reduce((t, c) => t + claimValue(c), 0);

export default function DriverTrips() {
  const router = useRouter();
  const [trips, setTrips] = useState(null);
  const [claims, setClaims] = useState([]);
  const [error, setError] = useState("");

  const load = () =>
    Promise.all([api.driver.trips(todayIST().slice(0, 7)), api.driver.claims()])
      .then(([t, c]) => {
        setTrips(t);
        setClaims(c.claims);
      })
      .catch((e) => setError(e.message));
  useEffect(() => {
    load();
  }, []);

  async function cancel(c) {
    if (!(await askConfirm(`Cancel this ${rupees(c.amount)}? The office will not pay it.`, { okLabel: "Yes, cancel it" }))) return;
    setError("");
    try {
      await api.driver.cancelClaim(c.id);
    } catch (e) {
      setError(e.message);
    }
    load();
  }

  const open = claims.filter((c) => !c.paid_on);
  const approved = sum(open.filter((c) => c.status === "approved"));
  const waiting = sum(open.filter((c) => c.status === "pending"));
  const ids = new Set((trips || []).map((t) => t.id));
  const others = claims.filter((c) => !ids.has(c.lr_id)); // no trip, or an older month's trip

  return (
    <div className="flex-1 flex flex-col">
      <OfficeHeader />
      <div className="flex-1 overflow-y-auto p-4 md:px-xxl md:py-xl space-y-4 w-full max-w-xl">
        <h1 className="text-[22px] md:text-[26px] font-bold text-ink-secondary tracking-tight">My Trips</h1>
        {error && <p className="text-error text-sm">{error}</p>}

        <section className="rounded-2xl p-5 text-white bg-gradient-to-br from-[#0f2a35] to-primary">
          <p className="text-[13px] text-white/75">Advance to receive</p>
          <p className="text-[36px] font-extrabold leading-tight">{rupees(approved)}</p>
          <p className="text-[13px] text-white/85">{waiting > 0 ? `${rupees(waiting)} more waiting for office` : "Money you spent on grease, puncture and emergency"}</p>
          <button onClick={() => router.push("/driver/maintenance?tab=grease")} className="mt-4 h-11 px-4 rounded-xl bg-white text-ink-secondary text-[14px] font-bold inline-flex items-center gap-2">
            <Plus className="w-4 h-4" /> Add money I spent
          </button>
        </section>

        {!trips ? (
          !error && <p className="text-ink-mute text-sm py-10 text-center">Loading…</p>
        ) : (
          <>
            <h2 className="text-[15px] font-bold text-ink-secondary">
              This month: {trips.length} trip{trips.length === 1 ? "" : "s"}
            </h2>
            {trips.map((t) => (
              <Trip key={t.id} t={t} claims={claims.filter((c) => c.lr_id === t.id)} onCancel={cancel} />
            ))}
            {trips.length === 0 && <p className="text-ink-mute text-sm py-4 text-center">No trips this month yet.</p>}
            {others.length > 0 && (
              <section className="bg-white rounded-2xl border border-hairline px-4">
                <h2 className="pt-4 text-[15px] font-bold text-ink-secondary">Older and other spending</h2>
                <ul className="divide-y divide-hairline">
                  {others.map((c) => (
                    <ClaimLine key={c.id} c={c} onCancel={cancel} />
                  ))}
                </ul>
              </section>
            )}
          </>
        )}
      </div>
    </div>
  );
}

function Trip({ t, claims, onCancel }) {
  const done = tripDone(t.status);
  const spent = sum(claims);
  const due = sum(claims.filter((c) => c.status === "approved" && !c.paid_on));
  const paid = sum(claims.filter((c) => c.paid_on));
  const waiting = sum(claims.filter((c) => c.status === "pending"));
  const total = t.pay + t.given + spent;
  return (
    <section className={`rounded-2xl border bg-white px-4 ${done && spent ? "border-emerald-400" : "border-hairline"}`}>
      <div className="flex items-start gap-3 py-4">
        <span className={`w-10 h-10 rounded-xl flex items-center justify-center shrink-0 ${done ? "bg-emerald-50 text-emerald-600" : "bg-surface-container text-primary"}`}>
          {done ? <CheckCircle2 className="w-5 h-5" /> : <Truck className="w-5 h-5" />}
        </span>
        <div className="flex-1 min-w-0">
          <p className="text-[15px] font-bold text-ink-secondary">{t.from_location} → {t.to_location}</p>
          <p className="text-[12.5px] text-ink-mute">{t.lr_no} · {fmtDate(t.lr_date)} · {done ? "Trip finished" : t.status}</p>
        </div>
      </div>
      {claims.length > 0 && (
        <ul className="border-t border-hairline divide-y divide-hairline">
          {claims.map((c) => (
            <ClaimLine key={c.id} c={c} onCancel={onCancel} />
          ))}
        </ul>
      )}
      {total > 0 && (
        <div className="border-t border-hairline py-3 space-y-1.5 text-[14px] text-[#46525c]">
          {t.pay > 0 && <Money label="Trip pay (comes with salary)" value={t.pay} />}
          {t.given > 0 && <Money label="Trip money already given" value={t.given} />}
          {spent > 0 && <Money label="Advance (you spent)" value={spent} />}
          <Money label={waiting ? "Trip total (office is checking)" : "Trip total"} value={total} bold />
          {paid > 0 && <p className="text-[13px] font-semibold text-emerald-700">{rupees(paid)} advance paid to you</p>}
          {due > 0 && (
            <p className="text-[13px] font-semibold text-primary">{done ? `Trip finished. You will get ${rupees(due)} advance` : `You will get ${rupees(due)} advance after the trip`}</p>
          )}
        </div>
      )}
    </section>
  );
}

const Money = ({ label, value, bold }) => (
  <p className={`flex justify-between gap-3 ${bold ? "font-bold text-ink-secondary text-[15.5px]" : ""}`}>
    <span>{label}</span>
    <span>{rupees(value)}</span>
  </p>
);
