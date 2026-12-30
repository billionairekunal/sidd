"use client";

import "leaflet/dist/leaflet.css";
import { useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { ExternalLink, Phone, Search, X } from "lucide-react";
import { api } from "../lib/api";
import { fmtDate } from "../lib/papers";
import Arrivals from "../components/Arrivals";
import OfficeHeader from "../components/OfficeHeader";
import TruckAlerts from "../components/TruckAlerts";
import Skeleton from "../components/Skeleton";
import { Plate } from "./Fleet";

const EVERY = 16_000; // ms between two looks, only while the screen is open
const STATES = {
  running: { label: "Running", color: "#16a34a", pill: "bg-[#e8f7ee] text-[#15803d]" },
  stopped: { label: "Stopped", color: "#ea7a0c", pill: "bg-[#fff1e2] text-[#b45309]" },
  off: { label: "GPS not working", color: "#7b8794", pill: "bg-[#eef1f4] text-[#52606d]" },
};
const flat = (s) => String(s || "").toUpperCase().replace(/[^A-Z0-9]/g, "");
const span = (sec) => {
  const m = Math.floor(sec / 60);
  if (m < 60) return `${m} min`;
  if (m < 1440) return `${Math.floor(m / 60)} h ${m % 60} min`;
  const d = Math.floor(m / 1440);
  return `${d} day${d > 1 ? "s" : ""}`;
};
const dayOf = (sec) => fmtDate(new Date(sec * 1000 + 19_800_000).toISOString().slice(0, 10)); // Indian date
const seen = (t, now) => (now - t.at < 90 ? "Now" : now - t.at < 86400 ? `${span(now - t.at)} ago` : dayOf(t.at));
// Truck numbers come from the database, but they go into the map as HTML.
const safe = (s) => String(s).replace(/[^A-Za-z0-9]/g, "");
const pin = (t, on) =>
  `<div class="gps-pin${on ? " on" : ""}${t.hired ? " hired" : ""}" style="--c:${STATES[t.state].color}"><i>${
    t.state === "running" ? `<svg viewBox="0 0 24 24" style="transform:rotate(${Number(t.angle) || 0}deg)"><path d="M12 3l7 17-7-4-7 4z" fill="#fff"/></svg>` : ""
  }</i><b>${safe(t.no).slice(-4)}</b></div>`;

// Office: every own truck with GPS, live on one map.
export default function LiveMap() {
  const [data, setData] = useState(null);
  const [error, setError] = useState("");
  const [find, setFind] = useState("");
  const [only, setOnly] = useState(null); // one of STATES, or "hired"
  const [picked, setPicked] = useState(null); // truck id
  const showTruck = (id) => (setFind(""), setOnly(null), setPicked(id));
  // Opened from a phone alert: /live-map?truck=12
  useEffect(() => setPicked(Number(new URLSearchParams(location.search).get("truck")) || null), []);

  useEffect(() => {
    let live = true, timer;
    const look = async () => {
      clearTimeout(timer);
      if (!document.hidden) {
        try {
          const d = await api.gps();
          if (live) setData(d), setError("");
        } catch (e) {
          if (live) setError(e.message);
        }
      }
      if (live) (clearTimeout(timer), (timer = setTimeout(look, EVERY)));
    };
    const back = () => !document.hidden && look();
    look();
    document.addEventListener("visibilitychange", back);
    return () => {
      live = false;
      clearTimeout(timer);
      document.removeEventListener("visibilitychange", back);
    };
  }, []);

  const trucks = data?.trucks;
  const shown = useMemo(() => {
    const q = flat(find), order = Object.keys(STATES);
    return (trucks || [])
      .filter((t) => (!only || (only === "hired" ? t.hired : t.state === only)) && (!q || flat(t.no).includes(q) || flat(t.driver).includes(q) || t.lrs.some((l) => flat(l.lr_no) === q)))
      .sort((a, b) => order.indexOf(a.state) - order.indexOf(b.state) || b.at - a.at);
  }, [trucks, find, only]);

  return (
    <div className="flex-1 flex flex-col min-w-0">
      <OfficeHeader />
      <div className="p-4 md:px-xxl md:py-xl space-y-4">
        <h1 className="text-[22px] md:text-[26px] font-bold text-ink-secondary tracking-tight">Live Map</h1>
        <Arrivals />
        <TruckAlerts onTruck={showTruck} />
        {error && (
          <p role="alert" className="text-error text-sm">
            {error} {trucks && `The map shows ${span(Math.max(0, Date.now() / 1000 - data.now))} old positions.`}
          </p>
        )}
        {!data ? (
          !error && <Skeleton />
        ) : !data.ready ? (
          <p className="text-[14px] text-ink-secondary">The WheelsEye key is not added on the server yet.</p>
        ) : (
          <>
            <div className="flex flex-wrap items-center gap-2">
              {Object.entries(STATES).map(([k, s]) => (
                <button key={k} aria-pressed={only === k} onClick={() => setOnly(only === k ? null : k)}
                  className={`h-10 px-3 inline-flex items-center gap-2 rounded-lg border text-[13.5px] font-semibold ${only === k ? "border-primary bg-primary/10 text-ink-secondary" : "border-hairline bg-white text-ink-secondary"}`}>
                  <span className="w-2.5 h-2.5 rounded-full" style={{ background: s.color }} /> {s.label} <b>{trucks.filter((t) => t.state === k).length}</b>
                </button>
              ))}
              {trucks.some((t) => t.hired) && (
                <button aria-pressed={only === "hired"} onClick={() => setOnly(only === "hired" ? null : "hired")}
                  className={`h-10 px-3 inline-flex items-center gap-2 rounded-lg border text-[13.5px] font-semibold text-ink-secondary ${only === "hired" ? "border-[#7c3aed] bg-[#f3edff]" : "border-hairline bg-white"}`}>
                  <span className="w-3 h-3 rounded-full border-[3px] border-[#7c3aed]" /> Transporter <b>{trucks.filter((t) => t.hired).length}</b>
                </button>
              )}
              <label className="flex items-center gap-2 h-10 px-3 rounded-lg bg-white border border-hairline focus-within:border-primary w-full md:w-72 md:ml-auto">
                <Search className="w-4 h-4 text-ink-mute shrink-0" />
                <input value={find} onChange={(e) => setFind(e.target.value)} placeholder="Truck, driver or LR no." aria-label="Search trucks" className="flex-1 min-w-0 bg-transparent text-[14px] focus:outline-none" />
                {find && <button aria-label="Clear search" onClick={() => setFind("")}><X className="w-4 h-4 text-ink-mute" /></button>}
              </label>
            </div>

            <div className="grid lg:grid-cols-[360px_minmax(0,1fr)] gap-4 items-start">
              <GpsMap trucks={shown} now={data.now} picked={picked} onPick={setPicked} />
              <div className="space-y-2 lg:order-first lg:h-[calc(100vh-230px)] lg:min-h-[420px] lg:overflow-y-auto lg:pr-1">
                {shown.map((t) => <TruckCard key={t.id} t={t} now={data.now} on={t.id === picked} onPick={() => setPicked(t.id === picked ? null : t.id)} />)}
                {!shown.length && <p className="text-[14px] text-ink-mute py-6 text-center">No truck found.</p>}
                {data.noGps.length > 0 && !find && !only && (
                  <details className="bg-white rounded-xl border border-hairline p-3 text-[13.5px]">
                    <summary className="font-semibold text-ink-secondary cursor-pointer">Trucks without GPS: {data.noGps.length}</summary>
                    <div className="flex flex-wrap gap-1.5 pt-2">{data.noGps.map((n) => <Plate key={n} no={n} small />)}</div>
                  </details>
                )}
              </div>
            </div>
          </>
        )}
      </div>
    </div>
  );
}

function TruckCard({ t, now, on, onPick }) {
  const ref = useRef(null);
  const s = STATES[t.state];
  const lr = t.lrs[0];
  // Tapped on the map: bring its card into view.
  useEffect(() => {
    if (on) ref.current?.scrollIntoView({ block: "nearest" });
  }, [on]);
  return (
    <div ref={ref} data-truck={t.no} className={`bg-white rounded-xl border p-3 scroll-mb-28 lg:scroll-mb-0 ${on ? "border-primary ring-2 ring-primary/20" : "border-hairline"}`}>
      <button onClick={onPick} aria-expanded={on} className="w-full text-left">
        <span className="flex items-center justify-between gap-2">
          <Plate no={t.no} />
          <span className={`px-2 py-0.5 rounded-full text-[12px] font-semibold whitespace-nowrap ${s.pill}`}>{t.state === "running" ? `${t.speed} km/h` : s.label}</span>
        </span>
        {t.hired && <span className="inline-block mt-1.5 px-2 py-0.5 rounded-full bg-[#7c3aed] text-white text-[12px] font-semibold">Transporter: {t.hired}</span>}
        <span className="block mt-1.5 text-[14px] font-semibold text-ink-secondary">{t.near}{t.city && <span className="font-normal text-ink-mute"> · {t.city}</span>}</span>
        <span className="block text-[13px] text-ink-mute">
          {t.state === "off" ? `Last seen ${seen(t, now)}` : t.since && now - t.since >= 600 ? `Standing here for ${span(now - t.since)}` : `Updated ${seen(t, now).toLowerCase()}`}
        </span>
        {lr && !on && <span className="block mt-1 text-[13px] text-ink-secondary">LR {lr.lr_no} to {lr.to_location}{t.lrs.length > 1 && <b> · {t.lrs.length} LRs open</b>}</span>}
      </button>
      {on && (
        <div className="mt-2 pt-2 border-t border-hairline space-y-2 text-[13.5px]">
          {t.lrs.map((l) => (
            <Link key={l.id} href={`/lrs/${l.id}`} className="flex justify-between gap-3 text-primary font-semibold">
              <span className="min-w-0 truncate">LR {l.lr_no} to {l.to_location}</span><span className="shrink-0 font-normal text-ink-mute">{fmtDate(l.lr_date)}</span>
            </Link>
          ))}
          <p className="text-ink-secondary">{t.driver || "No driver"}{t.state !== "off" && ` · Engine ${t.engine ? "on" : "off"}`}</p>
          <div className="flex gap-2">
            {t.phone && <a href={`tel:${t.phone}`} className="h-10 flex-1 inline-flex items-center justify-center gap-2 rounded-lg bg-emerald-600 text-white font-semibold"><Phone className="w-4 h-4" /> Call</a>}
            <a href={`https://www.google.com/maps/search/?api=1&query=${t.lat},${t.lng}`} target="_blank" rel="noreferrer" className="h-10 flex-1 inline-flex items-center justify-center gap-2 rounded-lg border border-hairline text-ink-secondary font-semibold">
              <ExternalLink className="w-4 h-4" /> Google Maps
            </a>
          </div>
        </div>
      )}
    </div>
  );
}

// Free map (OpenStreetMap). A truck silent for over a day is only in the list: its old place on the map would mislead.
function GpsMap({ trucks, now, picked, onPick }) {
  const box = useRef(null);
  const at = useRef({ map: null, pins: {} }); // L, map, pins: truck id → marker
  const [ready, setReady] = useState(false);
  const [, setZoom] = useState(0); // zoomed: group the pins again
  const onMap = trucks.filter((t) => now - t.at < 86400);
  const ids = onMap.map((t) => t.id).sort().join();

  useEffect(() => {
    let gone = false;
    import("leaflet").then((m) => {
      if (gone) return;
      const L = m.default || m;
      const map = L.map(box.current, { zoomControl: true, scrollWheelZoom: true }).setView([18.5, 77.5], 5);
      L.tileLayer("https://tile.openstreetmap.org/{z}/{x}/{y}.png", { maxZoom: 19, attribution: '© <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>, GeoNames' }).addTo(map);
      map.attributionControl.setPrefix(false);
      map.on("zoomend", () => setZoom(map.getZoom()));
      at.current = { L, map, pins: {} };
      setReady(true);
    });
    return () => {
      gone = true;
      at.current.map?.remove();
      at.current = { map: null, pins: {} };
    };
  }, []);

  // Move the pins, never redraw the map: the office's zoom stays as it is.
  useEffect(() => {
    const { L, map, pins } = at.current;
    if (!ready || !map) return;
    // Trucks that would cover each other (standing in one yard) become one pin with their number; a tap goes closer.
    const groups = [];
    for (const t of onMap) {
      const p = map.project([t.lat, t.lng]);
      const near = t.id !== picked && map.getZoom() < 17 && groups.find((g) => g.list[0].id !== picked && g.p.distanceTo(p) < 28);
      if (near) near.list.push(t);
      else groups.push({ p, list: [t] });
    }
    const keep = new Set();
    for (const { list } of groups) {
      const [t] = list, many = list.length > 1, on = t.id === picked;
      const key = list.map((x) => x.id).join(), name = list.map((x) => x.no).join(", ");
      keep.add(key);
      const html = many ? `<div class="gps-pin" style="--c:#1f3a4d"><i>${list.length}</i><b>trucks</b></div>` : pin(t, on);
      const icon = L.divIcon({ className: "", html, iconSize: [30, 30], iconAnchor: [15, 15] });
      if (pins[key]) pins[key].setLatLng([t.lat, t.lng]).setIcon(icon);
      else pins[key] = L.marker([t.lat, t.lng], { icon, title: name, alt: name, keyboard: true }).addTo(map);
      pins[key].setZIndexOffset(on ? 1000 : 0).off("click").on("click", () => (many ? map.fitBounds(list.map((x) => [x.lat, x.lng]), { padding: [60, 60], maxZoom: 17 }) : onPick(t.id)));
    }
    for (const key of Object.keys(pins)) if (!keep.has(key)) pins[key].remove(), delete pins[key];
  });

  // Other trucks asked for (first time, filter, search): show them all. One tapped: go to it.
  useEffect(() => {
    const { map } = at.current;
    if (ready && map && onMap.length) map.fitBounds(onMap.map((t) => [t.lat, t.lng]), { padding: [40, 40], maxZoom: 12 });
  }, [ready, ids]);
  useEffect(() => {
    const { map } = at.current;
    const t = onMap.find((x) => x.id === picked);
    if (ready && map && t) map.setView([t.lat, t.lng], Math.max(map.getZoom(), 13));
  }, [ready, picked]);

  return <div ref={box} role="region" aria-label="Map of trucks" className="isolate z-0 h-[46vh] min-h-[300px] lg:h-[calc(100vh-230px)] lg:min-h-[420px] rounded-xl border border-hairline bg-[#e8eef2]" />;
}
