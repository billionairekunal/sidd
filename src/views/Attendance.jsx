"use client";

import { useEffect, useState } from "react";
import { LocateFixed, Plus, Trash2 } from "lucide-react";
import { api } from "../lib/api";
import { useAuth } from "../lib/AuthContext";
import { clock, hoursText, MARKS, MAX_ACCURACY, minutesIn, monthOf, STATUS } from "../lib/attendance";
import { fmtDate, todayIST } from "../lib/papers";
import { monthLabel } from "../lib/payroll";
import AttendanceMonth, { StatusBadge, Stepper, Totals } from "../components/AttendanceMonth";
import { askConfirm } from "../components/confirm";
import LiveCamera from "../components/LiveCamera";
import LogPhoto from "../components/LogPhoto";
import OfficeHeader from "../components/OfficeHeader";
import { Modal } from "./Fleet";
import { shiftMonth } from "./MyAttendance";

const small = "h-10 px-3 rounded-lg border border-hairline bg-white text-[13px] font-semibold text-ink-secondary";
const primary = "h-11 px-5 rounded-lg bg-primary text-white text-[14px] font-semibold disabled:opacity-50";
const shiftDay = (day, by) => new Date(Date.parse(day) + by * 864e5).toISOString().slice(0, 10);

// Office: who came today, everyone's month, and the office circle and timings.
export default function Attendance() {
  const { user } = useAuth();
  const [tab, setTab] = useState("day");
  const [day, setDay] = useState(todayIST());
  const [data, setData] = useState(null);
  const [error, setError] = useState("");
  const [fix, setFix] = useState(null); // { person, day }
  const [openId, setOpenId] = useState(null); // whose calendar is open
  const [tick, setTick] = useState(0);
  const month = day.slice(0, 7);

  useEffect(() => {
    let stale = false;
    setError("");
    api.attendance.list(month).then((d) => !stale && setData({ ...d, month })).catch((e) => !stale && setError(e.message));
    return () => {
      stale = true;
    };
  }, [month, tick]);

  const ready = data?.month === month;
  const people = ready ? data.people.map((p) => ({ ...p, ...monthOf(p, data.rows, month, data.rules, data.now) })) : [];
  const toFix = people.flatMap((p) => p.days.filter((d) => d.status === "fix").map((d) => ({ person: p, day: d.day })));
  const open = people.find((p) => p.id === openId);
  const owner = user?.role === "owner";

  return (
    <div className="flex-1 flex flex-col min-w-0">
      <OfficeHeader />
      <div className="p-4 md:px-xxl md:py-xl space-y-5">
        <header>
          <h1 className="text-[26px] font-bold text-ink-secondary">Attendance</h1>
          <p className="text-[14px] text-ink-mute">Office staff check in from their phone, only at the office. Salary is not changed.</p>
        </header>
        <nav className="flex gap-6 border-b border-hairline">
          {[["day", "Day"], ["month", "Month"], ["faces", "Faces"], ["rules", "Settings"]].map(([k, label]) => (
            <button key={k} onClick={() => setTab(k)} aria-pressed={tab === k} className={`h-11 -mb-px border-b-2 text-[14.5px] font-semibold ${tab === k ? "border-primary text-ink-secondary" : "border-transparent text-ink-mute"}`}>{label}</button>
          ))}
        </nav>
        {error && <p className="text-error text-sm">{error}</p>}

        {data && !data.rules.places.length && tab !== "rules" && (
          <div className="max-w-3xl rounded-xl bg-amber-50 border border-amber-200 p-4 flex flex-wrap items-center justify-between gap-3">
            <p className="text-[14px] font-semibold text-amber-900">Set the office location first. Until then, nobody can check in.</p>
            {owner && <button onClick={() => setTab("rules")} className={primary}>Set location</button>}
          </div>
        )}

        {tab === "rules" ? (
          data ? <Settings rules={data.rules} owner={owner} onSaved={() => setTick((n) => n + 1)} /> : <Loading error={error} />
        ) : tab === "faces" ? (
          data ? <Faces people={data.people.filter((p) => p.active)} onChanged={() => setTick((n) => n + 1)} /> : <Loading error={error} />
        ) : (
          <div className="max-w-3xl space-y-4">
            {tab === "day" ? (
              <Stepper
                onPrev={() => setDay(shiftDay(day, -1))}
                onNext={() => setDay(shiftDay(day, 1))}
                label={<input type="date" aria-label="Day" value={day} onChange={(e) => e.target.value && setDay(e.target.value)} className="input !w-auto font-bold" />}
              />
            ) : (
              <Stepper label={monthLabel(month)} onPrev={() => setDay(`${shiftMonth(month, -1)}-01`)} onNext={() => setDay(`${shiftMonth(month, 1)}-01`)} nextOff={month >= todayIST().slice(0, 7)} />
            )}
            {!ready ? (
              <Loading error={error} />
            ) : !people.length ? (
              <p className="rounded-lg border border-dashed border-hairline bg-white py-6 px-4 text-center text-[13px] text-ink-mute">No office staff yet. Add them in Employees.</p>
            ) : tab === "day" ? (
              <>
                <DayList people={people} day={day} tries={data.tries.filter((t) => t.day === day)} onFix={(person) => setFix({ person, day })} />
                {toFix.length > 0 && (
                  <section className="space-y-2">
                    <h2 className="text-[16px] font-bold text-ink-secondary">Forgot to check out ({toFix.length})</h2>
                    <ul className="bg-white rounded-xl border border-hairline px-4 divide-y divide-hairline">
                      {toFix.map((f) => (
                        <li key={`${f.person.id}-${f.day}`} className="py-3 flex items-center justify-between gap-3">
                          <p className="text-[14.5px] font-semibold text-ink-secondary">{f.person.name} <span className="font-normal text-ink-mute">· {fmtDate(f.day)}</span></p>
                          <button onClick={() => setFix(f)} className={small}>Fix</button>
                        </li>
                      ))}
                    </ul>
                  </section>
                )}
              </>
            ) : (
              people.map((p) => (
                <button key={p.id} onClick={() => setOpenId(p.id)} className="w-full text-left bg-white rounded-xl border border-hairline p-4 space-y-3 hover:border-primary">
                  <Person p={p} />
                  <Totals total={p.total} />
                </button>
              ))
            )}
          </div>
        )}
      </div>

      {open && !fix && (
        <Modal wide title={`${open.name} · ${monthLabel(month)}`} onClose={() => setOpenId(null)}>
          <div className="space-y-4">
            <Totals total={open.total} />
            <AttendanceMonth days={open.days} today={data.now.today} onPick={(d) => setFix({ person: open, day: d })} />
            <p className="text-[12.5px] text-ink-mute">Tap a day to see it or change it.</p>
          </div>
        </Modal>
      )}
      {fix && (
        <FixDay
          person={fix.person}
          day={fix.day}
          info={people.find((p) => p.id === fix.person.id)?.days.find((d) => d.day === fix.day)}
          onClose={() => setFix(null)}
          onSaved={() => {
            setFix(null);
            setTick((n) => n + 1);
          }}
        />
      )}
    </div>
  );
}

