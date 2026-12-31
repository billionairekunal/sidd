"use client";

import { useEffect, useState } from "react";
import { Check, Download, Share, SquarePlus, X } from "lucide-react";

// First visit on a PHONE only: a card asking to install the app. Shown once per phone — after
// Install or "Not now" it never comes back. Never inside the installed app, never on desktop.
// Android / Chrome: the browser's own install box (beforeinstallprompt, caught early in layout.jsx).
// iPhone: no install event exists, so it shows the two Safari steps instead.
const DONE = "install_prompt_done";

export function isPhone() {
  const ua = navigator.userAgent || navigator.vendor || "";
  const isIOS = /iphone|ipad|ipod/i.test(ua) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
  const isAndroid = /android/i.test(ua);
  if (isIOS || isAndroid) return true;
  // Some tablets (touch + small screen) also qualify; pure desktop does not.
  if (navigator.maxTouchPoints > 0 && window.innerWidth < 768) return true;
  return false;
}

export default function InstallPrompt() {
  const [mode, setMode] = useState(null); // "android" | "ios"
  const [evt, setEvt] = useState(null);

  useEffect(() => {
    if (location.pathname.startsWith("/track/")) return; // a client's phone, not ours
    const standalone = matchMedia("(display-mode: standalone)").matches || navigator.standalone;
    if (standalone || localStorage.getItem(DONE)) return;
    // Desktop browsers also fire beforeinstallprompt — only show on phones.
    if (!isPhone()) {
      localStorage.setItem(DONE, "1");
      return;
    }
    let timer;
    const ready = () => {
      if (!window.__installEvt) return;
      setEvt(window.__installEvt);
      timer = setTimeout(() => setMode("android"), 1200);
    };
    ready();
    window.addEventListener("pwa-installable", ready);
    const installed = () => finish();
    window.addEventListener("appinstalled", installed);
    // iPhone / iPad Safari (iPadOS reports itself as a Mac with touch).
    const ios = /iphone|ipad|ipod/i.test(navigator.userAgent) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
    if (ios) timer = setTimeout(() => setMode("ios"), 1500);
    return () => {
      clearTimeout(timer);
      window.removeEventListener("pwa-installable", ready);
      window.removeEventListener("appinstalled", installed);
    };
  }, []);

  function finish() {
    localStorage.setItem(DONE, "1");
    setMode(null);
  }

  async function install() {
    if (!evt) return finish();
    evt.prompt();
    await evt.userChoice.catch(() => null);
    window.__installEvt = null;
    finish(); // installed or declined in the browser's box: either way, don't ask again
  }

  if (!mode) return null;
  return (
    <div className="fixed inset-0 z-[70] flex items-end sm:items-center justify-center font-sans">
      <div onClick={finish} className="absolute inset-0 bg-[#0f2a35]/45 backdrop-blur-[2px] anim-in" />
      <div className="relative w-full sm:max-w-sm m-0 sm:m-4 rounded-t-[28px] sm:rounded-[28px] bg-white shadow-2xl px-5 pt-5 pb-[max(20px,env(safe-area-inset-bottom))] anim-sheet">
        <div className="mx-auto mb-4 h-1.5 w-10 rounded-[999px] bg-[#d5dde3] sm:hidden" />
        <button onClick={finish} aria-label="Close" className="absolute top-4 right-4 w-8 h-8 rounded-[999px] bg-surface-container text-ink-mute flex items-center justify-center">
          <X className="w-4 h-4" />
        </button>
        <div className="flex items-center gap-3.5">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src="/icon-192.png" alt="" className="w-14 h-14 rounded-2xl shadow-md" />
          <div>
            <p className="text-[17px] font-extrabold text-ink-secondary leading-tight">Install Siddheshwar app</p>
            <p className="text-[12.5px] text-ink-mute">Free · works like a normal app</p>
          </div>
        </div>
        <ul className="mt-4 space-y-2">
          {["Opens full screen from your home screen", "Share payment screenshots straight into it", "Stays logged in — faster every day"].map((t) => (
            <li key={t} className="flex items-center gap-2.5 text-[13.5px] text-ink-secondary">
              <span className="w-5 h-5 rounded-[999px] bg-emerald-50 text-emerald-600 flex items-center justify-center shrink-0">
                <Check className="w-3 h-3" strokeWidth={3} />
              </span>
              {t}
            </li>
          ))}
        </ul>

        {mode === "android" ? (
          <div className="grid grid-cols-[1fr_1.6fr] gap-2.5 mt-5">
            <button onClick={finish} className="h-12 rounded-2xl bg-surface-container text-ink-secondary font-bold text-[14.5px]">
              Not now
            </button>
            <button onClick={install} className="h-12 rounded-2xl bg-gradient-to-r from-[#0f2a35] to-primary text-white font-bold text-[15px] flex items-center justify-center gap-2 shadow-lg shadow-primary/30">
              <Download className="w-[18px] h-[18px]" /> Install
            </button>
          </div>
        ) : (
          <>
            <ol className="mt-5 rounded-2xl bg-surface-container-low border border-hairline divide-y divide-hairline">
              <li className="flex items-center gap-3 px-4 py-3 text-[13.5px] text-ink-secondary">
                <span className="w-6 h-6 rounded-[999px] bg-primary text-white text-[12px] font-bold flex items-center justify-center">1</span>
                Tap <Share className="w-4 h-4 text-[#007aff]" /> <b>Share</b> at the bottom of Safari
              </li>
              <li className="flex items-center gap-3 px-4 py-3 text-[13.5px] text-ink-secondary">
                <span className="w-6 h-6 rounded-[999px] bg-primary text-white text-[12px] font-bold flex items-center justify-center">2</span>
                Tap <SquarePlus className="w-4 h-4" /> <b>Add to Home Screen</b>
              </li>
            </ol>
            <button onClick={finish} className="w-full h-12 mt-4 rounded-2xl bg-primary text-white font-bold text-[15px]">
              Got it
            </button>
          </>
        )}
      </div>
    </div>
  );
}
