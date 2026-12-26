"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { BadgeCheck, ClipboardPaste, Copy, Download, CirclePlay, Wallet, Image as ImageIcon, QrCode, Share2, ImagePlus, Loader2, MapPin, Smartphone, TriangleAlert, X } from "lucide-react";
import { api } from "../lib/api";
import Skeleton from "../components/Skeleton";
import { useAuth } from "../lib/AuthContext";
import { claimLabel, claimValue, mapLink, tripDone } from "../lib/claims";
import { rupees } from "../lib/expenses";
import { compressPhoto } from "../lib/image";
import { fmtDate, todayIST } from "../lib/papers";
import { askConfirm } from "../components/confirm";
import { isPhone } from "../components/InstallPrompt";
import { isIos, parseUpi, payLinks, readQr } from "../lib/upi";
import { CLAIM_ICON, claimState } from "../components/ClaimLine";
import { Modal, Plate } from "./Fleet";

const sum = (list) => list.reduce((t, c) => t + claimValue(c), 0);

// Office: what drivers paid themselves (grease, puncture, emergency). Check → pay when the trip ends.
export default function DriverPayments({ claims, onChanged }) {
  const [view, setView] = useState(null); // { c, start }: claim whose photos are open, and which one first
  const [paying, setPaying] = useState(null); // group being paid
  const [error, setError] = useState("");

  if (!claims) return <Skeleton />;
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
            <Claim c={c} full onPhotos={(start = "photo") => setView({ c, start })} />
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
                  <Claim c={c} onPhotos={(start = "photo") => setView({ c, start })} />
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
                <Claim c={c} full onPhotos={(start = "photo") => setView({ c, start })} />
                <button onClick={() => (c.paid_on ? undo(c) : reopen(c))} className={link}>{c.paid_on ? "Undo payment" : "Check again"}</button>
              </li>
            ))}
          </ul>
        </section>
      )}

      {view && <Photos c={view.c} start={view.start} onClose={() => setView(null)} />}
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
          <button onClick={() => onPhotos()} className={link}><ImageIcon className="w-3.5 h-3.5" /> {c.has_receipt ? "Photo + receipt" : "Photo"}</button>
          {c.has_video && <button onClick={() => onPhotos("video")} className={`${link} !text-[#be123c]`}><CirclePlay className="w-3.5 h-3.5" /> Video</button>}
          {c.video_coming && <span className="font-semibold text-[#a16207]">Video coming…</span>}
          {c.has_qr && <button onClick={() => onPhotos("qr")} className={`${link} !text-[#7c3aed]`}><QrCode className="w-3.5 h-3.5" /> Shop QR</button>}
          {c.has_pay_proof && <button onClick={() => onPhotos("pay")} className={`${link} !text-emerald-700`}><BadgeCheck className="w-3.5 h-3.5" /> Payment SS</button>}
          <a href={mapLink(c)} target="_blank" rel="noreferrer" className={link}><MapPin className="w-3.5 h-3.5" /> Map</a>
        </p>
        {c.status === "approved" && c.approved_amount < c.amount && <p className="text-[12px] text-[#a16207]">Driver asked {rupees(c.amount)}</p>}
        {c.note && <p className="text-[12.5px] text-ink-secondary mt-0.5">“{c.note}”</p>}
        {c.office_note && <p className="text-[12px] text-ink-mute">Office: {c.office_note}</p>}
      </div>
    </div>
  );
}

