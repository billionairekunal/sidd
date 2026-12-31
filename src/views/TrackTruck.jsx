"use client";

import "leaflet/dist/leaflet.css";
import { useEffect, useRef, useState } from "react";
import { Phone } from "lucide-react";
import { api } from "../lib/api";
import BrandLogo from "../components/BrandLogo";

const EVERY = 60_000; // ms, only while the page is open
const STATES = {
  way: { label: "On the way", color: "#16a34a", pill: "bg-[#e8f7ee] text-[#15803d]" },
  reached: { label: "Reached", color: "#1d4ed8", pill: "bg-[#e6eeff] text-[#1d4ed8]" },
  delivered: { label: "Delivered", color: "#1d4ed8", pill: "bg-[#e6eeff] text-[#1d4ed8]" },
};
const ago = (sec) => {
  const m = Math.max(0, Math.round((Date.now() / 1000 - sec) / 60));
  if (m < 2) return "just now";
  return m < 60 ? `${m} minutes ago` : m < 120 ? "1 hour ago" : `${Math.floor(m / 60)} hours ago`;
};
const when = (sec) => new Date(sec * 1000).toLocaleString("en-GB", { timeZone: "Asia/Kolkata", day: "numeric", month: "short", hour: "numeric", minute: "2-digit", hour12: true });

// The client's page: one LR's truck, no login (routes/track.js decides what may be seen).
export default function TrackTruck({ code }) {
  const [d, setD] = useState(null);
  const [error, setError] = useState(null); // { message, closed }

  useEffect(() => {
    let live = true, timer;
    const look = async () => {
      clearTimeout(timer);
      let closed = false;
      if (!document.hidden) {
        try {
          const x = await api.track(code);
          if (live) (setD(x), setError(null));
        } catch (e) {
          closed = /closed/.test(e.message);
          if (live) (closed && setD(null), setError({ message: e.message, closed }));
        }
      }
      if (live && !closed) (clearTimeout(timer), (timer = setTimeout(look, EVERY)));
    };
    const back = () => !document.hidden && look();
    look();
    document.addEventListener("visibilitychange", back);
    return () => {
      live = false;
      clearTimeout(timer);
      document.removeEventListener("visibilitychange", back);
    };
  }, [code]);

  const s = d && STATES[d.state];
  return (
    <main className="h-[100dvh] flex flex-col bg-[#f4f7f9] text-ink-secondary">
      <header className="flex items-center gap-3 px-4 py-3 bg-white border-b border-hairline pt-[max(12px,env(safe-area-inset-top))]">
        <BrandLogo size={36} />
        <b className="text-[17px]">Siddheshwar Transport</b>
      </header>
      {!d ? (
        <p role="status" className="p-6 text-[16px]">
          {!error ? "Finding the truck…" : error.closed ? "This tracking link is closed. Please ask Siddheshwar Transport for a new one." : error.message}
        </p>
      ) : (
        <div className="flex-1 min-h-0 flex flex-col md:flex-row-reverse">
          {d.lat != null && <TruckMap lat={d.lat} lng={d.lng} no={d.vehicle_no} color={s.color} />}
          <section aria-label="Your truck" className="bg-white p-4 space-y-3 md:w-[360px] md:shrink-0 md:border-r md:border-hairline overflow-y-auto max-h-[60dvh] md:max-h-none pb-[max(16px,env(safe-area-inset-bottom))]">
            <div className="flex items-start justify-between gap-3">
              <div>
                <p className="text-[15px]">LR {d.lr_no}</p>
                <h1 className="text-[20px] font-bold leading-tight">{d.from} to {d.to}</h1>
              </div>
              <span className={`shrink-0 px-3 py-1 rounded-full text-[14px] font-bold ${s.pill}`}>{s.label}</span>
            </div>
            {d.state === "way" && (
              <div className="text-[16px]">
                {d.lat == null ? (
                  <p>The truck&apos;s GPS is not answering right now. This page keeps trying.</p>
                ) : (
                  <>
                    <p className="font-bold">{d.near}</p>
                    {d.city && <p>{d.city}</p>}
                    <p>Updated {ago(d.at)}</p>
                    {d.left && <p className="mt-1">{d.left <= 10 ? "Less than 10 km left" : `About ${d.left} km left`}</p>}
                  </>
                )}
              </div>
            )}
            {d.state === "reached" && <p className="text-[16px]">Reached {d.to} on {when(d.at)}</p>}
            <p className="text-[16px]">Truck <b>{d.vehicle_no}</b></p>
            {d.driver && (
              <div className="flex items-center justify-between gap-3 pt-3 border-t border-hairline">
                <p className="text-[16px] min-w-0">
                  Driver<b className="block text-[17px]">{d.driver}</b>
                  {d.phone}
                </p>
                {d.phone && <a href={`tel:${d.phone}`} className="h-12 px-5 shrink-0 inline-flex items-center gap-2 rounded-xl bg-emerald-600 text-white text-[16px] font-bold"><Phone className="w-5 h-5" /> Call</a>}
              </div>
            )}
            {error && <p role="alert" className="text-error text-[15px]">{error.message}</p>}
          </section>
        </div>
      )}
    </main>
  );
}

function TruckMap({ lat, lng, no, color }) {
  const box = useRef(null);
  const at = useRef({});
  const [ready, setReady] = useState(false);
  useEffect(() => {
    let gone = false;
    const size = new ResizeObserver(() => at.current.map?.invalidateSize()); // the box below it grows and shrinks
    size.observe(box.current);
    import("leaflet").then((m) => {
      if (gone) return;
      const L = m.default || m;
      const map = L.map(box.current).setView([lat, lng], 10);
      L.tileLayer("https://tile.openstreetmap.org/{z}/{x}/{y}.png", { maxZoom: 19, attribution: '© <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>, GeoNames' }).addTo(map);
      map.attributionControl.setPrefix(false);
      at.current = { L, map, pin: L.marker([lat, lng], { alt: no, keyboard: false }).addTo(map) };
      setReady(true);
    });
    return () => {
      gone = true;
      size.disconnect();
      at.current.map?.remove();
      at.current = {};
    };
  }, []);
  // The truck moves, the client's zoom stays; the map follows only when the truck would leave it.
  useEffect(() => {
    const { L, map, pin } = at.current;
    if (!ready || !map) return;
    const html = `<div class="gps-pin" style="--c:${color}"><i><svg viewBox="0 0 24 24" fill="none" stroke="#fff" stroke-width="2.4" stroke-linejoin="round"><path d="M2 6h12v11H2zM14 10h4l4 4v3h-8z"/><circle cx="7" cy="18" r="2" fill="#fff"/><circle cx="17.5" cy="18" r="2" fill="#fff"/></svg></i></div>`;
    pin.setLatLng([lat, lng]).setIcon(L.divIcon({ className: "", html, iconSize: [30, 30], iconAnchor: [15, 15] }));
    if (!map.getBounds().contains([lat, lng])) map.panTo([lat, lng]);
  }, [ready, lat, lng, color]);
  return <div ref={box} role="region" aria-label="Map" className="isolate z-0 flex-1 min-h-[180px] bg-[#e8eef2]" />;
}
