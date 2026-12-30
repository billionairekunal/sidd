"use client";

import { useEffect, useState } from "react";
import { BellRing, CheckCircle2, Smartphone } from "lucide-react";
import { useAuth } from "../lib/AuthContext";
import { api } from "../lib/api";
import { isPhone } from "./InstallPrompt";

const toBytes = (b64) => Uint8Array.from(atob((b64 + "=".repeat((4 - (b64.length % 4)) % 4)).replace(/-/g, "+").replace(/_/g, "/")), (c) => c.charCodeAt(0));
const supported = () => typeof window !== "undefined" && "serviceWorker" in navigator && "PushManager" in window && "Notification" in window;
const isIOS = () => /iphone|ipad|ipod/i.test(navigator.userAgent) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
const installed = () => matchMedia("(display-mode: standalone)").matches || navigator.standalone;

// Lets this phone get the office's alerts (payment screenshot requests). Asks the phone's permission.
export async function turnOnAlerts() {
  if (!supported()) throw new Error(isIOS() && !installed() ? "On iPhone: Share → Add to Home Screen, open the app from there, then turn on." : "This browser can't show alerts. Use Chrome.");
  const permission = await Notification.requestPermission();
  if (permission !== "granted") throw new Error("Alerts are blocked. Phone Settings → Chrome (or this app) → Notifications → Allow. Then try again.");
  const { publicKey } = await api.push.info();
  const reg = (await navigator.serviceWorker.getRegistration()) || (await navigator.serviceWorker.register("/sw.js"));
  await navigator.serviceWorker.ready;
  let sub = await reg.pushManager.getSubscription();
  // Made with another key (older setup): start again.
  if (sub && btoa(String.fromCharCode(...new Uint8Array(sub.options.applicationServerKey || []))).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "") !== publicKey) {
    await sub.unsubscribe();
    sub = null;
  }
  sub ||= await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: toBytes(publicKey) });
  await api.push.subscribe({ subscription: sub.toJSON(), phone: isPhone() });
}

async function alertsOn() {
  if (!supported() || Notification.permission !== "granted") return false;
  const reg = await navigator.serviceWorker.getRegistration();
  return !!(await reg?.pushManager.getSubscription());
}

// Phone only: a card to turn alerts on, until they are on.
export default function PhoneAlertsCard({ title = "Get payment requests on this phone", text = "Driver payment requests (if the owner picked you) and UPI screenshot requests from the computer come here as alerts." }) {
  const [state, setState] = useState(null); // null = checking / desktop, "off", "on"
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  useEffect(() => {
    if (isPhone()) alertsOn().then((on) => setState(on ? "on" : "off"));
  }, []);
  async function go() {
    setBusy(true);
    setError("");
    try {
      await turnOnAlerts();
      setState("on");
    } catch (e) {
      setError(e.message);
    }
    setBusy(false);
  }
  if (state === "on") return null;
  if (state !== "off") return null;
  return (
    <div className="rounded-xl border border-[#bfe3ec] bg-[#eef8fb] p-3.5 flex flex-wrap items-center gap-3">
      <span className="w-10 h-10 rounded-full bg-white text-primary flex items-center justify-center shrink-0"><BellRing className="w-5 h-5" /></span>
      <div className="flex-1 min-w-[180px]">
        <p className="text-[14px] font-bold text-ink-secondary">{title}</p>
        {text && <p className="text-[12.5px] text-ink-mute">{text}</p>}
        {error && <p className="text-[12.5px] text-error mt-1">{error}</p>}
      </div>
      <button onClick={go} disabled={busy} className="h-10 px-4 rounded-lg bg-primary text-white text-[14px] font-semibold disabled:opacity-60 inline-flex items-center gap-1.5">
        <CheckCircle2 className="w-4 h-4" /> {busy ? "Turning on…" : "Turn on"}
      </button>
    </div>
  );
}

const phones = (n) => (n ? `${n} phone${n === 1 ? "" : "s"}` : "no phone yet");