// Reject right here (reason needed); Approve opens the approve box.
function Decide({ c, onDone }) {
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [open, setOpen] = useState(false);
  async function reject() {
    setBusy(true);
    setError("");
    try {
      await api.claims.decide(c.id, { action: "reject", office_note: note });
      await onDone();
    } catch (e) {
      setError(e.message);
    }
    setBusy(false);
  }
  return (
    <div className="mt-2.5 pt-2.5 border-t border-hairline">
      <div className="flex flex-wrap items-center gap-2">
        <input aria-label="Reason to reject" value={note} onChange={(e) => setNote(e.target.value)} placeholder="Reason to reject (driver sees it)"
          className="h-9 px-2.5 flex-1 min-w-[180px] rounded-lg border border-hairline bg-white text-[13px] text-ink-secondary focus:border-primary focus:outline-none" />
        <div className="flex gap-2 w-full sm:w-auto">
          <button disabled={busy} onClick={reject} className="h-9 px-3.5 flex-1 sm:flex-none rounded-lg border border-hairline text-error text-[13px] font-semibold disabled:opacity-60">Reject</button>
          <button disabled={busy} onClick={() => setOpen(true)} className="h-9 px-4 flex-[2] sm:flex-none rounded-lg bg-primary text-white text-[13px] font-semibold disabled:opacity-60 whitespace-nowrap">Approve {rupees(c.amount)}…</button>
        </div>
      </div>
      {error && <p className="text-error text-[12.5px] mt-1.5">{error}</p>}
      {open && <Approve c={c} onClose={() => setOpen(false)} onDone={() => { setOpen(false); onDone(); }} />}
    </div>
  );
}

const usePayForm = () => {
  const { user } = useAuth();
  return useState({ paid_on: todayIST(), paid_by: user?.name || "", mode: "UPI", proof: null });
};

// Approve, then pay now or keep it for later (grease is usually paid later, with the trip money).
function Approve({ c, onClose, onDone }) {
  const [amount, setAmount] = useState(String(c.amount));
  const [note, setNote] = useState("");
  const [now, setNow] = useState(c.kind !== "grease");
  const [pay, setPay] = usePayForm();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [approved, setApproved] = useState(false); // approved, but the payment failed
  const value = Number(amount) || 0;
  const cut = value > 0 && value < c.amount;
  async function go(e) {
    e.preventDefault();
    setBusy(true);
    setError("");
    try {
      if (!approved) await api.claims.decide(c.id, { action: "approve", amount: value, office_note: note });
      setApproved(true);
      if (now) await api.claims.pay({ ...pay, ids: [c.id], early: true });
      onDone();
    } catch (err) {
      setError(err.message);
      setBusy(false);
    }
  }
  const label = "block text-[12px] font-semibold text-ink-mute mb-1";
  const choice = (on) => `text-left rounded-xl border-2 p-3 transition ${on ? "border-primary bg-[#eef6f9]" : "border-hairline bg-white"}`;
  return (
    <Modal title={`Approve ${claimLabel(c.kind).toLowerCase()} · ${c.driver}`} onClose={onClose}>
      <form onSubmit={go} className="space-y-4">
        <div className="rounded-xl bg-surface-container px-3 py-2.5 text-[13px] text-ink-secondary">
          <p className="font-semibold">Driver asked {rupees(c.amount)} · {fmtDate(c.spent_on)}</p>
          <p className="text-ink-mute">{c.lr_no ? `${c.lr_no} to ${c.to_location}` : "No trip"}{c.vehicle_no && ` · ${c.vehicle_no}`}</p>
          {c.note && <p className="mt-0.5">“{c.note}”</p>}
        </div>
        <div className="grid grid-cols-[130px_1fr] gap-2">
          <label>
            <span className={label}>Amount to approve</span>
            <span className="flex items-center gap-1 h-11 px-3 rounded-lg border border-hairline focus-within:border-primary">
              <span className="text-ink-mute">₹</span>
              <input inputMode="decimal" disabled={approved} value={amount} onChange={(e) => setAmount(e.target.value.replace(/[^\d.]/g, ""))}
                className="w-full min-w-0 bg-transparent text-[16px] font-bold focus:outline-none" />
            </span>
          </label>
          <label>
            <span className={label}>{cut ? "Why less? (driver sees it) *" : "Note for driver (optional)"}</span>
            <input className="input !h-11" disabled={approved} value={note} onChange={(e) => setNote(e.target.value)} />
          </label>
        </div>
        <div>
          <span className={label}>When will you pay?</span>
          <div className="grid grid-cols-2 gap-2">
            <button type="button" onClick={() => setNow(false)} aria-pressed={!now} className={choice(!now)}>
              <span className="block text-[14px] font-bold text-ink-secondary">Pay later</span>
              <span className="block text-[12px] text-ink-mute">Stays in “To pay”, pay with the trip money</span>
            </button>
            <button type="button" onClick={() => setNow(true)} aria-pressed={now} className={choice(now)}>
              <span className="block text-[14px] font-bold text-ink-secondary">Pay now</span>
              <span className="block text-[12px] text-ink-mute">Give the money now and save it</span>
            </button>
          </div>
        </div>
        {now && c.has_qr && <ShopQr c={c} amount={value} />}
        {now && <PayFields f={pay} setF={setPay} ask={{ label: `${claimLabel(c.kind)} · ${c.driver}${c.vehicle_no ? ` · ${c.vehicle_no}` : ""}`, amount: value }} />}
        {approved && error && <p className="text-[12.5px] text-[#854d0e]">Approved. The payment was not saved, so it is in “To pay”.</p>}
        {error && <p className="text-error text-sm">{error}</p>}
        <button disabled={busy || !(value >= 1) || (cut && !note.trim())} className={`w-full h-12 rounded-lg text-white font-semibold disabled:opacity-50 ${now ? "bg-emerald-600" : "bg-primary"}`}>
          {busy ? "Saving…" : now ? `Approve & I have paid ${rupees(value)}` : `Approve ${rupees(value)}, pay later`}
        </button>
      </form>
    </Modal>
  );
}

