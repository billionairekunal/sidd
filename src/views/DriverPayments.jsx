"use client";

import { useEffect, useState } from "react";
import { Image as ImageIcon, MapPin, TriangleAlert } from "lucide-react";
import { api } from "../lib/api";
import { useAuth } from "../lib/AuthContext";
import { claimLabel, claimValue, mapLink, tripDone } from "../lib/claims";
import { rupees } from "../lib/expenses";
import { fmtDate, todayIST } from "../lib/papers";
import { askConfirm } from "../components/confirm";
import { CLAIM_ICON, claimState } from "../components/ClaimLine";
import { Modal, Plate } from "./Fleet";

const sum = (list) => list.reduce((t, c) => t + claimValue(c), 0);

// Office: what drivers paid themselves (grease, puncture, emergency). Check → pay when the trip ends.
export default function DriverPayments({ claims, onChanged }) {
  const [view, setView] = useState(null); // claim whose photos are open
  const [paying, setPaying] = useState(null); // group being paid
  const [error, setError] = useState("");

  if (!claims) return <p className="text-ink-mute text-sm py-10 text-center">Loading…</p>;
  const pending = claims.filter((c) => c.status === "pending");
  const toPay = claims.filter((c) => c.status === "approved" && !c.paid_on);
  const closed = claims.filter((c) => c.status === "rejected" || c.paid_on);
  // One payment per driver per trip; the finished trips first.
  const groups = Object.values(
    toPay.reduce((m, c) => {
      const g = (m[`${c.payee_id}_${c.lr_id}`] ??= { first: c, list: [], done: !c.lr_id || tripDone(c.trip_status) });
      g.list.push(c);
      return m;
    }, {})
  ).sort((a, b) => b.done - a.done);

  async function run(fn) {
    setError("");
    try {
      await fn();
    } catch (e) {
      setError(e.message);
    }
    onChanged();
  }
  const reopen = (c) => run(() => api.claims.decide(c.id, { action: "reopen" }));
  async function undo(c) {
    if (await askConfirm(`Undo this payment of ${rupees(claimValue(c))}? It is also removed from Expenses.`, { okLabel: "Undo payment" })) run(() => api.claims.pay({ undo: c.id }));
  }

  const link = "ml-[42px] h-8 text-[12px] font-semibold text-ink-mute underline";
  return (
    <div className="space-y-6 max-w-3xl">
      {error && <p className="text-error text-sm">{error}</p>}

      <section className="space-y-2">
        <h2 className="text-[15px] font-bold text-ink-secondary">To check ({pending.length})</h2>
        {!pending.length && <Empty>Nothing to check. New requests from drivers come here.</Empty>}
        {pending.map((c) => (
          <div key={c.id} className="bg-white rounded-xl border border-hairline p-3">
            <Claim c={c} full onPhotos={() => setView(c)} />
            {c.maintenance_given > 0 && (
              <p className="mt-2 flex gap-1.5 rounded-lg bg-[#fffbec] border border-[#f3df9c] px-2.5 py-1.5 text-[12px] text-[#854d0e]">
                <TriangleAlert className="w-3.5 h-3.5 shrink-0 mt-0.5" /> {rupees(c.maintenance_given)} for maintenance was already given for this trip. Check before you approve.
              </p>
            )}
            <Decide c={c} onDone={onChanged} />
          </div>
        ))}
      </section>

      <section className="space-y-2">
        <h2 className="text-[15px] font-bold text-ink-secondary">To pay ({rupees(sum(toPay))})</h2>
        {!groups.length && <Empty>Nothing to pay.</Empty>}
        {groups.map((g) => (
          <div key={g.first.id} className="bg-white rounded-xl border border-hairline p-3">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="min-w-0">
                <p className="text-[14px] font-bold text-ink-secondary">{g.first.driver} · {rupees(sum(g.list))}</p>
                <p className="text-[12.5px] text-ink-mute">
                  {g.first.lr_id ? `${g.first.lr_no} to ${g.first.to_location}` : "No trip"} ·{" "}
                  <span className={`font-semibold ${g.done ? "text-emerald-700" : "text-[#a16207]"}`}>{!g.first.lr_id ? "Ready to pay" : g.done ? "Trip finished" : "Trip not finished"}</span>
                </p>
              </div>
              <button onClick={() => setPaying(g)} className={`h-9 px-4 rounded-lg text-[13px] font-semibold ${g.done ? "bg-emerald-600 text-white" : "border border-hairline text-ink-secondary"}`}>
                {g.done ? `Pay ${rupees(sum(g.list))}` : "Pay early"}
              </button>
            </div>
            <ul className="mt-2 border-t border-hairline divide-y divide-hairline">
              {g.list.map((c) => (
                <li key={c.id} className="pt-2.5 pb-0.5">
                  <Claim c={c} onPhotos={() => setView(c)} />
                  <button onClick={() => reopen(c)} className={link}>Check again</button>
                </li>
              ))}
            </ul>
          </div>
        ))}
      </section>

      {closed.length > 0 && (
        <section className="space-y-2">
          <h2 className="text-[15px] font-bold text-ink-secondary">Done (last 60 days)</h2>
          <ul className="bg-white rounded-xl border border-hairline px-4 divide-y divide-hairline">
            {closed.map((c) => (
              <li key={c.id} className="pt-2.5 pb-0.5">
                <Claim c={c} full onPhotos={() => setView(c)} />
                <button onClick={() => (c.paid_on ? undo(c) : reopen(c))} className={link}>{c.paid_on ? "Undo payment" : "Check again"}</button>
              </li>
            ))}
          </ul>
        </section>
      )}

      {view && <Photos c={view} onClose={() => setView(null)} />}
      {paying && (
        <Pay
          g={paying}
          onClose={() => setPaying(null)}
          onDone={() => {
            setPaying(null);
            onChanged();
          }}
        />
      )}
    </div>
  );
}