const Loading = ({ error }) => (error ? null : <p className="text-ink-mute text-sm py-10 text-center">Loading…</p>);

const Person = ({ p }) => (
  <span className="flex items-center gap-3 min-w-0">
    {p.avatar ? <img src={p.avatar} alt="" className="w-11 h-11 rounded-[999px] object-cover shrink-0" /> : <span className="w-11 h-11 rounded-[999px] bg-primary-container text-primary-deep flex items-center justify-center font-bold shrink-0">{p.name[0]}</span>}
    <span className="min-w-0">
      <span className="block text-[15.5px] font-bold text-ink-secondary truncate">{p.name}</span>
      {!p.has_login && <span className="block text-[12.5px] font-semibold text-[#b45309]">No login. Make one in Employees</span>}
    </span>
  </span>
);

// "9:32 AM to 6:40 PM · 9h 8m", with the selfies.
function Times({ row }) {
  if (!row?.in_at && !row?.mark) return null;
  const min = minutesIn(row);
  return (
    <div className="text-[13px] text-[#46525c] space-y-2">
      {row.in_at && (
        <>
          <p>
            <b>{clock(row.in_at)}</b> to <b>{row.out_at ? clock(row.out_at) : "—"}</b>
            {min != null && ` · ${hoursText(min)}`}
            {row.late && <span className="font-bold text-amber-800"> · Late</span>}
            <span className="text-ink-mute"> · {row.in_metres} m from {row.in_place}</span>
            {row.in_face != null && <span className="font-semibold text-emerald-700"> · Face matched</span>}
          </p>
          <div className="flex flex-wrap gap-2">
            <LogPhoto kind="in" id={row.id} label="In selfie" load={api.attendance.photo} />
            {row.out_at && <LogPhoto kind="out" id={row.id} label="Out selfie" load={api.attendance.photo} />}
          </div>
        </>
      )}
      {row.mark && <p>Marked by {row.marked_by || "office"}: {row.note}</p>}
    </div>
  );
}