// Date, who paid and our UPI payment screenshot: pick a file, paste it, or "Send to my phone" (the phone of this
// login gets an alert, pastes the screenshot, and it shows here by itself). All driver payments are UPI.
// ask = { label, amount }: what the phone alert says.
function PayFields({ f, setF, ask }) {
  const fileRef = useRef(null);
  const [error, setError] = useState("");
  const [wait, setWait] = useState(null); // { id, phones } while waiting for the phone
  const [fromPhone, setFromPhone] = useState(false);
  const [onPhone, setOnPhone] = useState(true);
  useEffect(() => setOnPhone(isPhone()), []);
  useEffect(() => {
    if (!wait) return;
    const t = setInterval(async () => {
      try {
        const r = await api.proof.get(wait.id);
        if (r.photo) {
          setF((x) => ({ ...x, proof: r.photo }));
          setFromPhone(true);
          setWait(null);
        }
      } catch {}
    }, 2000);
    return () => clearInterval(t);
  }, [wait?.id]);
  async function toPhone() {
    setError("");
    try {
      setWait(await api.proof.ask(ask));
    } catch (e) {
      setError(e.message);
    }
  }
  const set = (k, v) => setF((x) => ({ ...x, [k]: v }));
  async function add(file) {
    if (!file) return;
    setError("");
    try {
      set("proof", await compressPhoto(file, { maxSide: 1600, maxBytes: 340_000 }));
    } catch (e) {
      setError(e.message);
    }
  }
  // Phone: in GPay / PhonePe share the payment → Copy (or long-press the screenshot → Copy), then tap Paste.
  async function paste() {
    setError("");
    try {
      if (!navigator.clipboard?.read) throw new Error("This browser can't paste pictures. Use Add screenshot.");
      for (const item of await navigator.clipboard.read()) {
        const type = item.types.find((t) => t.startsWith("image/"));
        if (type) return add(new File([await item.getType(type)], "pasted", { type }));
      }
      setError("No screenshot copied. Copy the payment screenshot first, then tap Paste.");
    } catch (e) {
      setError(e.name === "NotAllowedError" ? "Paste was cancelled. Tap Paste, then allow it." : e.message);
    }
  }
  useEffect(() => {
    const onPaste = (e) => add([...(e.clipboardData?.files || [])].find((x) => x.type.startsWith("image/")));
    window.addEventListener("paste", onPaste);
    return () => window.removeEventListener("paste", onPaste);
  }, []);
  const label = "block text-[12px] font-semibold text-ink-mute mb-1";
  return (
    <div className="space-y-3 rounded-xl border border-hairline p-3">
      <div className="grid grid-cols-2 gap-2">
        <label>
          <span className={label}>Paid on</span>
          <input type="date" className="input" value={f.paid_on} onChange={(e) => set("paid_on", e.target.value)} required />
        </label>
        <label>
          <span className={label}>Paid by</span>
          <input className="input" value={f.paid_by} onChange={(e) => set("paid_by", e.target.value)} required />
        </label>
      </div>
      <div>
        <span className={label}>UPI payment screenshot</span>
        {f.proof ? (
          <div className="flex items-center gap-3 rounded-lg border-2 border-emerald-400/70 p-2">
            <img src={f.proof} alt="Payment screenshot" className="w-12 h-12 rounded-md object-cover" />
            <span className="flex-1 text-[13px] font-semibold text-ink-secondary">Screenshot added{fromPhone && " from your phone"}</span>
            <button type="button" onClick={() => { set("proof", null); setFromPhone(false); }} aria-label="Remove screenshot" className="w-9 h-9 flex items-center justify-center text-ink-mute"><X className="w-4 h-4" /></button>
          </div>
        ) : wait ? (
          <div className="rounded-lg border-2 border-primary/40 bg-[#eef6f9] p-3 space-y-2">
            <p className="flex items-center gap-2 text-[13.5px] font-bold text-ink-secondary">
              <Loader2 className="w-4 h-4 animate-spin text-primary" /> Waiting for your phone…
            </p>
            {wait.phones ? (
              <p className="text-[12.5px] text-ink-secondary">Alert sent to {wait.phones === 1 ? "your phone" : `${wait.phones} phones`}. Pay in GPay / PhonePe, then tap the alert, paste the screenshot and send. It shows here by itself.</p>
            ) : (
              <p className="text-[12.5px] text-ink-secondary">
                No phone gets alerts for this login yet. On the phone: open the app, log in, In-Transit &amp; Approvals → <b>Turn on</b>. For now, open this on the phone:{" "}
                <span className="font-mono text-[11.5px] break-all select-all">{`${location.origin}/proof/${wait.id}`}</span>
              </p>
            )}
            <div className="flex gap-3 text-[12.5px] font-semibold">
              <button type="button" onClick={toPhone} className="text-primary underline">Send again</button>
              <button type="button" onClick={() => setWait(null)} className="text-ink-mute underline">Cancel</button>
            </div>
          </div>
        ) : (
          <div className={`grid gap-2 ${onPhone ? "grid-cols-2" : "sm:grid-cols-3"}`}>
            <button type="button" onClick={() => fileRef.current?.click()} className="h-11 rounded-lg border-2 border-dashed border-[#c9d7de] text-primary text-[13.5px] font-semibold flex items-center justify-center gap-2">
              <ImagePlus className="w-4 h-4" /> Add screenshot
            </button>
            <button type="button" onClick={paste} className="h-11 rounded-lg border-2 border-primary/50 bg-[#eef6f9] text-primary text-[13.5px] font-semibold flex items-center justify-center gap-2">
              <ClipboardPaste className="w-4 h-4" /> Paste copied{!onPhone && <span className="font-normal text-ink-mute hidden lg:inline">· Ctrl+V</span>}
            </button>
            {!onPhone && ask && (
              <button type="button" onClick={toPhone} className="h-11 rounded-lg bg-primary text-white text-[13.5px] font-semibold flex items-center justify-center gap-2">
                <Smartphone className="w-4 h-4" /> Send to my phone
              </button>
            )}
          </div>
        )}
        <input ref={fileRef} type="file" accept="image/*" hidden onChange={(e) => { add(e.target.files[0]); e.target.value = ""; }} />
        {error && <p className="text-error text-[12.5px] mt-1">{error}</p>}
      </div>
      <p className="text-[12px] text-ink-mute">Give the money first, then save. It goes into Expenses by itself.</p>
    </div>
  );
}

