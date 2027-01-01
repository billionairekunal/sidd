"use client";

import { useEffect, useRef, useState } from "react";
import { AlertTriangle, Ban } from "lucide-react";
import { api } from "../lib/api";
import { reasonOk } from "../lib/lrFields";

// Office: cancel one LR, only with a typed reason. It stays in History as CANCELLED and its number is not used again.
export default function CancelLR({ lr, onDone }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button type="button" onClick={() => setOpen(true)} className="inline-flex items-center gap-1 whitespace-nowrap rounded-full border border-error text-error px-5 h-11 text-[14px] font-semibold hover:bg-[#fef2f2]">
        <Ban className="w-4 h-4" /> Cancel LR
      </button>
      {open && <Ask lr={lr} onClose={() => setOpen(false)} onDone={onDone} />}
    </>
  );
}

function Ask({ lr, onClose, onDone }) {
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const box = useRef(null);
  useEffect(() => {
    box.current?.focus();
    const onKey = (e) => e.key === "Escape" && !busy && onClose();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose, busy]);
  async function save(e) {
    e.preventDefault();
    setBusy(true);
    setError("");
    try {
      const now = await api.lrs.setStatus(lr.id, "Cancelled", reason.trim());
      onClose();
      onDone(now);
    } catch (err) {
      setError(err.message);
      setBusy(false);
    }
  }
  return (
    <div className="fixed inset-0 z-[80] flex items-end sm:items-center justify-center sm:p-4" role="alertdialog" aria-modal="true" aria-label={`Cancel LR ${lr.lr_no}`}>
      <div className="absolute inset-0 bg-[#0f2a35]/45 backdrop-blur-[2px]" onClick={() => !busy && onClose()} />
      <form onSubmit={save} className="relative w-full sm:max-w-md bg-white rounded-t-xl sm:rounded-xl shadow-2xl p-5 space-y-4">
        <div className="flex items-start gap-3">
          <span className="w-11 h-11 shrink-0 rounded-[999px] bg-[#fef2f2] text-error flex items-center justify-center"><AlertTriangle className="w-5 h-5" /></span>
          <div className="min-w-0">
            <h2 className="text-[19px] font-bold text-ink-secondary">Cancel LR {lr.lr_no}?</h2>
            <p className="mt-0.5 text-[14.5px] text-ink-secondary">{[lr.vehicle?.vehicle_no, `${lr.from_location} to ${lr.to_location}`].filter(Boolean).join(" · ")}</p>
            <p className="text-[14.5px] text-ink-secondary truncate">{lr.consignee_name}</p>
          </div>
        </div>
        <label className="block">
          <span className="block mb-1.5 text-[14px] font-semibold text-ink-secondary">Why is this LR cancelled?</span>
          <textarea ref={box} value={reason} onChange={(e) => setReason(e.target.value)} rows={3} maxLength={200} placeholder="Type the reason" className="w-full rounded-lg border border-hairline px-3 py-2.5 text-[15px] focus:outline-none focus:border-error" />
        </label>
        <p className="text-[14px] font-semibold text-error">This cannot be undone. If this LR was emailed, a CANCELLED copy is emailed too.</p>
        {error && <p role="alert" className="text-[14px] font-semibold text-error bg-[#fef2f2] rounded-lg px-3 py-2">{error}</p>}
        <div className="flex gap-2">
          <button type="button" onClick={onClose} disabled={busy} className="h-12 flex-1 rounded-lg border border-hairline text-[15px] font-semibold text-ink-secondary disabled:opacity-50">Keep LR</button>
          <button type="submit" disabled={busy || !reasonOk(reason)} className="h-12 flex-1 rounded-lg bg-error text-white text-[15px] font-semibold disabled:opacity-40">{busy ? "Cancelling…" : "Cancel LR"}</button>
        </div>
      </form>
    </div>
  );
}
