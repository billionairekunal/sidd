"use client";

import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { Camera, CheckCircle2, MapPin, QrCode, ReceiptText, Video, X } from "lucide-react";
import { api } from "../lib/api";
import { compressPhoto } from "../lib/image";
import { parseUpi, readQr } from "../lib/upi";
import { CLAIM_KINDS, VIDEO_BYTES, VIDEO_SECONDS, claimLabel, mapLink } from "../lib/claims";
import { keepVideo } from "../lib/videoQueue";
import { rupees } from "../lib/expenses";
import { fmtDate } from "../lib/papers";
import LiveCamera from "../components/LiveCamera";

const blank = () => ({ client_id: crypto.randomUUID(), amount: "", note: "", lr_id: "", shot: null, receipt: null, qr: null, video: null });

// Grease / Puncture / Emergency: money the driver paid himself, to get back after the trip.
// One form for all three, so changing the tab keeps what was filled.
export default function DriverClaim({ kind }) {
  const router = useRouter();
  const [f, setF] = useState(blank);
  const [trips, setTrips] = useState([]);
  const [truck, setTruck] = useState("");
  const [cam, setCam] = useState(false); // true = photo, "video"
  const [canVideo, setCanVideo] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [done, setDone] = useState(null);
  const [shop, setShop] = useState(null); // the QR read: { pa, pn } | "reading" | "bad"
  const set = (patch) => setF((x) => ({ ...x, ...patch }));
  const info = CLAIM_KINDS.find((k) => k.key === kind);

  useEffect(() => {
    api.driver
      .claims()
      .then((d) => {
        setTrips(d.trips);
        setTruck(d.vehicle_no || "");
        setCanVideo(!!d.video && "MediaRecorder" in window && "caches" in window);
      })
      .catch((e) => setError(e.message));
    // Wake the GPS now, so the location is ready by the time he opens the camera.
    navigator.geolocation?.getCurrentPosition(() => {}, () => {}, { enableHighAccuracy: true, maximumAge: 30000, timeout: 30000 });
  }, []);
  // The trip he's on now; he can change it.
  const current = trips.find((t) => t.status === "In Transit") || trips[0];
  useEffect(() => {
    if (current) set({ lr_id: String(current.id) });
  }, [current?.id]);

  // receipt or qr. The QR is kept bigger so GPay / PhonePe can still read it.
  async function addPhoto(key, file) {
    if (!file) return;
    setError("");
    try {
      const url = await compressPhoto(file, key === "qr" ? { maxSide: 1400, maxBytes: 300_000 } : undefined);
      set({ [key]: url });
      if (key === "qr") {
        setShop("reading");
        // Read now, so the driver can take it again at the shop if it's blurry.
        setShop(parseUpi(await readQr(url).catch(() => null)) || "bad");
      }
    } catch (e) {
      setError(e.message);
    }
  }

  async function send() {
    setBusy(true);
    setError("");
    try {
      const { shot, video, ...rest } = f;
      const saved = await api.driver.submitClaim({ ...rest, ...shot, kind, amount: Number(f.amount), lr_id: f.lr_id || null, has_video: !!video });
      // The money request is safe now; the video follows by itself (VideoSender).
      if (video) await keepVideo(saved.id, (({ url, ...v }) => v)(video)).catch(() => setError("The phone has no space for the video. Only the photo was sent."));
      setDone(saved);
    } catch (e) {
      // fetch throws TypeError when there's no network
      setError(e instanceof TypeError ? "No internet. Nothing is lost. Keep this page open and tap Send again when you get network." : e.message);
    }
    setBusy(false);
  }

  if (done) {
    return (
      <div className="flex flex-col items-center text-center py-8">
        <span className="w-20 h-20 rounded-[999px] bg-emerald-500 text-white flex items-center justify-center">
          <CheckCircle2 className="w-10 h-10" />
        </span>
        <p className="mt-5 text-[20px] font-bold text-ink-secondary">Sent to office</p>
        <p className="mt-1 text-[34px] font-extrabold text-ink-secondary">{rupees(done.amount)}</p>
        <p className="text-[14px] text-ink-mute">
          {claimLabel(done.kind)}
          {done.lr_no ? ` · Trip ${done.lr_no}` : ""}
        </p>
        {error && <p className="mt-3 text-[13.5px] font-semibold text-[#991b1c]">{error}</p>}
        <p className="mt-3 text-[13.5px] text-ink-mute">You will get this money after the trip, when the office approves it.</p>
        <div className="grid grid-cols-2 gap-3 mt-7 w-full">
          <button
            onClick={() => {
              setF({ ...blank(), lr_id: f.lr_id });
              setShop(null);
              setError("");
              setDone(null);
            }}
            className="h-12 rounded-2xl bg-white border border-hairline text-ink-secondary font-bold"
          >
            Add another
          </button>
          <button onClick={() => router.push("/driver/trips")} className="h-12 rounded-2xl bg-primary text-white font-bold">
            See my money
          </button>
        </div>
      </div>
    );
  }

  const missing = !f.shot
    ? "First click the live photo"
    : !(Number(f.amount) >= 1)
      ? "Enter the amount"
      : kind === "emergency" && !f.note.trim()
        ? "Write what happened"
        : "";
  const label = "block text-[14px] font-bold text-ink-secondary mb-1.5";
  return (
    <div className="space-y-5">
      <p className="text-[13.5px] text-ink-mute">{info.hint}. Send what you paid and get it back after the trip.</p>

      <div>
        <span className={label}>Live photo *</span>
        {f.shot ? (
          <div className="rounded-2xl overflow-hidden border-2 border-emerald-400/70 bg-white">
            <img src={f.shot.photo} alt="Live photo" className="w-full max-h-[34vh] object-contain bg-[#0f2a35]" />
            <div className="flex items-center justify-between gap-2 pl-3 pr-2 py-2">
              <a href={mapLink(f.shot)} target="_blank" rel="noreferrer" className="flex items-center gap-1.5 text-[13px] font-semibold text-emerald-700">
                <MapPin className="w-4 h-4" /> Location added
              </a>
              <button onClick={() => setCam(true)} className="h-10 px-4 rounded-xl border border-hairline text-[13.5px] font-semibold text-ink-secondary">
                Click again
              </button>
            </div>
          </div>
        ) : (
          <button onClick={() => setCam(true)} className="w-full rounded-2xl bg-primary text-white p-5 flex items-center gap-4 text-left active:scale-[0.99] transition">
            <Camera className="w-8 h-8 shrink-0" />
            <span>
              <span className="block text-[16px] font-bold">Open camera</span>
              <span className="block text-[12.5px] text-white/80">Location is added by itself. Keep GPS on.</span>
            </span>
          </button>
        )}
      </div>

      {canVideo && (
        <div>
          <span className={label}>Video (if needed)</span>
          {f.video ? (
            <div className="rounded-2xl overflow-hidden border-2 border-emerald-400/70 bg-white">
              <video src={f.video.url} controls playsInline className="w-full max-h-[34vh] bg-[#0f2a35]" />
              <div className="flex items-center justify-between gap-2 pl-3 pr-2 py-2">
                <button onClick={() => set({ video: null })} className="h-10 px-2 text-[13.5px] font-semibold text-error">Remove</button>
                <button onClick={() => setCam("video")} className="h-10 px-4 rounded-xl border border-hairline text-[13.5px] font-semibold text-ink-secondary">Record again</button>
              </div>
            </div>
          ) : (
            <button onClick={() => setCam("video")} className="w-full h-14 rounded-2xl bg-white border-2 border-dashed border-[#c9d7de] text-primary text-[14.5px] font-bold flex items-center justify-center gap-2">
              <Video className="w-5 h-5" /> Record video ({VIDEO_SECONDS} seconds)
            </button>
          )}
        </div>
      )}

      <AddPhoto label="Receipt or payment proof (if you have it)" button="Add receipt" icon={ReceiptText} value={f.receipt}
        onPick={(file) => addPhoto("receipt", file)} onRemove={() => set({ receipt: null })} />
      <AddPhoto label="Shop's QR code (if the office should pay the shop)" button="Add shop QR" icon={QrCode} value={f.qr}
        onPick={(file) => addPhoto("qr", file)} onRemove={() => { set({ qr: null }); setShop(null); }}
        status={!f.qr ? null : shop === "reading" ? <span className="text-ink-mute">Reading QR…</span>
          : shop === "bad" ? <span className="text-[#b45309]">QR not clear. Remove it and take a close, straight photo of the QR.</span>
          : shop && <span className="text-emerald-700">{shop.pn || "Shop"} · {shop.pa}</span>} />

      <label className="block">
        <span className={label}>Amount you paid *</span>
        <span className="flex items-center gap-2 h-16 px-4 rounded-2xl bg-white border-2 border-hairline focus-within:border-primary">
          <span className="text-[26px] font-bold text-ink-mute">₹</span>
          <input
            inputMode="decimal"
            value={f.amount}
            onChange={(e) => set({ amount: e.target.value.replace(/[^\d.]/g, "") })}
            placeholder="0"
            className="w-full bg-transparent text-[28px] font-extrabold text-ink-secondary focus:outline-none"
          />
        </span>
      </label>

      <label className="block">
        <span className={label}>Which trip?</span>
        <select value={f.lr_id} onChange={(e) => set({ lr_id: e.target.value })} className="w-full h-14 px-4 rounded-2xl bg-white border-2 border-hairline text-[15px] text-ink-secondary">
          {trips.map((t) => (
            <option key={t.id} value={t.id}>
              {t.to_location} · {t.lr_no} · {fmtDate(t.lr_date)}
            </option>
          ))}
          <option value="">Not on a trip</option>
        </select>
      </label>

      <label className="block">
        <span className={label}>{kind === "emergency" ? "What happened? *" : "Note (if any)"}</span>
        <input
          value={f.note}
          onChange={(e) => set({ note: e.target.value })}
          maxLength={200}
          placeholder={kind === "emergency" ? "Example: belt broke on the highway" : kind === "puncture" ? "Example: back left tyre" : ""}
          className="w-full h-14 px-4 rounded-2xl bg-white border-2 border-hairline focus:border-primary focus:outline-none text-[15px]"
        />
      </label>

      {error && <p className="rounded-2xl px-4 py-3 text-[13.5px] font-medium bg-[#fde8e8] text-[#991b1c]">{error}</p>}
      <button onClick={send} disabled={!!missing || busy} className="w-full h-14 rounded-2xl bg-emerald-600 text-white text-[16px] font-bold disabled:bg-[#cfd8de] disabled:text-[#46525c]">
        {busy ? "Sending…" : missing || `Send ${rupees(f.amount)} to office`}
      </button>

      {cam && (
        <LiveCamera
          label={truck}
          video={cam === "video"}
          onClose={() => setCam(false)}
          onShot={(shot) => {
            if (cam !== "video") set({ shot });
            else if (shot.blob.size > VIDEO_BYTES) setError("The video is too big. Record a shorter one.");
            else set({ video: { ...shot, url: URL.createObjectURL(shot.blob) } });
            setCam(false);
          }}
        />
      )}
    </div>
  );
}

