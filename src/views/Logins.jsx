"use client";

import { useEffect, useMemo, useState } from "react";
import { AlertTriangle, Check, Copy, Eye, EyeOff, KeyRound, Lock, MessageCircle, Search, Truck, UserPlus, Wand2, X } from "lucide-react";
import { api, swr } from "../lib/api";
import { useAuth } from "../lib/AuthContext";
import { kindLabel } from "../lib/payroll";
import OfficeHeader from "../components/OfficeHeader";
import Select from "../components/Select";
import Skeleton from "../components/Skeleton";
import { Modal } from "./Fleet";

const ROLE = { owner: "Office Admin (owner)", creator: "LR Creator", om: "Om Logistic", coil: "Coil truck", receiver: "Receiver", dispatcher: "Office staff · full office", staff: "Office staff · attendance only" };
// Which button to pick on the login page.
const LOGIN_TAB = { transporter: "Transporter", creator: "LR Creator", om: "Om Logistic", coil: "Coil Truck", driver: "Driver Login" };
const groupOf = (r) => (r.role === "coil" ? "coil" : r.kind === "transporter" ? "transporter" : r.kind === "shared" || r.kind === "staff" ? "office" : "driver");
const what = (r) => ROLE[r.role] || (r.kind === "transporter" ? "Transporter" : kindLabel(r.kind));
const needsLogin = (r) => !r.user_id && r.active;
const keyOf = (r) => `${r.kind}-${r.id}`;

// Saved times are UTC text.
const when = (t) => new Date(`${t.replace(" ", "T")}Z`).toLocaleString("en-IN", { timeZone: "Asia/Kolkata", day: "numeric", month: "short", hour: "numeric", minute: "2-digit" });

// Easy to say on the phone and to type: mango4821. Office logins open the money screens, so theirs is longer.
const WORDS = "mango river tiger lotus coral maple cedar amber pearl olive robin panda delta comet ocean solar metro sugar lemon melon tulip eagle zebra honey".split(" ");
const pick = (n) => {
  const top = Math.floor(2 ** 32 / n) * n;
  let x;
  do x = crypto.getRandomValues(new Uint32Array(1))[0];
  while (x >= top);
  return x % n;
};
const makePassword = (office) => `${WORDS[pick(WORDS.length)]}${office ? `-${WORDS[pick(WORDS.length)]}-` : ""}${1000 + pick(9000)}`;

