"use client";

import { useState } from "react";
import { CheckCircle2, Loader2, ScanText, TriangleAlert, Video } from "lucide-react";
import { api } from "../lib/api";
import DocCamera, { shootTabletUsb, tabletUsb } from "../components/DocCamera";
import { toJpegBase64 } from "../components/ScanLR";

// /camera-test: does this phone / tablet see the USB webcam, is the photo sharp, can the AI read it?
// Nothing is saved.
export default function CameraTest() {
  const [open, setOpen] = useState(false);
  const [cam, setCam] = useState(null); // { cameras, using, width, height }
  const [shot, setShot] = useState(null); // { file, url, width, height }
  const [read, setRead] = useState(null); // { ok, seconds, result | error }
  const [busy, setBusy] = useState(false);

  async function take(file) {
    setOpen(false);
    setRead(null);
    const url = URL.createObjectURL(file);
    const img = await new Promise((r) => Object.assign(new Image(), { onload: (e) => r(e.target), src: url }));
    setShot({ file, url, width: img.naturalWidth, height: img.naturalHeight });
  }

  async function scan() {
    setBusy(true);
    const t = Date.now();
    try {
      const { base64 } = await toJpegBase64(shot.file);
      const result = await api.lrs.scan({ image: base64, mimeType: "image/jpeg" });
      setRead({ ok: result.legible !== false, seconds: (Date.now() - t) / 1000, result });
    } catch (e) {
      setRead({ ok: false, seconds: (Date.now() - t) / 1000, error: e.message });
    }
    setBusy(false);
  }

  const webcam = cam?.webcam;
  const sharpEnough = cam && Math.max(cam.width || 0, cam.height || 0) >= 1600;
  const f = read?.result?.fields || {};
  const filled = Object.entries(f).filter(([, v]) => v).length;

  return (
    <div className="flex-1 p-4 md:px-xxl md:py-xl space-y-4 max-w-3xl">
      <header>
        <h1 className="text-[22px] md:text-[26px] font-bold text-ink-secondary tracking-tight">Webcam test</h1>
        <p className="text-[13.5px] text-ink-mute mt-0.5">Plug the USB webcam in, tap the button, click a tax invoice. Nothing is saved.</p>
      </header>

      <button onClick={() => {
        if (!tabletUsb()) return setOpen(true);
        shootTabletUsb(async (file) => {
          await take(file);
          const img = await createImageBitmap(file);
          setCam({ webcam: true, cameras: ["USB webcam (through the tablet app)"], using: "USB webcam (tablet app)", width: img.width, height: img.height });
        });
      }} className="h-12 px-5 inline-flex items-center gap-2 rounded-lg bg-primary hover:bg-primary-press text-white text-[15px] font-bold shadow-sm">
        <Video className="w-5 h-5" /> 1. Open camera
      </button>

      {cam && (
        <section className="bg-surface rounded-lg border border-hairline p-4 space-y-2 text-[14px]">
          <h2 className="text-[16px] font-bold text-ink-secondary">Cameras this device sees ({cam.cameras.length})</h2>
          <ul className="list-disc pl-5 text-ink-secondary">{cam.cameras.map((c, i) => <li key={i}>{c}</li>)}</ul>
          <p className="text-ink-secondary">Using: <b>{cam.using}</b> · picture {cam.width} × {cam.height}</p>
          <Verdict ok={webcam}>{webcam ? "A USB webcam is connected and works here." : "No USB webcam seen. Plug it in and tap Open camera again. Still missing on a tablet? Install the tablet app (button on the New LR screen) and open this page inside it."}</Verdict>
          <Verdict ok={sharpEnough}>{sharpEnough ? "The picture is big enough to read invoices." : "The picture is small. Tap the camera name of the webcam on the camera screen, or check its cable."}</Verdict>
        </section>
      )}

      {shot && (
        <section className="bg-surface rounded-lg border border-hairline p-4 space-y-3">
          <h2 className="text-[16px] font-bold text-ink-secondary">2. Your photo · {shot.width} × {shot.height}</h2>
          <img src={shot.url} alt="The photo you took" className="w-full max-h-[420px] object-contain rounded-md border border-hairline bg-black" />
          <button onClick={scan} disabled={busy} className="h-11 px-4 inline-flex items-center gap-2 rounded-md bg-primary hover:bg-primary-press text-white text-[14px] font-semibold disabled:opacity-60">
            {busy ? <Loader2 className="w-4 h-4 animate-spin" /> : <ScanText className="w-4 h-4" />} {busy ? "Reading…" : "3. Read it with AI"}
          </button>
          {read && (
            <div className="space-y-2 text-[14px]">
              <Verdict ok={read.ok && filled > 3}>
                {read.error || (read.ok ? `The AI read ${filled} fields and ${read.result.items?.length || 0} goods lines in ${read.seconds.toFixed(1)} s.` : "The AI says the photo is too blurry or dark. Move the webcam, add light, try again.")}
              </Verdict>
              {filled > 0 && (
                <dl className="grid grid-cols-[150px_1fr] gap-x-3 gap-y-1 text-[13px]">
                  {Object.entries(f).filter(([, v]) => v).map(([k, v]) => (
                    <div key={k} className="contents"><dt className="text-ink-mute">{k}</dt><dd className="text-ink-secondary font-medium break-words">{v}</dd></div>
                  ))}
                </dl>
              )}
            </div>
          )}
        </section>
      )}

      {open && <DocCamera title="Webcam test" info={setCam} onShot={take} onClose={() => setOpen(false)} />}
    </div>
  );
}

function Verdict({ ok, children }) {
  return (
    <p className={`flex items-start gap-2 rounded-md px-3 py-2 ${ok ? "bg-[#effaf3] text-[#166534]" : "bg-[#fff7ed] text-[#9a3412]"}`}>
      {ok ? <CheckCircle2 className="w-4 h-4 mt-0.5 shrink-0" /> : <TriangleAlert className="w-4 h-4 mt-0.5 shrink-0" />}
      <span>{children}</span>
    </p>
  );
}