// full: also the driver and truck (a payment group already says whose it is). Compact: two lines, links inline.
function Claim({ c, full, onPhotos }) {
  const Icon = CLAIM_ICON[c.kind];
  const [state, tone] = claimState(c);
  const refused = c.status === "rejected";
  const link = "inline-flex items-center gap-1 font-semibold text-primary hover:underline";
  return (
    <div className="flex gap-2.5">
      <span className="w-8 h-8 rounded-lg bg-surface-container text-ink-mute flex items-center justify-center shrink-0">
        <Icon className="w-4 h-4" />
      </span>
      <div className="flex-1 min-w-0">
        <div className="flex justify-between items-baseline gap-3">
          <p className="text-[14px] font-semibold text-ink-secondary truncate">{claimLabel(c.kind)}{full && ` · ${c.driver}`}</p>
          <p className={`text-[15px] font-bold shrink-0 ${refused ? "line-through text-ink-mute" : "text-ink-secondary"}`}>{rupees(refused ? c.amount : claimValue(c))}</p>
        </div>
        <p className="text-[12px] text-ink-mute flex flex-wrap items-center gap-x-2 gap-y-1 mt-0.5">
          {full && c.vehicle_no && <Plate no={c.vehicle_no} small />}
          <span>{fmtDate(c.spent_on)}{full && (c.lr_no ? ` · ${c.lr_no} to ${c.to_location}` : " · No trip")}</span>
          <span className={`font-semibold ${tone}`}>{state}</span>
          <button onClick={onPhotos} className={link}><ImageIcon className="w-3.5 h-3.5" /> {c.has_receipt ? "Photo + receipt" : "Photo"}</button>
          <a href={mapLink(c)} target="_blank" rel="noreferrer" className={link}><MapPin className="w-3.5 h-3.5" /> Map</a>
        </p>
        {c.status === "approved" && c.approved_amount < c.amount && <p className="text-[12px] text-[#a16207]">Driver asked {rupees(c.amount)}</p>}
        {c.note && <p className="text-[12.5px] text-ink-secondary mt-0.5">“{c.note}”</p>}
        {c.office_note && <p className="text-[12px] text-ink-mute">Office: {c.office_note}</p>}
      </div>
    </div>
  );
}

function Decide({ c, onDone }) {
  const [amount, setAmount] = useState(String(c.amount));
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  async function go(action) {
    setBusy(true);
    setError("");
    try {
      await api.claims.decide(c.id, { action, amount: Number(amount), office_note: note });
      await onDone();
    } catch (e) {
      setError(e.message);
    }
    setBusy(false);
  }
  const box = "h-9 rounded-lg border border-hairline bg-white text-[13px] text-ink-secondary focus-within:border-primary focus:border-primary focus:outline-none";
  return (
    <div className="mt-2.5 pt-2.5 border-t border-hairline">
      <div className="flex flex-wrap items-center gap-2">
        <label className={`${box} w-[104px] px-2 flex items-center gap-1`}>
          <span className="text-ink-mute">₹</span>
          <input inputMode="decimal" aria-label="Amount to approve" value={amount} onChange={(e) => setAmount(e.target.value.replace(/[^\d.]/g, ""))}
            className="w-full min-w-0 bg-transparent font-semibold focus:outline-none" />
        </label>
        <input aria-label="Reason" value={note} onChange={(e) => setNote(e.target.value)} placeholder="Reason to cut or reject (driver sees it)" className={`${box} px-2.5 flex-1 min-w-[180px]`} />
        <div className="flex gap-2 w-full sm:w-auto">
          <button disabled={busy} onClick={() => go("reject")} className="h-9 px-3.5 flex-1 sm:flex-none rounded-lg border border-hairline text-error text-[13px] font-semibold disabled:opacity-60">Reject</button>
          <button disabled={busy} onClick={() => go("approve")} className="h-9 px-4 flex-[2] sm:flex-none rounded-lg bg-primary text-white text-[13px] font-semibold disabled:opacity-60 whitespace-nowrap">Approve {rupees(amount)}</button>
        </div>
      </div>
      {error && <p className="text-error text-[12.5px] mt-1.5">{error}</p>}
    </div>
  );
}

