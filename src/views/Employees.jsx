"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { Plus, Search, X, ChevronRight, Phone, Truck, KeyRound, Camera, Trash2, IdCard, FileImage, CheckCircle2 } from "lucide-react";
import { api } from "../lib/api";
import OfficeHeader from "../components/OfficeHeader";
import { useAuth } from "../lib/AuthContext";
import Select from "../components/Select";
import { KINDS, kindLabel } from "../lib/payroll";
import { daysLeft, todayIST } from "../lib/papers";
import { compressPhoto } from "../lib/image";
import { askConfirm } from "../components/confirm";
import { Modal, DaysPill, BUCKET_STYLE, Plate } from "./Fleet";

const DOC_KINDS = [
  { key: "licence", label: "Driving licence" },
  { key: "aadhaar", label: "Aadhaar card" },
  { key: "other", label: "Other" },
];
const TABS = [{ key: "all", label: "All" }, { key: "staff", label: "Office staff" }, { key: "local_driver", label: "Local drivers" }, { key: "line_driver", label: "Line drivers" }];
const isDriver = (e) => e.kind !== "staff";
// Truck drivers need the transport (TR) validity; fall back to non-transport.
const licenceUpto = (e) => e.dl_valid_tr || e.dl_valid_nt || null;
const hasDoc = (e, kind) => e.docs.some((d) => d.kind === kind);
const fmtAadhaar = (a) => (a ? a.replace(/(\d{4})(?=\d)/g, "$1 ") : "");
const norm = (s) => (s || "").toLowerCase().replace(/[^a-z0-9]/g, "");
const initials = (name) => name.split(/\s+/).filter(Boolean).slice(0, 2).map((w) => w[0]).join("").toUpperCase();
const AVATAR_BG = ["bg-[#e0f2f1] text-[#0f766e]", "bg-[#e8eaf6] text-[#3949ab]", "bg-[#fff3e0] text-[#c2410c]", "bg-[#fce4ec] text-[#ad1457]", "bg-[#e8f5e9] text-[#2e7d32]", "bg-[#ede7f6] text-[#5e35b1]"];

// Round photo, or coloured initials when there is none.
export function Avatar({ e, size = 36 }) {
  const style = { width: size, height: size, fontSize: Math.round(size * 0.38) };
  return e.avatar ? (
    <img src={e.avatar} alt="" style={style} className="rounded-[999px] object-cover shrink-0 border border-hairline bg-surface-container" />
  ) : (
    <span style={style} className={`rounded-[999px] shrink-0 inline-flex items-center justify-center font-bold ${AVATAR_BG[e.id % AVATAR_BG.length]}`}>
      {initials(e.name)}
    </span>
  );
}

