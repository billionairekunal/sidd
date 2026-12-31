"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { Copy, MapPin, MessageCircle } from "lucide-react";
import { api } from "../lib/api";
import { askConfirm } from "./confirm";

// Office, on an LR whose truck has working GPS: a link for the client to see this truck. The server decides when it can be shared.
export default function ShareTracking({ lr }) {
  const [d, setD] = useState(null);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState("");
  useEffect(() => {
    api.lrs.share(lr.id).then(setD).catch(() => {});
  }, [lr.id, lr.status]);
  if (!d || (!d.can && !d.code)) return null;

  const link = (code) => `${location.origin}/track/${code}`;
  const whatsapp = (code) => `https://wa.me/?text=${encodeURIComponent(`Track LR ${lr.lr_no}, ${lr.from_location} to ${lr.to_location}\nTruck ${lr.vehicle?.vehicle_no}\n${link(code)}`)}`;
  const run = (job) => async () => {
    setBusy(true);
    setMsg("");
    await job().catch((e) => setMsg(e.message));
    setBusy(false);
  };
  const start = run(async () => {
    const x = await api.lrs.startShare(lr.id);
    setD(x);
    // A browser that blocks a new window after waiting: go there in this one.
    if (!window.open(whatsapp(x.code), "_blank")) location.href = whatsapp(x.code);
  });
  const stop = run(async () => {
    if (await askConfirm("Stop sharing? The link you sent will stop working.", { okLabel: "Stop sharing" })) setD(await api.lrs.stopShare(lr.id));
  });
  const copy = run(async () => {
    await navigator.clipboard.writeText(link(d.code));
    setMsg("Link copied.");
  });

  const green = "inline-flex items-center gap-1.5 h-10 px-4 rounded-full bg-[#16a34a] text-white font-semibold disabled:opacity-50";
  const plain = "inline-flex items-center gap-1.5 h-10 px-4 rounded-full border border-hairline font-medium disabled:opacity-50";
  return (
    <section aria-label="Share tracking" className="rounded-xl border border-hairline bg-surface p-md flex flex-wrap items-center gap-md text-sm">
      <MapPin className="w-5 h-5 text-on-surface-variant" strokeWidth={1.8} />
      <div className="flex-1 min-w-[180px]">
        <p>{d.code ? <><b className="text-[#15803d]">✓ Tracking link is on</b> until {new Date(d.until * 1000).toLocaleDateString("en-GB", { timeZone: "Asia/Kolkata", day: "numeric", month: "short" })}</> : "Let the client see this truck on a map"}</p>
        {!d.phone && <p className="mt-1 text-[#b45309]">The driver&apos;s phone number is not saved. <Link href="/employees" className="font-semibold underline">Add it in Employees</Link></p>}
        {msg && <p role="status" className="mt-1">{msg}</p>}
      </div>
      <div className="flex flex-wrap gap-2">
        {d.code ? (
          <>
            <a href={whatsapp(d.code)} target="_blank" rel="noreferrer" className={green}><MessageCircle className="w-4 h-4" /> WhatsApp</a>
            <button onClick={copy} disabled={busy} className={plain}><Copy className="w-4 h-4" /> Copy link</button>
            <button onClick={stop} disabled={busy} className={`${plain} text-error`}>Stop sharing</button>
          </>
        ) : (
          <button onClick={start} disabled={busy} className={green}><MessageCircle className="w-4 h-4" /> Share tracking</button>
        )}
      </div>
    </section>
  );
}
