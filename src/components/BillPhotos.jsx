"use client";

import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { Camera, ChevronLeft, ChevronRight, Images, Loader2, Trash2, X } from "lucide-react";
import { compressPhoto, droppedPhotos } from "../lib/image";
import { MAX_BILLS } from "../lib/expenses";

// Shrinks the picked photos one by one (kind to small phones) and hands each over as it's ready.
// A photo that can't be used never stops the others. Returns a message about the skipped ones, or "".
export async function readBills(files, have, onEach, onProgress = () => {}) {
  const seen = new Set(have);
  let bad = 0, same = 0, extra = 0;
  for (const [i, file] of files.entries()) {
    if (seen.size >= MAX_BILLS) {
      extra = files.length - i;
      break;
    }
    onProgress(i + 1, files.length);
    try {
      const url = await compressPhoto(file);
      if (seen.has(url)) same++;
      else {
        seen.add(url);
        onEach(url);
      }
    } catch {
      bad++;
    }
  }
  return [
    extra && `Only ${MAX_BILLS} bills fit in one payment, so ${extra} ${extra === 1 ? "was" : "were"} left out.`,
    same && `${same} ${same === 1 ? "photo was" : "photos were"} already added.`,
    bad && `${bad} ${bad === 1 ? "file isn't a photo" : "files aren't photos"} we can open. Use JPG or PNG.`,
  ].filter(Boolean).join(" ");
}

// The bills of one payment: take or pick many, see them as numbered tiles, tap to see big, remove (with undo).
// onChange gets an updater (list) => list, so photos that finish one after another never overwrite each other.
export default function BillPhotos({ bills, onChange, onBusy }) {
  const camRef = useRef(null);
  const pickRef = useRef(null);
  const [progress, setProgress] = useState(null); // { n, of } while photos are being added
  const [msg, setMsg] = useState("");
  const [undo, setUndo] = useState(null); // { url, i } last removed
  const [big, setBig] = useState(null); // index open full screen
  const [over, setOver] = useState(false);
  const full = bills.length >= MAX_BILLS;

  async function add(files) {
    files = [...files];
    if (!files.length || progress) return;
    setUndo(null);
    setProgress({ n: 1, of: files.length });
    onBusy?.(true);
    setMsg(await readBills(files, bills, (url) => onChange((l) => [...l, url]), (n, of) => setProgress({ n, of })));
    setProgress(null);
    onBusy?.(false);
  }
  const picked = (e) => {
    const files = [...e.target.files];
    e.target.value = "";
    add(files);
  };
  function remove(i) {
    setUndo({ url: bills[i], i });
    setMsg("");
    onChange((l) => l.filter((_, x) => x !== i));
    if (big !== null) setBig(bills.length > 1 ? Math.min(i, bills.length - 2) : null);
  }
  async function drop(e) {
    e.preventDefault();
    e.stopPropagation();
    setOver(false);
    try {
      add(await droppedPhotos(e.dataTransfer));
    } catch (err) {
      setMsg(err.message);
    }
  }

  const btn = "h-12 rounded-xl text-[14px] font-bold flex items-center justify-center gap-2 active:scale-[0.98] transition disabled:opacity-45";
  return (
    <div
      onDragOver={(e) => { e.preventDefault(); setOver(true); }}
      onDragLeave={(e) => !e.currentTarget.contains(e.relatedTarget) && setOver(false)}
      onDrop={drop}
      className={`rounded-2xl border-2 bg-white p-3 transition-colors ${over ? "border-primary ring-4 ring-primary/10" : bills.length ? "border-emerald-400/70" : "border-dashed border-[#c9d7de]"}`}
    >
      <div className="flex items-baseline justify-between gap-2 mb-2.5">
        <b className="text-[14px] text-ink-secondary">
          {bills.length ? `${bills.length} bill${bills.length === 1 ? "" : "s"} added` : "Add one bill or many"}
        </b>
        <span className="text-[12px] text-ink-mute">{bills.length ? "Tap a bill to see it" : `Up to ${MAX_BILLS}`}</span>
      </div>

      {(bills.length > 0 || progress) && (
        <ul className="grid grid-cols-3 sm:grid-cols-4 gap-2 mb-3">
          {bills.map((src, i) => (
            <li key={src} className="relative aspect-square anim-in">
              <button type="button" onClick={() => setBig(i)} aria-label={`See bill ${i + 1}`} className="w-full h-full rounded-xl overflow-hidden border border-hairline bg-surface-container">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src={src} alt="" className="w-full h-full object-cover" />
              </button>
              <span className="pointer-events-none absolute bottom-1.5 left-1.5 min-w-6 h-6 px-1.5 rounded-[999px] bg-black/65 text-white text-[12px] font-bold flex items-center justify-center">{i + 1}</span>
              <button type="button" onClick={() => remove(i)} aria-label={`Remove bill ${i + 1}`} className="absolute top-0 right-0 w-10 h-10 flex items-start justify-end p-1.5">
                <span className="w-6 h-6 rounded-[999px] bg-black/65 text-white flex items-center justify-center"><X className="w-3.5 h-3.5" strokeWidth={3} /></span>
              </button>
            </li>
          ))}
          {progress && (
            <li className="aspect-square rounded-xl bg-surface-container flex flex-col items-center justify-center gap-1.5 text-[11.5px] font-semibold text-ink-mute">
              <Loader2 className="w-5 h-5 animate-spin text-primary" />
              {progress.of > 1 ? `${progress.n} of ${progress.of}` : "Adding…"}
            </li>
          )}
        </ul>
      )}

      <div className="grid grid-cols-2 gap-2">
        <button type="button" disabled={full || !!progress} onClick={() => camRef.current?.click()} className={`${btn} bg-primary text-white shadow-md shadow-primary/25`}>
          <Camera className="w-5 h-5" /> {bills.length ? "Take another" : "Take photo"}
        </button>
        <button type="button" disabled={full || !!progress} onClick={() => pickRef.current?.click()} className={`${btn} bg-white border border-hairline text-primary`}>
          <Images className="w-5 h-5" /> {bills.length ? "Add more" : "Gallery"}
        </button>
      </div>
      <div aria-live="polite">
        {undo && (
          <p className="mt-2.5 flex items-center justify-between gap-2 rounded-xl bg-[#0f2a35] text-white text-[13px] pl-3.5 pr-1">
            Bill removed
            <button
              type="button"
              onClick={() => {
                onChange((l) => [...l.slice(0, undo.i), undo.url, ...l.slice(undo.i)]);
                setUndo(null);
              }}
              className="h-10 px-3 font-bold text-[#5eead4]"
            >
              Undo
            </button>
          </p>
        )}
        {msg ? (
          <p className="mt-2 text-[12.5px] font-medium text-[#92400e]">{msg}</p>
        ) : full ? (
          <p className="mt-2 text-[12.5px] text-ink-mute">That's the most one payment can hold.</p>
        ) : !bills.length ? (
          <p className="mt-2 text-[12px] text-ink-mute text-center">In Gallery you can select many photos together</p>
        ) : null}
      </div>

      <input ref={camRef} type="file" accept="image/*" capture="environment" hidden onChange={picked} />
      <input ref={pickRef} type="file" accept="image/*" multiple hidden onChange={picked} />
      {big !== null && bills[big] && <BigBills bills={bills} start={big} onRemove={remove} onClose={() => setBig(null)} />}
    </div>
  );
}