export default function Employees() {
  const [list, setList] = useState(null);
  const [error, setError] = useState("");
  const [tab, setTab] = useState("all");
  const [issue, setIssue] = useState(null); // "expired" | "soon" | "nodocs"
  const [q, setQ] = useState("");
  const [openId, setOpenId] = useState(null);
  const [adding, setAdding] = useState(false);
  const today = todayIST();

  const reload = () => api.employees.list().then(setList).catch((err) => setError(err.message));
  useEffect(() => {
    reload();
  }, []);

  const all = useMemo(() => (list || []).filter((e) => e.active), [list]);
  const withDays = useMemo(() => all.map((e) => ({ ...e, days: isDriver(e) ? daysLeft(licenceUpto(e), today) : null })), [all, today]);
  const issues = {
    expired: withDays.filter((e) => e.days != null && e.days < 0),
    soon: withDays.filter((e) => e.days != null && e.days >= 0 && e.days <= 30),
    nodocs: withDays.filter((e) => isDriver(e) && (!hasDoc(e, "licence") || !hasDoc(e, "aadhaar"))),
  };
  const shown = withDays
    .filter((e) => tab === "all" || e.kind === tab)
    .filter((e) => !issue || issues[issue].includes(e))
    .filter((e) => !q || norm([e.name, e.phone, e.vehicle_no, e.dl_no, e.father_name].join(" ")).includes(norm(q)));
  const open = withDays.find((e) => e.id === openId);

  return (
    <div className="flex-1 flex flex-col">
      <OfficeHeader />
      <div className="p-4 md:px-xxl md:py-xl space-y-5">
        <header className="flex flex-wrap items-end justify-between gap-3">
          <div>
            <h1 className="text-[22px] md:text-[26px] font-bold text-ink-secondary tracking-tight">Employees</h1>
            <p className="text-[13.5px] text-ink-mute mt-0.5">
              Office staff and drivers — details, licence, documents and logins. Pay and trips are in{" "}
              <Link href="/payouts" className="text-primary font-semibold">Salaries &amp; Trips</Link>.
            </p>
          </div>
          <button
            onClick={() => setAdding(true)}
            className="h-10 px-4 inline-flex items-center gap-2 rounded-md bg-primary hover:bg-primary-press text-white text-[14px] font-semibold shadow-sm"
          >
            <Plus className="w-4 h-4" strokeWidth={2.4} /> Add Employee
          </button>
        </header>

        {error && <p className="text-error text-sm">{error}</p>}

        <nav className="flex gap-1 border-b border-hairline overflow-x-auto no-scrollbar">
          {TABS.map((t) => (
            <button
              key={t.key}
              onClick={() => setTab(t.key)}
              className={`h-11 px-3 md:px-4 -mb-px border-b-2 text-[14px] whitespace-nowrap flex items-center gap-2 ${
                tab === t.key ? "border-primary text-ink-secondary font-semibold" : "border-transparent text-ink-mute hover:text-ink-secondary"
              }`}
            >
              {t.label}
              <span className={`text-[11.5px] rounded-[999px] px-1.5 py-px font-semibold ${tab === t.key ? "bg-primary-container text-primary-deep" : "bg-surface-container text-ink-mute"}`}>
                {list ? (t.key === "all" ? all.length : all.filter((e) => e.kind === t.key).length) : "…"}
              </span>
            </button>
          ))}
        </nav>

        {/* Things that need attention — click to filter */}
        <section className="grid grid-cols-1 sm:grid-cols-3 gap-3">
          {[
            ["expired", "Licence expired", "Driver can't legally drive", "expired"],
            ["soon", "Licence due in 30 days", "Renew soon", "urgent"],
            ["nodocs", "Documents missing", "No licence or Aadhaar photo", "d30"],
          ].map(([key, label, hint, style]) => {
            const s = BUCKET_STYLE[issues[key].length ? style : "ok"];
            const active = issue === key;
            return (
              <button
                key={key}
                onClick={() => setIssue(active ? null : key)}
                className={`text-left rounded-lg border p-3.5 transition ${s.card} ${active ? "ring-2 ring-offset-1 ring-[#1f2b37]/70" : "hover:shadow-sm"}`}
              >
                <p className={`text-[11px] font-bold uppercase tracking-[0.08em] ${s.text}`}>{label}</p>
                <p className={`text-[26px] leading-tight font-bold ${s.text}`}>
                  {list ? issues[key].length : "—"}
                  <span className="text-[13px] font-semibold ml-1">driver{issues[key].length === 1 ? "" : "s"}</span>
                </p>
                <p className="text-[12px] text-ink-mute">{hint}</p>
              </button>
            );
          })}
        </section>

        <div className="flex flex-wrap items-center gap-2.5">
          <label className="flex items-center gap-2 h-9 px-2.5 rounded-md bg-white border border-hairline focus-within:border-primary flex-1 min-w-[200px] max-w-sm">
            <Search className="w-4 h-4 text-ink-mute" />
            <input
              value={q}
              onChange={(e) => setQ(e.target.value)}
              placeholder="Name, phone, truck or licence no."
              className="flex-1 min-w-0 bg-transparent text-[13.5px] focus:outline-none"
            />
            {q && (
              <button onClick={() => setQ("")} aria-label="Clear search">
                <X className="w-4 h-4 text-ink-mute" />
              </button>
            )}
          </label>
          {issue && (
            <button onClick={() => setIssue(null)} className="h-8 px-2.5 inline-flex items-center gap-1 rounded-[999px] bg-[#1f2b37] text-white text-[12px] font-semibold">
              {{ expired: "Licence expired", soon: "Licence due soon", nodocs: "Documents missing" }[issue]} <X className="w-3.5 h-3.5" />
            </button>
          )}
          {list && <span className="ml-auto text-[12px] text-ink-mute">Showing <b className="text-ink-secondary">{shown.length}</b> of {all.length}</span>}
        </div>

        {!list ? (
          <p className="text-ink-mute text-sm py-10 text-center">Loading employees…</p>
        ) : !shown.length ? (
          <p className="rounded-lg border border-dashed border-hairline bg-white py-12 text-center text-[14px] text-ink-mute">No employees match.</p>
        ) : (
          <EmployeeList rows={shown} onOpen={setOpenId} />
        )}
      </div>

      {open && <EmployeeDrawer key={open.id} emp={open} today={today} onClose={() => setOpenId(null)} onChanged={reload} />}
      {adding && (
        <Modal title="Add Employee" onClose={() => setAdding(false)}>
          <AddForm
            initialKind={tab === "all" ? "line_driver" : tab}
            onDone={async (e) => {
              setAdding(false);
              await reload();
              setOpenId(e.id);
            }}
          />
        </Modal>
      )}
    </div>
  );
}

