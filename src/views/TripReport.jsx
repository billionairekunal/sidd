"use client";

import "leaflet/dist/leaflet.css";
import { useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { ArrowLeft, ExternalLink, Search, X } from "lucide-react";
import { api, swr } from "../lib/api";
import { stood, when } from "../components/Arrivals";
import OfficeHeader from "../components/OfficeHeader";
import Skeleton from "../components/Skeleton";
import { fmtDate } from "../lib/papers";
import { Plate } from "./Fleet";

const STATES = {
  home: ["Not left yet", "bg-[#eef1f4] text-[#52606d]"],
  going: ["Going", "bg-[#e6f0ff] text-[#1d4ed8]"],
  road: ["On the road", "bg-[#e6f0ff] text-[#1d4ed8]"],
  plant: ["At the plant", "bg-[#fff1e2] text-[#b45309]"],
  back: ["Coming back", "bg-[#f3edff] text-[#6d28d9]"],
  done: ["Finished", "bg-[#e8f7ee] text-[#15803d]"],
};
const flat = (s) => String(s || "").toUpperCase().replace(/[^A-Z0-9]/g, "");
const span = (sec) => (sec < 86400 ? stood(Math.max(0, sec)) : `${Math.floor(sec / 86400)} d ${Math.round((sec % 86400) / 3600)} h`);
const names = (t) => [...new Set(t.lrs.filter((l) => !l.ret).map((l) => l.to))].join(" + ") || t.lrs[0].to;
const outTime = (t) => (t.left && t.turn ? t.turn.at - t.left : null);
const kmText = (n) => `${n.toLocaleString("en-IN")} km`;

// Office: every round trip of our line trucks by GPS (Chakan → plant → Chakan). /trip-report?lr=12 opens the trip of that LR.
export default function TripReport() {
  const [list, setList] = useState(null);
  const [error, setError] = useState("");
  const [find, setFind] = useState("");
  const [only, setOnly] = useState("all");
  const [open, setOpen] = useState(null); // LR id
  useEffect(() => {
    const read = () => setOpen(Number(new URLSearchParams(location.search).get("lr")) || null);
    read();
    addEventListener("popstate", read); // the phone's Back button closes the trip
    swr(() => api.trips(), setList).catch((e) => setError(e.message));
    return () => removeEventListener("popstate", read);
  }, []);
  const show = (id) => {
    history.pushState(null, "", id ? `/trip-report?lr=${id}` : "/trip-report");
    setOpen(id);
    scrollTo(0, 0);
  };

  // The usual time to a place = the middle one of its other trips, once there are 3.
  const usual = useMemo(() => {
    const by = {};
    for (const t of list || []) if (outTime(t)) (by[names(t)] ??= []).push([t.id, outTime(t)]);
    return (t) => {
      const other = (by[names(t)] || []).filter(([id]) => id !== t.id).map(([, s]) => s).sort((a, b) => a - b);
      return other.length >= 3 ? other[Math.floor(other.length / 2)] : null;
    };
  }, [list]);

  const trips = list?.filter((t) => t.state !== "none") || [], none = list?.filter((t) => t.state === "none") || [];
  const KINDS = { all: ["All", () => true], on: ["On trip", (t) => t.state !== "done"], done: ["Finished", (t) => t.state === "done"] };
  const q = flat(find);
  const hit = (t) => !q || [t.truck, t.driver, names(t)].some((x) => flat(x).includes(q)) || t.lrs.some((l) => flat(l.lr_no) === q);
  const shown = trips.filter((t) => KINDS[only][1](t) && hit(t));

  return (
    <div className="flex-1 flex flex-col min-w-0">
      <OfficeHeader />
      <div className="p-4 md:px-xxl md:py-xl space-y-4">
        {open ? (
          <Trip key={open} id={open} usual={usual} onBack={() => show(null)} />
        ) : (
          <>
            <h1 className="text-[22px] md:text-[26px] font-bold text-ink-secondary tracking-tight">Trip Report</h1>
            {error && <p role="alert" className="text-error text-sm">{error}</p>}
            {!list ? !error && <Skeleton /> : (
              <>
                <div className="flex flex-wrap items-center gap-2">
                  {Object.entries(KINDS).map(([k, [label, is]]) => (
                    <button key={k} aria-pressed={only === k} onClick={() => setOnly(k)} className={`h-10 px-4 rounded-lg border text-[13.5px] font-semibold text-ink-secondary ${only === k ? "border-primary bg-primary/10" : "border-hairline bg-white"}`}>
                      {label} <b>{trips.filter(is).length}</b>
                    </button>
                  ))}
                  <label className="flex items-center gap-2 h-10 px-3 rounded-lg bg-white border border-hairline focus-within:border-primary w-full md:w-80 md:ml-auto">
                    <Search className="w-4 h-4 text-ink-mute shrink-0" />
                    <input value={find} onChange={(e) => setFind(e.target.value)} placeholder="Truck, driver, place or LR no." aria-label="Search trips" className="flex-1 min-w-0 bg-transparent text-[14px] focus:outline-none" />
                    {find && <button aria-label="Clear search" onClick={() => setFind("")}><X className="w-4 h-4 text-ink-mute" /></button>}
                  </label>
                </div>
                <div className="space-y-2">
                  {shown.map((t) => <Row key={t.id} t={t} usual={usual(t)} onOpen={() => show(t.id)} />)}
                  {!shown.length && <p className="text-[14px] text-ink-mute py-6 text-center">No trip found.</p>}
                </div>
                {none.some(hit) && (
                  <details className="bg-white rounded-xl border border-hairline">
                    <summary className="px-3 h-11 flex items-center text-[14px] font-semibold text-ink-secondary cursor-pointer">Trips without GPS ({none.filter(hit).length})</summary>
                    <ul className="px-3 pb-3 space-y-2 text-[13.5px] text-ink-secondary">
                      {none.filter(hit).map((t) => <li key={t.id} className="flex flex-wrap items-center gap-2"><Plate no={t.truck} small /> <LrLinks t={t} /> <span className="text-ink-mute">{fmtDate(t.date)}</span></li>)}
                    </ul>
                  </details>
                )}
              </>
            )}
          </>
        )}
      </div>
    </div>
  );
}

const LrLinks = ({ t }) => t.lrs.map((l) => <Link key={l.id} href={`/lrs/${l.id}`} className="font-semibold text-primary whitespace-nowrap">LR {l.lr_no} {l.ret ? `from ${l.from}` : `to ${l.to}`}</Link>);
const Pill = ({ state }) => <span className={`px-2.5 py-0.5 rounded-full text-[12.5px] font-semibold whitespace-nowrap ${STATES[state][1]}`}>{STATES[state][0]}</span>;
const Late = ({ t, usual }) => {
  const more = usual && outTime(t) ? outTime(t) - usual : 0;
  return more > Math.max(3 * 3600, usual * 0.15) ? <span className="text-[12.5px] font-semibold text-error">{span(more)} more than usual</span> : null;
};
const reachedText = (t) => (t.turn ? `${t.turn.sure ? "" : "About "}${when(t.turn.at)}` : t.state === "home" || t.state === "going" ? "Not yet" : "Not seen");
const leftText = (t) => (t.left ? when(t.left) : t.state === "home" ? "Not yet" : "Before GPS record");
const homeText = (t) => (t.home ? when(t.home) : t.state === "done" ? "Not seen" : "Not yet");

function Row({ t, usual, onOpen }) {
  const facts = [["Left Chakan", leftText(t)], ["Reached", reachedText(t)], ["Back in Chakan", homeText(t)], [t.part ? "Km in GPS record" : "Distance", t.km ? kmText(t.km) : "0 km"]];
  return (
    <button data-trip={t.id} onClick={onOpen} className="w-full text-left bg-white rounded-xl border border-hairline p-3 md:p-4 grid gap-3 lg:grid-cols-[minmax(0,1.25fr)_minmax(0,2fr)] lg:items-center hover:border-primary">
      <span className="min-w-0">
        <span className="flex flex-wrap items-center gap-2"><Plate no={t.truck} /> <Pill state={t.state} /> <Late t={t} usual={usual} /></span>
        <span className="block mt-1.5 text-[15px] font-semibold text-ink-secondary truncate">{names(t)}</span>
        <span className="block text-[13px] text-ink-mute truncate">LR {t.lrs.map((l) => l.lr_no).join(", ")}{t.driver && ` · ${t.driver}`}</span>
      </span>
      <span className="grid grid-cols-2 sm:grid-cols-4 gap-x-3 gap-y-2">
        {facts.map(([k, v]) => <span key={k} className="min-w-0"><span className="block text-[12px] text-ink-mute">{k}</span><span className="block text-[13.5px] font-semibold text-ink-secondary">{v}</span></span>)}
      </span>
    </button>
  );
}

function Trip({ id, usual, onBack }) {
  const [d, setD] = useState(null);
  const [error, setError] = useState("");
  useEffect(() => {
    api.trip(id).then(setD).catch((e) => setError(e.message));
  }, [id]);
  const t = d?.trip;
  const back = <button onClick={onBack} className="inline-flex items-center gap-1.5 h-10 text-[14px] font-semibold text-primary"><ArrowLeft className="w-4 h-4" /> All trips</button>;
  if (!t) return <>{back}{error ? <p role="alert" className="text-error text-sm">{error}</p> : <Skeleton />}</>;

  const got = t.turn, on = t.state !== "done", now = t.last?.at;
  const events = !t.first ? [] : [
    t.left ? { at: t.left, kind: "go", text: "Left Chakan" } : { at: t.first, kind: "go", text: "GPS record starts here", more: "The part before this is not counted." },
    ...t.stops.map((s, i) => ({ at: s.at, kind: "stop", n: i + 1, text: `Stopped ${span(s.till - s.at)}`, more: `${s.near}${s.night ? " · night" : ""}`, s })),
    ...t.holes.map((h) => ({ at: h.at, kind: "hole", text: `No GPS for ${span(h.till - h.at)}`, more: `${h.near}, about ${h.km} km`, s: h })),
    ...t.out.filter((l) => l.at).map((l) => ({ at: l.at, kind: "plant", text: `Reached ${l.to}${l.sure ? "" : " (about)"}`, more: `LR ${l.lr_no} · there for ${span(l.till - l.at)}`, s: l })),
    t.home && { at: t.home, kind: "go", text: "Back in Chakan" },
  ].filter(Boolean).sort((a, b) => a.at - b.at);
  const tiles = !t.first ? [] : [
    [t.part ? "Km in GPS record" : "Total distance", kmText(t.km), t.km_out && t.km_back ? `Going ${kmText(t.km_out)}, coming ${kmText(t.km_back)}` : ""],
    t.left && got && ["Time to reach", span(got.at - t.left), ""],
    got && ["At the plant", span(got.till - got.at), ""],
    got && t.home && ["Return time", span(t.home - got.till), ""],
    [t.part ? "Time in GPS record" : on ? "Time till now" : "Full trip", span((t.home || now) - t.first), ""],
    ["Standing on the road", span(t.stood), `${t.stops.length} stop${t.stops.length === 1 ? "" : "s"} of 15 min or more`],
    t.top && ["Highest speed", `${t.top.speed} km/h`, t.top.near],
    t.diesel && [t.diesel.filled ? "Diesel used" : "Diesel given", `${t.diesel.litres.toLocaleString("en-IN")} L`, t.diesel.kmpl ? `${t.diesel.kmpl} km per litre` : ""],
  ].filter(Boolean);
  const DOT = { go: "bg-[#1f3a4d]", stop: "bg-[#ea7a0c]", plant: "bg-[#16a34a]", hole: "bg-[#7b8794]" };

  return (
    <>
      {back}
      <header className="space-y-1.5">
        <div className="flex flex-wrap items-center gap-2"><Plate no={t.truck} /> {t.state !== "none" && <Pill state={t.state} />} <Late t={t} usual={usual(t)} /></div>
        <h1 className="text-[22px] md:text-[26px] font-bold text-ink-secondary tracking-tight">Chakan to {names(t)}</h1>
        <p className="flex flex-wrap gap-x-3 gap-y-1 text-[14px] text-ink-secondary"><LrLinks t={t} />{t.driver && <span>{t.driver}</span>}</p>
      </header>
      {!t.first ? (
        <p className="text-[14px] text-ink-secondary">{t.state === "none" ? "This truck's GPS was not working on this trip." : "The truck has not left on this trip yet."}</p>
      ) : (
        <>
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-2">
            {tiles.map(([k, v, more]) => (
              <div key={k} className="bg-white rounded-xl border border-hairline p-3">
                <p className="text-[12.5px] text-ink-mute">{k}</p>
                <p className="text-[19px] font-bold text-ink-secondary">{v}</p>
                {more && <p className="text-[12.5px] text-ink-mute">{more}</p>}
              </div>
            ))}
          </div>
          <div className="grid lg:grid-cols-[minmax(0,1fr)_380px] gap-4 items-start">
            <TripMap t={t} path={d.path} />
            <ol aria-label="What happened" className="bg-white rounded-xl border border-hairline p-4 lg:max-h-[560px] lg:overflow-y-auto">
              {events.map((e, i) => (
                <li key={i} className="relative pl-9 pb-4 last:pb-0">
                  {i < events.length - 1 && <span className="absolute left-[11px] top-6 bottom-0 w-[2px] bg-[#dfe5ea]" />}
                  <span className={`absolute left-0 top-0 w-6 h-6 rounded-full flex items-center justify-center text-white text-[12px] font-bold ${DOT[e.kind]}`}>{e.n}</span>
                  <p className="text-[14.5px] font-semibold text-ink-secondary">{e.text}</p>
                  <p className="text-[13px] text-ink-mute">{when(e.at)}</p>
                  {e.more && (e.s ? (
                    <a href={`https://www.google.com/maps/search/?api=1&query=${e.s.lat},${e.s.lng}`} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 text-[13px] font-medium text-primary">{e.more} <ExternalLink className="w-3 h-3 shrink-0" /></a>
                  ) : <p className="text-[13px] text-ink-mute">{e.more}</p>)}
                </li>
              ))}
              {on && <li className="relative pl-9 pt-4 text-[14px] font-semibold text-ink-secondary"><span className="absolute left-[5px] top-[19px] w-3.5 h-3.5 rounded-full bg-[#1d4ed8]" />{t.last.near}<span className="block text-[13px] font-normal text-ink-mute">Last seen {when(t.last.at)}</span></li>}
            </ol>
          </div>
        </>
      )}
    </>
  );
}

function TripMap({ t, path }) {
  const box = useRef(null);
  useEffect(() => {
    let gone = false, map;
    import("leaflet").then((m) => {
      if (gone) return;
      const L = m.default || m;
      map = L.map(box.current, { scrollWheelZoom: true }).setView([18.76, 73.86], 6);
      map.attributionControl.setPrefix(false);
      L.tileLayer("https://tile.openstreetmap.org/{z}/{x}/{y}.png", { maxZoom: 19, attribution: '© <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>, GeoNames' }).addTo(map);
      if (path.length) {
        L.polyline(path, { color: "#fff", weight: 8, opacity: 0.9 }).addTo(map);
        const line = L.polyline(path, { color: "#1d4ed8", weight: 4 }).addTo(map);
        map.fitBounds(line.getBounds(), { padding: [30, 30], maxZoom: 13 });
      }
      const mark = (p, color, text, title) => L.marker([p.lat, p.lng], { title, alt: title, icon: L.divIcon({ className: "", html: `<div class="gps-pin" style="--c:${color}"><i>${text}</i></div>`, iconSize: [30, 30], iconAnchor: [15, 15] }) }).addTo(map);
      t.stops.forEach((s, i) => mark(s, "#ea7a0c", i + 1, `${s.near}, ${span(s.till - s.at)}`));
      t.out.filter((l) => l.at).forEach((l) => mark(l, "#16a34a", "✓", `Reached ${l.to}`));
      if (t.state !== "done" && path.length) L.circleMarker(path.at(-1), { radius: 8, color: "#fff", weight: 3, fillColor: "#1d4ed8", fillOpacity: 1 }).addTo(map);
    });
    return () => {
      gone = true;
      map?.remove();
    };
  }, [t, path]);
  return <div ref={box} role="region" aria-label="Map of the trip" className="isolate z-0 h-[46vh] min-h-[300px] lg:h-[560px] rounded-xl border border-hairline bg-[#e8eef2]" />;
}