function DayList({ people, day, tries, onFix }) {
  const list = people.map((p) => ({ p, ...p.days.find((d) => d.day === day) }));
  const count = (...s) => list.filter((x) => s.includes(x.status)).length;
  const tiles = [
    ["Came", count("in", "present", "late", "half", "fix"), STATUS.present.tone],
    ["Late", list.filter((x) => x.row?.late && !x.row.mark).length, STATUS.late.tone],
    ["Not yet", count("wait"), STATUS.wait.tone],
    ["Absent", count("absent"), STATUS.absent.tone],
    ["Leave", count("leave"), STATUS.leave.tone],
  ];
  return (
    <>
      <dl className="grid grid-cols-5 gap-2">
        {tiles.map(([label, n, tone]) => (
          <div key={label} className={`rounded-xl py-3 text-center ${n ? tone : "bg-white border border-hairline text-ink-mute"}`}>
            <dd className="text-[22px] font-extrabold leading-tight">{n}</dd>
            <dt className="text-[12px] font-semibold">{label}</dt>
          </div>
        ))}
      </dl>
      <ul className="bg-white rounded-xl border border-hairline px-4 divide-y divide-hairline">
        {list.map(({ p, row, status }) => (
          <li key={p.id} className="py-3.5 space-y-2.5">
            <div className="flex items-center justify-between gap-3">
              <Person p={p} />
              <StatusBadge status={status} />
            </div>
            <div className="flex flex-wrap items-end justify-between gap-2 sm:pl-14">
              <div className="flex-1 min-w-[200px] space-y-2">
                <Times row={row} />
                {tries.filter((t) => t.payee_id === p.id).map((t) => (
                  <div key={t.id} className="flex flex-wrap items-center gap-2 text-[13px] font-semibold text-red-800">
                    Face did not match, {clock(t.at)} <LogPhoto kind="try" id={t.id} label="Photo" load={api.attendance.photo} />
                  </div>
                ))}
              </div>
              <button onClick={() => onFix(p)} className={small}>Change</button>
            </div>
          </li>
        ))}
      </ul>
    </>
  );
}

function FixDay({ person, day, info, onClose, onSaved }) {
  const row = info?.row;
  const [mark, setMark] = useState(row?.mark || "");
  const [note, setNote] = useState(row?.note || "");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const coming = day > todayIST();
  async function save(value) {
    setBusy(true);
    setError("");
    try {
      await api.attendance.mark({ payee_id: person.id, day, mark: value, note });
      onSaved();
    } catch (e) {
      setError(e.message);
      setBusy(false);
    }
  }
  return (
    <Modal title={`${person.name} · ${fmtDate(day)}`} onClose={onClose}>
      <form onSubmit={(e) => (e.preventDefault(), save(mark))} className="space-y-4">
        {info && <p className="flex items-center gap-2 text-[14px] text-ink-mute">Now: <StatusBadge status={info.status} /></p>}
        <Times row={row} />
        <div className="grid grid-cols-2 gap-2">
          {MARKS.map((m) => (
            <button key={m} type="button" disabled={coming && m !== "leave"} aria-pressed={mark === m} onClick={() => setMark(m)} className={`h-12 rounded-lg border-2 text-[14.5px] font-bold disabled:opacity-40 ${mark === m ? `border-primary ${STATUS[m].tone}` : "border-hairline bg-white text-ink-secondary"}`}>{STATUS[m].label}</button>
          ))}
        </div>
        <label className="block text-[13px] font-semibold text-ink-secondary">
          Reason
          <input className="input mt-1.5 !text-[16px] font-normal" value={note} maxLength={120} onChange={(e) => setNote(e.target.value)} placeholder="For example: phone was dead" />
        </label>
        {error && <p className="text-error text-sm">{error}</p>}
        <button disabled={busy || !mark || !note.trim()} className={`${primary} w-full !h-12`}>{busy ? "Saving…" : "Save"}</button>
        {row?.mark && <button type="button" disabled={busy} onClick={() => save(null)} className={`${small} w-full !h-11`}>Remove this change</button>}
      </form>
    </Modal>
  );
}

