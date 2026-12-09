"use client";

import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { Camera, Download, SwitchCamera, TriangleAlert, X } from "lucide-react";

const SAVED = "doc_camera"; // the camera picked last time on this phone / tablet
const CAM_ERROR = {
  NotAllowedError: "Camera is blocked. Open Settings → this app (or Chrome) → Permissions → allow Camera. Then tap Try again.",
  NotFoundError: "No camera found. Plug the webcam in again and tap Try again.",
  NotReadableError: "Another app is using the camera. Close it and tap Try again.",
  OverconstrainedError: "This camera is gone. Tap Try again.",
};
// A camera that is not the phone's own front / back one: a USB webcam.
export const isWebcam = (d) => /usb|uvc|webcam|external|hd camera|\b(2k|4k|1080p)\b/i.test(d.label) || (!!d.label && !/front|back|rear|facing|integrated|built-in|facetime/i.test(d.label));

// Inside our Android tablet app (tablet-app/): window.SiddUsb opens a USB webcam that Chrome can't see.
export const tabletUsb = () => typeof window !== "undefined" && !!window.SiddUsb?.hasCamera?.();
export function shootTabletUsb(onShot) {
  window.onSiddUsbPhoto = async (ok) => {
    const b64 = ok && window.SiddUsb.photo();
    if (!b64) return;
    const blob = await (await fetch("data:image/jpeg;base64," + b64)).blob();
    onShot(new File([blob], "webcam.jpg", { type: "image/jpeg" }));
  };
  window.SiddUsb.open();
}

// LR Creator on an Android browser (not already in the app): install the tablet app (public/tablet.apk).
export function TabletAppBanner() {
  const [show, setShow] = useState(false);
  useEffect(() => setShow(/Android/i.test(navigator.userAgent) && !window.SiddUsb), []);
  if (!show) return null;
  return (
    <a href="/tablet.apk" download className="flex items-center gap-3 rounded-lg border border-primary/40 bg-primary-container px-4 py-3 text-primary">
      <Download className="w-5 h-5 shrink-0" />
      <span className="flex-1 text-[14px] leading-snug"><b>Install tablet app</b> — for the USB webcam on the LR tablet. After download: open it → allow "Install unknown apps" → Install.</span>
    </a>
  );
}

/**
 * Full-screen camera for papers (tax invoice, LR): phone back camera, laptop camera or a USB webcam.
 * Lists every camera with a button to switch; remembers the choice. Opens a USB webcam first when one is plugged in.
 * onShot(File) gets the picture at the camera's full size (the scan shrinks it later). info(details) → test page.
 */
