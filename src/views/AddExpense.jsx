"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { createPortal } from "react-dom";
import {
  ArrowLeft, ArrowRight, Building2, CalendarDays, Camera, Check, ChevronDown, ClipboardPaste, Clock, Ellipsis, FileText, Fuel, HandCoins,
  Hash, ImagePlus, Landmark, Lock, Milestone, PackageOpen, Receipt, ScanLine, Search, Smartphone, Sparkles,
  TriangleAlert, Truck, User, Wallet, Wrench, X,
} from "lucide-react";
import { api } from "../lib/api";
import { useAuth } from "../lib/AuthContext";
import { claimLabel, tripDone } from "../lib/claims";
import { CATEGORY_KEYS, guessCategory, guessVehicle, rupees } from "../lib/expenses";
import { compressPhoto } from "../lib/image";
import { todayIST } from "../lib/papers";
import BillPhotos, { readBills } from "../components/BillPhotos";
import VoiceReason from "../components/VoiceReason";

// Add Expense from a payment screenshot (shared from PhonePe / GPay, or picked): 1 Proof → 2 Paid to → 3 What for → Saved.

const CAT_LOOK = {
  "Diesel & Fuel": { icon: Fuel, tint: "#c2410c", bg: "#fff4ec" },
  "Driver Payment": { icon: HandCoins, tint: "#7c3aed", bg: "#f5f0ff" },
  "Trip Payment": { icon: Truck, tint: "#13829f", bg: "#e3f2f6" },
  "FASTag & Toll": { icon: Milestone, tint: "#0f766e", bg: "#e8f7f4" },
  "Maintenance & Repairs": { icon: Wrench, tint: "#b45309", bg: "#fdf6e3" },
  "Mathadi & Loading": { icon: PackageOpen, tint: "#4d7c0f", bg: "#f1f8e6" },
  "RTO & Papers": { icon: FileText, tint: "#1d4ed8", bg: "#eaf1ff" },
  Salary: { icon: Wallet, tint: "#be185d", bg: "#fdeef5" },
  "GPS & Office": { icon: Building2, tint: "#475569", bg: "#eef2f6" },
  "Personal & Owner": { icon: User, tint: "#9333ea", bg: "#f7efff" },
  Other: { icon: Ellipsis, tint: "#6b7a87", bg: "#f1f4f7" },
};

const norm = (s = "") => s.toLowerCase().replace(/[^a-z0-9ऀ-ॿ]+/g, " ").trim();
const STEPS = ["Proof", "Paid to & why", "Truck & bills"];

// Old shares can leave a photo in the cache; the page takes it once.
async function takeShared() {
  if (!("caches" in window)) return { bills: [] };
  const cache = await caches.open("shared");
  const keys = await cache.keys();
  const at = (path) => Promise.all(keys.filter((k) => new URL(k.url).pathname.startsWith(path)).map((k) => cache.match(k)));
  const [[p], b, [t]] = await Promise.all(["/shared/proof", "/shared/bill", "/shared/text"].map(at));
  const asFile = async (res) => (res ? new File([await res.blob()], "shared", { type: res.headers.get("content-type") || "image/jpeg" }) : null);
  const out = { file: await asFile(p), bills: await Promise.all(b.map(asFile)), text: t ? await t.text() : "" };
  await Promise.all(keys.map((k) => cache.delete(k)));
  return out;
}