// Full screen: swipe between bills (arrows on a computer).
function BigBills({ bills, start, onRemove, onClose }) {
  const rail = useRef(null);
  const [at, setAt] = useState(start);
  const go = (i) => {
    if (i < 0 || i >= bills.length) return;
    rail.current.scrollTo({ left: i * rail.current.clientWidth, behavior: "instant" });
    setAt(i);
  };
  useEffect(() => { go(start); }, [start, bills.length]);
  useEffect(() => {
    // Caught first, so Escape closes only this and not the form behind it.
    const onKey = (e) => {
      if (!["Escape", "ArrowLeft", "ArrowRight"].includes(e.key)) return;
      e.stopImmediatePropagation();
      e.preventDefault();
      if (e.key === "Escape") onClose();
      else go(at + (e.key === "ArrowRight" ? 1 : -1));
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, [at, onClose]);
  const round = "w-11 h-11 rounded-[999px] bg-white/15 text-white flex items-center justify-center";
  return createPortal(
    <div role="dialog" aria-modal="true" aria-label="Bills" className="fixed inset-0 z-[80] bg-black/95 flex flex-col font-sans anim-in">
      <div className="flex items-center justify-between px-4 pt-[max(12px,env(safe-area-inset-top))] pb-3">
        <button type="button" onClick={() => onRemove(at)} aria-label="Remove this bill" className={round}><Trash2 className="w-5 h-5" /></button>
        <p className="text-white text-[15px] font-bold">Bill {at + 1} of {bills.length}</p>
        <button type="button" onClick={onClose} aria-label="Close" className={round}><X className="w-5 h-5" /></button>
      </div>
      <div
        ref={rail}
        onScroll={(e) => setAt(Math.min(bills.length - 1, Math.max(0, Math.round(e.currentTarget.scrollLeft / e.currentTarget.clientWidth))))}
        className="flex-1 min-h-0 flex overflow-x-auto snap-x snap-mandatory"
      >
        {bills.map((src, i) => (
          <div key={src} className="w-full h-full shrink-0 snap-center flex items-center justify-center p-3 pb-[max(16px,env(safe-area-inset-bottom))]">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={src} alt={`Bill ${i + 1}`} className="max-w-full max-h-full object-contain rounded-lg" />
          </div>
        ))}
      </div>
      {at > 0 && <button type="button" onClick={() => go(at - 1)} aria-label="Previous bill" className={`${round} !bg-black/60 absolute left-3 top-1/2`}><ChevronLeft className="w-6 h-6" /></button>}
      {at < bills.length - 1 && <button type="button" onClick={() => go(at + 1)} aria-label="Next bill" className={`${round} !bg-black/60 absolute right-3 top-1/2`}><ChevronRight className="w-6 h-6" /></button>}
    </div>,
    document.body
  );
}