// ---------- Faces ----------

// Each person's face is saved once; from then on only that face can check them in.
function Faces({ people, onChanged }) {
  const [ask, setAsk] = useState(null); // person: asking for agreement
  const [agreed, setAgreed] = useState(false);
  const [camera, setCamera] = useState(null); // person in front of the camera
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState(null); // { ok, text }

  async function run(fn, text) {
    setBusy(true);
    setMsg(null);
    try {
      await fn();
      setMsg({ ok: true, text });
      onChanged();
    } catch (e) {
      setMsg({ text: e.message });
    }
    setBusy(false);
  }
  function shot({ photo, face }) {
    const p = camera;
    setCamera(null);
    run(() => api.attendance.saveFace({ payee_id: p.id, face, photo, agreed: true }), `${p.name}'s face is saved`);
  }

  return (
    <div className="max-w-3xl space-y-4">
      <p className="text-[14px] text-[#46525c]">Save each person's face once, in good light. After that, only that face can check them in or out. People without a saved face use a normal selfie.</p>
      {msg && <p role="status" className={`rounded-xl border p-3 text-[14px] font-semibold ${msg.ok ? "bg-emerald-50 border-emerald-200 text-emerald-900" : "bg-red-50 border-red-200 text-red-800"}`}>{msg.text}</p>}
      {!people.length && <p className="text-[13px] text-ink-mute">No office staff yet. Add them in Employees.</p>}
      <ul className="bg-white rounded-xl border border-hairline px-4 divide-y divide-hairline">
        {people.map((p) => (
          <li key={p.id} className="py-3.5 space-y-2.5">
            <div className="flex items-center justify-between gap-3">
              <Person p={p} />
              {p.face_on ? <span className="text-right text-[12.5px] font-bold text-emerald-700">Face saved<span className="block font-normal text-ink-mute">{fmtDate(p.face_on)}</span></span> : <span className="text-[12.5px] font-semibold text-[#b45309] whitespace-nowrap">Not saved</span>}
            </div>
            <div className="flex flex-wrap gap-2 sm:pl-14">
              <button disabled={busy} onClick={() => (setAgreed(false), setMsg(null), setAsk(p))} className={p.face_on ? small : primary}>{p.face_on ? "Save again" : "Save face"}</button>
              {p.face_on && <LogPhoto key={p.face_on} kind="face" id={p.id} label="Photo" load={api.attendance.photo} />}
              {p.face_on && <button disabled={busy} onClick={async () => (await askConfirm(`Remove ${p.name}'s saved face? They will check in with a normal selfie.`, { okLabel: "Remove" })) && run(() => api.attendance.removeFace(p.id), "Face removed")} className={small}>Remove</button>}
            </div>
          </li>
        ))}
      </ul>
      {ask && (
        <Modal title={`Save ${ask.name}'s face`} onClose={() => setAsk(null)}>
          <div className="space-y-4">
            <p className="text-[14px] text-[#46525c]">{ask.name} stands in front of the camera, looks straight, turns the head when asked, and looks straight again. The photo is taken by itself.</p>
            <label className="flex items-start gap-3 text-[14px] font-semibold text-ink-secondary">
              <input type="checkbox" className="mt-1 w-5 h-5" checked={agreed} onChange={(e) => setAgreed(e.target.checked)} />
              {ask.name} agrees that the face is saved and used only for attendance.
            </label>
            <button disabled={!agreed} onClick={() => (setCamera(ask), setAsk(null))} className={`${primary} w-full !h-12`}>Open camera</button>
          </div>
        </Modal>
      )}
      {camera && <LiveCamera selfie face front={false} place={false} title={camera.name} hint="Good light, no mask or sunglasses" label={camera.name} onShot={shot} onClose={() => setCamera(null)} />}
    </div>
  );
}