// start: which picture opens first ("pay" = our UPI payment screenshot, once paid).
function Photos({ c, start = "photo", onClose }) {
  const [d, setD] = useState(null);
  const [error, setError] = useState("");
  const [pick, setPick] = useState(start);
  const [zoom, setZoom] = useState(false);
  useEffect(() => {
    api.claims.photos(c.id).then(setD).catch((e) => setError(e.message));
  }, [c.id]);
  const shots = d ? [["photo", "Live photo", d.photo], ...(c.has_video ? [["video", "Video", true]] : []), ["receipt", "Receipt", d.receipt], ...(c.has_qr ? [["qr", "Shop QR", d.qr]] : []), ...(c.paid_on ? [["pay", "Our payment", d.pay_proof]] : [])] : [];
  const [, name, src] = shots.find(([k]) => k === pick) || [];
  return (
    <Modal title={`${claimLabel(c.kind)} · ${c.driver}`} onClose={onClose} wide>
      {!d ? (
        <p className="py-10 text-center text-sm text-ink-mute">{error || "Loading…"}</p>
      ) : (
        <div className="space-y-3">
          <div className="grid gap-1 p-1 rounded-lg bg-surface-container" style={{ gridTemplateColumns: `repeat(${shots.length}, minmax(0, 1fr))` }} role="tablist">
            {shots.map(([k, label, s]) => (
              <button key={k} role="tab" aria-selected={pick === k} disabled={!s} onClick={() => { setPick(k); setZoom(false); }}
                className={`h-11 rounded-md text-[14px] font-semibold disabled:opacity-40 ${pick === k ? "bg-white text-ink-secondary shadow-sm" : "text-ink-mute"}`}>
                {label}{!s && " (none)"}
              </button>
            ))}
          </div>
          {pick === "video" ? <ClaimVideo id={c.id} /> : <>
          <div className={`rounded-md bg-surface-container ${zoom ? "max-h-[70dvh] overflow-auto" : ""}`}>
            <img src={src} alt={name} onClick={() => setZoom(!zoom)}
              className={zoom ? "max-w-none w-[200%] cursor-zoom-out" : "w-full max-h-[70dvh] object-contain cursor-zoom-in"} />
          </div>
          {pick === "qr" && <ShareQr qr={src} c={c} />}
          <p className="text-[12px] text-ink-mute">{zoom ? "Tap the picture again to fit it" : "Tap the picture to zoom in"}</p>
          </>}
          <a href={mapLink(c)} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1.5 h-10 text-[14px] font-semibold text-primary">
            <MapPin className="w-4 h-4" /> See the place on the map (within {Math.round(c.accuracy)} m)
          </a>
        </div>
      )}
    </Modal>
  );
}

