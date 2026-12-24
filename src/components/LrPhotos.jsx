"use client";

import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { ChevronLeft, ChevronRight, Image as ImageIcon, Loader2, X, ZoomIn, ZoomOut } from "lucide-react";
import { api } from "../lib/api";
import { paperOf } from "../lib/lrFields";

// LR History: the photo icon of an LR made from a scanned invoice. Opens the saved photos full screen.
export default function LrPhotos({ lr }) {
  const [open, setOpen] = useState(false);
  if (!lr.photo_count) return null;
  const label = `See the scanned ${lr.photo_count > 1 ? `photos (${lr.photo_count})` : "photo"} of LR ${lr.lr_no}`;
  return (
    // The table row opens the LR: taps here must not reach it.
    <span onClick={(e) => e.stopPropagation()}>
      <button type="button" onClick={() => setOpen(true)} title={label} aria-label={label} className="relative w-9 h-9 rounded-[10px] grid place-items-center bg-primary-fixed text-primary-deep hover:bg-primary hover:text-white active:scale-95 transition">
        <ImageIcon className="w-[19px] h-[19px]" strokeWidth={2.2} />
        {lr.photo_count > 1 && <span className="absolute -top-1.5 -right-1.5 min-w-[19px] h-[19px] px-1 rounded-full bg-primary text-white text-[12px] font-bold grid place-items-center ring-2 ring-white">{lr.photo_count}</span>}
      </button>
      {open && createPortal(<Viewer lr={lr} onClose={() => setOpen(false)} />, document.body)}
    </span>
  );
}

function Viewer({ lr, onClose }) {
  const [photos, setPhotos] = useState(null);
  const [error, setError] = useState("");
  const [at, setAt] = useState(0);
  const [wide, setWide] = useState(0); // zoomed in: the picture's width in px (0 = whole photo). The app itself can't be pinched.
  const box = useRef(null);
  const img = useRef(null);
  const n = photos?.length || 0;
  const go = (to) => (setAt(to), setWide(0));

  useEffect(() => {
    api.lrs.photos(lr.id).then((d) => setPhotos(d.photos)).catch((e) => setError(e.message));
  }, [lr.id]);
  useEffect(() => {
    const onKey = (e) => {
      if (e.key === "Escape") onClose();
      if (e.key === "ArrowLeft" && at > 0) go(at - 1);
      if (e.key === "ArrowRight" && at < n - 1) go(at + 1);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose, at, n]);

  // Zooms in on the place that was tapped (the button: the top middle, where the numbers are).
  function zoom(e) {
    if (wide) return setWide(0);
    const r = img.current.getBoundingClientRect();
    const onPhoto = e.currentTarget === img.current;
    const x = onPhoto ? (e.clientX - r.left) / r.width : 0.5;
    const y = onPhoto ? (e.clientY - r.top) / r.height : 0;
    const w = Math.max(img.current.naturalWidth, r.width * 2);
    setWide(w);
    requestAnimationFrame(() => {
      const b = box.current;
      b?.scrollTo(x * w - b.clientWidth / 2, y * w * (r.height / r.width) - b.clientHeight / 2);
    });
  }

  const paper = lr.invoice_no ? `${paperOf(lr)} ${lr.invoice_no}` : lr.doc_no ? `Doc No. ${lr.doc_no}` : "";
  const round = "w-11 h-11 rounded-full bg-white/15 hover:bg-white/25 text-white grid place-items-center shrink-0";
  return (
    <div role="dialog" aria-modal="true" aria-label={`Scanned photos of LR ${lr.lr_no}`} className="fixed inset-0 z-[70] bg-[#0b1220] text-white flex flex-col pt-[env(safe-area-inset-top)] pb-[env(safe-area-inset-bottom)]">
      <div className="flex items-center gap-3 px-4 py-3">
        <div className="flex-1 min-w-0">
          <p className="text-[18px] font-bold leading-tight">LR {lr.lr_no}{n > 1 ? ` · Photo ${at + 1} of ${n}` : ""}</p>
          {paper && <p className="mt-0.5 text-[15px] font-medium break-words">{paper}</p>}
          {lr.eway_bill_no && <p className="text-[15px] font-medium break-words">E-way Bill {lr.eway_bill_no}</p>}
        </div>
        {n > 0 && (
          <button type="button" onClick={zoom} aria-label={wide ? "Show the whole photo" : "Zoom in"} className={round}>
            {wide ? <ZoomOut className="w-6 h-6" /> : <ZoomIn className="w-6 h-6" />}
          </button>
        )}
        <button type="button" onClick={onClose} aria-label="Close" autoFocus className={round}>
          <X className="w-6 h-6" />
        </button>
      </div>
      <div className="relative flex-1 min-h-0">
        <div ref={box} className="absolute inset-0 overflow-auto flex">
          {error ? (
            <p role="alert" className="m-auto px-6 text-center text-[16px] font-semibold">{error}</p>
          ) : !photos ? (
            <p className="m-auto flex items-center gap-2 text-[16px]"><Loader2 className="w-5 h-5 animate-spin" /> Opening the photo…</p>
          ) : (
            <img
              ref={img}
              src={photos[at]}
              alt={`Scanned photo ${at + 1} of LR ${lr.lr_no}`}
              onClick={zoom}
              style={wide ? { width: wide } : undefined}
              className={`m-auto bg-white ${wide ? "max-w-none cursor-zoom-out" : "max-w-full max-h-full object-contain cursor-zoom-in"}`}
            />
          )}
        </div>
        {[["Previous photo", at - 1, ChevronLeft, "left-3"], ["Next photo", at + 1, ChevronRight, "right-3"]].map(([name, to, Icon, side]) => photos?.[to] && (
          <button key={name} type="button" onClick={() => go(to)} aria-label={name} className={`absolute top-1/2 -translate-y-1/2 ${side} w-12 h-12 rounded-full bg-black/65 text-white grid place-items-center`}>
            <Icon className="w-7 h-7" />
          </button>
        ))}
      </div>
    </div>
  );
}
