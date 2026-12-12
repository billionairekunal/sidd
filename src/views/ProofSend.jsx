"use client";

import { useEffect, useRef, useState } from "react";
import { CheckCircle2, ClipboardPaste, ImagePlus, Send, X } from "lucide-react";
import { api } from "../lib/api";
import { compressPhoto } from "../lib/image";
import { rupees } from "../lib/expenses";

// Phone: opened from the alert "Add UPI screenshot". Paste (or pick) the screenshot → it goes to the computer.
export default function ProofSend({ id }) {
  const fileRef = useRef(null);
  const [req, setReq] = useState(null);
  const [photo, setPhoto] = useState(null);
  const [busy, setBusy] = useState(false);
  const [sent, setSent] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    api.proof.get(id).then((r) => {
      setReq(r);
      setSent(!!r.done_at);
    }).catch((e) => setError(e.message));
  }, [id]);

  async function use(file) {
    if (!file) return;
    setError("");
    try {
      setPhoto(await compressPhoto(file, { maxSide: 1600, maxBytes: 340_000 }));
    } catch (e) {
      setError(e.message);
    }
  }
  useEffect(() => {
    const onPaste = (e) => use([...(e.clipboardData?.files || [])].find((f) => f.type.startsWith("image/")));
    window.addEventListener("paste", onPaste);
    return () => window.removeEventListener("paste", onPaste);
  }, []);
  async function paste() {
    setError("");
    try {
      if (!navigator.clipboard?.read) throw new Error("This phone can't paste pictures here. Tap Choose screenshot.");
      for (const item of await navigator.clipboard.read()) {
        const type = item.types.find((t) => t.startsWith("image/"));
        if (type) return use(new File([await item.getType(type)], "pasted", { type }));
      }
      throw new Error("No picture is copied. Tap Choose screenshot (newest screenshots are on top).");
    } catch (e) {
      setError(e.name === "NotAllowedError" ? "Paste was not allowed. Tap Choose screenshot." : e.message);
    }
  }
  async function send() {
    setBusy(true);
    setError("");
    try {
      await api.proof.answer(id, photo);
      setSent(true);
    } catch (e) {
      setError(e.message);
    }
    setBusy(false);
  }

  const big = "h-14 rounded-2xl text-[16px] font-bold flex items-center justify-center gap-2 disabled:opacity-60";
  return (
    <div className="flex-1 min-h-[100dvh] bg-[#f3f6f8] px-4 pt-[max(20px,env(safe-area-inset-top))] pb-8">
      <div className="max-w-md mx-auto space-y-4">
        <p className="text-[13px] font-semibold text-ink-mute">Payment screenshot for the computer</p>
        {!req ? (
          <p className={`text-[15px] ${error ? "text-error" : "text-ink-mute"}`}>{error || "Loading…"}</p>
        ) : (
          <>
            <div className="rounded-2xl bg-white border border-hairline p-4">
              {req.amount && <p className="text-[30px] font-extrabold text-ink-secondary leading-tight">{rupees(req.amount)}</p>}
              <p className="text-[15px] text-ink-secondary">{req.label}</p>
            </div>
            {sent ? (
              <div className="rounded-2xl bg-[#e8f7ee] border border-[#a7e3bd] p-6 text-center space-y-2">
                <CheckCircle2 className="w-12 h-12 text-[#16a34a] mx-auto" />
                <p className="text-[18px] font-bold text-[#166534]">Sent to the computer</p>
                <p className="text-[13.5px] text-[#166534]">It shows there by itself. You can close this.</p>
              </div>
            ) : photo ? (
              <>
                <div className="relative rounded-2xl overflow-hidden bg-[#0f2a35]">
                  <img src={photo} alt="UPI screenshot" className="w-full max-h-[52dvh] object-contain" />
                  <button onClick={() => setPhoto(null)} aria-label="Remove" className="absolute top-2 right-2 w-10 h-10 rounded-full bg-black/60 text-white flex items-center justify-center"><X className="w-5 h-5" /></button>
                </div>
                <button onClick={send} disabled={busy} className={`${big} w-full bg-emerald-600 text-white`}>
                  <Send className="w-5 h-5" /> {busy ? "Sending…" : "Send to computer"}
                </button>
              </>
            ) : (
              <div className="grid grid-cols-2 gap-3">
                <button onClick={paste} className={`${big} bg-primary text-white`}><ClipboardPaste className="w-5 h-5" /> Paste</button>
                <button onClick={() => fileRef.current?.click()} className={`${big} bg-white border-2 border-primary text-primary`}><ImagePlus className="w-5 h-5" /> Choose screenshot</button>
              </div>
            )}
            <input ref={fileRef} type="file" accept="image/*" hidden onChange={(e) => { use(e.target.files[0]); e.target.value = ""; }} />
            {error && <p className="rounded-xl px-4 py-3 text-[13.5px] font-medium bg-[#fde8e8] text-[#991b1c]">{error}</p>}
          </>
        )}
      </div>
    </div>
  );
}
