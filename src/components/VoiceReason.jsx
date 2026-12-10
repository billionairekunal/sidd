"use client";

import { useEffect, useRef, useState } from "react";
import { Check, Loader2, Mic, RotateCcw, Square } from "lucide-react";
import { api } from "../lib/api";

const MAX_SECONDS = 60; // keeps every note cheap (OpenAI bills per second of speech)

/**
 * Mic on Add Expense: say why you paid (Marathi / Hindi / English) → the server writes it down and picks
 * reason, category and truck → you check it and tap "Use this". Nothing is filled without that tap.
 */
export default function VoiceReason({ paidTo, amount, vehicles, onUse }) {
  const [state, setState] = useState("idle"); // idle | rec | busy | done
  const [secs, setSecs] = useState(0);
  const [out, setOut] = useState(null); // { text, reason, category, vehicle_id }
  const [error, setError] = useState("");
  const rec = useRef(null);

  // Mic off if the screen closes while recording.
  useEffect(() => () => rec.current?.stream.getTracks().forEach((t) => t.stop()), []);

  useEffect(() => {
    if (state !== "rec") return;
    const t = setInterval(() => setSecs((s) => {
      if (s + 1 >= MAX_SECONDS) rec.current?.stop();
      return s + 1;
    }), 1000);
    return () => clearInterval(t);
  }, [state]);

  async function start() {
    setError("");
    setOut(null);
    api.expenses.voice({ warm: 1 }).catch(() => {}); // wakes the server while they speak
    let stream;
    try {
      stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true } });
    } catch {
      return setError("Microphone is blocked. Allow the mic for this site / app in phone Settings, then try again.");
    }
    const type = ["audio/webm;codecs=opus", "audio/mp4", "audio/ogg"].find((t) => window.MediaRecorder?.isTypeSupported?.(t)) || "";
    const r = new MediaRecorder(stream, type ? { mimeType: type, audioBitsPerSecond: 32000 } : undefined);
    const chunks = [];
    r.ondataavailable = (e) => e.data.size && chunks.push(e.data);
    r.onstop = async () => {
      stream.getTracks().forEach((t) => t.stop());
      const blob = new Blob(chunks, { type: r.mimeType || type || "audio/webm" });
      if (blob.size < 2000) { setState("idle"); return setError("Didn't hear anything. Hold the phone close and speak, then tap Stop."); }
      setState("busy");
      try {
        const audio = await new Promise((ok) => {
          const fr = new FileReader();
          fr.onload = () => ok(String(fr.result).split(",")[1]);
          fr.readAsDataURL(blob);
        });
        const { text } = await api.expenses.voice({ audio, mimeType: blob.type, paidTo });
        if (!text) { setState("idle"); return setError("Couldn't make out the words. Try again in a quieter spot."); }
        setOut({ text }); // words show at once; reason / category / truck follow
        setState("done");
        const a = await api.expenses.voice({ text, paidTo, amount });
        setOut((o) => (o?.text === text ? { text, ...a } : o));
      } catch (e) {
        setState("idle");
        setError(e.message);
      }
    };
    rec.current = r;
    setSecs(0);
    r.start();
    setState("rec");
  }

  const truck = out?.vehicle_id && vehicles.find((v) => v.id === out.vehicle_id)?.vehicle_no;

  return (
    <div className="rounded-2xl border-2 border-primary/20 bg-white p-3">
      {state === "idle" && (
        <button onClick={start} className="w-full h-12 rounded-xl bg-primary text-white text-[15px] font-bold flex items-center justify-center gap-2 active:scale-[0.98]">
          <Mic className="w-5 h-5" /> Say why you paid
        </button>
      )}
      {state === "idle" && !error && <p className="text-[12px] text-ink-mute mt-1.5 text-center">मराठी, हिंदी or English · e.g. "1238 गाडीचे डिझेल"</p>}

      {state === "rec" && (
        <button onClick={() => rec.current?.stop()} className="w-full h-12 rounded-xl bg-[#dc2626] text-white text-[15px] font-bold flex items-center justify-center gap-2">
          <span className="w-2.5 h-2.5 rounded-[999px] bg-white animate-pulse" /> Listening… {secs}s · <Square className="w-4 h-4" /> Stop
        </button>
      )}

      {state === "busy" && (
        <p className="h-12 flex items-center justify-center gap-2 text-[14px] font-semibold text-primary">
          <Loader2 className="w-5 h-5 animate-spin" /> Writing it down…
        </p>
      )}

      {state === "done" && out && (
        <div className="space-y-2">
          <p className="text-[12px] text-ink-mute">You said</p>
          <p className="text-[15px] font-semibold text-ink-secondary">“{out.text}”</p>
          <div className="rounded-xl bg-primary-container px-3 py-2 text-[13.5px] text-ink-secondary space-y-0.5">
            {out.category ? (
              <>
                <p><span className="text-ink-mute">Reason:</span> <b>{out.reason || "—"}</b></p>
                <p><span className="text-ink-mute">Category:</span> <b>{out.category}</b></p>
                <p><span className="text-ink-mute">Truck:</span> <b>{truck || "none said"}</b></p>
              </>
            ) : (
              <p className="flex items-center gap-2 py-1.5 font-semibold text-primary"><Loader2 className="w-4 h-4 animate-spin" /> Finding category and truck…</p>
            )}
          </div>
          <div className="grid grid-cols-2 gap-2">
            <button onClick={start} className="h-11 rounded-xl border-2 border-hairline text-ink-secondary text-[14px] font-semibold flex items-center justify-center gap-1.5">
              <RotateCcw className="w-4 h-4" /> Say again
            </button>
            <button
              onClick={() => { onUse(out); setState("idle"); setOut(null); }}
              disabled={!out.category}
              className="h-11 rounded-xl bg-primary text-white text-[14px] font-bold flex items-center justify-center gap-1.5 disabled:opacity-50"
            >
              <Check className="w-4 h-4" /> Use this
            </button>
          </div>
        </div>
      )}

      {error && <p className="text-[13px] text-error mt-2">{error}</p>}
    </div>
  );
}