export default function Logins() {
  const { user } = useAuth();
  const owner = user?.role === "owner";
  const [rows, setRows] = useState(null);
  const [error, setError] = useState("");
  const [filter, setFilter] = useState("all");
  const [q, setQ] = useState(() => (typeof window === "undefined" ? "" : new URLSearchParams(window.location.search).get("q") || "")); // ?q= from Coil Trucks
  const [openKey, setOpenKey] = useState(null);

  const load = () => swr(() => api.logins.list(), setRows).catch((e) => setError(e.message));
  useEffect(() => {
    load();
  }, []);

  const all = rows || [];
  const filters = [
    ["all", "All", () => true],
    ...(owner ? [["office", "Office", (r) => groupOf(r) === "office"]] : []),
    ["driver", "Drivers", (r) => groupOf(r) === "driver"],
    ["coil", "Coil trucks", (r) => groupOf(r) === "coil"],
    ["transporter", "Transporters", (r) => groupOf(r) === "transporter"],
    ["none", "No login yet", needsLogin],
  ];
  const starting = all.filter((r) => r.starting);
  const shown = useMemo(() => {
    const t = q.trim().toLowerCase();
    const test = filters.find((f) => f[0] === filter)[2];
    return all.filter((r) => test(r) && (!t || [r.name, r.login_id, r.phone, r.vehicle_no].some((x) => String(x || "").toLowerCase().includes(t))));
  }, [rows, q, filter]); // eslint-disable-line react-hooks/exhaustive-deps
  const open = all.find((r) => keyOf(r) === openKey);

  return (
    <div className="flex-1 flex flex-col">
      <OfficeHeader />
      <div className="px-4 md:px-lg lg:px-xxl py-5 md:py-7 space-y-5 max-w-5xl w-full">
        <header>
          <h1 className="text-[26px] md:text-3xl font-semibold text-ink-secondary">Logins &amp; Passwords</h1>
          <p className="text-[13.5px] text-ink-mute mt-1">
            {owner ? "Everyone who uses the app." : "Drivers, transporters and coil trucks. Other logins are changed by the owner."} New people come here by themselves.
          </p>
        </header>

        {error && <p className="text-error text-sm">{error}</p>}

        {starting.length > 0 && (
          <section className="rounded-xl border-2 border-[#dc2626] bg-[#fef2f2] p-4 space-y-3">
            <p className="flex gap-2 text-[14.5px] font-bold text-[#991b1b]"><AlertTriangle className="w-5 h-5 shrink-0" /> Change {starting.length === 1 ? "this password" : `these ${starting.length} passwords`} now</p>
            <p className="text-[13.5px] text-[#7f1d1d]">They are still the first passwords, which were public on the internet. Anyone could log in with them.</p>
            <div className="flex flex-wrap gap-2">
              {starting.map((r) => (
                <button key={keyOf(r)} onClick={() => setOpenKey(keyOf(r))} className="h-11 px-4 rounded-lg bg-[#dc2626] text-white text-[14px] font-semibold">
                  {what(r)}
                </button>
              ))}
            </div>
          </section>
        )}

        <div className="flex gap-2 overflow-x-auto no-scrollbar -mx-4 px-4 md:mx-0 md:px-0">
          {filters.map(([k, label, test]) => {
            const n = all.filter(test).length;
            return (
              <button
                key={k}
                onClick={() => setFilter(k)}
                aria-pressed={filter === k}
                className={`h-10 px-4 shrink-0 rounded-[999px] border text-[13.5px] font-semibold ${filter === k ? "bg-[#1f2b37] border-[#1f2b37] text-white" : "bg-white border-hairline text-ink-secondary"}`}
              >
                {label} <span className={filter === k ? "text-white/70" : k === "none" && n ? "text-[#b45309]" : "text-ink-mute"}>{rows ? n : "…"}</span>
              </button>
            );
          })}
        </div>

        <label className="flex items-center gap-2 h-12 px-3.5 rounded-xl bg-white border border-hairline focus-within:border-primary md:max-w-md">
          <Search className="w-5 h-5 text-ink-mute" />
          <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Name, login ID, phone or truck" aria-label="Search" className="flex-1 min-w-0 bg-transparent text-[15px] focus:outline-none" />
          {q && <button onClick={() => setQ("")} aria-label="Clear search"><X className="w-5 h-5 text-ink-mute" /></button>}
        </label>

        {!rows ? (
          !error && <Skeleton rows={6} />
        ) : !shown.length ? (
          <p className="rounded-xl border border-dashed border-hairline bg-white py-12 text-center text-[14px] text-ink-mute">{filter === "none" && !q ? "Everyone has a login." : "Nobody matches."}</p>
        ) : (
          <ul className="rounded-xl border border-hairline bg-white divide-y divide-hairline overflow-hidden">
            {shown.map((r) => <Row key={keyOf(r)} r={r} onOpen={() => setOpenKey(keyOf(r))} />)}
          </ul>
        )}
      </div>

      {open && (
        <Modal title={open.name} onClose={() => setOpenKey(null)}>
          <Person key={openKey} r={open} owner={owner} mine={open.user_id === user?.id} taken={all.map((x) => x.login_id)} onChanged={load} />
        </Modal>
      )}
    </div>
  );
}

const Chip = ({ cls, children }) => <span className={`inline-flex items-center gap-1 rounded-[4px] px-1.5 py-0.5 text-[11.5px] font-semibold ${cls}`}>{children}</span>;

