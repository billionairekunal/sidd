"use client";

import { useRef, useState } from "react";
import { Camera, ChevronRight, CloudUpload, ImageUp, Loader2, ScanText, Plus, TriangleAlert, Video, X } from "lucide-react";
import { api } from "../lib/api";
import { compressPhoto } from "../lib/image";
import { MAX_LR_PHOTOS } from "../lib/lrFields";
import DocCamera, { shootTabletUsb, tabletUsb } from "./DocCamera";

const MAX_SIDE = 1600; // px — plenty for handwriting, keeps uploads small and fast

// Shrinks the photo in the browser and returns base64 JPEG (no "data:" prefix).
// turn = degrees clockwise (0, 90, 180, 270).
export async function toJpegBase64(file, maxSide = MAX_SIDE, quality = 0.85, turn = 0) {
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
    const w = Math.round(img.naturalWidth * scale);
    const h = Math.round(img.naturalHeight * scale);
    [canvas.width, canvas.height] = turn % 180 ? [h, w] : [w, h];
    const ctx = canvas.getContext("2d");
    ctx.fillStyle = "#fff";
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.translate(canvas.width / 2, canvas.height / 2);
    ctx.rotate((turn * Math.PI) / 180);
    ctx.drawImage(img, -w / 2, -h / 2, w, h);
    const dataUrl = canvas.toDataURL("image/jpeg", quality);
    return { base64: dataUrl.split(",")[1], preview: dataUrl };
  } finally {
    URL.revokeObjectURL(url);
  }
}

// The copy saved with the LR: small, numbers still readable.
const smallCopy = async (dataUrl) => {
  try {
    return await compressPhoto(await (await fetch(dataUrl)).blob(), { maxSide: MAX_SIDE, maxBytes: 200_000 });
  } catch {
    return dataUrl; // never lose the reading because of the copy
  }
};

let nextId = 1; // photo ids stay different when the box is closed and opened again

/**
 * "Scan LR photo" card: take/upload one or more photos (the LR, then each material's tax invoice).
 * Photos are read one after another; onResult(result, photoIndex) — index 0 is the first photo.
 */