// ---------- Settings ----------

const DAYS = [[1, "Mon"], [2, "Tue"], [3, "Wed"], [4, "Thu"], [5, "Fri"], [6, "Sat"], [0, "Sun"]];
const Box = ({ title, hint, children }) => (
  <section className="bg-white rounded-xl border border-hairline p-4 space-y-3">
    <div>
      <h2 className="text-[16px] font-bold text-ink-secondary">{title}</h2>
      {hint && <p className="text-[13px] text-ink-mute">{hint}</p>}
    </div>
    {children}
  </section>
);
const Label = ({ text, children }) => <label className="block text-[13px] font-semibold text-ink-secondary">{text}<span className="block mt-1.5 font-normal">{children}</span></label>;

function Settings({ rules, owner, onSaved }) {
  const [v, setV] = useState(() => ({ ...rules, places: rules.places.length ? rules.places : [{ name: "Office", radius: 100 }] }));
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState("");
  const [error, setError] = useState("");
  const set = (patch) => {
    setMsg("");
    setV((old) => ({ ...old, ...patch }));
  };
  const setPlace = (i, patch) => {
    setMsg("");
    setV((old) => ({ ...old, places: old.places.map((p, j) => (j === i ? { ...p, ...patch } : p)) }));
  };
  const setHoliday = (i, patch) => set({ holidays: v.holidays.map((h, j) => (j === i ? { ...h, ...patch } : h)) });

  async function save(e) {
    e.preventDefault();
    setBusy(true);
    setError("");
    try {
      setV(await api.attendance.saveRules(v));
      setMsg("Saved");
      onSaved();
    } catch (err) {
      setError(err.message);
    }
    setBusy(false);
  }

  return (
    <form onSubmit={save} className="max-w-3xl">
      {!owner && <p className="mb-4 rounded-xl bg-amber-50 border border-amber-200 p-3 text-[14px] text-amber-900">Only the Office Admin can change these.</p>}
      <fieldset disabled={!owner} className="space-y-4 min-w-0">
        <Box title="Office location" hint="Stand in the middle of the office with your phone and press Use my location. Then press Save.">
          {v.places.map((p, i) => (
            <Place key={i} p={p} onChange={(patch) => setPlace(i, patch)} onRemove={v.places.length > 1 ? () => set({ places: v.places.filter((_, j) => j !== i) }) : null} />
          ))}
          <button type="button" onClick={() => set({ places: [...v.places, { name: "", radius: 100 }] })} className={`${small} inline-flex items-center gap-1.5`}><Plus className="w-4 h-4" /> Add another office</button>
        </Box>

        <Box title="Office time">
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
            {[["start", "Opens"], ["late", "Late after"], ["end", "Closes"]].map(([k, label]) => (
              <Label key={k} text={label}><input type="time" required className="input !text-[16px]" value={v[k]} onChange={(e) => set({ [k]: e.target.value })} /></Label>
            ))}
            <Label text="Half day under (hours)"><input type="number" required min="1" max="12" step="0.5" className="input !text-[16px]" value={v.half} onChange={(e) => set({ half: e.target.value })} /></Label>
          </div>
          <div>
            <p className="text-[13px] font-semibold text-ink-secondary mb-1.5">Weekly off</p>
            <div className="flex flex-wrap gap-2">
              {DAYS.map(([n, label]) => {
                const on = v.off.includes(n);
                return <button key={n} type="button" aria-pressed={on} onClick={() => set({ off: on ? v.off.filter((x) => x !== n) : [...v.off, n] })} className={`h-11 w-[52px] rounded-lg border-2 text-[13.5px] font-bold ${on ? "border-primary bg-primary-container text-primary-deep" : "border-hairline bg-white text-ink-secondary"}`}>{label}</button>;
              })}
            </div>
          </div>
        </Box>

        <Box title="Holidays" hint="Nobody is marked absent on these days.">
          {v.holidays.map((h, i) => (
            <div key={i} className="flex gap-2">
              <input type="date" required aria-label="Holiday date" className="input !w-[150px] shrink-0" value={h.date} onChange={(e) => setHoliday(i, { date: e.target.value })} />
              <input required aria-label="Holiday name" placeholder="Diwali" maxLength={40} className="input min-w-0" value={h.name} onChange={(e) => setHoliday(i, { name: e.target.value })} />
              <button type="button" aria-label="Remove holiday" onClick={() => set({ holidays: v.holidays.filter((_, j) => j !== i) })} className={`${small} shrink-0`}><Trash2 className="w-4 h-4" /></button>
            </div>
          ))}
          <button type="button" onClick={() => set({ holidays: [...v.holidays, { date: "", name: "" }] })} className={`${small} inline-flex items-center gap-1.5`}><Plus className="w-4 h-4" /> Add holiday</button>
        </Box>

        {error && <p className="text-error text-sm">{error}</p>}
        {owner && (
          <div className="flex items-center gap-3">
            <button disabled={busy} className={`${primary} !h-12 px-8`}>{busy ? "Saving…" : "Save"}</button>
            {msg && <span className="text-[14px] font-semibold text-emerald-700">{msg}</span>}
          </div>
        )}
      </fieldset>
    </form>
  );
}

