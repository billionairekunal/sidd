"use client";

import { useRef, useState } from "react";
import { Camera, ImageUp, Loader2, ScanText, Plus, Video, X } from "lucide-react";
import { api } from "../lib/api";
import DocCamera, { shootTabletUsb, tabletUsb } from "./DocCamera";

const MAX_SIDE = 1600; // px — plenty for handwriting, keeps uploads small and fast

// Shrinks the photo in the browser and returns base64 JPEG (no "data:" prefix).
export async function toJpegBase64(file, maxSide = MAX_SIDE, quality = 0.85) {
  const url = URL.createObjectURL(file);
  try {
    const img = await new Promise((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error("This file isn't a photo the browser can open. Please use a JPG or PNG."));
      el.src = url;
    });
    const scale = Math.min(1, maxSide / Math.max(img.naturalWidth, img.naturalHeight));
    const canvas = document.createElement("canvas");
    canvas.width = Math.round(img.naturalWidth * scale);
    canvas.height = Math.round(img.naturalHeight * scale);
    const ctx = canvas.getContext("2d");
    ctx.fillStyle = "#fff";
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
    const dataUrl = canvas.toDataURL("image/jpeg", quality);
    return { base64: dataUrl.split(",")[1], preview: dataUrl };
  } finally {
    URL.revokeObjectURL(url);
  }
}

/**
 * "Scan LR photo" card: take/upload one or more photos (the LR, then each material's tax invoice).
 * Photos are read one after another; onResult(result, photoIndex) — index 0 is the first photo.
 */
export default function ScanLR({ onResult }) {
  const cameraRef = useRef(null);
  const uploadRef = useRef(null);
  const [previews, setPreviews] = useState([]);
  const [busy, setBusy] = useState("");
  const [error, setError] = useState("");
  const [live, setLive] = useState(false); // the app's own camera: phone, laptop or USB webcam

  async function handleFile(e) {
    const files = [...(e.target.files || [])];
    e.target.value = ""; // allow picking the same file again
    readPhotos(files);
  }

  async function readPhotos(files) {
    if (!files.length) return;
    setError("");
    let index = previews.length;
    for (const [n, file] of files.entries()) {
      setBusy(files.length > 1 ? `Reading photo ${n + 1} of ${files.length}…` : "Reading your photo… this takes a few seconds.");
      try {
        const { base64, preview } = await toJpegBase64(file);
        const result = await api.lrs.scan({ image: base64, mimeType: "image/jpeg" });
        setPreviews((p) => [...p, preview]);
        onResult(result, index++);
      } catch (err) {
        setError(files.length > 1 ? `Photo ${n + 1}: ${err.message}` : err.message);
      }
    }
    setBusy("");
  }

  const preview = previews.length > 0;

  const pick = (ref) => !busy && ref.current?.click();

  return (
    <section className="rounded-xl border border-dashed border-primary/50 bg-primary-container/40 p-4 md:p-5">
      <div className="flex flex-col sm:flex-row sm:items-center gap-4">
        {preview ? (
          <div className="flex gap-2 shrink-0 overflow-x-auto max-w-full sm:max-w-[260px]">
            {previews.map((src, i) => (
              <img
                key={i}
                src={src}
                alt={`Scanned photo ${i + 1}`}
                className="w-20 h-20 object-cover rounded-lg border border-hairline bg-white shrink-0"
              />
            ))}
          </div>
        ) : (
          <div className="hidden sm:flex w-12 h-12 rounded-lg bg-primary text-white items-center justify-center shrink-0">
            <ScanText className="w-6 h-6" />
          </div>
        )}

        <div className="flex-1 min-w-0">
          <h2 className="text-[16px] font-bold text-ink-secondary">
            Scan LR photo{preview ? ` · ${previews.length} read` : ""}
          </h2>
          <p className="text-[13px] text-ink-mute mt-0.5">
            {busy ||
              (preview
                ? "Done — check the highlighted fields. More materials? Add each tax invoice photo: its lines are added below."
                : "Photo of the LR, then one photo per tax invoice (you can pick several at once). The form fills itself — you can edit everything.")}
          </p>
          {error && <p className="text-[13px] font-medium text-[#b91c1c] mt-1.5">{error}</p>}
        </div>

        <div className="grid grid-cols-2 sm:flex sm:flex-wrap gap-2 shrink-0">
          <button
            type="button"
            onClick={() => pick(cameraRef)}
            disabled={busy}
            className="h-11 px-4 inline-flex items-center justify-center gap-2 rounded-md bg-primary hover:bg-primary-press text-white text-[14px] font-semibold disabled:opacity-60"
          >
            {busy ? <Loader2 className="w-4 h-4 animate-spin" /> : preview ? <Plus className="w-4 h-4" /> : <Camera className="w-4 h-4" />}
            {busy ? "Reading…" : preview ? "Add photo" : "Take photo"}
          </button>
          <button
            type="button"
            onClick={() => pick(uploadRef)}
            disabled={busy}
            className="h-11 px-4 inline-flex items-center justify-center gap-2 rounded-md border border-primary/60 bg-white text-primary hover:bg-primary-container text-[14px] font-semibold disabled:opacity-60"
          >
            <ImageUp className="w-4 h-4" /> {preview ? "Upload more" : "Upload"}
          </button>
          <button
            type="button"
            onClick={() => !busy && (tabletUsb() ? shootTabletUsb((file) => readPhotos([file])) : setLive(true))}
            disabled={!!busy}
            className="h-11 px-4 col-span-2 sm:col-span-1 inline-flex items-center justify-center gap-2 rounded-md border border-primary/60 bg-white text-primary hover:bg-primary-container text-[14px] font-semibold disabled:opacity-60"
          >
            <Video className="w-4 h-4" /> Webcam / live camera
          </button>
          {preview && !busy && (
            <button
              type="button"
              onClick={() => setPreviews([])}
              title="Next photo starts a fresh scan (the form is kept)"
              className="h-11 px-3 inline-flex items-center justify-center gap-1.5 rounded-md text-ink-mute hover:text-ink-secondary text-[13px] font-semibold col-span-2 sm:col-span-1"
            >
              <X className="w-4 h-4" /> Start over
            </button>
          )}
        </div>
      </div>

      {live && (
        <DocCamera
          onClose={() => setLive(false)}
          onShot={(file) => {
            setLive(false);
            readPhotos([file]);
          }}
        />
      )}
      {/* capture="environment" opens the back camera on phones; on computers it acts like Upload */}
      <input ref={cameraRef} type="file" accept="image/*" capture="environment" className="hidden" onChange={handleFile} />
      <input ref={uploadRef} type="file" accept="image/*" multiple className="hidden" onChange={handleFile} />
    </section>
  );
}