// plain = just the buttons (New LR: its step already says "Scan"); webcam = show the live camera button.
// kind="returnable": reads a returnable-material document instead (New LR → Returnable).
// onRemove(id): the ✕ on a photo; the page drops what that photo added (New LR: its goods lines).
// photos / setPhotos: [{ id, src, read }] kept by the page: the photos on screen are saved with the LR (src = small copy;
// read = false: the AI couldn't read it, it is kept all the same).
export default function ScanLR({ photos, setPhotos, onResult, onRemove, plain = false, webcam = true, kind }) {
  const cameraRef = useRef(null);
  const uploadRef = useRef(null);
  const [busy, setBusy] = useState("");
  const [error, setError] = useState("");
  const [notice, setNotice] = useState(""); // the main AI failed and the backup read the photo: the office must know
  const [live, setLive] = useState(false); // the app's own camera: phone, laptop or USB webcam

  async function handleFile(e) {
    const files = [...(e.target.files || [])];
    e.target.value = ""; // allow picking the same file again
    readPhotos(files);
  }

  const ask = (image) => api.lrs.scan({ image, mimeType: "image/jpeg", kind });
  async function read(file, turn) {
    const { base64, preview } = await toJpegBase64(file, MAX_SIDE, 0.85, turn);
    return { preview, result: await ask(base64) };
  }

  async function readPhotos(files) {
    if (!files.length) return;
    setError("");
    setNotice("");
    let index = photos.filter((p) => p.read).length;
    for (const [n, file] of files.entries()) {
      if (photos.length + n >= MAX_LR_PHOTOS) {
        setError(`Only ${MAX_LR_PHOTOS} photos fit in one LR.`);
        break;
      }
      setBusy(files.length > 1 ? `Reading photo ${n + 1} of ${files.length}…` : "Reading your photo… this takes a few seconds.");
      try {
        const shot = await toJpegBase64(file, MAX_SIDE);
        const answer = ask(shot.base64);
        answer.catch(() => {}); // handled below, after the photo is on the screen
        const id = nextId++;
        const src = await smallCopy(shot.preview);
        // The same photo tried again after it couldn't be read: kept once.
        setPhotos((p) => [...p.filter((x) => x.read || x.src !== src), { id, src, read: false }]);
        let { result, preview } = { result: await answer, preview: shot.preview };
        // A sideways page is turned and read once more: lying on its side, the AI mixes up rows and the two companies.
        // Gemini mixes up left and right, so when the page now stands on its head it is turned the other way.
        if (result.topEdge && result.topEdge !== "top") {
          const turn = { bottom: 180, left: 90 }[result.topEdge] || 270;
          const again = await read(file, turn).catch(() => null); // limit used up or no signal: keep the first reading
          if (again) ({ result, preview } = again);
          if (turn !== 180 && again?.result.topEdge === "bottom") ({ result, preview } = await read(file, 360 - turn).catch(() => again));
        }
        if (result.notice) setNotice(result.notice);
        const upright = preview === shot.preview ? src : await smallCopy(preview);
        setPhotos((p) => p.map((x) => (x.id === id ? { id, src: upright, read: true } : x)));
        onResult(result, index++, id);
      } catch (err) {
        setError(files.length > 1 ? `Photo ${n + 1}: ${err.message}` : err.message);
      }
    }
    setBusy("");
  }

  const preview = photos.length > 0;
  const readCount = photos.filter((p) => p.read).length;

  const pick = (ref) => !busy && ref.current?.click();

  return (
    <section className={plain ? "" : "rounded-xl border border-dashed border-primary/50 bg-primary-container/40 p-4 md:p-5"}>
      {notice && (
        <p role="alert" className="mb-4 flex items-start gap-3 rounded-xl border-2 border-[#f59e0b] bg-[#fffbeb] px-4 py-3 text-[15px] font-bold leading-snug text-[#92400e]">
          <TriangleAlert className="w-6 h-6 shrink-0" strokeWidth={2.4} /> {notice}
        </p>
      )}
      <div className={`flex flex-col gap-4 ${plain ? "" : "sm:flex-row sm:items-center"}`}>
        {preview ? (
          <div className={`flex gap-2 shrink-0 overflow-x-auto max-w-full ${plain ? "" : "sm:max-w-[260px]"}`}>
            {photos.map(({ id, src }, i) => (
              <div key={id} className="relative shrink-0 pt-2 pr-2">
                <img src={src} alt={`Scanned photo ${i + 1}`} className="w-20 h-20 object-cover rounded-lg border border-hairline bg-white" />
                {!busy && (
                  <button
                    type="button"
                    aria-label={`Remove photo ${i + 1}`}
                    onClick={() => {
                      setPhotos((p) => p.filter((x) => x.id !== id));
                      onRemove?.(id);
                    }}
                    className="absolute top-0 right-0 w-7 h-7 rounded-[999px] bg-[#b91c1c] text-white flex items-center justify-center shadow ring-2 ring-white active:scale-90 transition"
                  >
                    <X className="w-4 h-4" strokeWidth={3} />
                  </button>
                )}
              </div>
            ))}
          </div>
        ) : plain ? null : (
          <div className="hidden sm:flex w-12 h-12 rounded-lg bg-primary text-white items-center justify-center shrink-0">
            <ScanText className="w-6 h-6" />
          </div>
        )}

        {plain ? (
          (busy || error) && (
            <div>
              {busy && <p className="text-[14px] font-medium text-ink-secondary">{busy}</p>}
              {error && <p className="text-[13px] font-medium text-[#b91c1c]">{error}</p>}
            </div>
          )
        ) : (
        <div className="flex-1 min-w-0">
          <h2 className="text-[16px] font-bold text-ink-secondary">
            Scan LR photo{readCount ? ` · ${readCount} read` : ""}
          </h2>
          <p className="text-[13px] text-ink-mute mt-0.5">
            {busy ||
              (readCount
                ? "Done — check the highlighted fields. More materials? Add each tax invoice photo: its lines are added below."
                : "Photo of the LR, then one photo per tax invoice (you can pick several at once). The form fills itself — you can edit everything.")}
          </p>
          {error && <p className="text-[13px] font-medium text-[#b91c1c] mt-1.5">{error}</p>}
        </div>
        )}

        <div className={`grid grid-cols-2 shrink-0 ${plain ? "gap-3 md:gap-4" : "gap-2 sm:flex sm:flex-wrap"}`}>
          {plain ? (
            <>
              <BigCard blue disabled={!!busy} onClick={() => pick(cameraRef)} Icon={busy ? Loader2 : Camera} spin={!!busy} title={busy ? "Reading…" : preview ? "Add Photo" : "Scan"} sub={preview ? (kind === "returnable" ? "Next page" : "Next page or invoice") : "Capture documents"} />
              <BigCard disabled={!!busy} onClick={() => pick(uploadRef)} Icon={CloudUpload} title={preview ? "Upload More" : "Upload Photo"} sub="From gallery" />
            </>
          ) : (
            <>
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
            </>
          )}
          {webcam && (
          <button
            type="button"
            onClick={() => !busy && (tabletUsb() ? shootTabletUsb((file) => readPhotos([file])) : setLive(true))}
            disabled={!!busy}
            className="h-11 px-4 col-span-2 sm:col-span-1 inline-flex items-center justify-center gap-2 rounded-md border border-primary/60 bg-white text-primary hover:bg-primary-container text-[14px] font-semibold disabled:opacity-60"
          >
            <Video className="w-4 h-4" /> Webcam / live camera
          </button>
          )}
          {preview && !busy && (
            <button
              type="button"
              onClick={() => setPhotos([])}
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

// New LR: one of the two big cards on top. Phone: icon above the words; wider screens: side by side.
function BigCard({ blue = false, Icon, spin = false, title, sub, ...rest }) {
  return (
    <button
      type="button"
      {...rest}
      className={`relative min-h-[116px] sm:min-h-[92px] p-4 sm:px-6 rounded-[22px] text-left flex flex-col sm:flex-row sm:items-center justify-between sm:justify-start gap-2 sm:gap-5 active:scale-[0.98] transition focus:outline-none focus-visible:ring-4 focus-visible:ring-primary/40 disabled:opacity-70 ${
        blue ? "btn-blue" : "bg-white text-ink-secondary border border-hairline shadow-[0_10px_22px_-14px_rgb(4_20_92/0.45)]"
      }`}
    >
      <span className={`relative w-11 h-11 sm:w-12 sm:h-12 flex items-center justify-center shrink-0 ${blue ? "" : "text-primary"}`}>
        {blue && (
          <svg viewBox="0 0 48 48" fill="none" stroke="currentColor" strokeWidth="3.2" strokeLinecap="round" aria-hidden="true" className="absolute inset-0 w-full h-full">
            <path d="M3 14V9a6 6 0 0 1 6-6h5M34 3h5a6 6 0 0 1 6 6v5M45 34v5a6 6 0 0 1-6 6h-5M14 45H9a6 6 0 0 1-6-6v-5" />
          </svg>
        )}
        <Icon className={`${blue ? "w-6 h-6" : "w-full h-full"} ${spin ? "animate-spin" : ""}`} strokeWidth={blue ? 2.4 : 1.9} />
      </span>
      <span className="min-w-0">
        <span className="block text-[17px] sm:text-[19px] leading-tight font-extrabold">{title}</span>
        <span className={`block text-[12.5px] mt-0.5 ${blue ? "text-white/80" : "text-on-surface-variant"}`}>{sub}</span>
      </span>
      <span className={`absolute right-3 top-4 sm:static sm:ml-auto w-8 h-8 rounded-[999px] flex items-center justify-center shrink-0 ${blue ? "bg-white/15" : "bg-primary-container text-primary"}`}>
        <ChevronRight className="w-[18px] h-[18px]" strokeWidth={2.6} />
      </span>
    </button>
  );
}