// Shared text without a photo (some apps share "Paid ₹500 to X … UPI Ref 1234…").
function readText(text) {
  const amount = text.match(/(?:₹|rs\.?|inr)\s*([\d,]+(?:\.\d+)?)/i)?.[1]?.replace(/,/g, "") || "";
  const txnId = text.match(/(?:utr|upi ref(?:erence)?|transaction id|txn id|ref(?:erence)? no)\.?[:\s#]*([a-z0-9]{8,})/i)?.[1] || "";
  const paidTo = text.match(/to\s+([A-Za-z][A-Za-z .&]{2,40}?)(?:\s+(?:on|via|using|upi|ref)|[,.\n]|$)/i)?.[1]?.trim() || "";
  return { amount, txnId, paidTo };
}

export default function AddExpense() {
  const { user } = useAuth();
  const router = useRouter();
  const isOffice = ["owner", "dispatcher"].includes(user?.role);

  const [step, setStep] = useState(0);
  const [photo, setPhoto] = useState(null);
  const [bills, setBills] = useState([]); // bill / receipt photos (optional, many)
  const [billsBusy, setBillsBusy] = useState(false);
  const [billNote, setBillNote] = useState(""); // shared pictures that could not become bills
  const [scanning, setScanning] = useState(false);
  const [scan, setScan] = useState(null); // what the screenshot said (status, UPI id, …)
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);
  const [saved, setSaved] = useState(null);
  const [payees, setPayees] = useState([]);
  const [vehicles, setVehicles] = useState([]);
  const [reasons, setReasons] = useState([]); // most used reasons [{ reason, category, n }]
  const [payeeReasons, setPayeeReasons] = useState(new Map()); // name → its top reasons
  const blank = () => ({ amount: "", exp_date: todayIST(), txn_time: "", txn_id: "", pay_app: "", paid_to: "", category: "Other", vehicle_id: "", reason: "" });
  const [f, setF] = useState(blank);
  const [picked, setPicked] = useState({ category: false, vehicle_id: false });
  const [toPay, setToPay] = useState([]); // driver spends the office approved and hasn't paid
  const [driverPick, setDriverPick] = useState(false);
  const fileRef = useRef(null);
  const cameraRef = useRef(null);

  useEffect(() => {
    if (!isOffice) {
      takeShared().catch(() => {}); // not theirs to add: drop it
      return;
    }
    api.expenses
      .suggest()
      .then((d) => {
        setPayees(d.payees || []);
        setReasons(d.reasons || []);
        const m = new Map();
        for (const x of d.payeeReasons || []) m.set(norm(x.name), [...(m.get(norm(x.name)) || []), x]);
        setPayeeReasons(m);
      })
      .catch(() => {});
    const loadToPay = () => api.claims.list().then((l) => setToPay(l.filter((c) => c.status === "approved" && !c.paid_on))).catch(() => {});
    loadToPay();
    // Our trucks (local / line) + the transporters' trucks, each tagged with its group for the truck dropdown.
    Promise.all([api.vehicles.list(true), api.transporters.list().catch(() => [])])
      .then(([own, transporters]) =>
        setVehicles([
          ...own.filter((v) => v.status !== "Sold").map((v) => ({ ...v, group: v.category === "local" ? "local" : "line", sub: v.driver_name || "" })),
          ...transporters.flatMap((t) =>
            (t.vehicles || []).map((v) => ({ ...v, group: t.kind === "line" ? "t-line" : "t-local", sub: t.name }))
          ),
        ])
      )
      .catch(() => {});
    if (new URLSearchParams(location.search).get("shared") === "1") {
      takeShared()
        .then(async ({ file, bills: extra, text }) => {
          if (file) loadPhoto(file);
          else if (text) fill({ ...readText(text), note: text });
          if (!extra.length) return;
          setBillsBusy(true);
          const skipped = await readBills(extra, [], (url) => setBills((l) => [...l, url]));
          setBillsBusy(false);
          setBillNote(skipped);
        })
        .catch(() => {});
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isOffice]);

  const known = useMemo(() => new Map(payees.map((p) => [norm(p.name), p])), [payees]);

  // Sets fields; category / truck keep following the name + reason until picked by hand.
  function set(patch) {
    setF((x) => {
      const n = { ...x, ...patch };
      const past = known.get(norm(n.paid_to));
      if (!picked.category && !("category" in patch) && ("paid_to" in patch || "reason" in patch)) {
        const g = guessCategory(n.paid_to, n.reason);
        n.category = g === "Other" && past?.category ? past.category : g;
      }
      if (!picked.vehicle_id && ("paid_to" in patch || "reason" in patch)) {
        const v = guessVehicle(`${n.paid_to} ${n.reason}`, vehicles)?.id || past?.vehicle_id;
        if (v) n.vehicle_id = String(v);
      }
      return n;
    });
  }

  function fill(d) {
    // A scanned name that matches a past payee uses that spelling (keeps "By person" totals together).
    const name = d.paidTo || "";
    const match = name && payees.find((p) => norm(p.name) === norm(name));
    set({
      amount: d.amount || "",
      exp_date: d.date || todayIST(),
      txn_time: d.time || "",
      txn_id: d.txnId || "",
      pay_app: d.app || "",
      paid_to: match?.name || name,
      reason: d.note && d.note.length < 60 ? d.note : "",
    });
    setScan(d);
  }

  async function loadPhoto(file) {
    setError("");
    try {
      const url = await compressPhoto(file, { maxSide: 1600, maxBytes: 340_000 });
      setPhoto(url);
      setScanning(true);
      const [head, data] = url.split(",");
      const d = await api.expenses.scan(data, head.slice(5, head.indexOf(";")));
      fill(d);
      if (!d.amount) setError("Couldn't read the amount. Please type it.");
    } catch (e) {
      setError(e.message);
    } finally {
      setScanning(false);
    }
  }

  // iPhone: copy the GPay / PhonePe screenshot (long-press → Copy), then tap Paste here.
  async function pasteShot() {
    setError("");
    try {
      if (!navigator.clipboard?.read) throw new Error("This browser can't paste pictures. Use Pick payment screenshot.");
      for (const item of await navigator.clipboard.read()) {
        const type = item.types.find((t) => t.startsWith("image/"));
        if (type) return loadPhoto(new File([await item.getType(type)], "pasted", { type }));
      }
      setError("No screenshot copied. Long-press the screenshot → Copy, then tap Paste again.");
    } catch (e) {
      // NotAllowedError = the iPhone "Paste" bubble was dismissed.
      setError(e.name === "NotAllowedError" ? "Paste was cancelled. Tap Paste, then tap the Paste bubble." : e.message);
    }
  }

  // Computer: Ctrl+V a screenshot on the first screen.
  useEffect(() => {
    if (step !== 0) return;
    const onPaste = (e) => {
      const file = [...(e.clipboardData?.files || [])].find((f) => f.type.startsWith("image/"));
      if (file) {
        e.preventDefault();
        loadPhoto(file);
      }
    };
    window.addEventListener("paste", onPaste);
    return () => window.removeEventListener("paste", onPaste);
  }, [step]);

  async function save() {
    setSaving(true);
    setError("");
    try {
      const row = await api.expenses.create({
        ...f,
        paid_by: user.name,
        reason: f.reason || null,
        payment_photo: photo,
        bills,
      });
      setSaved(row);
      setStep(3);
    } catch (e) {
      setError(e.message);
    } finally {
      setSaving(false);
    }
  }

  // A driver spend the office approved, paid with this screenshot: no new expense here, the spend's own
  // payment writes it (one row per spend) with this proof and transaction id.
  async function payDriver(g) {
    await api.claims.pay({
      ids: g.list.map((c) => c.id),
      paid_on: f.exp_date,
      paid_by: user.name,
      mode: f.pay_app || "UPI",
      proof: photo,
      txn_id: f.txn_id,
      txn_time: f.txn_time,
      pay_app: f.pay_app,
      early: !g.done,
    });
    setToPay((l) => l.filter((c) => !g.list.includes(c)));
    setDriverPick(false);
    setSaved({ driverPay: true, amount: g.total, paid_to: g.first.driver, category: g.list.map((c) => claimLabel(c.kind)).join(", "), vehicle_no: g.first.vehicle_no,
      exp_date: f.exp_date, txn_time: f.txn_time, txn_id: f.txn_id, paid_by: user.name, has_payment_photo: true });
    setStep(3);
  }

  function again() {
    api.claims.list().then((l) => setToPay(l.filter((c) => c.status === "approved" && !c.paid_on))).catch(() => {});
    setF(blank());
    setPicked({ category: false, vehicle_id: false });
    setPhoto(null);
    setBills([]);
    setBillNote("");
    setScan(null);
    setSaved(null);
    setError("");
    setStep(0);
  }

  if (!user) return null;
  if (!isOffice) {
    return (
      <Shell onClose={() => router.replace("/")}>
        <div className="flex-1 flex flex-col items-center justify-center text-center px-8 gap-3">
          <div className="w-16 h-16 rounded-2xl bg-[#fde8e8] text-error flex items-center justify-center">
            <Lock className="w-7 h-7" />
          </div>
          <p className="text-[18px] font-bold text-ink-secondary">Only the Office can add payment proofs</p>
          <p className="text-[13.5px] text-ink-mute">Ask the office to add this expense. Nothing was saved.</p>
          <Link href="/" className="mt-2 h-11 px-6 inline-flex items-center rounded-xl bg-primary text-white font-semibold">
            Go back
          </Link>
        </div>
      </Shell>
    );
  }

  const amountOk = Number(f.amount) > 0;
  const look = CAT_LOOK[f.category] || CAT_LOOK.Other;

  return (
    <Shell
      step={step}
      onBack={step > 0 && step < 3 ? () => { setError(""); setStep(step - 1); } : null}
      onClose={() => (history.length > 1 ? router.back() : router.replace("/expenses"))}
    >
      {step === 0 && (
        <Pane
          title={photo ? "Check the payment" : "Add a payment proof"}
          sub={photo ? "Read from the screenshot. Tap anything to fix it." : "Share a screenshot from PhonePe, GPay or any app — or pick one here."}
          footer={
            photo && (
              <Next disabled={!amountOk || scanning} onClick={() => { setError(""); setStep(1); }}>
                {scanning ? "Reading…" : "Looks right"}
              </Next>
            )
          }
        >
          {!photo ? (
            <div className="space-y-3">
              <button
                onClick={() => fileRef.current?.click()}
                className="w-full rounded-3xl border-2 border-dashed border-primary/35 bg-gradient-to-br from-[#eef8fb] to-white p-6 flex flex-col items-center gap-3 active:scale-[0.99] transition"
              >
                <span className="w-16 h-16 rounded-2xl bg-primary text-white flex items-center justify-center shadow-lg shadow-primary/30">
                  <ImagePlus className="w-7 h-7" />
                </span>
                <span className="text-[16px] font-bold text-ink-secondary">Pick payment screenshot</span>
                <span className="text-[12.5px] text-ink-mute">Amount, date, transaction ID and name fill themselves</span>
              </button>
              <button
                onClick={pasteShot}
                className="w-full h-14 rounded-2xl bg-primary text-white flex items-center justify-center gap-2 text-[15px] font-bold shadow-md shadow-primary/25 active:scale-[0.99] transition"
              >
                <ClipboardPaste className="w-5 h-5" /> Paste copied screenshot
              </button>
              <div className="grid grid-cols-2 gap-3">
                <button onClick={() => cameraRef.current?.click()} className="h-12 rounded-2xl bg-white border border-hairline flex items-center justify-center gap-2 text-[14px] font-semibold text-ink-secondary">
                  <Camera className="w-4 h-4 text-primary" /> Take photo
                </button>
                <button onClick={() => { setScan(null); setStep(1); }} className="h-12 rounded-2xl bg-white border border-hairline text-[14px] font-semibold text-ink-mute">
                  Type by hand
                </button>
              </div>
              <div className="rounded-2xl bg-white border border-hairline p-4 flex gap-3">
                <Smartphone className="w-5 h-5 text-primary shrink-0 mt-0.5" />
                <p className="text-[12.5px] text-ink-mute leading-relaxed">
                  <b className="text-ink-secondary">iPhone:</b> screenshot the payment in GPay / PhonePe → long-press it → <b>Copy</b> → come here → <b>Paste copied screenshot</b>.
                  <br />
                  <b className="text-ink-secondary">Android:</b> in PhonePe / GPay open the payment → <b>Share</b> → pick <b>Siddheshwer</b>.
                </p>
              </div>
            </div>
          ) : (
            <div className="space-y-4">
              <Proof photo={photo} scanning={scanning} status={scan?.status} onChange={() => fileRef.current?.click()} />
              {(bills.length > 0 || billsBusy) && (
                <p className="flex items-center gap-2 rounded-2xl bg-emerald-50 text-emerald-800 px-4 py-3 text-[13px] font-semibold">
                  <FileText className="w-4 h-4 shrink-0" />
                  {billsBusy ? "Adding your bills…" : `${bills.length} bill${bills.length === 1 ? "" : "s"} added. See ${bills.length === 1 ? "it" : "them"} in step 3.`}
                </p>
              )}
              {billNote && <Warn tone="amber">{billNote}</Warn>}
              {scan?.duplicate && <Warn>{scan.duplicate}</Warn>}
              {scan?.status === "failed" && <Warn>This payment shows as FAILED. Save it only if the money really went.</Warn>}
              {scan?.status === "pending" && <Warn tone="amber">This payment is still PENDING.</Warn>}
              {!scanning && (
                <>
                  <label className="block rounded-3xl bg-gradient-to-br from-[#0f2a35] to-[#13829f] text-white px-5 py-4 shadow-lg shadow-primary/20">
                    <span className="text-[11px] font-bold uppercase tracking-[0.14em] text-white/70">Amount paid</span>
                    <span className="flex items-baseline gap-1 mt-1">
                      <span className="text-[28px] font-bold text-white/80">₹</span>
                      <input
                        inputMode="decimal"
                        value={f.amount}
                        onChange={(e) => set({ amount: e.target.value.replace(/[^\d.]/g, "") })}
                        placeholder="0"
                        className="w-full bg-transparent text-[38px] font-extrabold tracking-tight placeholder:text-white/40 focus:outline-none"
                      />
                    </span>
                  </label>
                  <div className="grid grid-cols-2 gap-2.5">
                    <Field icon={CalendarDays} label="Date">
                      <input type="date" value={f.exp_date} onChange={(e) => set({ exp_date: e.target.value })} className={fieldInput} />
                    </Field>
                    <Field icon={Clock} label="Time">
                      <input type="time" value={f.txn_time} onChange={(e) => set({ txn_time: e.target.value })} className={fieldInput} />
                    </Field>
                    <Field icon={Hash} label="Transaction ID" wide>
                      <input value={f.txn_id} onChange={(e) => set({ txn_id: e.target.value.replace(/\s/g, "") })} placeholder="UTR / UPI ref" className={`${fieldInput} font-mono tracking-wide`} />
                    </Field>
                    <Field icon={User} label="Paid to" wide>
                      <input value={f.paid_to} onChange={(e) => set({ paid_to: e.target.value })} placeholder="Name" className={fieldInput} />
                      {scan?.paidToId && <span className="block text-[11.5px] text-ink-mute truncate">{scan.paidToId}</span>}
                    </Field>
                    <Field icon={Smartphone} label="App">
                      <input value={f.pay_app} onChange={(e) => set({ pay_app: e.target.value })} placeholder="PhonePe" className={fieldInput} />
                    </Field>
                    <Field icon={Landmark} label="From">
                      <span className="block text-[14px] font-semibold text-ink-secondary truncate">{scan?.fromAccount || "—"}</span>
                    </Field>
                  </div>
                  {scan?.note && (
                    <p className="text-[12.5px] text-ink-mute bg-white rounded-2xl border border-hairline px-4 py-3">
                      <b className="text-ink-secondary">Note on payment:</b> {scan.note}
                    </p>
                  )}
                  {toPay.length > 0 && (
                    <button onClick={() => setDriverPick(true)} className="w-full rounded-2xl bg-white border-2 border-[#ddd0fb] px-4 py-3 flex items-center gap-3 text-left active:scale-[0.99] transition">
                      <span className="w-10 h-10 rounded-xl bg-[#f5f0ff] text-[#7c3aed] flex items-center justify-center shrink-0"><HandCoins className="w-5 h-5" /></span>
                      <span className="flex-1 min-w-0">
                        <span className="block text-[14px] font-bold text-ink-secondary">Paid a driver for an approved spend?</span>
                        <span className="block text-[12px] text-ink-mute">Pick it ({toPay.length} approved, waiting for payment)</span>
                      </span>
                      <ArrowRight className="w-4 h-4 text-[#7c3aed]" />
                    </button>
                  )}
                </>
              )}
            </div>
          )}
          {error && <Warn>{error}</Warn>}
          {driverPick && <DriverPay claims={toPay} f={f} scan={scan} onClose={() => setDriverPick(false)} onPay={payDriver} />}
          <input ref={fileRef} type="file" accept="image/*" hidden onChange={(e) => e.target.files[0] && loadPhoto(e.target.files[0])} />
          <input ref={cameraRef} type="file" accept="image/*" capture="environment" hidden onChange={(e) => e.target.files[0] && loadPhoto(e.target.files[0])} />
        </Pane>
      )}

      {step === 1 && (
        <PaidTo
          f={f}
          scan={scan}
          photo={photo}
          payees={payees}
          vehicles={vehicles}
          onPick={(p) => {
            // A known payee brings their usual category + truck.
            setPicked({ category: !!p.category, vehicle_id: !!p.vehicle_id });
            setF((x) => ({ ...x, paid_to: p.name, category: p.category || x.category, vehicle_id: p.vehicle_id ? String(p.vehicle_id) : x.vehicle_id }));
          }}
          onType={(v) => set({ paid_to: v })}
          onAmount={(v) => set({ amount: v })}
          onNext={() => setStep(2)}
        >
          <VoiceReason
            paidTo={f.paid_to}
            amount={f.amount}
            vehicles={vehicles}
            onUse={(v) => {
              // What was said wins over the guesses; tapping a tile / truck later still changes it.
              setPicked((p) => ({ category: true, vehicle_id: p.vehicle_id || !!v.vehicle_id }));
              setF((x) => ({ ...x, reason: v.reason || x.reason, category: v.category || x.category, vehicle_id: v.vehicle_id ? String(v.vehicle_id) : x.vehicle_id }));
            }}
          />
          <ReasonBox
            f={f}
            reasons={reasons}
            mine={payeeReasons.get(norm(f.paid_to)) || []}
            onType={(v) => set({ reason: v })}
            onPick={(x) => set({ reason: x.reason, ...(!picked.category && x.category ? { category: x.category } : {}) })}
          />
          <Section label="What was it for?">
            <CategoryTiles value={f.category} onPick={(c) => { setPicked((p) => ({ ...p, category: true })); setF((x) => ({ ...x, category: c })); }} />
          </Section>
        </PaidTo>
      )}

      {step === 2 && (
        <Pane
          title="Which truck? Any bills?"
          sub={<>{rupees(f.amount)} to <b className="text-ink-secondary">{f.paid_to}</b> · {f.reason}</>}
          footer={
            <Next onClick={save} disabled={saving || billsBusy} tone="save">
              {saving ? "Saving…" : billsBusy ? "Adding bills…" : `Save ${rupees(f.amount)}`}
            </Next>
          }
        >
          <Section label="Truck">
            <TruckPicker
              vehicles={vehicles}
              value={f.vehicle_id}
              onPick={(id) => { setPicked((p) => ({ ...p, vehicle_id: true })); setF((x) => ({ ...x, vehicle_id: String(id) })); }}
            />
          </Section>

          <Section label="Bills / receipts (optional)">
            <BillPhotos bills={bills} onChange={setBills} onBusy={setBillsBusy} />
          </Section>

          <div className="flex items-center gap-3 rounded-2xl bg-white border border-hairline px-4 py-3">
            <span className="w-10 h-10 rounded-xl bg-primary text-white flex items-center justify-center font-bold">{user.name?.[0]}</span>
            <span className="flex-1 min-w-0">
              <span className="block text-[11px] font-bold uppercase tracking-[0.12em] text-ink-mute">Paid by</span>
              <span className="block text-[15px] font-bold text-ink-secondary truncate">{user.name}</span>
            </span>
            <span className="text-[11px] text-ink-mute flex items-center gap-1">
              <Lock className="w-3 h-3" /> your login
            </span>
          </div>
          <div className="flex items-center gap-3 text-[12.5px] text-ink-mute">
            <span className="w-8 h-8 rounded-lg flex items-center justify-center" style={{ background: look.bg, color: look.tint }}>
              <look.icon className="w-4 h-4" />
            </span>
            <span className="flex-1">{f.category}{f.vehicle_id ? ` · ${vehicles.find((v) => String(v.id) === String(f.vehicle_id))?.vehicle_no || ""}` : ""} · {f.exp_date}</span>
            {photo && <span className="flex items-center gap-1 text-[#15803d] font-semibold"><Receipt className="w-3.5 h-3.5" /> proof</span>}
            {bills.length > 0 && <span className="flex items-center gap-1 whitespace-nowrap text-[#15803d] font-semibold"><FileText className="w-3.5 h-3.5" /> {bills.length} bill{bills.length === 1 ? "" : "s"}</span>}
          </div>
          {error && <Warn>{error}</Warn>}
        </Pane>
      )}

      {step === 3 && saved && (
        <div className="flex-1 flex flex-col items-center justify-center px-6 text-center">
          <div className="relative">
            <span className="absolute inset-0 rounded-[999px] bg-emerald-400/30 animate-ping" />
            <span className="relative w-24 h-24 rounded-[999px] bg-gradient-to-br from-emerald-400 to-emerald-600 text-white flex items-center justify-center shadow-xl shadow-emerald-500/30 anim-pop">
              <Check className="w-12 h-12" strokeWidth={3} />
            </span>
          </div>
          <p className="mt-6 text-[13px] font-bold uppercase tracking-[0.16em] text-emerald-600">{saved.driverPay ? "Driver paid · added to Expenses" : "Expense saved"}</p>
          <p className="mt-1 text-[40px] font-extrabold tracking-tight text-ink-secondary">{rupees(saved.amount)}</p>
          <p className="text-[15px] text-ink-mute">
            to <b className="text-ink-secondary">{saved.paid_to}</b> · {saved.category}
            {saved.vehicle_no ? ` · ${saved.vehicle_no}` : ""}
          </p>
          <p className="text-[12.5px] text-ink-mute mt-1">
            {saved.exp_date}{saved.txn_time ? ` ${saved.txn_time}` : ""}{saved.txn_id ? ` · ${saved.txn_id}` : ""} · paid by {saved.paid_by}
          </p>
          {(saved.has_payment_photo || saved.has_photo) && (
            <div className="flex gap-2 mt-3">
              {saved.has_payment_photo && <Saved icon={Receipt}>Payment proof</Saved>}
              {saved.has_photo && <Saved icon={FileText}>{saved.bill_count > 1 ? `${saved.bill_count} bills` : "Bill"}</Saved>}
            </div>
          )}
          <div className="w-full max-w-sm grid grid-cols-2 gap-3 mt-8">
            <button onClick={again} className="h-12 rounded-2xl bg-primary text-white font-bold flex items-center justify-center gap-2 shadow-lg shadow-primary/25">
              <Sparkles className="w-4 h-4" /> Add another
            </button>
            <Link href="/expenses" className="h-12 rounded-2xl bg-white border border-hairline text-ink-secondary font-bold flex items-center justify-center">
              See expenses
            </Link>
          </div>
        </div>
      )}
    </Shell>
  );
}

// Approved driver spends waiting for payment, one row per driver + trip (as in "To pay"). The ones whose total is
// the screenshot's amount, or whose driver is the screenshot's name, come first. Pick one → check → pay.
function DriverPay({ claims, f, scan, onClose, onPay }) {
  const [pick, setPick] = useState(null);
  const [sure, setSure] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const amount = Number(f.amount) || 0;
  const name = norm(f.paid_to);
  const groups = Object.values(
    claims.reduce((m, c) => {
      const g = (m[`${c.payee_id}_${c.lr_id}`] ??= { first: c, list: [], total: 0, done: !c.lr_id || tripDone(c.trip_status) });
      g.list.push(c);
      g.total += c.approved_amount;
      return m;
    }, {})
  ).map((g) => {
    const first = norm(g.first.driver).split(" ")[0];
    return { ...g, amountOk: Math.abs(g.total - amount) < 1, nameOk: !!first && first.length > 2 && name.split(" ").includes(first) };
  }).sort((a, b) => b.amountOk + b.nameOk - (a.amountOk + a.nameOk) || b.amountOk - a.amountOk);
  const failed = scan?.status === "failed";
  const needSure = pick && (!pick.amountOk || failed);
  async function go() {
    setBusy(true);
    setError("");
    try {
      await onPay(pick);
    } catch (e) {
      setError(e.message);
      setBusy(false);
    }
  }
  // Portal: the page's animated pane would otherwise keep it under the "Looks right" bar.
  return createPortal(
    <div className="fixed inset-0 z-[60] bg-black/45 flex items-end sm:items-center justify-center" onClick={onClose}>
      <div role="dialog" aria-modal="true" aria-label="Pay an approved driver spend" onClick={(e) => e.stopPropagation()}
        className="w-full max-w-md max-h-[88dvh] overflow-y-auto bg-canvas-soft rounded-t-3xl sm:rounded-3xl p-5 pb-[max(20px,env(safe-area-inset-bottom))] space-y-3 anim-in">
        <div className="flex items-center gap-2">
          {pick && <button onClick={() => { setPick(null); setSure(false); setError(""); }} aria-label="Back" className="w-9 h-9 rounded-xl flex items-center justify-center text-ink-secondary"><ArrowLeft className="w-5 h-5" /></button>}
          <p className="flex-1 text-[17px] font-extrabold text-ink-secondary">{pick ? "Pay with this screenshot" : "Approved driver spends"}</p>
          <button onClick={onClose} aria-label="Close" className="w-9 h-9 rounded-xl flex items-center justify-center text-ink-mute"><X className="w-5 h-5" /></button>
        </div>
        {!pick ? (
          <>
            <p className="text-[12.5px] text-ink-mute">Screenshot: <b className="text-ink-secondary">{rupees(amount)}</b>{f.paid_to && <> to <b className="text-ink-secondary">{f.paid_to}</b></>}. Only spends the office approved show here.</p>
            {groups.map((g) => (
              <button key={g.first.id} onClick={() => setPick(g)} className={`w-full text-left rounded-2xl bg-white border-2 p-3.5 active:scale-[0.99] transition ${g.amountOk ? "border-emerald-400" : "border-hairline"}`}>
                <span className="flex items-baseline justify-between gap-3">
                  <span className="text-[15px] font-bold text-ink-secondary truncate">{g.first.driver}</span>
                  <span className="text-[16px] font-extrabold text-ink-secondary shrink-0">{rupees(g.total)}</span>
                </span>
                <span className="block text-[12.5px] text-ink-mute">
                  {g.list.map((c) => claimLabel(c.kind)).join(", ")} · {g.first.vehicle_no || "No truck"} · {g.first.lr_id ? `${g.first.lr_no} to ${g.first.to_location}` : "No trip"}
                </span>
                <span className="flex flex-wrap gap-1.5 mt-1.5">
                  {g.amountOk && <Tag tone="green">Amount matches</Tag>}
                  {g.nameOk && <Tag tone="green">Name matches</Tag>}
                  {!g.done && <Tag>Trip not finished</Tag>}
                </span>
              </button>
            ))}
          </>
        ) : (
          <>
            <div className="rounded-2xl bg-white border border-hairline p-4 space-y-1">
              <p className="text-[13px] text-ink-mute">Pay <b className="text-ink-secondary">{pick.first.driver}</b>{pick.first.vehicle_no && ` · ${pick.first.vehicle_no}`}</p>
              <p className="text-[30px] font-extrabold text-ink-secondary leading-tight">{rupees(pick.total)}</p>
              {pick.list.map((c) => (
                <p key={c.id} className="text-[12.5px] text-ink-mute">{claimLabel(c.kind)} · {rupees(c.approved_amount)}{c.note ? ` · “${c.note}”` : ""}</p>
              ))}
              <p className="text-[12.5px] text-ink-mute">{pick.first.lr_id ? `${pick.first.lr_no} to ${pick.first.to_location}` : "No trip"} · paid on {f.exp_date}{f.txn_id && ` · ${f.txn_id}`}</p>
            </div>
            {!pick.amountOk && <Warn tone="amber">The screenshot shows {rupees(amount)}, but the approved amount is {rupees(pick.total)}. {rupees(pick.total)} will be saved.</Warn>}
            {failed && <Warn>This payment shows as FAILED.</Warn>}
            {!pick.done && <Warn tone="amber">This trip is not finished yet. You are paying early.</Warn>}
            {needSure && (
              <label className="flex items-center gap-3 rounded-2xl bg-white border border-hairline px-4 py-3 text-[13.5px] font-semibold text-ink-secondary">
                <input type="checkbox" checked={sure} onChange={(e) => setSure(e.target.checked)} className="w-5 h-5 accent-[#13829f]" /> Yes, this screenshot is for this spend
              </label>
            )}
            {error && <Warn>{error}</Warn>}
            <Next onClick={go} disabled={busy || (needSure && !sure)} tone="save">{busy ? "Saving…" : `Pay ${rupees(pick.total)} with this screenshot`}</Next>
          </>
        )}
      </div>
    </div>,
    document.body
  );
}

const Tag = ({ tone, children }) => (
  <span className={`h-6 px-2 rounded-[999px] text-[11px] font-bold flex items-center ${tone === "green" ? "bg-emerald-50 text-emerald-700" : "bg-amber-50 text-amber-800"}`}>{children}</span>
);

const Saved = ({ icon: Icon, children }) => (
  <span className="h-7 px-3 rounded-[999px] bg-emerald-50 text-emerald-700 text-[12px] font-semibold flex items-center gap-1.5">
    <Icon className="w-3.5 h-3.5" /> {children} <Check className="w-3.5 h-3.5" strokeWidth={3} />
  </span>
);

// The 4 truck groups (same as the LR types): ours local / line, transporters' local / line.
const TRUCK_GROUPS = [
  { key: "local", top: "Ours", label: "Local", tint: "#13829f", bg: "#e3f2f6" },
  { key: "line", top: "Ours", label: "Line", tint: "#0e6a83", bg: "#dff0f5" },
  { key: "t-local", top: "Transporter", label: "Local", tint: "#7c3aed", bg: "#f5f0ff" },
  { key: "t-line", top: "Transporter", label: "Line", tint: "#4f46e5", bg: "#eef0ff" },
];

// Truck dropdown: shows the chosen truck; opens 4 group tabs + a search box (type "1816", "kq",
// the driver or the transporter's name) and that group's trucks.
function TruckPicker({ vehicles, value, onPick }) {
  const [open, setOpen] = useState(false);
  const [q, setQ] = useState("");
  const chosen = vehicles.find((v) => String(v.id) === String(value));
  const [group, setGroup] = useState(chosen?.group || "local");
  const rootRef = useRef(null);
  const searchRef = useRef(null);
  const digits = (no) => no.replace(/\D/g, "").slice(-4);
  const words = norm(q).split(" ").filter(Boolean);
  const matches = vehicles.filter((v) => {
    const hay = `${norm(v.vehicle_no)} ${v.vehicle_no.replace(/\W/g, "").toLowerCase()} ${norm(v.sub || "")}`;
    return words.every((w) => hay.includes(w));
  });
  const count = (g) => matches.filter((v) => v.group === g).length;
  const list = matches.filter((v) => v.group === group);
  const G = TRUCK_GROUPS.find((g) => g.key === group);

  useEffect(() => {
    if (!open) return;
    if (chosen) setGroup(chosen.group); // open on the chosen truck's group
    rootRef.current?.scrollIntoView({ block: "start", behavior: "smooth" });
    const close = (e) => !rootRef.current?.contains(e.target) && setOpen(false);
    document.addEventListener("pointerdown", close);
    return () => document.removeEventListener("pointerdown", close);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  // Searching: jump to a group that has matches when this one has none.
  useEffect(() => {
    if (words.length && !count(group)) {
      const g = TRUCK_GROUPS.find((x) => count(x.key));
      if (g) setGroup(g.key);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [q]);

  function pick(id) {
    onPick(id);
    setOpen(false);
    setQ("");
  }

  const chosenG = chosen && TRUCK_GROUPS.find((g) => g.key === chosen.group);

  return (
    <div ref={rootRef} className="relative scroll-mt-32">
      <button
        onClick={() => setOpen((o) => !o)}
        aria-expanded={open}
        className={`w-full h-14 px-4 rounded-2xl border-2 bg-white flex items-center gap-3 text-left transition ${open ? "border-primary ring-4 ring-primary/10" : chosen ? "border-primary/50" : "border-hairline"}`}
      >
        <span
          className={`w-9 h-9 rounded-xl flex items-center justify-center ${chosen ? "text-white" : "bg-surface-container text-ink-mute"}`}
          style={chosenG ? { background: chosenG.tint } : undefined}
        >
          <Truck className="w-5 h-5" />
        </span>
        {chosen ? (
          <span className="flex-1 min-w-0">
            <span className="flex items-baseline gap-2">
              <span className="text-[19px] font-extrabold tracking-tight text-ink-secondary leading-none">{digits(chosen.vehicle_no)}</span>
              <span className="text-[12.5px] text-ink-mute truncate">{chosen.vehicle_no}</span>
            </span>
            <span className="block text-[10.5px] font-bold uppercase tracking-[0.08em] mt-0.5 truncate" style={{ color: chosenG?.tint }}>
              {chosenG.top} · {chosenG.label}
              {chosen.group.startsWith("t-") && chosen.sub ? ` · ${chosen.sub}` : ""}
            </span>
          </span>
        ) : (
          <span className="flex-1 text-[15px] font-semibold text-ink-mute">No truck</span>
        )}
        <ChevronDown className={`w-5 h-5 text-ink-mute transition-transform ${open ? "rotate-180" : ""}`} />
      </button>

      {open && (
        <div className="mt-2 rounded-2xl bg-white border border-hairline shadow-xl overflow-hidden anim-in">
          {/* Two small groups: [Local | Line] "Our" and [Local | Line] "Transporter". */}
          <div className="grid grid-cols-2 gap-2 px-2 pt-2 pb-1.5 bg-surface-container-low border-b border-hairline">
            {[TRUCK_GROUPS.slice(0, 2), TRUCK_GROUPS.slice(2)].map((pair) => (
              <div key={pair[0].key}>
                <div className="flex gap-1 p-1 rounded-xl bg-white border border-hairline">
                  {pair.map((g) => {
                    const on = g.key === group;
                    return (
                      <button
                        key={g.key}
                        onClick={() => setGroup(g.key)}
                        className={`flex-1 h-8 rounded-lg text-[13px] font-bold transition active:scale-95 ${on ? "text-white shadow-sm" : "text-ink-secondary"} ${!count(g.key) ? "opacity-40" : ""}`}
                        style={on ? { background: g.tint } : undefined}
                      >
                        {g.label}
                      </button>
                    );
                  })}
                </div>
                <p className="text-center text-[10px] font-semibold text-ink-mute mt-1">{pair[0].top === "Ours" ? "Our" : "Transporter"}</p>
              </div>
            ))}
          </div>
          <label className="flex items-center gap-2 h-11 px-3.5 border-b border-hairline">
            <Search className="w-4 h-4" style={{ color: G.tint }} />
            <input
              ref={searchRef}
              value={q}
              onChange={(e) => setQ(e.target.value)}
              onKeyDown={(e) => e.key === "Enter" && list.length === 1 && pick(list[0].id)}
              placeholder="Type truck no., driver or transporter"
              enterKeyHint="search"
              className="flex-1 min-w-0 bg-transparent text-[15px] font-semibold focus:outline-none"
            />
            {q && (
              <button onClick={() => setQ("")} aria-label="Clear" className="w-6 h-6 rounded-[999px] bg-surface-container flex items-center justify-center text-ink-mute">
                <X className="w-3.5 h-3.5" />
              </button>
            )}
          </label>
          <div className="max-h-[280px] overflow-y-auto divide-y divide-hairline">
            {!q && (
              <button onClick={() => pick("")} className={`w-full flex items-center gap-3 px-3.5 py-2.5 text-left text-[14px] font-semibold ${!chosen ? "bg-primary-container text-primary" : "text-ink-mute"}`}>
                <span className="w-14 text-center">—</span>
                <span className="flex-1">No truck</span>
                {!chosen && <Check className="w-5 h-5" strokeWidth={2.6} />}
              </button>
            )}
            {list.map((v) => {
              const on = String(v.id) === String(value);
              return (
                <button
                  key={v.id}
                  onClick={() => pick(v.id)}
                  className="w-full flex items-center gap-3 px-3.5 py-2.5 text-left active:bg-surface-container"
                  style={on ? { background: G.bg } : undefined}
                >
                  <span className="w-14 text-[18px] font-extrabold tracking-tight" style={{ color: on ? G.tint : "#1f2b37" }}>
                    {digits(v.vehicle_no)}
                  </span>
                  <span className="flex-1 min-w-0">
                    <span className="block text-[13px] font-semibold text-ink-secondary truncate">{v.vehicle_no}</span>
                    {(v.vehicle_type || v.sub) && (
                      <span className="block text-[11.5px] text-ink-mute truncate">{[v.vehicle_type, v.sub].filter(Boolean).join(" · ")}</span>
                    )}
                  </span>
                  {on && <Check className="w-5 h-5" strokeWidth={2.6} style={{ color: G.tint }} />}
                </button>
              );
            })}
            {!list.length && (
              <p className="px-4 py-4 text-[13px] text-ink-mute">{q ? `No truck matches “${q}”.` : `No ${G.top.toLowerCase()} ${G.label.toLowerCase()} trucks.`}</p>
            )}
          </div>
        </div>
      )}
    </div>
  );
}

// The category grid (on "Paid to & why"). Follows the name + reason until tapped.
function CategoryTiles({ value, onPick }) {
  return (
    <div className="grid grid-cols-3 gap-2">
      {CATEGORY_KEYS.map((c) => {
        const L = CAT_LOOK[c] || CAT_LOOK.Other;
        const on = value === c;
        return (
          <button
            key={c}
            onClick={() => onPick(c)}
            className={`relative rounded-2xl p-2.5 pt-3 flex flex-col items-center gap-1.5 text-center border-2 transition active:scale-95 ${on ? "shadow-md" : "border-transparent bg-white"}`}
            style={on ? { borderColor: L.tint, background: L.bg } : undefined}
          >
            {on && (
              <span className="absolute top-1.5 right-1.5 w-4 h-4 rounded-[999px] flex items-center justify-center text-white" style={{ background: L.tint }}>
                <Check className="w-3 h-3" strokeWidth={3} />
              </span>
            )}
            <span className="w-10 h-10 rounded-xl flex items-center justify-center" style={{ background: L.bg, color: L.tint }}>
              <L.icon className="w-5 h-5" />
            </span>
            <span className="text-[11.5px] font-semibold leading-tight text-ink-secondary">{c}</span>
          </button>
        );
      })}
    </div>
  );
}

// Reason (required) with suggestions from past expenses: this name's own reasons first, then the most used.
// Typing narrows both lists. Tapping one also brings its usual category.
function ReasonBox({ f, reasons, mine, onType, onPick }) {
  const q = norm(f.reason);
  const words = q.split(" ").filter(Boolean);
  const fits = (x) => norm(x.reason) !== q && words.every((w) => norm(x.reason).includes(w));
  const own = mine.filter(fits).slice(0, 4);
  const taken = new Set(own.map((x) => norm(x.reason)));
  const common = reasons.filter((x) => fits(x) && !taken.has(norm(x.reason))).slice(0, 8);
  const chip = (x, mineToo) => {
    const L = CAT_LOOK[x.category] || CAT_LOOK.Other;
    return (
      <button
        key={x.reason}
        onClick={() => onPick(x)}
        className={`h-9 pl-1.5 pr-3 rounded-[999px] border text-[13px] font-semibold flex items-center gap-1.5 active:scale-95 transition ${
          mineToo ? "bg-primary-container border-primary/40 text-primary" : "bg-white border-hairline text-ink-secondary"
        }`}
      >
        <span className="w-6 h-6 rounded-[999px] flex items-center justify-center" style={{ background: L.bg, color: L.tint }}>
          <L.icon className="w-3.5 h-3.5" />
        </span>
        {x.reason}
      </button>
    );
  };

  return (
    <div>
      <p className="text-[11px] font-bold uppercase tracking-[0.12em] text-ink-mute mb-2">
        Reason <span className="text-error">*</span>
      </p>
      <input
        value={f.reason}
        onChange={(e) => onType(e.target.value)}
        placeholder="What was this payment for?"
        enterKeyHint="done"
        className={`w-full h-12 px-4 rounded-2xl border-2 bg-white text-[15px] font-semibold text-ink-secondary focus:outline-none focus:ring-4 focus:ring-primary/10 ${
          f.reason.trim() ? "border-emerald-400/70" : "border-hairline focus:border-primary"
        }`}
      />
      {!f.reason.trim() && <p className="text-[12px] text-ink-mute mt-1.5">Needed — tap one below or type it.</p>}
      {own.length > 0 && (
        <>
          <p className="flex items-center gap-1 text-[11px] font-semibold text-primary mt-3 mb-1.5">
            <Sparkles className="w-3.5 h-3.5" /> Used with {f.paid_to.trim()}
          </p>
          <div className="flex flex-wrap gap-2">{own.map((x) => chip(x, true))}</div>
        </>
      )}
      {common.length > 0 && (
        <>
          <p className="text-[11px] font-semibold text-ink-mute mt-3 mb-1.5">{words.length ? "Matching reasons" : "Most used"}</p>
          <div className="flex flex-wrap gap-2">{common.map((x) => chip(x, false))}</div>
        </>
      )}
    </div>
  );
}

const fieldInput = "w-full bg-transparent text-[14px] font-semibold text-ink-secondary placeholder:text-[#a7b3bd] focus:outline-none";

function Shell({ step, onBack, onClose, children }) {
  return (
    <div className="min-h-[100dvh] bg-gradient-to-b from-[#eaf4f7] via-canvas-soft to-canvas-soft font-sans flex flex-col">
      <div className="w-full max-w-md mx-auto flex-1 flex flex-col">
        <header className="sticky top-0 z-10 px-3 pt-[max(10px,env(safe-area-inset-top))] pb-2 bg-[#eaf4f7]/90 backdrop-blur">
          <div className="flex items-center gap-2 h-11">
            <button onClick={onBack || onClose} aria-label={onBack ? "Back" : "Close"} className="w-10 h-10 rounded-xl flex items-center justify-center text-ink-secondary active:bg-white">
              {onBack ? <ArrowLeft className="w-5 h-5" /> : <X className="w-5 h-5" />}
            </button>
            <p className="flex-1 text-[16px] font-bold text-ink-secondary">Add Expense</p>
            {onBack && (
              <button onClick={onClose} aria-label="Close" className="w-10 h-10 rounded-xl flex items-center justify-center text-ink-mute active:bg-white">
                <X className="w-5 h-5" />
              </button>
            )}
          </div>
          {step !== undefined && step < 3 && (
            <div className="flex gap-1.5 px-1 mt-1">
              {STEPS.map((s, i) => (
                <div key={s} className="flex-1">
                  <div className={`h-1.5 rounded-[999px] transition-colors duration-300 ${i <= step ? "bg-primary" : "bg-[#cfdde4]"}`} />
                  <p className={`text-[10.5px] font-semibold mt-1 ${i === step ? "text-primary" : "text-ink-mute"}`}>
                    {i + 1}. {s}
                  </p>
                </div>
              ))}
            </div>
          )}
        </header>
        {children}
      </div>
    </div>
  );
}

function Pane({ title, sub, footer, children }) {
  return (
    <>
      <div className="flex-1 px-5 pt-3 pb-28 space-y-4 anim-in">
        <div>
          <h1 className="text-[22px] font-extrabold tracking-tight text-ink-secondary">{title}</h1>
          {sub && <p className="text-[13.5px] text-ink-mute mt-0.5">{sub}</p>}
        </div>
        {children}
      </div>
      {footer && (
        <div className="fixed bottom-0 inset-x-0 z-10 bg-gradient-to-t from-canvas-soft via-canvas-soft to-transparent pt-6 pb-[max(14px,env(safe-area-inset-bottom))]">
          <div className="max-w-md mx-auto px-5">{footer}</div>
        </div>
      )}
    </>
  );
}

function Next({ children, onClick, disabled, tone }) {
  return (
    <button
      onClick={onClick}
      disabled={disabled}
      className={`w-full h-14 rounded-2xl text-white text-[16px] font-bold flex items-center justify-center gap-2 shadow-xl transition active:scale-[0.98] disabled:opacity-45 disabled:shadow-none ${
        tone === "save" ? "bg-gradient-to-r from-emerald-500 to-emerald-600 shadow-emerald-500/30" : "bg-gradient-to-r from-[#0f2a35] to-primary shadow-primary/30"
      }`}
    >
      {children}
      {tone === "save" ? <Check className="w-5 h-5" strokeWidth={2.6} /> : <ArrowRight className="w-5 h-5" />}
    </button>
  );
}

function Proof({ photo, scanning, status, onChange }) {
  const pill = { success: ["Successful", "bg-emerald-500"], pending: ["Pending", "bg-amber-500"], failed: ["Failed", "bg-red-500"] }[status];
  return (
    <div className="relative rounded-3xl overflow-hidden bg-[#0f2a35] shadow-lg">
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img src={photo} alt="Payment screenshot" className={`w-full max-h-[34vh] object-contain transition ${scanning ? "opacity-70" : ""}`} />
      {scanning && (
        <>
          <div className="absolute inset-x-0 h-24 anim-scan bg-gradient-to-b from-transparent via-[#5eead4]/45 to-transparent" />
          <div className="absolute inset-x-0 h-0.5 anim-scan-line bg-[#5eead4] shadow-[0_0_16px_4px_rgba(94,234,212,0.7)]" />
          <span className="absolute bottom-3 left-1/2 -translate-x-1/2 h-9 px-4 rounded-[999px] bg-black/60 backdrop-blur text-white text-[13px] font-semibold flex items-center gap-2">
            <ScanLine className="w-4 h-4 animate-pulse" /> <span className="whitespace-nowrap">Reading payment…</span>
          </span>
        </>
      )}
      {!scanning && (
        <>
          {pill && (
            <span className={`absolute top-3 left-3 h-7 px-3 rounded-[999px] text-white text-[12px] font-bold flex items-center gap-1.5 ${pill[1]}`}>
              {status === "success" ? <Check className="w-3.5 h-3.5" strokeWidth={3} /> : <TriangleAlert className="w-3.5 h-3.5" />} {pill[0]}
            </span>
          )}
          <button onClick={onChange} className="absolute top-3 right-3 h-7 px-3 rounded-[999px] bg-white/90 text-ink-secondary text-[12px] font-semibold">
            Change
          </button>
        </>
      )}
    </div>
  );
}

function Field({ icon: Icon, label, wide, children }) {
  return (
    <label className={`rounded-2xl bg-white border border-hairline px-3.5 py-2.5 focus-within:border-primary focus-within:ring-2 focus-within:ring-primary/15 ${wide ? "col-span-2" : ""}`}>
      <span className="flex items-center gap-1.5 text-[10.5px] font-bold uppercase tracking-[0.1em] text-ink-mute mb-0.5">
        <Icon className="w-3.5 h-3.5 text-primary" /> {label}
      </span>
      {children}
    </label>
  );
}

function Section({ label, children }) {
  return (
    <div>
      <p className="text-[11px] font-bold uppercase tracking-[0.12em] text-ink-mute mb-2">{label}</p>
      {children}
    </div>
  );
}

function Warn({ children, tone }) {
  return (
    <p className={`flex gap-2 rounded-2xl px-4 py-3 text-[13px] font-medium ${tone === "amber" ? "bg-amber-50 text-amber-800" : "bg-[#fde8e8] text-[#991b1b]"}`}>
      <TriangleAlert className="w-4 h-4 shrink-0 mt-0.5" /> <span>{children}</span>
    </p>
  );
}

// Step 2: who was paid. Suggestions from past expenses as you type.
// children = the Reason box (shown under the names).
function PaidTo({ f, scan, photo, payees, vehicles, onPick, onType, onAmount, onNext, children }) {
  const inputRef = useRef(null);
  useEffect(() => inputRef.current?.focus(), []);
  const q = norm(f.paid_to);
  const words = q.split(" ").filter(Boolean);
  let list = words.length ? payees.filter((p) => words.every((w) => norm(p.name).includes(w))) : payees;
  // Nothing has every word (e.g. scanned "M/S Bharat Petroleum Corp"): close names sharing a longer word.
  if (!list.length) {
    const hits = (p) => words.filter((w) => w.length >= 4 && norm(p.name).split(" ").includes(w)).length;
    list = payees.filter((p) => hits(p)).sort((a, b) => hits(b) - hits(a));
  }
  list = list.slice(0, 7);
  const exact = payees.some((p) => norm(p.name) === q);
  const truck = (id) => vehicles.find((v) => v.id === id)?.vehicle_no;

  return (
    <Pane
      title="Who did you pay, and why?"
      sub={scan?.paidTo ? <>Screenshot says <b className="text-ink-secondary">{scan.paidTo}</b>{scan.paidToId ? ` · ${scan.paidToId}` : ""}</> : "Type a name — past ones show up."}
      footer={
        <Next disabled={!f.paid_to.trim() || !(Number(f.amount) > 0) || !f.reason.trim()} onClick={onNext}>
          Next
        </Next>
      }
    >
      {!photo && (
        <label className="block rounded-2xl bg-white border border-hairline px-4 py-2.5 focus-within:border-primary">
          <span className="text-[10.5px] font-bold uppercase tracking-[0.1em] text-ink-mute">Amount</span>
          <span className="flex items-baseline gap-1">
            <span className="text-[22px] font-bold text-ink-mute">₹</span>
            <input inputMode="decimal" value={f.amount} onChange={(e) => onAmount(e.target.value.replace(/[^\d.]/g, ""))} placeholder="0" className="w-full bg-transparent text-[28px] font-extrabold focus:outline-none" />
          </span>
        </label>
      )}
      <label className="flex items-center gap-3 h-14 px-4 rounded-2xl bg-white border-2 border-primary/60 shadow-sm focus-within:border-primary focus-within:ring-4 focus-within:ring-primary/10">
        <Search className="w-5 h-5 text-primary shrink-0" />
        <input
          ref={inputRef}
          value={f.paid_to}
          onChange={(e) => onType(e.target.value)}
          onKeyDown={(e) => e.key === "Enter" && e.currentTarget.blur()}
          placeholder="Person, shop or pump"
          enterKeyHint="next"
          className="flex-1 min-w-0 bg-transparent text-[17px] font-semibold text-ink-secondary focus:outline-none"
        />
        {f.paid_to && (
          <button onClick={() => onType("")} aria-label="Clear" className="w-7 h-7 rounded-[999px] bg-surface-container flex items-center justify-center text-ink-mute">
            <X className="w-4 h-4" />
          </button>
        )}
      </label>
      <div className="rounded-2xl bg-white border border-hairline overflow-hidden divide-y divide-hairline">
        {list.map((p) => {
          const L = CAT_LOOK[p.category] || CAT_LOOK.Other;
          const on = norm(p.name) === q;
          return (
            <button key={p.name} onClick={() => onPick(p)} className={`w-full flex items-center gap-3 px-4 py-3 text-left active:bg-primary-container ${on ? "bg-primary-container" : ""}`}>
              <span className="w-10 h-10 rounded-xl flex items-center justify-center shrink-0" style={{ background: L.bg, color: L.tint }}>
                <L.icon className="w-5 h-5" />
              </span>
              <span className="flex-1 min-w-0">
                <span className="block text-[15px] font-semibold text-ink-secondary truncate">{p.name}</span>
                <span className="block text-[11.5px] text-ink-mute truncate">
                  {p.category}{p.vehicle_id && truck(p.vehicle_id) ? ` · ${truck(p.vehicle_id)}` : ""} · {p.n} time{p.n === 1 ? "" : "s"}
                </span>
              </span>
              {on ? <Check className="w-5 h-5 text-primary" strokeWidth={2.6} /> : <ArrowRight className="w-4 h-4 text-[#b5c2cb]" />}
            </button>
          );
        })}
        {f.paid_to.trim() && !exact && (
          <div className="flex items-center gap-3 px-4 py-3 bg-[#f7fbfc]">
            <span className="w-10 h-10 rounded-xl bg-primary/10 text-primary flex items-center justify-center shrink-0">
              <Sparkles className="w-5 h-5" />
            </span>
            <span className="text-[13px] text-ink-mute">
              New name: <b className="text-ink-secondary">{f.paid_to.trim()}</b>
            </span>
          </div>
        )}
        {!list.length && !f.paid_to.trim() && <p className="px-4 py-4 text-[13px] text-ink-mute">No past names yet.</p>}
      </div>
      {children}
    </Pane>
  );
}