function LicenceCell({ e }) {
  if (!isDriver(e)) return <span className="text-ink-mute">—</span>;
  if (!e.dl_no && !licenceUpto(e)) return <span className="text-[12px] text-ink-mute">Not added</span>;
  return (
    <div className="space-y-1">
      <p className="text-[12px] font-mono text-ink-secondary whitespace-nowrap">{e.dl_no || "No number"}</p>
      {e.days != null ? <DaysPill days={e.days} /> : <span className="text-[11.5px] text-ink-mute">No validity date</span>}
    </div>
  );
}

function DocBadges({ e }) {
  const b = (ok, label) => (
    <span className={`inline-flex items-center gap-1 rounded-[4px] px-1.5 py-0.5 text-[11px] font-semibold ${ok ? "bg-[#e8f7ee] text-[#15803d]" : "bg-surface-container text-ink-mute"}`}>
      {ok && <CheckCircle2 className="w-3 h-3" />} {label}
    </span>
  );
  return (
    <div className="flex flex-wrap gap-1">
      {isDriver(e) && b(hasDoc(e, "licence"), "Licence")}
      {b(hasDoc(e, "aadhaar"), "Aadhaar")}
    </div>
  );
}

function EmployeeList({ rows, onOpen }) {
  return (
    <>
      {/* Phones: cards */}
      <ul className="md:hidden space-y-2">
        {rows.map((e) => (
          <li key={e.id}>
            <button
              onClick={() => onOpen(e.id)}
              className={`w-full text-left rounded-lg border border-hairline p-3 ${e.days != null && e.days < 0 ? "bg-[#fdeeee] shadow-[inset_3px_0_0_#dc2626]" : "bg-white"}`}
            >
              <div className="flex items-start justify-between gap-2">
                <Avatar e={e} size={40} />
                <div className="min-w-0 flex-1">
                  <p className="text-[15px] font-semibold text-ink-secondary truncate">{e.name}</p>
                  <p className="text-[12px] text-ink-mute">
                    {kindLabel(e.kind)}
                    {e.vehicle_no && ` · ${e.vehicle_no}`}
                    {e.login_id && " · has login"}
                  </p>
                </div>
                {e.days != null ? <DaysPill days={e.days} /> : <ChevronRight className="w-4 h-4 text-ink-mute shrink-0 mt-1" />}
              </div>
              <div className="mt-2">
                <DocBadges e={e} />
              </div>
            </button>
          </li>
        ))}
      </ul>

      <div className="hidden md:block bg-surface rounded-lg border border-hairline overflow-x-auto">
        <table className="w-full text-left border-collapse text-[13.5px]">
          <thead>
            <tr className="text-[11px] text-ink-mute uppercase tracking-[0.08em] border-b border-hairline bg-canvas-soft">
              <th className="py-2.5 px-4 font-semibold">Employee</th>
              <th className="py-2.5 px-4 font-semibold">Truck</th>
              <th className="py-2.5 px-4 font-semibold hidden xl:table-cell">Phone</th>
              <th className="py-2.5 px-4 font-semibold">Licence (valid till)</th>
              <th className="py-2.5 px-4 font-semibold">Documents</th>
              <th className="py-2.5 px-4 font-semibold">Login</th>
              <th></th>
            </tr>
          </thead>
          <tbody>
            {rows.map((e) => (
              <tr
                key={e.id}
                onClick={() => onOpen(e.id)}
                className={`border-b border-hairline last:border-b-0 cursor-pointer ${
                  e.days != null && e.days < 0 ? "bg-[#fdeeee] hover:bg-[#fbe4e4] shadow-[inset_3px_0_0_#dc2626]" : "hover:bg-surface-container-low"
                }`}
              >
                <td className="py-2.5 px-4">
                  <div className="flex items-center gap-3">
                    <Avatar e={e} />
                    <div>
                      <p className="font-semibold text-ink-secondary whitespace-nowrap">{e.name}</p>
                      <p className="text-[11.5px] text-ink-mute whitespace-nowrap">
                        {kindLabel(e.kind)}
                        {e.father_name && ` · S/o ${e.father_name}`}
                      </p>
                    </div>
                  </div>
                </td>
                <td className="py-2.5 px-4">{e.vehicle_no ? <Plate no={e.vehicle_no} small /> : <span className="text-ink-mute">—</span>}</td>
                <td className="py-2.5 px-4 text-[#46525c] whitespace-nowrap hidden xl:table-cell">{e.phone || "—"}</td>
                <td className="py-2.5 px-4"><LicenceCell e={e} /></td>
                <td className="py-2.5 px-4"><DocBadges e={e} /></td>
                <td className="py-2.5 px-4 whitespace-nowrap">
                  {e.login_id ? (
                    <span className="inline-flex items-center gap-1 text-[12.5px] font-semibold text-primary"><KeyRound className="w-3.5 h-3.5" /> {e.login_id}</span>
                  ) : (
                    <span className="text-ink-mute">—</span>
                  )}
                </td>
                <td className="py-2.5 px-2 text-ink-mute"><ChevronRight className="w-4 h-4" /></td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </>
  );
}

function Field({ label, children, wide }) {
  return (
    <label className={`block ${wide ? "sm:col-span-2" : ""}`}>
      <span className="block text-[12px] font-semibold text-ink-secondary mb-1">{label}</span>
      {children}
    </label>
  );
}

function AddForm({ initialKind, onDone }) {
  const [f, setF] = useState({ kind: initialKind, name: "", phone: "" });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  async function save(e) {
    e.preventDefault();
    setBusy(true);
    setError("");
    try {
      onDone(await api.employees.create(f));
    } catch (err) {
      setError(err.message);
      setBusy(false);
    }
  }
  return (
    <form onSubmit={save} className="space-y-4">
      <Field label="Role">
        <Select value={f.kind} onChange={(v) => setF((x) => ({ ...x, kind: v }))} options={KINDS.map((k) => ({ value: k.key, label: k.label }))} />
      </Field>
      <Field label="Full name *">
        <input className="input" value={f.name} onChange={(e) => setF((x) => ({ ...x, name: e.target.value }))} required autoFocus />
      </Field>
      <Field label="Phone">
        <input className="input" inputMode="tel" value={f.phone} onChange={(e) => setF((x) => ({ ...x, phone: e.target.value }))} />
      </Field>
      <p className="text-[12px] text-ink-mute">Add licence, documents and login after saving. Set salary and truck in Salaries &amp; Trips.</p>
      {error && <p className="text-error text-sm">{error}</p>}
      <div className="flex justify-end">
        <button disabled={busy} className="h-10 px-5 rounded-md bg-primary hover:bg-primary-press text-white text-[14px] font-semibold disabled:opacity-60">
          {busy ? "Saving…" : "Add Employee"}
        </button>
      </div>
    </form>
  );
}

function EmployeeDrawer({ emp: e, today, onClose, onChanged }) {
  const tabs = [["details", "Details"], ["docs", `Documents (${e.docs.length})`], ["login", "Login"]];
  const [tab, setTab] = useState("details");

  useEffect(() => {
    const onKey = (ev) => ev.key === "Escape" && onClose();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  return (
    <div className="fixed inset-0 z-50">
      <div className="absolute inset-0 bg-[#0f2a35]/40 backdrop-blur-[2px]" onClick={onClose} />
      <aside className="absolute right-0 top-0 h-full w-full max-w-[600px] bg-canvas-soft shadow-2xl flex flex-col">
        <div className="bg-white border-b border-hairline px-5 pt-4">
          <div className="flex items-start justify-between gap-3">
            <ProfilePhoto e={e} onChanged={onChanged} />
            <div className="min-w-0 flex-1">
              <h2 className="text-[19px] font-bold text-ink-secondary">{e.name}</h2>
              <p className="text-[13px] text-ink-mute mt-1 flex flex-wrap items-center gap-x-2 gap-y-1">
                <span className="font-semibold text-ink-secondary">{kindLabel(e.kind)}</span>
                {e.vehicle_no && (
                  <span className="inline-flex items-center gap-1"><Truck className="w-3.5 h-3.5" /> {e.vehicle_no}</span>
                )}
                {e.phone && (
                  <a href={`tel:${e.phone}`} className="inline-flex items-center gap-1 text-primary font-semibold">
                    <Phone className="w-3.5 h-3.5" /> {e.phone}
                  </a>
                )}
                {e.days != null && <DaysPill days={e.days} />}
              </p>
            </div>
            <button onClick={onClose} aria-label="Close" className="w-9 h-9 flex items-center justify-center rounded-md hover:bg-surface-container shrink-0">
              <X className="w-5 h-5 text-ink-mute" />
            </button>
          </div>
          <nav className="flex gap-5 mt-3">
            {tabs.map(([k, label]) => (
              <button
                key={k}
                onClick={() => setTab(k)}
                className={`h-10 -mb-px border-b-2 text-[13.5px] ${tab === k ? "border-primary font-semibold text-ink-secondary" : "border-transparent text-ink-mute"}`}
              >
                {label}
              </button>
            ))}
          </nav>
        </div>

        <div className="flex-1 overflow-y-auto p-5">
          {tab === "details" && <DetailsForm e={e} onChanged={onChanged} />}
          {tab === "docs" && <Documents e={e} onChanged={onChanged} />}
          {tab === "login" && <LoginForm e={e} onChanged={onChanged} />}
        </div>
      </aside>
    </div>
  );
}

// Photo in the panel header: tap to add / see it; small buttons to change or remove.
function ProfilePhoto({ e, onChanged }) {
  const fileRef = useRef(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [big, setBig] = useState(null); // full photo being viewed

  async function upload(ev) {
    const file = ev.target.files?.[0];
    ev.target.value = "";
    if (!file) return;
    setBusy(true);
    setError("");
    try {
      const [photo, avatar] = await Promise.all([
        compressPhoto(file, { maxSide: 640, maxBytes: 90_000 }),
        compressPhoto(file, { maxSide: 160, maxBytes: 12_000 }),
      ]);
      await api.employees.setPhoto(e.id, { photo, avatar });
      await onChanged();
    } catch (err) {
      setError(err.message);
    }
    setBusy(false);
  }

  async function remove() {
    if (!(await askConfirm(`Remove ${e.name}'s photo?`, { okLabel: "Remove" }))) return;
    setBig(null);
    try {
      await api.employees.setPhoto(e.id, { photo: null });
      await onChanged();
    } catch (err) {
      setError(err.message);
    }
  }

  async function view() {
    if (!e.avatar) return fileRef.current?.click();
    setBig({ photo: e.avatar }); // show the thumbnail at once, then the sharp one
    api.employees.photo(e.id).then((d) => d.photo && setBig(d)).catch(() => {});
  }

  return (
    <div className="shrink-0 flex flex-col items-center gap-1">
      <input ref={fileRef} type="file" accept="image/*" className="hidden" onChange={upload} />
      <div className="relative">
        <button onClick={view} disabled={busy} title={e.avatar ? "See photo" : "Add photo"} className={`rounded-[999px] ${busy ? "opacity-50" : ""}`}>
          <Avatar e={e} size={64} />
        </button>
        <button
          onClick={() => fileRef.current?.click()}
          disabled={busy}
          aria-label={e.avatar ? "Change photo" : "Add photo"}
          title={e.avatar ? "Change photo" : "Add photo"}
          className="absolute -bottom-0.5 -right-0.5 w-6 h-6 rounded-[999px] bg-primary text-white border-2 border-white flex items-center justify-center hover:bg-primary-press"
        >
          <Camera className="w-3 h-3" />
        </button>
      </div>
      {busy && <span className="text-[10.5px] text-primary font-semibold">Saving…</span>}
      {error && <span className="text-[10.5px] text-error max-w-[90px] text-center">{error}</span>}

      {big && (
        <Modal title={e.name} onClose={() => setBig(null)}>
          <img src={big.photo} alt={e.name} className="w-full rounded-md border border-hairline" />
          <div className="flex justify-between items-center mt-4">
            <button onClick={() => { setBig(null); fileRef.current?.click(); }} className="h-9 px-3 inline-flex items-center gap-1.5 rounded-md border border-primary/60 text-primary hover:bg-primary-container text-[13px] font-semibold">
              <Camera className="w-4 h-4" /> Change photo
            </button>
            <button onClick={remove} className="h-9 px-3 inline-flex items-center gap-1.5 rounded-md text-error hover:bg-error-container text-[13px] font-semibold">
              <Trash2 className="w-4 h-4" /> Remove
            </button>
          </div>
        </Modal>
      )}
    </div>
  );
}

const DETAIL_KEYS = ["name", "phone", "dob", "blood_group", "father_name", "address", "aadhaar_no", "dl_no", "dl_valid_tr", "dl_valid_nt"];

function DetailsForm({ e, onChanged }) {
  const [f, setF] = useState(() => Object.fromEntries(DETAIL_KEYS.map((k) => [k, k === "aadhaar_no" ? fmtAadhaar(e[k]) : e[k] ?? ""])));
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState("");
  const [error, setError] = useState("");
  const set = (k) => (ev) => setF((x) => ({ ...x, [k]: ev.target.value }));
  const input = (k, props = {}) => <input className="input" value={f[k]} onChange={set(k)} {...props} />;

  async function save(ev) {
    ev.preventDefault();
    setBusy(true);
    setError("");
    setMsg("");
    try {
      await api.employees.update(e.id, f);
      await onChanged();
      setMsg("Saved");
    } catch (err) {
      setError(err.message);
    }
    setBusy(false);
  }

  return (
    <form onSubmit={save} className="space-y-5">
      <Group title="Personal">
        <Field label="Full name *">{input("name", { required: true })}</Field>
        <Field label="Phone">{input("phone", { inputMode: "tel" })}</Field>
        <Field label="Date of birth">{input("dob", { type: "date" })}</Field>
        <Field label="Blood group">{input("blood_group", { placeholder: "e.g. B+" })}</Field>
        <Field label="Father's name" wide>{input("father_name")}</Field>
        <Field label="Address" wide>
          <textarea className="input min-h-[64px] py-2" value={f.address} onChange={set("address")} />
        </Field>
        <Field label="Aadhaar number">{input("aadhaar_no", { inputMode: "numeric", placeholder: "1234 5678 9012" })}</Field>
      </Group>
      {isDriver(e) && (
        <Group title="Driving licence">
          <Field label="Licence number" wide>{input("dl_no", { placeholder: "MH14 20200012345" })}</Field>
          <Field label="Valid till — Transport (TR)">{input("dl_valid_tr", { type: "date" })}</Field>
          <Field label="Valid till — Non-transport (NT)">{input("dl_valid_nt", { type: "date" })}</Field>
          <p className="sm:col-span-2 text-[11.5px] text-ink-mute -mt-1">Trucks need the Transport (TR) validity — that date drives the expiry alert.</p>
        </Group>
      )}
      {error && <p className="text-error text-sm">{error}</p>}
      <div className="flex items-center justify-end gap-3">
        {msg && <span className="text-[13px] text-[#15803d] font-semibold">{msg}</span>}
        <button disabled={busy} className="h-10 px-5 rounded-md bg-primary hover:bg-primary-press text-white text-[14px] font-semibold disabled:opacity-60">
          {busy ? "Saving…" : "Save Details"}
        </button>
      </div>
    </form>
  );
}

function Group({ title, children }) {
  return (
    <fieldset className="bg-white rounded-lg border border-hairline p-4">
      <legend className="px-1 text-[11px] font-bold uppercase tracking-[0.1em] text-ink-mute">{title}</legend>
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">{children}</div>
    </fieldset>
  );
}

function Documents({ e, onChanged }) {
  const [docs, setDocs] = useState(null);
  const [viewing, setViewing] = useState(null);
  const [busy, setBusy] = useState("");
  const [error, setError] = useState("");
  const fileRef = useRef(null);
  const kindRef = useRef("licence");

  const load = () => api.employees.docs(e.id).then(setDocs).catch((err) => setError(err.message));
  useEffect(() => {
    load();
  }, [e.id]);

  function pick(kind) {
    kindRef.current = kind;
    fileRef.current?.click();
  }

  async function upload(ev) {
    const files = [...(ev.target.files || [])];
    ev.target.value = "";
    if (!files.length) return;
    setError("");
    try {
      for (const [i, file] of files.entries()) {
        setBusy(`Adding photo ${i + 1} of ${files.length}…`);
        const photo = await compressPhoto(file, { maxSide: 1600, maxBytes: 320_000 });
        await api.employees.addDoc(e.id, { kind: kindRef.current, photo });
      }
      await Promise.all([load(), onChanged()]);
    } catch (err) {
      setError(err.message);
    }
    setBusy("");
  }

  async function remove(d) {
    if (!(await askConfirm(`Delete this ${DOC_KINDS.find((k) => k.key === d.kind)?.label.toLowerCase()} photo?`))) return;
    try {
      await api.employees.removeDoc(e.id, d.id);
      setViewing(null);
      await Promise.all([load(), onChanged()]);
    } catch (err) {
      setError(err.message);
    }
  }

  const kinds = DOC_KINDS.filter((k) => isDriver(e) || k.key !== "licence");
  return (
    <div className="space-y-4">
      <input ref={fileRef} type="file" accept="image/*" multiple className="hidden" onChange={upload} />
      {error && <p className="text-error text-sm">{error}</p>}
      {busy && <p className="text-[13px] text-primary font-semibold">{busy}</p>}
      {!docs ? (
        <p className="text-ink-mute text-sm">Loading documents…</p>
      ) : (
        kinds.map((k) => {
          const mine = docs.filter((d) => d.kind === k.key);
          return (
            <section key={k.key} className="bg-white rounded-lg border border-hairline p-4">
              <div className="flex items-center justify-between gap-2 mb-3">
                <h3 className="text-[14px] font-semibold text-ink-secondary flex items-center gap-2">
                  {k.key === "licence" ? <IdCard className="w-4 h-4 text-primary" /> : <FileImage className="w-4 h-4 text-primary" />}
                  {k.label}
                  <span className="text-[12px] font-normal text-ink-mute">{mine.length ? `${mine.length} photo${mine.length === 1 ? "" : "s"}` : "none yet"}</span>
                </h3>
                <button
                  onClick={() => pick(k.key)}
                  disabled={!!busy}
                  className="h-8 px-3 inline-flex items-center gap-1.5 rounded-md border border-primary/60 bg-white text-primary hover:bg-primary-container text-[12.5px] font-semibold disabled:opacity-60"
                >
                  <Camera className="w-3.5 h-3.5" /> Add photo
                </button>
              </div>
              {mine.length > 0 && (
                <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
                  {mine.map((d) => (
                    <button key={d.id} onClick={() => setViewing(d)} className="aspect-[4/3] rounded-md overflow-hidden border border-hairline bg-surface-container hover:ring-2 hover:ring-primary">
                      <img src={d.photo} alt={k.label} className="w-full h-full object-cover" />
                    </button>
                  ))}
                </div>
              )}
            </section>
          );
        })
      )}
      <p className="text-[11.5px] text-ink-mute">Tip: add front and back as two photos. Photos are shrunk before upload and only Office can see them.</p>

      {viewing && (
        <Modal title={`${e.name} — ${DOC_KINDS.find((k) => k.key === viewing.kind)?.label}`} onClose={() => setViewing(null)} wide>
          <img src={viewing.photo} alt="Document" className="w-full rounded-md border border-hairline" />
          <div className="flex justify-between items-center mt-4">
            <a href={viewing.photo} download={`${e.name}-${viewing.kind}-${viewing.id}`} className="text-[13px] text-primary font-semibold">Download</a>
            <button onClick={() => remove(viewing)} className="h-9 px-3 inline-flex items-center gap-1.5 rounded-md text-error hover:bg-error-container text-[13px] font-semibold">
              <Trash2 className="w-4 h-4" /> Delete photo
            </button>
          </div>
        </Modal>
      )}
    </div>
  );
}

function LoginForm({ e, onChanged }) {
  const { user } = useAuth();
  if (user?.role !== "owner" && !isDriver(e)) return <p className="text-[14px] text-ink-mute">Only the owner can make or change office staff logins.</p>;
  return <LoginFields e={e} onChanged={onChanged} />;
}

function LoginFields({ e, onChanged }) {
  const [loginId, setLoginId] = useState(e.login_id || e.name.split(/\s+/)[0].toLowerCase());
  const [password, setPassword] = useState("");
  const driver = isDriver(e);
  const [vehicleId, setVehicleId] = useState(e.vehicle_id ?? "");
  const [access, setAccess] = useState(e.login_role === "dispatcher" ? "dispatcher" : "staff");
  const [trucks, setTrucks] = useState([]);
  useEffect(() => {
    if (driver) api.vehicles.list().then(setTrucks).catch((err) => setError(err.message));
  }, [driver]);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState("");
  const [error, setError] = useState("");

  async function save(ev) {
    ev.preventDefault();
    setBusy(true);
    setError("");
    setMsg("");
    try {
      await api.employees.setLogin(e.id, driver ? { loginId, password, vehicleId } : { loginId, password, access });
      await onChanged();
      setPassword("");
      setMsg(e.login_id ? "Login updated" : "Login created");
    } catch (err) {
      setError(err.message);
    }
    setBusy(false);
  }

  return (
    <form onSubmit={save} className="space-y-4">
      <div className="bg-white rounded-lg border border-hairline p-4 space-y-1">
        <p className="text-[14px] font-semibold text-ink-secondary flex items-center gap-2">
          <KeyRound className="w-4 h-4 text-primary" /> {e.login_id ? "Has a login" : "No login yet"}
        </p>
        <p className="text-[12.5px] text-ink-mute">
          {driver ? (
            "Signs in on the Driver Login tab. Sees only the truck picked here: its trips, KM, fuel and part changes."
          ) : e.login_id ? (
            <>Signs in on the <b>Office</b> tab with ID <b className="font-mono text-ink-secondary">{e.login_id}</b>.</>
          ) : (
            "Create a login so this person can sign in on the Office tab."
          )}
        </p>
      </div>
      {driver && (
        <Field label="Truck *">
          <Select value={vehicleId} onChange={setVehicleId} placeholder="Pick the truck" options={trucks.map((v) => ({ value: v.id, label: v.vehicle_no }))} />
        </Field>
      )}
      {!driver && (
        <fieldset className="space-y-2">
          <legend className="text-[13px] font-semibold text-ink-secondary mb-1.5">What can this person use?</legend>
          {[["staff", "Attendance only", "Check in and check out. No bills, payments or other office screens."], ["dispatcher", "Full office", "Every office screen, and own attendance."]].map(([k, label, hint]) => (
            <label key={k} className={`flex items-start gap-3 rounded-lg border-2 p-3 cursor-pointer ${access === k ? "border-primary bg-primary-container" : "border-hairline bg-white"}`}>
              <input type="radio" name="access" checked={access === k} onChange={() => setAccess(k)} className="mt-1" />
              <span><span className="block text-[14px] font-semibold text-ink-secondary">{label}</span><span className="block text-[12.5px] text-ink-mute">{hint}</span></span>
            </label>
          ))}
        </fieldset>
      )}
      <Field label="Login ID">
        <input className="input font-mono" value={loginId} onChange={(ev) => setLoginId(ev.target.value)} required autoCapitalize="none" />
      </Field>
      <Field label={e.login_id ? "New password (leave empty to keep)" : "Password *"}>
        <input className="input" value={password} onChange={(ev) => setPassword(ev.target.value)} required={!e.login_id} minLength={6} autoComplete="new-password" />
      </Field>
      {error && <p className="text-error text-sm">{error}</p>}
      <div className="flex items-center justify-end gap-3">
        {msg && <span className="text-[13px] text-[#15803d] font-semibold">{msg}</span>}
        <button disabled={busy} className="h-10 px-5 rounded-md bg-primary hover:bg-primary-press text-white text-[14px] font-semibold disabled:opacity-60">
          {busy ? "Saving…" : e.login_id ? "Update Login" : "Create Login"}
        </button>
      </div>
    </form>
  );
}