export default function DocCamera({ onShot, onClose, title = "Photo of the invoice", info }) {
  const videoRef = useRef(null);
  const [cams, setCams] = useState([]);
  const [camId, setCamId] = useState(() => (typeof localStorage !== "undefined" && localStorage.getItem(SAVED)) || "");
  const [ready, setReady] = useState(false);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [tries, setTries] = useState(0);

  useEffect(() => {
    let off = false;
    let stream;
    setError("");
    setReady(false);
    const media = navigator.mediaDevices;
    if (!media?.getUserMedia) {
      setError("This browser can't open the camera here. Please open the app in Chrome.");
      return;
    }
    const size = { width: { ideal: 2560 }, height: { ideal: 1440 } };
    const open = (video) => media.getUserMedia({ audio: false, video: { ...size, ...video } });
    (async () => {
      try {
        // Saved camera first; if it was unplugged, any back camera.
        stream = await (camId ? open({ deviceId: { exact: camId } }).catch(() => open({ facingMode: { ideal: "environment" } })) : open({ facingMode: { ideal: "environment" } }));
        if (off) return stream.getTracks().forEach((t) => t.stop());
        // Names of the cameras are only known once one is open.
        const list = (await media.enumerateDevices()).filter((d) => d.kind === "videoinput");
        const now = stream.getVideoTracks()[0]?.getSettings().deviceId;
        const webcam = list.find(isWebcam);
        // Nothing picked yet and a USB webcam is plugged in: use it.
        if (!camId && webcam && webcam.deviceId !== now) {
          stream.getTracks().forEach((t) => t.stop());
          setCams(list);
          return setCamId(webcam.deviceId);
        }
        setCams(list);
        videoRef.current.srcObject = stream;
        videoRef.current.play().catch(() => {});
        const s = stream.getVideoTracks()[0]?.getSettings() || {};
        info?.({ webcam: list.some(isWebcam), cameras: list.map((d) => d.label || "Camera"), using: list.find((d) => d.deviceId === s.deviceId)?.label || "Camera", width: s.width, height: s.height });
      } catch (e) {
        if (!off) setError(CAM_ERROR[e.name] || "Couldn't open the camera. Tap Try again.");
      }
    })();
    return () => {
      off = true;
      stream?.getTracks().forEach((t) => t.stop());
    };
  }, [camId, tries]);

  // A webcam plugged in or out while the camera is open.
  useEffect(() => {
    const media = navigator.mediaDevices;
    const changed = () => setTries((n) => n + 1);
    media?.addEventListener?.("devicechange", changed);
    return () => media?.removeEventListener?.("devicechange", changed);
  }, []);

  function pick(id) {
    localStorage.setItem(SAVED, id);
    setCamId(id);
  }
  const current = videoRef.current?.srcObject?.getVideoTracks?.()[0]?.getSettings().deviceId || camId;
  const next = () => {
    const i = cams.findIndex((c) => c.deviceId === current);
    pick(cams[(i + 1) % cams.length].deviceId);
  };

  async function shoot() {
    const v = videoRef.current;
    setBusy(true);
    try {
      const c = document.createElement("canvas");
      c.width = v.videoWidth;
      c.height = v.videoHeight;
      c.getContext("2d").drawImage(v, 0, 0);
      const blob = await new Promise((r) => c.toBlob(r, "image/jpeg", 0.92));
      onShot(new File([blob], "camera.jpg", { type: "image/jpeg" }));
    } catch {
      setError("Couldn't take the photo. Tap Try again.");
    }
    setBusy(false);
  }

  const name = (c, i) => (c.label || `Camera ${i + 1}`).replace(/\s*\([0-9a-f]{4}:[0-9a-f]{4}\)/i, "");
  return createPortal(
    <div role="dialog" aria-modal="true" aria-label="Camera" className="fixed inset-0 z-[80] bg-black text-white flex flex-col font-sans">
      <div className="flex items-center gap-3 px-4 pt-[max(12px,env(safe-area-inset-top))] pb-3">
        <p className="flex-1 text-[16px] font-bold">{title}</p>
        {cams.length > 1 && (
          <button type="button" onClick={next} aria-label="Switch camera" className="w-11 h-11 rounded-[999px] bg-white/15 flex items-center justify-center">
            <SwitchCamera className="w-5 h-5" />
          </button>
        )}
        <button type="button" onClick={onClose} aria-label="Close" className="w-11 h-11 rounded-[999px] bg-white/15 flex items-center justify-center">
          <X className="w-5 h-5" />
        </button>
      </div>
      {cams.length > 1 && (
        <div className="flex gap-2 px-4 pb-3 overflow-x-auto no-scrollbar" role="radiogroup" aria-label="Camera">
          {cams.map((c, i) => (
            <button key={c.deviceId || i} type="button" role="radio" aria-checked={c.deviceId === current} onClick={() => pick(c.deviceId)}
              className={`h-9 px-3.5 rounded-[999px] text-[13px] font-semibold whitespace-nowrap ${c.deviceId === current ? "bg-white text-ink-secondary" : "bg-white/15"}`}>
              {isWebcam(c) ? "USB webcam · " : ""}{name(c, i)}
            </button>
          ))}
        </div>
      )}
      <div className="relative flex-1 min-h-0">
        <video ref={videoRef} autoPlay playsInline muted onLoadedMetadata={() => setReady(true)} className="w-full h-full object-contain" />
        {error && (
          <div className="absolute inset-0 flex flex-col items-center justify-center gap-4 px-8 text-center bg-black/85">
            <TriangleAlert className="w-10 h-10 text-amber-400" />
            <p className="text-[15px] leading-relaxed">{error}</p>
            <button type="button" onClick={() => setTries((n) => n + 1)} className="h-12 px-6 rounded-2xl bg-white text-ink-secondary font-bold">Try again</button>
          </div>
        )}
      </div>
      <div className="flex flex-col items-center gap-2 pt-4 pb-[max(20px,env(safe-area-inset-bottom))]">
        <button type="button" onClick={shoot} disabled={!ready || busy || !!error} aria-label="Click photo" className="w-[76px] h-[76px] rounded-[999px] border-4 border-white p-1.5 disabled:opacity-35">
          <span className={`w-full h-full rounded-[999px] bg-white text-ink-secondary flex items-center justify-center ${busy ? "animate-pulse" : ""}`}><Camera className="w-7 h-7" /></span>
        </button>
        <p className="text-[12.5px] text-white/75 px-6 text-center">Keep the whole paper inside, flat, in good light</p>
      </div>
    </div>,
    document.body
  );
}
