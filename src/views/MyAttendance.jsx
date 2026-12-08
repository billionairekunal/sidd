"use client";

import { useEffect, useState } from "react";
import { Camera, CheckCircle2, LogOut, MapPin } from "lucide-react";
import { api } from "../lib/api";
import { useAuth } from "../lib/AuthContext";
import { clock, clock12, hhmmIST, hoursText, judge, minutesIn, monthOf, STATUS } from "../lib/attendance";
import { todayIST } from "../lib/papers";
import { monthLabel } from "../lib/payroll";
import { askConfirm } from "../components/confirm";
import AttendanceMonth, { Stepper, Totals } from "../components/AttendanceMonth";
import LiveCamera from "../components/LiveCamera";
import { loadFace } from "../components/useFaceCheck";
import OfficeHeader from "../components/OfficeHeader";

export const shiftMonth = (month, by) => {
  const [y, m] = month.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1 + by, 1)).toISOString().slice(0, 7);
};

// Office staff on their own phone: check in, check out, and their month.
export default function MyAttendance() {
  const { user } = useAuth();
  const thisMonth = todayIST().slice(0, 7);
  const [month, setMonth] = useState(thisMonth);
  const [data, setData] = useState(null);
  const [error, setError] = useState("");
  const [camera, setCamera] = useState(null); // "in" | "out"
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState("");
  const [tick, setTick] = useState(0);

  useEffect(() => {
    let stale = false;
    setError("");
    api.attendance.mine(month).then((d) => !stale && setData({ ...d, month })).catch((e) => !stale && setError(e.message));
    return () => {
      stale = true;
    };
  }, [month, tick]);

  // The app stays open on a phone for days: coming back to it must show the new day.
  useEffect(() => {
    const back = () => document.visibilityState === "visible" && setTick((n) => n + 1);
    document.addEventListener("visibilitychange", back);
    return () => document.removeEventListener("visibilitychange", back);
  }, []);

  // Face check files load while the person reads the screen.
  const hasFace = !!data?.person.face_on;
  useEffect(() => {
    if (hasFace) loadFace().catch(() => {});
  }, [hasFace]);

  async function checkOut() {
    const { end } = data.rules;
    if (hhmmIST() < end && !(await askConfirm(`The office closes at ${clock12(end)}. Check out now?`, { okLabel: "Check out", danger: false }))) return;
    setCamera("out");
  }

  async function shot(p) {
    const action = camera;
    setCamera(null);
    setBusy(true);
    setProblem("");
    try {
      await api.attendance.check({ action, ...p });
      navigator.vibrate?.(80);
    } catch (e) {
      setProblem(e.message);
    }
    setTick((n) => n + 1);
    setBusy(false);
  }

  const row = data?.todayRow;
  const places = data?.rules.places || [];
  const big = "mt-4 w-full h-14 rounded-2xl bg-white text-ink-secondary text-[17px] font-extrabold inline-flex items-center justify-center gap-2 disabled:opacity-60 active:scale-[0.98] transition";
  const view = data && monthOf(data.person, data.rows, data.month, data.rules, data.now);

  return (
    <div className="flex-1 flex flex-col">
      <OfficeHeader />
      <div className="flex-1 p-4 md:px-xxl md:py-xl space-y-4 w-full max-w-xl">
        <div>
          <h1 className="text-[22px] md:text-[26px] font-bold text-ink-secondary tracking-tight">Hello, {user?.name?.split(" ")[0]}</h1>
          <p className="text-[14px] text-ink-mute">{new Date().toLocaleDateString("en-IN", { timeZone: "Asia/Kolkata", weekday: "long", day: "numeric", month: "long" })}</p>
        </div>
        {error && <p className="text-error text-sm">{error}</p>}
        {!data ? (
          !error && <p className="text-ink-mute text-sm py-10 text-center">Loading…</p>
        ) : (
          <>
            <section className={`rounded-2xl p-5 text-white bg-gradient-to-br ${row?.in_at ? "from-[#064e3b] to-[#047857]" : "from-[#0f2a35] to-primary"}`}>
              {!row?.in_at ? (
                <>
                  <p className="text-[24px] font-extrabold leading-tight">Not checked in yet</p>
                  <p className="mt-1 text-[14px] text-white/90">Office time {clock12(data.rules.start)} to {clock12(data.rules.end)}. Late after {clock12(data.rules.late)}.</p>
                  <button onClick={() => setCamera("in")} disabled={busy || !places.length} className={big}><Camera className="w-5 h-5" /> {busy ? "Saving…" : "Check in"}</button>
                </>
              ) : (
                <>
                  <p className="text-[24px] font-extrabold leading-tight flex items-center gap-2"><CheckCircle2 className="w-6 h-6 shrink-0" /> {row.out_at ? `Checked out, ${clock(row.out_at)}` : `Checked in, ${clock(row.in_at)}`}</p>
                  <p className="mt-1 text-[14px] text-white/90">
                    {row.out_at ? `Came ${clock(row.in_at)} · ${hoursText(minutesIn(row))} today` : row.in_place}
                    {row.late && " · Late"}
                  </p>
                  {row.out_at ? (
                    <button onClick={checkOut} disabled={busy} className="mt-4 h-11 px-4 rounded-xl bg-white/15 text-[14px] font-semibold disabled:opacity-60">{busy ? "Saving…" : "Came back? Check out again"}</button>
                  ) : (
                    <button onClick={checkOut} disabled={busy} className={big}><LogOut className="w-5 h-5" /> {busy ? "Saving…" : "Check out"}</button>
                  )}
                </>
              )}
              {row?.mark && <p className="mt-3 text-[14px] font-semibold">The office marked today: {STATUS[row.mark].label}</p>}
            </section>
            {!places.length && <p className="rounded-xl bg-amber-50 border border-amber-200 p-3 text-[14px] text-amber-900">The office location is not set yet. Please tell the Office Admin.</p>}
            {problem && <p role="alert" className="rounded-xl bg-red-50 border border-red-200 p-3 text-[14px] font-semibold text-red-800">Not saved. {problem}</p>}
            {places.length > 0 && !row?.out_at && (
              <p className="text-[13px] text-ink-mute flex items-start gap-1.5"><MapPin className="w-4 h-4 mt-0.5 shrink-0" /> Be at the office, keep location on, and {hasFace ? "show your face." : "take a selfie."}</p>
            )}

            <section className="bg-white rounded-2xl border border-hairline p-4 space-y-4">
              <Stepper label={monthLabel(month)} onPrev={() => setMonth(shiftMonth(month, -1))} onNext={() => setMonth(shiftMonth(month, 1))} nextOff={month >= thisMonth} />
              {data.month === month && (
                <>
                  <Totals total={view.total} />
                  <AttendanceMonth days={view.days} today={data.now.today} />
                  <p className="text-[12px] text-ink-mute">P present · L late · H half day · A absent · Lv leave · ? no check-out. Something wrong? Tell the office.</p>
                </>
              )}
            </section>
          </>
        )}
      </div>
      {camera && (
        <LiveCamera
          selfie
          face={hasFace}
          title={`${camera === "in" ? "Check in" : "Check out"}: ${hasFace ? "show your face" : "take a selfie"}`}
          hint="Show your face clearly"
          label={user?.name}
          judge={(spot) => judge(spot, places)}
          onShot={shot}
          onClose={() => setCamera(null)}
        />
      )}
    </div>
  );
}
