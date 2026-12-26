"use client";

import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { CheckCircle2, LocateFixed, SwitchCamera, TriangleAlert, X } from "lucide-react";
import { compressPhoto } from "../lib/image";
import { MAX_ACCURACY, VIDEO_SECONDS } from "../lib/claims";
import useFaceCheck from "./useFaceCheck";

const CAM_ERROR = {
  NotAllowedError: "Camera is blocked. Open phone Settings → this app (or Chrome) → Permissions → allow Camera. Then tap Try again.",
  NotFoundError: "No camera found on this phone.",
  NotReadableError: "Another app is using the camera. Close it and tap Try again.",
};

// The app's own camera: the photo can only be clicked here (no gallery), and only once the phone knows
// where it is. Place, time and truck are written on the photo. onShot({ photo, lat, lng, accuracy })
// selfie: front camera and a small photo, for attendance. judge(spot) → { ok, wait, text }: whether this place is fine.
// face: no button; it takes the photo itself after a face check, and adds `face` to onShot. place=false: no location
// (the office saving someone's face), with a button to switch cameras.
// video: records up to VIDEO_SECONDS with sound instead of a photo; onShot({ blob, at, secs, lat, lng, accuracy }).
export default function LiveCamera({ label, onShot, onClose, selfie = false, front: startFront = selfie, face = false, place = true, judge, video = false, title = video ? "Record video" : "Click live photo", hint = "Show the work and the truck clearly" }) {
  const videoRef = useRef(null);
  const [ready, setReady] = useState(false);
  const [camError, setCamError] = useState("");
  const [spot, setSpot] = useState(null); // { lat, lng, accuracy }
  const [gpsError, setGpsError] = useState("");
  const [busy, setBusy] = useState(false);
  const [tries, setTries] = useState(0);
  const [front, setFront] = useState(startFront);
  const recorder = useRef(null);
  const [secs, setSecs] = useState(null); // recording: seconds so far

  useEffect(() => {
    let off = false;
    let stream;
    setCamError("");
    setGpsError("");
    setReady(false);
    const media = navigator.mediaDevices;
    if (!media?.getUserMedia) setCamError("This phone can't open the camera here. Please open the app in Chrome (or Safari on iPhone).");
    else {
      const open = (audio) => media.getUserMedia({ audio, video: { facingMode: { ideal: front ? "user" : "environment" }, ...(video ? { width: { ideal: 1280 }, height: { ideal: 720 }, frameRate: { ideal: 24 } } : { width: { ideal: 1920 }, height: { ideal: 1080 } }) } });
      open(video)
        .catch((e) => (video ? open(false) : Promise.reject(e))) // microphone blocked: a video without sound
        .then((s) => {
          if (off) return s.getTracks().forEach((t) => t.stop());
          stream = s;
          videoRef.current.srcObject = s;
          videoRef.current.play().catch(() => {});
        })
        .catch((e) => !off && setCamError(CAM_ERROR[e.name] || "Couldn't open the camera. Tap Try again."));
    }

    let watch;
    if (!place) setSpot(null);
    else if (!navigator.geolocation) setGpsError("This phone can't give its location.");
    else {
      const take = ({ coords }) => ({ lat: coords.latitude, lng: coords.longitude, accuracy: Math.round(coords.accuracy) });
      // Fast first fix from the phone's network / recent location, so the driver isn't left waiting for the GPS chip.
      // Not for attendance (judge): there a recent place from elsewhere must not count.
      if (!judge)
        navigator.geolocation.getCurrentPosition(
          (p) => !off && setSpot((s) => s || take(p)),
          () => {},
          { enableHighAccuracy: false, maximumAge: 120000, timeout: 8000 }
        );
      watch = navigator.geolocation.watchPosition(
        (p) => {
          setGpsError("");
          setSpot(take(p));
        },
        (e) =>
          setGpsError(
            e.code === 1
              ? "Location is blocked. Open phone Settings → this app (or Chrome) → Permissions → allow Location. Then tap Try again."
              : "Can't find your location. Turn on GPS and stand under open sky."
          ),
        { enableHighAccuracy: true, maximumAge: judge ? 0 : 30000, timeout: 30000 }
      );
    }
    return () => {
      off = true;
      if (recorder.current) recorder.current.onstop = null; // closed while recording
      stream?.getTracks().forEach((t) => t.stop());
      if (watch !== undefined) navigator.geolocation.clearWatch(watch);
    };
  }, [tries, front, place]);

  useEffect(() => {
    if (secs === null) return;
    if (secs >= VIDEO_SECONDS) return stop();
    const t = setTimeout(() => setSecs(secs + 1), 1000);
    return () => clearTimeout(t);
  }, [secs]);
  function stop() {
    if (recorder.current?.state === "recording") recorder.current.stop();
  }
  function record() {
    try {
      const at = spot;
      const start = Date.now();
      // MP4 plays on every phone and computer; older phones can only make WebM.
      const mimeType = ["video/mp4;codecs=avc1.42E01E,mp4a.40.2", "video/mp4", "video/webm;codecs=vp8,opus", "video/webm"].find((t) => window.MediaRecorder?.isTypeSupported(t));
      const r = new MediaRecorder(videoRef.current.srcObject, { mimeType, videoBitsPerSecond: 1_200_000, audioBitsPerSecond: 48_000 });
      const parts = [];
      r.ondataavailable = (e) => e.data.size && parts.push(e.data);
      r.onstop = () => {
        const blob = new Blob(parts, { type: (r.mimeType || mimeType).split(";")[0] });
        if (blob.size) return onShot({ blob, at: start, secs: Math.round((Date.now() - start) / 1000), ...at });
        setSecs(null);
        setCamError("Couldn't record the video. Tap Try again.");
      };
      recorder.current = r;
      r.start(1000);
      setSecs(0);
    } catch {
      setCamError("This phone can't record video here. Send the photo only.");
    }
  }

  const verdict = spot && judge?.(spot);
  const vague = spot && (verdict ? !!verdict.wait : spot.accuracy > MAX_ACCURACY);
  const ok = ready && (!place || (spot && !vague && !gpsError && (!verdict || verdict.ok)));
  const wrongPlace = verdict && !verdict.ok && !verdict.wait;

  const check = useFaceCheck(videoRef, face, face && !!ok && !camError && !busy, ({ face: samples, canvas }) => shoot(canvas, samples));

  // from: the camera, or the very picture the face check passed.
  async function shoot(from, samples) {
    setBusy(true);
    const at = spot;
    try {
      const [w, h] = [from.videoWidth || from.width, from.videoHeight || from.height];
      const scale = Math.min(1, (selfie ? 640 : 1600) / Math.max(w, h));
      const c = document.createElement("canvas");
      c.width = Math.round(w * scale);
      c.height = Math.round(h * scale);
      const x = c.getContext("2d");
      x.drawImage(from, 0, 0, c.width, c.height);
      const size = Math.round(Math.min(c.width, c.height) / 24);
      const lines = [
        `${label || ""}  ${new Date().toLocaleString("en-IN", { timeZone: "Asia/Kolkata", dateStyle: "medium", timeStyle: "short" })}`.trim(),
        at ? `GPS ${at.lat.toFixed(6)}, ${at.lng.toFixed(6)}  (within ${at.accuracy} m)` : "",
      ];
      x.fillStyle = "rgba(0,0,0,0.62)";
      x.fillRect(0, c.height - size * 3.6, c.width, size * 3.6);
      x.fillStyle = "#fff";
      x.font = `600 ${size}px sans-serif`;
      lines.forEach((l, i) => x.fillText(l, size * 0.7, c.height - size * (2.2 - i * 1.45), c.width - size * 1.4));
      const blob = await new Promise((r) => c.toBlob(r, "image/jpeg", 0.92));
      const photo = await compressPhoto(new File([blob], "live.jpg", { type: "image/jpeg" }), selfie ? { maxSide: 640, maxBytes: 45_000 } : { maxSide: 1600, maxBytes: 340_000 });
      onShot({ photo, ...at, ...(samples && { face: samples }) });
    } catch {
      setCamError("Couldn't take the photo. Tap Try again.");
      setBusy(false);
    }
  }

  const error = camError || (place && gpsError) || check.error;
  return createPortal(
    <div role="dialog" aria-modal="true" aria-label="Camera" className="fixed inset-0 z-[80] bg-black text-white flex flex-col font-sans">
      <div className="flex items-center gap-3 px-4 pt-[max(12px,env(safe-area-inset-top))] pb-3">
        <p className="flex-1 text-[16px] font-bold">{title}</p>
        {!place && (
          <button type="button" onClick={() => setFront(!front)} aria-label="Switch camera" className="w-11 h-11 rounded-[999px] bg-white/15 flex items-center justify-center">
            <SwitchCamera className="w-5 h-5" />
          </button>
        )}
        <button type="button" onClick={onClose} aria-label="Close" className="w-11 h-11 rounded-[999px] bg-white/15 flex items-center justify-center">
          <X className="w-5 h-5" />
        </button>
      </div>
      <div className="relative flex-1 min-h-0">
        <video ref={videoRef} autoPlay playsInline muted onLoadedMetadata={() => setReady(true)} className={`w-full h-full object-contain ${selfie && front ? "-scale-x-100" : ""}`} />
        {secs !== null && (
          <p role="timer" className="absolute bottom-3 left-1/2 -translate-x-1/2 h-11 px-5 rounded-[999px] bg-red-600 text-[18px] font-extrabold tabular-nums flex items-center gap-2">
            <span className="w-2.5 h-2.5 rounded-[999px] bg-white animate-pulse" /> 0:{String(secs).padStart(2, "0")} / 0:{VIDEO_SECONDS}
          </p>
        )}
        {!error && place && (
          <p className={`absolute top-2 left-1/2 -translate-x-1/2 h-9 px-4 rounded-[999px] text-[13px] font-semibold whitespace-nowrap flex items-center gap-2 ${ok ? "bg-emerald-600" : wrongPlace ? "bg-red-600" : "bg-black/70"}`}>
            {ok ? <CheckCircle2 className="w-4 h-4" /> : wrongPlace ? <TriangleAlert className="w-4 h-4" /> : <LocateFixed className="w-4 h-4 animate-pulse" />}
            {!spot ? "Finding your location…" : verdict ? verdict.text : vague ? "Getting exact location…" : `Location found (${spot.accuracy} m)`}
          </p>
        )}
        {error && (
          <div className="absolute inset-0 flex flex-col items-center justify-center gap-4 px-8 text-center bg-black/85">
            <TriangleAlert className="w-10 h-10 text-amber-400" />
            <p className="text-[15px] leading-relaxed">{error}</p>
            <button type="button" onClick={() => setTries((n) => n + 1)} className="h-12 px-6 rounded-2xl bg-white text-ink-secondary font-bold">
              Try again
            </button>
          </div>
        )}
      </div>
      <div className="flex flex-col items-center gap-2 pt-4 pb-[max(20px,env(safe-area-inset-bottom))]">
        {face && (
          <>
            <p role="status" aria-live="polite" className="min-h-[64px] px-6 flex items-center text-center text-[23px] font-extrabold leading-tight">{busy ? "Saving…" : ok ? check.say : "Please wait…"}</p>
            <div className="flex gap-2" aria-hidden="true">
              {[0, 1, 2].map((i) => <span key={i} className={`w-12 h-2 rounded-[999px] ${check.stage > i ? "bg-emerald-500" : "bg-white/25"}`} />)}
            </div>
          </>
        )}
        {video && (
          <button type="button" onClick={secs === null ? record : stop} disabled={secs === null ? !ok || !!error : secs < 2} aria-label={secs === null ? "Start recording" : "Stop recording"} className="w-[76px] h-[76px] rounded-[999px] border-4 border-white flex items-center justify-center disabled:opacity-35">
            <span className={`block bg-red-600 transition-all ${secs === null ? "w-[56px] h-[56px] rounded-[999px]" : "w-8 h-8 rounded-lg"}`} />
          </button>
        )}
        {!face && !video && <button type="button" onClick={() => shoot(videoRef.current)} disabled={!ok || busy || !!error} aria-label="Click photo" className="w-[76px] h-[76px] rounded-[999px] border-4 border-white p-1.5 disabled:opacity-35">
          <span className={`block w-full h-full rounded-[999px] bg-white ${busy ? "animate-pulse" : ""}`} />
        </button>}
        <p className="text-[12.5px] text-white/75 px-6 text-center">
          {busy ? "Saving photo…" : vague ? "Turn on precise location if this takes long" : hint}
        </p>
      </div>
    </div>,
    document.body
  );
}
