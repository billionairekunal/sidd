"use client";

import { useEffect, useState } from "react";
import { CheckCircle2, Video } from "lucide-react";
import { getStoredUser } from "../lib/api";
import { sendVideos } from "../lib/videoQueue";

let running = false;
let again = false; // another video was kept while one was being sent

// Driver's app, every screen: sends the videos waiting on the phone and says how far it is.
export default function VideoSender() {
  const [state, setState] = useState(null); // a percent | "wait" | "sent"
  useEffect(() => {
    let timer;
    async function run() {
      clearTimeout(timer);
      if (getStoredUser()?.role !== "driver") return;
      if (running) return void (again = true);
      running = true;
      again = false;
      let r;
      try {
        r = await sendVideos(setState);
      } catch {
        r = { sent: 0, left: 0 }; // this phone can't keep videos
      }
      running = false;
      if (again) return run();
      setState(r.left ? "wait" : r.sent ? "sent" : null);
      if (r.left) timer = setTimeout(run, 30_000);
      else if (r.sent) timer = setTimeout(() => setState(null), 5000);
    }
    run();
    const events = ["online", "video-kept", "storage"];
    events.forEach((e) => window.addEventListener(e, run));
    return () => {
      clearTimeout(timer);
      events.forEach((e) => window.removeEventListener(e, run));
    };
  }, []);
  if (state === null) return null;
  const sent = state === "sent";
  const Icon = sent ? CheckCircle2 : Video;
  return (
    <p role="status" className={`fixed left-1/2 -translate-x-1/2 bottom-[calc(160px+env(safe-area-inset-bottom))] md:bottom-20 z-[70] pointer-events-none whitespace-nowrap rounded-[999px] text-white text-[13.5px] font-semibold h-11 px-4 flex items-center gap-2 shadow-lg ${sent ? "bg-emerald-600" : state === "wait" ? "bg-[#b45309]" : "bg-primary"}`}>
      <Icon className="w-4 h-4 shrink-0" /> {sent ? "Video sent to office" : state === "wait" ? "Video waiting for network" : `Sending video ${state}%. Keep the app open`}
    </p>
  );
}