function Photos({ c, onClose }) {
  const [d, setD] = useState(null);
  const [error, setError] = useState("");
  const [pick, setPick] = useState("photo");
  const [zoom, setZoom] = useState(false);
  useEffect(() => {
    api.claims.photos(c.id).then(setD).catch((e) => setError(e.message));
  }, [c.id]);
  const shots = d ? [["photo", "Live photo", d.photo], ["receipt", "Receipt", d.receipt]] : [];
  const [, name, src] = shots.find(([k]) => k === pick) || [];
  return (
    <Modal title={`${claimLabel(c.kind)} · ${c.driver}`} onClose={onClose} wide>
      {!d ? (
        <p className="py-10 text-center text-sm text-ink-mute">{error || "Loading…"}</p>
      ) : (
        <div className="space-y-3">
          <div className="grid grid-cols-2 gap-1 p-1 rounded-lg bg-surface-container" role="tablist">
            {shots.map(([k, label, s]) => (
              <button key={k} role="tab" aria-selected={pick === k} disabled={!s} onClick={() => { setPick(k); setZoom(false); }}
                className={`h-11 rounded-md text-[14px] font-semibold disabled:opacity-40 ${pick === k ? "bg-white text-ink-secondary shadow-sm" : "text-ink-mute"}`}>
                {label}{!s && " (none)"}
              </button>
            ))}
          </div>
          <div className={`rounded-md bg-surface-container ${zoom ? "max-h-[70dvh] overflow-auto" : ""}`}>
            <img src={src} alt={name} onClick={() => setZoom(!zoom)}
              className={zoom ? "max-w-none w-[200%] cursor-zoom-out" : "w-full max-h-[70dvh] object-contain cursor-zoom-in"} />
          </div>
          <p className="text-[12px] text-ink-mute">{zoom ? "Tap the picture again to fit it" : "Tap the picture to zoom in"}</p>
          <a href={mapLink(c)} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1.5 h-10 text-[14px] font-semibold text-primary">
            <MapPin className="w-4 h-4" /> See the place on the map (within {Math.round(c.accuracy)} m)
          </a>
        </div>
      )}
    </Modal>
  );
}

function Pay({ g, onClose, onDone }) {
  const { user } = useAuth();
  const [f, setF] = useState({ paid_on: todayIST(), paid_by: user?.name || "", mode: "Cash" });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const set = (k) => (e) => setF((x) => ({ ...x, [k]: e.target.value }));
  const total = rupees(sum(g.list));
  async function go(e) {
    e.preventDefault();
    setBusy(true);
    setError("");
    try {
      await api.claims.pay({ ...f, ids: g.list.map((c) => c.id), early: !g.done });
      onDone();
    } catch (err) {
      setError(err.message);
      setBusy(false);
    }
  }
  const label = "block text-[12px] font-semibold text-ink-mute mb-1";
  return (
    <Modal title={`Pay ${g.first.driver} ${total}`} onClose={onClose}>
      <form onSubmit={go} className="space-y-4">
        {!g.done && <p className="rounded-lg bg-[#fffbec] border border-[#f3df9c] px-3 py-2 text-[13px] text-[#854d0e]">This trip is not finished yet.</p>}
        <label className="block">
          <span className={label}>Paid on</span>
          <input type="date" className="input" value={f.paid_on} onChange={set("paid_on")} required />
        </label>
        <label className="block">
          <span className={label}>Paid by</span>
          <input className="input" value={f.paid_by} onChange={set("paid_by")} required />
        </label>
        <label className="block">
          <span className={label}>How</span>
          <select className="input" value={f.mode} onChange={set("mode")}>
            {["Cash", "UPI", "Bank"].map((m) => <option key={m}>{m}</option>)}
          </select>
        </label>
        <p className="text-[12.5px] text-ink-mute">Give the money first, then save. It is added to Expenses by itself.</p>
        {error && <p className="text-error text-sm">{error}</p>}
        <button disabled={busy} className="w-full h-12 rounded-lg bg-emerald-600 text-white font-semibold disabled:opacity-60">{busy ? "Saving…" : `I have paid ${total}`}</button>
      </form>
    </Modal>
  );
}

const Empty = ({ children }) => <p className="rounded-lg border border-dashed border-hairline bg-white py-6 text-center text-[13px] text-ink-mute">{children}</p>;