function ClaimVideo({ id }) {
  const [v, setV] = useState(null);
  const [error, setError] = useState("");
  useEffect(() => {
    api.claims.video(id).then(setV).catch((e) => setError(e.message));
  }, [id]);
  if (!v) return <p className="py-10 text-center text-sm text-ink-mute">{error || "Loading…"}</p>;
  // A phone's recording has no length written in it; jumping to the end makes the player find it, so its bar works.
  const findLength = ({ target: el }) => {
    if (el.duration !== Infinity) return;
    el.ondurationchange = () => ((el.ondurationchange = null), (el.currentTime = 0));
    el.currentTime = 1e7;
  };
  return (
    <>
      <video src={v.url} controls autoPlay playsInline onLoadedMetadata={findLength} onError={() => setError("This video can't be played here. Close it and open it again.")} className="w-full max-h-[70dvh] rounded-md bg-black" />
      {error && <p className="text-error text-[13px]">{error}</p>}
      <p className="text-[13px] text-ink-secondary">
        Recorded {new Date(v.at).toLocaleString("en-IN", { timeZone: "Asia/Kolkata", dateStyle: "medium", timeStyle: "short" })}
        {v.lat != null && <> · <a href={mapLink(v)} target="_blank" rel="noreferrer" className="font-semibold text-primary">Place of the video</a></>}
      </p>
    </>
  );
}