// Tick the office logins that get an alert. picked = Set of ids.
export function PickPeople({ people, picked, onChange }) {
  return people.map((p) => (
    <label key={p.id} className="flex items-center gap-3 rounded-lg border border-hairline px-3 h-12">
      <input type="checkbox" className="w-5 h-5 accent-[#7c3aed]" checked={picked.has(p.id)}
        onChange={(e) => { const n = new Set(picked); e.target.checked ? n.add(p.id) : n.delete(p.id); onChange(n); }} />
      <span className="flex-1 min-w-0 truncate text-[14px] font-semibold text-ink-secondary">{p.name} <span className="font-normal text-ink-mute">· {p.employee_id}</span></span>
      <span className={`text-[12px] inline-flex items-center gap-1 ${p.phones ? "text-emerald-700" : "text-ink-mute"}`}><Smartphone className="w-3.5 h-3.5" /> {phones(p.phones)}</span>
    </label>
  ));
}

// Who gets a phone alert when a driver asks to be paid (name, truck, amount, reason). Owner picks; others see it.
export function ClaimAlertsCard() {
  const { user } = useAuth();
  const [people, setPeople] = useState(null);
  const [edit, setEdit] = useState(null); // Set of ids while changing
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const load = () => api.push.alerts().then(setPeople).catch((e) => setError(e.message));
  useEffect(() => {
    load();
  }, []);
  async function save() {
    setBusy(true);
    setError("");
    try {
      await api.push.setAlerts([...edit]);
      await load();
      setEdit(null);
    } catch (e) {
      setError(e.message);
    }
    setBusy(false);
  }
  if (!people) return error ? <p className="text-error text-sm">{error}</p> : null;
  const on = people.filter((p) => p.on);
  const owner = user?.role === "owner";
  return (
    <div className="rounded-xl border border-hairline bg-white p-3.5 space-y-2">
      <div className="flex flex-wrap items-center gap-3">
        <span className="w-10 h-10 rounded-full bg-[#f5f0ff] text-[#7c3aed] flex items-center justify-center shrink-0"><BellRing className="w-5 h-5" /></span>
        <div className="flex-1 min-w-[180px]">
          <p className="text-[14px] font-bold text-ink-secondary">Driver payment alerts</p>
          <p className="text-[12.5px] text-ink-mute">
            {on.length ? <>Go to {on.map((p, i) => <span key={p.id}>{i > 0 && ", "}<b className="text-ink-secondary">{p.name}</b> ({phones(p.phones)})</span>)}</> : "Nobody gets them yet."}
          </p>
        </div>
        {owner && !edit && (
          <button onClick={() => setEdit(new Set(on.map((p) => p.id)))} className="h-9 px-3 rounded-lg border border-hairline text-[13px] font-semibold text-ink-secondary">
            {on.length ? "Change" : "Choose who"}
          </button>
        )}
      </div>
      {on.some((p) => !p.phones) && !edit && (
        <p className="text-[12px] text-[#b45309]">
          {on.filter((p) => !p.phones).map((p) => p.name).join(", ")}: log in on the phone, open In-Transit &amp; Approvals, tap <b>Turn on</b>. Until then no alert reaches them.
        </p>
      )}
      {edit && (
        <div className="space-y-1.5 pt-1">
          <PickPeople people={people} picked={edit} onChange={setEdit} />
          <div className="flex gap-2 pt-1">
            <button onClick={save} disabled={busy} className="h-10 px-4 rounded-lg bg-[#7c3aed] text-white text-[14px] font-semibold disabled:opacity-60">{busy ? "Saving…" : "Save"}</button>
            <button onClick={() => setEdit(null)} className="h-10 px-4 rounded-lg border border-hairline text-[14px] font-semibold text-ink-mute">Cancel</button>
          </div>
        </div>
      )}
      {error && <p className="text-[12.5px] text-error">{error}</p>}
    </div>
  );
}