function Place({ p, onChange, onRemove }) {
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState("");
  const [paste, setPaste] = useState("");
  const isSet = Number.isFinite(p.lat);

  function locate() {
    if (!navigator.geolocation) return setMsg("This device can't give its location. Use your phone.");
    setBusy(true);
    setMsg("");
    navigator.geolocation.getCurrentPosition(
      ({ coords }) => {
        setBusy(false);
        const acc = Math.round(coords.accuracy);
        if (acc > MAX_ACCURACY) return setMsg(`Location is not exact (${acc} metres off). Use your phone, near a window, and try again.`);
        onChange({ lat: coords.latitude, lng: coords.longitude });
        setMsg(`Location found, exact to ${acc} metres. Now press Save.`);
      },
      (e) => {
        setBusy(false);
        setMsg(e.code === 1 ? "Location is blocked. Allow Location for this app in the phone settings." : "Can't find your location. Turn on GPS and try again.");
      },
      { enableHighAccuracy: true, maximumAge: 0, timeout: 30000 }
    );
  }
  function pasted(s) {
    setPaste(s);
    const m = s.match(/(-?\d{1,2}\.\d+)\s*[, ]\s*(-?\d{1,3}\.\d+)/);
    if (m) {
      onChange({ lat: Number(m[1]), lng: Number(m[2]) });
      setMsg("Location set. Check it on the map, then press Save.");
    }
  }

  return (
    <div className="rounded-lg border border-hairline p-3 space-y-3">
      <div className="flex flex-wrap items-end gap-3">
        <div className="flex-1 min-w-[140px]"><Label text="Name"><input required maxLength={40} className="input !text-[16px]" value={p.name} onChange={(e) => onChange({ name: e.target.value })} /></Label></div>
        <Label text="Circle (metres)"><input type="number" required min="30" max="1000" className="input !w-[110px] !text-[16px]" value={p.radius} onChange={(e) => onChange({ radius: e.target.value })} /></Label>
        {onRemove && <button type="button" aria-label="Remove office" onClick={onRemove} className={small}><Trash2 className="w-4 h-4" /></button>}
      </div>
      <div className="flex flex-wrap items-center gap-3">
        <button type="button" onClick={locate} disabled={busy} className={`${primary} inline-flex items-center gap-2`}><LocateFixed className={`w-4 h-4 ${busy ? "animate-pulse" : ""}`} /> {busy ? "Finding…" : "Use my location"}</button>
        {isSet ? <a href={`https://www.google.com/maps?q=${p.lat},${p.lng}`} target="_blank" rel="noreferrer" className="text-[13.5px] font-semibold text-primary underline">See on map</a> : <span className="text-[13.5px] font-semibold text-[#b45309]">Location not set</span>}
      </div>
      {msg && <p className="text-[13px] font-semibold text-ink-secondary">{msg}</p>}
      <details>
        <summary className="cursor-pointer text-[13px] text-ink-mute py-1">Not at the office? Paste it from Google Maps</summary>
        <input aria-label="Location numbers" className="input mt-1" placeholder="18.712345, 73.854321" value={paste} onChange={(e) => pasted(e.target.value)} />
      </details>
    </div>
  );
}