// The shop's UPI QR the driver sent: the office pays the shop directly. Phone: Share → GPay / PhonePe scans it.
// Computer: scan the QR on the screen with the phone.
function ShopQr({ c, amount }) {
  const [qr, setQr] = useState(null);
  useEffect(() => {
    api.claims.photos(c.id).then((d) => setQr(d.qr)).catch(() => {});
  }, [c.id]);
  return (
    <div className="rounded-xl border-2 border-[#ddd0fb] bg-[#faf7ff] p-3 flex flex-col sm:flex-row gap-3 sm:items-center">
      {qr ? <img src={qr} alt="Shop QR" className="w-28 h-28 rounded-lg object-contain bg-white shrink-0" /> : <span className="w-28 h-28 rounded-lg bg-white shrink-0" />}
      <div className="flex-1 min-w-0 space-y-2">
        <p className="text-[13px] font-bold text-ink-secondary">Pay the shop by its QR{c.driver && ` · ${claimLabel(c.kind)} · ${c.driver}`}</p>
        {qr && <ShareQr qr={qr} c={c} amount={amount} />}
      </div>
    </div>
  );
}

// dataURL → a file the share sheet can hand to GPay / PhonePe (made without waiting, so the tap still counts).
function qrFile(qr) {
  const [head, data] = qr.split(",");
  const type = head.slice(5, head.indexOf(";"));
  const bytes = Uint8Array.from(atob(data), (ch) => ch.charCodeAt(0));
  return new File([bytes], `shop-qr.${type.split("/")[1] || "jpg"}`, { type });
}

