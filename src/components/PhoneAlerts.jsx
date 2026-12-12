"use client";

import { useEffect, useState } from "react";
import { BellRing, CheckCircle2 } from "lucide-react";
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
export default function PhoneAlertsCard() {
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
        <p className="text-[14px] font-bold text-ink-secondary">Get payment requests on this phone</p>
        <p className="text-[12.5px] text-ink-mute">When the computer asks for a UPI screenshot, this phone gets an alert: tap it, paste, send.</p>
        {error && <p className="text-[12.5px] text-error mt-1">{error}</p>}
      </div>
      <button onClick={go} disabled={busy} className="h-10 px-4 rounded-lg bg-primary text-white text-[14px] font-semibold disabled:opacity-60 inline-flex items-center gap-1.5">
        <CheckCircle2 className="w-4 h-4" /> {busy ? "Turning on…" : "Turn on"}
      </button>
    </div>
  );
}