function Row({ r, onOpen }) {
  return (
    <li>
      <button onClick={onOpen} className="w-full text-left flex items-center gap-3 p-3.5 hover:bg-canvas-soft active:bg-canvas-soft">
        {r.avatar ? (
          <img src={r.avatar} alt="" className="w-11 h-11 rounded-[999px] object-cover shrink-0" />
        ) : (
          <span className={`w-11 h-11 rounded-[999px] shrink-0 flex items-center justify-center text-[15px] font-bold ${r.user_id ? "bg-primary-container text-primary-deep" : "bg-surface-container text-ink-mute"}`}>{r.name[0]?.toUpperCase()}</span>
        )}
        <span className="flex-1 min-w-0">
          <span className="block text-[15px] font-semibold text-ink-secondary truncate">{r.name}</span>
          <span className="block text-[12.5px] text-ink-mute truncate">{what(r)}{r.vehicle_no ? ` · ${r.vehicle_no}` : ""}</span>
          <span className="flex flex-wrap items-center gap-x-2 gap-y-1 mt-1">
            {r.login_id && <span className="text-[12.5px] font-mono text-ink-secondary break-all">{r.login_id}</span>}
            {needsLogin(r) && <Chip cls="bg-[#fff7ed] text-[#b45309]">No login yet</Chip>}
            {!r.active && <Chip cls="bg-surface-container text-ink-mute">Left · can't log in</Chip>}
            {r.starting && <Chip cls="bg-[#fef2f2] text-[#b91c1c]">Change now</Chip>}
            {r.locked && <Chip cls="bg-[#fef2f2] text-[#b91c1c]"><Lock className="w-3 h-3" /> Wrong tries, waiting</Chip>}
            {r.last_login && <span className="text-[12px] text-ink-mute">Last login {when(r.last_login)}</span>}
          </span>
        </span>
        <span className={`shrink-0 h-10 w-10 sm:w-auto sm:px-3.5 rounded-lg inline-flex items-center justify-center gap-1.5 text-[13px] font-semibold ${r.user_id ? "border border-hairline text-primary" : "bg-primary text-white"}`}>
          {r.user_id ? <KeyRound className="w-4 h-4" /> : <UserPlus className="w-4 h-4" />}
          <span className="sr-only sm:not-sr-only">{r.user_id ? "Change" : "Create login"}</span>
        </span>
      </button>
    </li>
  );
}

// A free login ID from the first name: ramesh, else ramesh2, ramesh3 …
function freeId(name, taken) {
  const used = new Set(taken.filter(Boolean).map((x) => x.toLowerCase()));
  const base = (name.toLowerCase().match(/[a-z0-9]+/g) || []).find((w) => w.length >= 3)?.slice(0, 20) || "user";
  let id = base;
  for (let n = 2; used.has(id); n++) id = `${base}${n}`;
  return id;
}

const label = "block text-[13px] font-semibold text-ink-secondary mb-1.5";

function Person({ r, owner, mine, taken, onChanged }) {
  const isNew = !r.user_id;
  const driver = groupOf(r) === "driver";
  const [loginId, setLoginId] = useState(r.login_id || freeId(r.name, taken));
  const [vehicleId, setVehicleId] = useState(r.vehicle_id ?? "");
  const [trucks, setTrucks] = useState([]);
  const [access, setAccess] = useState("staff");
  const [current, setCurrent] = useState("");
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [done, setDone] = useState(null); // { loginId, password, isNew, newId }
  const [log, setLog] = useState([]);
  const newId = !isNew && loginId.trim() !== r.login_id;
  const office = ["owner", "dispatcher"].includes(r.role) || (isNew && r.kind === "staff" && access === "dispatcher");

  useEffect(() => {
    if (isNew && driver) api.vehicles.list().then(setTrucks).catch((e) => setError(e.message));
    if (r.user_id) api.logins.history(r.user_id).then((l) => l && setLog(l)).catch(() => {});
  }, [isNew, driver, r.user_id]);

  async function save(e) {
    e.preventDefault();
    setBusy(true);
    setError("");
    try {
      const id = isNew ? loginId.trim().toLowerCase() : loginId.trim();
      if (!isNew) await api.logins.change(r.user_id, { loginId: newId ? id : undefined, password: password || undefined, current: mine ? current : undefined });
      else if (r.kind === "transporter") await api.transporters.setLogin(r.id, { loginId: id, password });
      else await api.employees.setLogin(r.id, driver ? { loginId: id, password, vehicleId } : { loginId: id, password, access });
      setDone({ loginId: id, password, isNew, newId }); // the reload below makes this person "not new"
      onChanged();
    } catch (err) {
      setError(err.message);
    }
    setBusy(false);
  }

  if (done) return <Share r={r} mine={mine} {...done} />;

  return (
    <form onSubmit={save} className="space-y-4">
      <p className="text-[13px] text-ink-mute flex flex-wrap items-center gap-x-2">
        <b className="text-ink-secondary">{what(r)}</b>
        {r.vehicle_no && <span className="inline-flex items-center gap-1"><Truck className="w-3.5 h-3.5" /> {r.vehicle_no}</span>}
        {r.phone && <span>{r.phone}</span>}
      </p>
      {!r.active && <p className="rounded-lg bg-surface-container p-3 text-[13px] text-ink-secondary">This person has left, so this login doesn't work. A new password won't open it again.</p>}

      {isNew && driver && (
        <div>
          <span className={label}>Truck *</span>
          <Select value={vehicleId} onChange={setVehicleId} placeholder="Pick the truck" options={trucks.map((v) => ({ value: v.id, label: v.vehicle_no }))} />
        </div>
      )}
      {isNew && r.kind === "staff" && (
        <fieldset className="space-y-2">
          <legend className={label}>What can this person use?</legend>
          {[["staff", "Attendance only"], ["dispatcher", "Full office (bills, payments, everything)"]].map(([k, text]) => (
            <label key={k} className={`flex items-center gap-3 rounded-lg border-2 p-3 text-[14px] font-semibold cursor-pointer ${access === k ? "border-primary bg-primary-container" : "border-hairline bg-white"}`}>
              <input type="radio" name="access" checked={access === k} onChange={() => setAccess(k)} /> {text}
            </label>
          ))}
        </fieldset>
      )}

      <label className="block">
        <span className={label}>Login ID</span>
        <input className="input !text-[17px] font-mono" value={loginId} onChange={(e) => setLoginId(e.target.value)} required minLength={3} maxLength={30} autoCapitalize="none" autoComplete="off" autoCorrect="off" spellCheck={false} />
      </label>
      {!isNew && owner && <div className="rounded-lg border border-hairline bg-canvas-soft"><Saved r={r} /></div>}

      {mine && (
        <label className="block">
          <span className={label}>Your present password</span>
          <input className="input" type="password" value={current} onChange={(e) => setCurrent(e.target.value)} required autoComplete="current-password" />
        </label>
      )}
      <div>
        <label className="block">
          <span className={label}>{isNew ? "Password" : "New password"} <span className="font-normal text-ink-mute">({isNew ? "" : "empty = no change, "}at least {office ? 8 : 6} letters or numbers)</span></span>
          <input className="input !text-[17px] font-mono" value={password} onChange={(e) => setPassword(e.target.value)} required={isNew} minLength={office ? 8 : 6} maxLength={40} autoComplete="off" autoCapitalize="none" autoCorrect="off" spellCheck={false} />
        </label>
        <button type="button" onClick={() => setPassword(makePassword(office))} className="mt-2 h-11 px-4 inline-flex items-center gap-2 rounded-lg border border-primary/50 text-primary text-[14px] font-semibold">
          <Wand2 className="w-4 h-4" /> Make password
        </button>
      </div>

      {!isNew && password && <p className="text-[12.5px] text-ink-mute">{mine ? "All your other phones and computers will be logged out. This one stays in." : "Every phone logged in with the old password will be logged out."}</p>}
      {error && <p role="alert" className="text-error text-[13.5px] font-semibold">{error}</p>}
      <button disabled={busy || !(password || newId) || (isNew && driver && !vehicleId)} className="w-full h-12 rounded-xl bg-primary hover:bg-primary-press text-white text-[15px] font-bold disabled:opacity-50">
        {busy ? "Saving…" : isNew ? "Create login" : "Save"}
      </button>

      {log.length > 0 && (
        <details className="text-[12.5px] text-ink-mute">
          <summary className="cursor-pointer font-semibold py-1">Past changes ({log.length})</summary>
          <ul className="mt-1 space-y-1">
            {log.map((c) => <li key={c.id}>{when(c.created_at)} · {c.what === "created" ? "Login made" : c.what.startsWith("id:") ? `Login ID ${c.what.slice(3).replace(">", " → ")}` : "Password changed"} by {c.by_name || "office"}</li>)}
          </ul>
        </details>
      )}
    </form>
  );
}

// Owner only: the password set last in the app.
function Saved({ r }) {
  const [text, setText] = useState("");
  const [error, setError] = useState("");
  if (r.role === "owner" || !r.saved)
    return <p className="p-3 text-[12.5px] text-ink-mute">{r.role === "owner" ? "The owner's password is never kept, for safety." : "The present password can't be shown. Set a new one, then you can see it here."}</p>;
  const toggle = () => (text ? setText("") : api.logins.see(r.user_id).then((d) => d && setText(d.password)).catch((e) => setError(e.message)));
  return (
    <div className="p-3">
      <div className="flex items-center justify-between gap-3">
        <span className="text-[13px] text-ink-mute">Password</span>
        <span className="flex items-center gap-2 min-w-0">
          <b className="font-mono text-[14.5px] text-ink-secondary break-all">{text || "••••••••"}</b>
          <button type="button" onClick={toggle} className="h-9 px-3 shrink-0 inline-flex items-center gap-1.5 rounded-lg border border-hairline bg-white text-primary text-[13px] font-semibold">
            {text ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />} {text ? "Hide" : "Show"}
          </button>
        </span>
      </div>
      {error && <p className="text-error text-[12.5px] mt-1">{error}</p>}
    </div>
  );
}

// After saving: the only moment everyone sees the password, ready to pass on.
function Share({ r, loginId, password, isNew, newId, mine }) {
  const [copied, setCopied] = useState(false);
  const role = r.role || (groupOf(r) === "driver" ? "driver" : r.kind);
  const text = `Siddheshwar Transport app\n${location.origin}/login\n\nChoose: ${LOGIN_TAB[role] || "Office"}\nLogin ID: ${loginId}\nPassword: ${password || "same as before"}\n\nPlease don't share this with anyone.`;
  const digits = String(r.phone || "").replace(/\D/g, "").slice(-10);
  const copy = () => navigator.clipboard.writeText(text).then(() => setCopied(true)).catch(() => {});
  return (
    <div className="space-y-4">
      <p className="flex items-center gap-2 text-[16px] font-bold text-[#15803d]"><Check className="w-5 h-5" /> {isNew ? "Login created" : newId ? (password ? "Login ID and password changed" : "Login ID changed") : "Password changed"}</p>
      <dl className="rounded-xl border-2 border-[#bbf7d0] bg-[#f0fdf4] p-4 grid grid-cols-[auto_1fr] gap-x-4 gap-y-2 items-baseline">
        <dt className="text-[13px] text-ink-mute">Login ID</dt><dd className="font-mono text-[17px] font-bold text-ink-secondary break-all">{loginId}</dd>
        <dt className="text-[13px] text-ink-mute">Password</dt><dd className={`text-ink-secondary break-all ${password ? "font-mono text-[20px] font-bold" : "text-[15px]"}`}>{password || "Same as before"}</dd>
      </dl>
      {mine ? (
        <p className="text-[13.5px] text-ink-secondary">{password ? "Write it down in a safe place now. It can't be shown again." : "Use this login ID next time you log in."}</p>
      ) : (
        <a href={`https://wa.me/${digits.length === 10 ? `91${digits}` : ""}?text=${encodeURIComponent(text)}`} target="_blank" rel="noreferrer" className="w-full h-12 rounded-xl bg-[#16a34a] text-white text-[15px] font-bold flex items-center justify-center gap-2">
          <MessageCircle className="w-5 h-5" /> Send on WhatsApp{digits.length === 10 ? ` to ${digits}` : ""}
        </a>
      )}
      <button type="button" onClick={copy} className="w-full h-12 rounded-xl border border-hairline text-ink-secondary text-[15px] font-semibold flex items-center justify-center gap-2">
        {copied ? <Check className="w-5 h-5 text-[#15803d]" /> : <Copy className="w-5 h-5" />} {copied ? "Copied" : "Copy"}
      </button>
    </div>
  );
}