// Pay buttons from the QR (the app opens with the shop and amount filled in), plus Share / Save of the picture.
// iPhone: one link per app (it has no UPI app chooser). Android: upi:// lists every UPI app. Computer: scan the QR.
function ShareQr({ qr, c, amount = claimValue(c) }) {
  const [msg, setMsg] = useState("");
  const [upi, setUpi] = useState(undefined); // undefined = reading, null = not a UPI QR
  const [where, setWhere] = useState({ phone: false, ios: false });
  useEffect(() => setWhere({ phone: isPhone(), ios: isIos() }), []);
  useEffect(() => {
    let live = true;
    setUpi(undefined);
    readQr(qr).then((t) => live && setUpi(parseUpi(t)), () => live && setUpi(null));
    return () => { live = false; };
  }, [qr]);
  const file = useMemo(() => qr && qrFile(qr), [qr]);
  const canShare = typeof navigator !== "undefined" && file && navigator.canShare?.({ files: [file] });
  const [copied, setCopied] = useState(false);
  async function copyId() {
    setMsg("");
    try {
      await navigator.clipboard.writeText(upi.pa);
      setCopied(true);
    } catch {
      setMsg(`Couldn't copy. The UPI ID is ${upi.pa}`);
    }
  }
  async function share() {
    setMsg("");
    try {
      await navigator.share({ files: [file], title: "Shop QR", text: `${claimLabel(c.kind)} · ${c.driver} · ${rupees(amount)}` });
    } catch (e) {
      if (e.name !== "AbortError") setMsg("Couldn't share. Save the QR and open it in GPay / PhonePe.");
    }
  }
  if (!file) return null;
  const links = upi && payLinks(upi, amount, `${claimLabel(c.kind)} ${c.vehicle_no || ""}`.trim());
  const app = "h-10 px-3 rounded-lg text-white text-[13.5px] font-bold inline-flex items-center gap-1.5";
  return (
    <div className="space-y-2">
      {upi === undefined && <p className="text-[12.5px] text-ink-mute flex items-center gap-1.5"><Loader2 className="w-3.5 h-3.5 animate-spin" /> Reading the QR…</p>}
      {upi === null && <p className="text-[12.5px] text-[#b45309]">This QR can't be read as a UPI QR. Scan the picture in GPay / PhonePe, or ask the driver for a clearer photo.</p>}
      {links && (
        <>
          <p className="text-[12.5px] text-ink-secondary break-all">
            Pays <b>{upi.pn || "the shop"}</b> · {upi.pa} · <span className={upi.merchant ? "text-emerald-700" : "text-[#b45309]"}>{upi.merchant ? "shop account" : "personal UPI ID"}</span>
          </p>
          {where.phone ? (
            <div className="flex flex-wrap gap-2">
              {where.ios ? (
                <>
                  {upi.merchant && <a href={links.gpay} className={`${app} bg-[#1a73e8]`}>Pay {rupees(amount)} in GPay</a>}
                  <a href={links.phonepe} className={`${app} bg-[#5f259f]`}>{upi.merchant ? "PhonePe" : `Pay ${rupees(amount)} in PhonePe`}</a>
                  <a href={links.paytm} className={`${app} bg-[#00baf2]`}>Paytm</a>
                </>
              ) : (
                <a href={links.upi} className={`${app} bg-emerald-600`}><Wallet className="w-4 h-4" /> Pay {rupees(amount)} in UPI app</a>
              )}
              <button type="button" onClick={copyId} className="h-10 px-3 rounded-lg border-2 border-[#1a73e8]/40 text-[#1a73e8] text-[13px] font-bold inline-flex items-center gap-1.5">
                <Copy className="w-4 h-4" /> {copied ? "UPI ID copied" : "Copy UPI ID"}
              </button>
            </div>
          ) : (
            <p className="text-[12.5px] text-ink-mute">Scan this QR with GPay / PhonePe on your phone, or open this on the phone to pay with one tap.</p>
          )}
          {where.phone && (
            <p className="text-[11.5px] text-ink-mute">
              {links.amountSet ? `${rupees(links.amountSet)} is filled in.` : `Type ${rupees(amount)} in the app.`}{" "}
              {upi.merchant ? "If GPay says “declined for security reasons”" : "GPay doesn't allow pay links to a personal UPI ID"}: tap <b>Copy UPI ID</b> → open GPay → <b>Pay UPI ID or number</b> → paste → type {rupees(amount)}.
            </p>
          )}
        </>
      )}
      <div className="flex flex-wrap items-center gap-2">
        {canShare && (
          <button type="button" onClick={share} className="h-10 px-3 rounded-lg border border-[#ddd0fb] text-[#7c3aed] text-[13px] font-semibold inline-flex items-center gap-1.5">
            <Share2 className="w-4 h-4" /> Share QR
          </button>
        )}
        {upi === null && !where.phone && <span className="text-[12.5px] text-ink-mute">Scan this QR from the screen with your phone.</span>}
        <a href={qr} download={file.name} className="h-10 px-3 rounded-lg border border-hairline text-[13px] font-semibold text-ink-secondary inline-flex items-center gap-1.5">
          <Download className="w-4 h-4" /> Save
        </a>
      </div>
      {msg && <p className="text-[12px] text-error">{msg}</p>}
    </div>
  );
}

function Pay({ g, onClose, onDone }) {
  const [f, setF] = usePayForm();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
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
  return (
    <Modal title={`Pay ${g.first.driver} ${total}`} onClose={onClose}>
      <form onSubmit={go} className="space-y-4">
        {!g.done && <p className="rounded-lg bg-[#fffbec] border border-[#f3df9c] px-3 py-2 text-[13px] text-[#854d0e]">This trip is not finished yet.</p>}
        {g.list.filter((c) => c.has_qr).map((c) => <ShopQr key={c.id} c={c} />)}
        <PayFields f={f} setF={setF} ask={{ label: `${g.list.map((c) => claimLabel(c.kind)).join(", ")} · ${g.first.driver}`, amount: sum(g.list) }} />
        {error && <p className="text-error text-sm">{error}</p>}
        <button disabled={busy} className="w-full h-12 rounded-lg bg-emerald-600 text-white font-semibold disabled:opacity-60">{busy ? "Saving…" : `I have paid ${total}`}</button>
      </form>
    </Modal>
  );
}

const Empty = ({ children }) => <p className="rounded-lg border border-dashed border-hairline bg-white py-6 text-center text-[13px] text-ink-mute">{children}</p>;