// Optional picture (camera or gallery): a button, then the picture with a remove cross.
function AddPhoto({ label, button, icon: Icon, value, onPick, onRemove, status }) {
  const ref = useRef(null);
  return (
    <div>
      <span className="block text-[14px] font-bold text-ink-secondary mb-1.5">{label}</span>
      {value ? (
        <div className="flex items-center gap-3 rounded-2xl bg-white border-2 border-emerald-400/70 p-2.5">
          <img src={value} alt={button} className="w-14 h-14 rounded-xl object-cover" />
          <span className="flex-1 min-w-0 text-[14px] font-semibold text-ink-secondary">
            Added{status && <span className="block text-[12.5px] font-semibold break-all">{status}</span>}
          </span>
          <button onClick={onRemove} aria-label="Remove" className="w-11 h-11 flex items-center justify-center text-ink-mute">
            <X className="w-5 h-5" />
          </button>
        </div>
      ) : (
        <button onClick={() => ref.current?.click()} className="w-full h-14 rounded-2xl bg-white border-2 border-dashed border-[#c9d7de] text-primary text-[14.5px] font-bold flex items-center justify-center gap-2">
          <Icon className="w-5 h-5" /> {button}
        </button>
      )}
      <input ref={ref} type="file" accept="image/*" hidden onChange={(e) => { onPick(e.target.files[0]); e.target.value = ""; }} />
    </div>
  );
}
