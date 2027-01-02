"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { AlertTriangle, CheckCircle2, ChevronDown, FileText, FileUp, Loader2, Search, Trash2, X } from "lucide-react";
import { api, swr } from "../lib/api";
import { askConfirm } from "../components/confirm";
import OfficeHeader from "../components/OfficeHeader";
import Select from "../components/Select";
import Skeleton from "../components/Skeleton";
import TripRevenue from "./TripRevenue";
import { rupees } from "../lib/expenses";
import { compressPhoto, droppedPhotos, typedPhoto } from "../lib/image";
import { fmtDate } from "../lib/papers";
import { MAX_CHARS, MAX_FILES, checkPayment, companyKey, money, moneyYear, sumBills, yearName } from "../lib/revenue";

const today = () => new Date(Date.now() + 5.5 * 3600e3).toISOString().slice(0, 10);
const monthName = (m) => new Date(`${m}-01T00:00:00`).toLocaleDateString("en-IN", { month: "long", year: "numeric" });
const total = (rows) => rows.reduce((n, r) => n + r.amount, 0);
const flat = (s) => String(s || "").toUpperCase().replace(/[^A-Z0-9]/g, "");
const isPdf = (f) => f.type === "application/pdf" || /\.pdf$/i.test(f.name);
const split = (url) => ({ mimeType: url.slice(5, url.indexOf(";")), data: url.slice(url.indexOf(",") + 1) });

async function toData(f) {
  if (!isPdf(f)) return split(await compressPhoto(typedPhoto(f), { maxSide: 2200, maxBytes: 480_000 }));
  const url = await new Promise((ok, no) => {
    const r = new FileReader();
    r.onload = () => ok(r.result);
    r.onerror = () => no(new Error("This file could not be opened."));
    r.readAsDataURL(f);
  });
  return { ...split(url), mimeType: "application/pdf" };
}

// Office. Trip revenue = what our LRs earn by the rate card, as they are made. Payments received = what companies paid.
const TABS = { trips: ["Trip revenue", TripRevenue], received: ["Payments received", Received] };
export default function Revenue() {
  const [tab, setTab] = useState("trips");
  useEffect(() => {
    if (new URLSearchParams(location.search).get("tab") === "received") setTab("received");
  }, []);
  const go = (k) => {
    history.replaceState(null, "", k === "trips" ? "/revenue" : `/revenue?tab=${k}`);
    setTab(k);
  };
  const [picked, setPicked] = useState(null); // files chosen on the Trip revenue tab: Payments received reads them
  const Tab = TABS[tab][1];
  return (
    <div className="flex-1 flex flex-col min-w-0">
      <OfficeHeader />
      <div className="p-4 md:px-xxl md:py-xl space-y-4">
        <div className="flex items-center justify-between gap-3">
          <h1 className="text-[22px] md:text-[26px] font-bold text-ink-secondary tracking-tight">Revenue</h1>
          {tab === "trips" && (
            <label className="inline-flex items-center gap-2 h-11 px-4 md:px-5 rounded-lg bg-primary text-white text-[14.5px] font-semibold cursor-pointer focus-within:ring-2 focus-within:ring-offset-2 focus-within:ring-primary">
              <FileUp className="w-5 h-5 shrink-0" /> Upload payment PDF
              <Picker onFiles={(f) => (setPicked(f), go("received"))} />
            </label>
          )}
        </div>
        <div role="tablist" className="grid grid-cols-2 md:inline-grid gap-1 p-1 rounded-xl bg-surface-container">
          {Object.entries(TABS).map(([k, [label]]) => (
            <button key={k} role="tab" aria-selected={tab === k} onClick={() => go(k)} className={`h-11 px-4 md:px-8 rounded-lg text-[14.5px] font-semibold ${tab === k ? "bg-white text-primary shadow-sm" : "text-ink-secondary"}`}>{label}</button>
          ))}
        </div>
        <Tab picked={picked} onTaken={() => setPicked(null)} />
      </div>
    </div>
  );
}

const Picker = ({ onFiles }) => <input type="file" multiple accept="application/pdf,image/*" className="sr-only" onChange={(e) => { const f = [...e.target.files]; e.target.value = ""; if (f.length) onFiles(f); }} />;

// Money companies paid us. Upload their payment paper (PDF or photos): when its bills make its total and the company is known
// it is added by itself; anything doubtful waits for the office to look and press Add.
function Received({ picked, onTaken }) {
  const [list, setList] = useState(null);
  const [error, setError] = useState("");
  const [cards, setCards] = useState([]); // papers being read or checked: { id, name, files, state, p, sure, error }
  const [companies, setCompanies] = useState([]);
  const [company, setCompany] = useState("all");
  const [year, setYear] = useState(null);
  const [find, setFind] = useState("");
  const load = () => swr(() => api.revenue.list(), setList).catch((e) => setError(e.message));
  useEffect(() => void load(), []);
  useEffect(() => {
    if (picked) onTaken(), add(picked);
  }, [picked]);
  const patch = (id, v) => setCards((c) => c.map((x) => (x.id === id ? { ...x, ...v } : x)));
  const drop = (id) => setCards((c) => c.filter((x) => x.id !== id));

  // Each PDF is its own payment. Photos chosen together are the pages of one paper.
  async function add(files) {
    setError("");
    const pdfs = files.filter(isPdf), photos = files.filter((f) => !isPdf(f));
    if (photos.length > MAX_FILES) return setError(`Choose up to ${MAX_FILES} photos of one payment at a time.`);
    const jobs = [...pdfs.map((f) => [f]), ...(photos.length ? [photos] : [])].map((fs) => ({ id: crypto.randomUUID(), name: fs.length > 1 ? `${fs.length} photos` : fs[0].name, from: fs, state: "reading" }));
    let added = false;
    setCards((c) => [...c, ...jobs]);
    const queue = [...jobs];
    const work = async () => {
      for (let j; (j = queue.shift()); ) added = (await readOne(j)) || added;
    };
    await Promise.all([work(), work(), work()]); // three at a time
    if (added) await load();
  }
  async function readOne(j) {
    try {
      const files = await Promise.all(j.from.map(toData));
      if (files.reduce((n, f) => n + f.data.length, 0) > MAX_CHARS) throw new Error("This file is too big (limit 3 MB).");
      const r = await api.revenue.read(files);
      if (!r) return; // logged out
      setCompanies(r.companies);
      const read = r.payments.map((p, i) => ({ id: `${j.id}-${i}`, name: j.name, files, state: "check", p, sure: false }));
      setCards((c) => c.flatMap((x) => (x.id !== j.id ? [x] : read)));
      const known = new Set(r.companies.map(companyKey));
      let added = false;
      for (const c of read) if (canAdd(c) && known.has(companyKey(c.p.company))) added = (await save(c)) || added;
      return added;
    } catch (e) {
      patch(j.id, { state: "failed", error: e.message });
    }
  }
  async function save(c) {
    patch(c.id, { state: "saving", error: "" });
    try {
      const { already, ...p } = c.p;
      await api.revenue.create({ ...p, files: c.files, sure: c.sure });
      patch(c.id, { state: "added", files: null });
      return true;
    } catch (e) {
      // Something the page did not know (someone else added it a moment ago): show it and ask.
      setCards((all) => all.map((x) => (x.id === c.id ? { ...x, state: "check", sure: false, error: e.message, p: { ...x.p, already: { added: e.data?.added ? x.p.payDate : null, doubts: e.data?.doubts ? e.data.doubts.filter((d) => !checkPayment(x.p, today()).doubts.includes(d)) : x.p.already.doubts } } } : x)));
      return false;
    }
  }
  const ready = cards.filter((c) => c.state === "check" && canAdd(c));
  async function saveAll(some) {
    for (const c of some) await save(c);
    await load();
  }

  const rows = list || [];
  const payers = useMemo(() => [...new Map(rows.map((r) => [companyKey(r.company), r.company])).entries()], [rows]);
  const years = useMemo(() => [...new Set([moneyYear(today()), ...rows.map((r) => moneyYear(r.pay_date))])].sort((a, b) => b - a), [rows]);
  const y = year ?? years[0];
  const q = flat(find);
  const hits = (r) => (q ? r.bills.filter((b) => flat(b.bill_no) === q || flat(b.po_no) === q) : []);
  const mine = rows.filter((r) => company === "all" || companyKey(r.company) === company);
  const inYear = mine.filter((r) => moneyYear(r.pay_date) === y);
  // A search looks in every year.
  const shown = q ? mine.filter((r) => hits(r).length || flat(r.advice_no).includes(q) || flat(r.company).includes(q)) : inYear;
  const months = [...new Set(shown.map((r) => r.pay_date.slice(0, 7)))];
  const thisMonth = today().slice(0, 7);

  return (
    <>
        <AddBox onFiles={add} onError={setError} />
        {error && <p role="alert" className="text-[14px] font-semibold text-error">{error}</p>}

        {cards.length > 0 && (
          <section aria-label="Check and add" className="space-y-3">
            {ready.length > 1 && (
              <button onClick={() => saveAll(ready)} className="w-full md:w-auto h-12 px-6 rounded-lg bg-[#15803d] text-white text-[15px] font-semibold">
                Add all {ready.length} payments · {rupees(ready.reduce((n, c) => n + c.p.amount, 0))}
              </button>
            )}
            {cards.map((c) => <Card key={c.id} c={c} companies={companies} onChange={(v) => patch(c.id, v)} onAdd={() => saveAll([c])} onDrop={() => drop(c.id)} />)}
          </section>
        )}

        {!list ? !error && <Skeleton /> : rows.length > 0 && (
          <>
            <section className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <Sum label={`Received in ${yearName(y)}`} value={total(inYear)} big />
              <Sum label={`Received in ${monthName(thisMonth)}`} value={total(mine.filter((r) => r.pay_date.startsWith(thisMonth)))} />
            </section>
            <div className="flex flex-wrap items-center gap-2">
              {years.length > 1 && <Select className="w-full sm:w-44" value={y} onChange={setYear} options={years.map((n) => ({ value: n, label: yearName(n) }))} />}
              {payers.length > 1 && <Select className="w-full sm:w-72" value={company} onChange={setCompany} options={[{ value: "all", label: "All companies" }, ...payers.map(([k, n]) => ({ value: k, label: n, hint: rupees(total(rows.filter((r) => companyKey(r.company) === k && moneyYear(r.pay_date) === y))) }))]} />}
              <label className="flex items-center gap-2 h-[42px] px-3 rounded-lg bg-white border border-hairline focus-within:border-primary w-full sm:w-80 md:ml-auto">
                <Search className="w-4 h-4 text-ink-mute shrink-0" />
                <input value={find} onChange={(e) => setFind(e.target.value)} placeholder="Bill no., PO or payment no." aria-label="Search payments" className="flex-1 min-w-0 bg-transparent text-[14px] focus:outline-none" />
                {find && <button aria-label="Clear search" onClick={() => setFind("")}><X className="w-4 h-4 text-ink-mute" /></button>}
              </label>
            </div>
            {months.map((m) => {
              const some = shown.filter((r) => r.pay_date.startsWith(m));
              return (
                <section key={m} className="space-y-2">
                  <h2 className="flex items-baseline justify-between gap-3 pt-2 text-[15px] font-bold text-ink-secondary"><span>{monthName(m)}</span><span>{rupees(total(some))}</span></h2>
                  {some.map((r) => <Payment key={r.id} r={r} hits={hits(r)} onGone={load} />)}
                </section>
              );
            })}
            {!shown.length && <p className="text-[14px] text-ink-mute py-6 text-center">{q ? "Nothing found." : "No payment in this year."}</p>}
          </>
        )}
    </>
  );
}

const Sum = ({ label, value, big }) => (
  <div className={`rounded-xl border p-4 ${big ? "bg-[#e8f7ee] border-[#bfe6cd]" : "bg-white border-hairline"}`}>
    <p className="text-[13.5px] font-semibold text-ink-secondary">{label}</p>
    <p className={`mt-1 text-[24px] md:text-[28px] font-bold tracking-tight ${big ? "text-[#15803d]" : "text-ink-secondary"}`}>{rupees(value)}</p>
  </div>
);

function AddBox({ onFiles, onError }) {
  const [over, setOver] = useState(false);
  return (
    <label
      onDragOver={(e) => (e.preventDefault(), setOver(true))}
      onDragLeave={() => setOver(false)}
      onDrop={async (e) => {
        e.preventDefault();
        setOver(false);
        try { onFiles(await droppedPhotos(e.dataTransfer)); } catch (err) { onError(err.message); }
      }}
      className={`flex items-center gap-4 rounded-xl border-2 border-dashed p-4 md:p-5 cursor-pointer focus-within:border-primary ${over ? "border-primary bg-primary/10" : "border-[#b9d3dc] bg-white hover:border-primary"}`}
    >
      <span className="w-12 h-12 shrink-0 rounded-xl bg-primary text-white grid place-items-center"><FileUp className="w-6 h-6" /></span>
      <span className="min-w-0">
        <span className="block text-[16px] font-bold text-ink-secondary">Upload payment PDF</span>
        <span className="block text-[14px] text-ink-secondary">Photos also work</span>
      </span>
      <Picker onFiles={onFiles} />
    </label>
  );
}

const problems = (c) => {
  const { missing, doubts } = checkPayment(c.p, today());
  return { missing, doubts: [...doubts, ...c.p.already.doubts] };
};
const canAdd = (c) => {
  const { missing, doubts } = problems(c);
  return !c.p.already.added && !missing.length && (!doubts.length || c.sure);
};
const box = "w-full h-11 rounded-lg border border-hairline bg-white px-3 text-[15px] text-ink-secondary focus:outline-none focus:border-primary";
const Field = ({ label, children, className = "" }) => <label className={`block min-w-0 ${className}`}><span className="block mb-1 text-[13px] font-semibold text-ink-secondary">{label}</span>{children}</label>;

// A money box that keeps what is typed ("12," or "1.") and gives the number.
function Money({ value, onChange, className = box, ...rest }) {
  const [text, setText] = useState(value == null ? "" : value.toLocaleString("en-IN", { maximumFractionDigits: 2 }));
  return <input inputMode="decimal" value={text} onChange={(e) => (setText(e.target.value), onChange(money(e.target.value)))} className={`${className} text-right font-semibold`} {...rest} />;
}

// One paper: being read → look and correct → Add.
function Card({ c, companies, onChange, onAdd, onDrop }) {
  const shell = "bg-white rounded-xl border p-4 md:p-5";
  if (c.state === "reading") return <div className={`${shell} border-hairline flex items-center gap-3 text-[15px] text-ink-secondary`} aria-busy="true"><Loader2 className="w-5 h-5 text-primary animate-spin shrink-0" /><span className="truncate">Reading {c.name}</span></div>;
  if (c.state === "failed") return (
    <div className={`${shell} border-error flex items-start gap-3`}>
      <AlertTriangle className="w-5 h-5 text-error shrink-0 mt-0.5" />
      <div className="min-w-0 flex-1"><p className="text-[15px] font-semibold text-ink-secondary truncate">{c.name}</p><p role="alert" className="text-[14px] text-error">{c.error}</p></div>
      <button onClick={onDrop} aria-label="Close" className="w-9 h-9 grid place-items-center shrink-0"><X className="w-5 h-5 text-ink-mute" /></button>
    </div>
  );
  if (c.state === "added") return (
    <div data-added className={`${shell} border-[#15803d] bg-[#e8f7ee] flex items-center gap-3`}>
      <CheckCircle2 className="w-6 h-6 text-[#15803d] shrink-0" />
      <p className="min-w-0 flex-1 text-[15px] text-ink-secondary"><b className="text-[#15803d]">Added {rupees(c.p.amount)}.</b> {c.p.company}, {fmtDate(c.p.payDate)}, {c.p.bills.length} bill{c.p.bills.length === 1 ? "" : "s"}</p>
      <button onClick={onDrop} aria-label="Close" className="w-9 h-9 grid place-items-center shrink-0"><X className="w-5 h-5 text-ink-mute" /></button>
    </div>
  );
  const { p } = c, { missing, doubts } = problems(c), busy = c.state === "saving", bad = [...missing, ...doubts];
  const set = (v) => onChange({ p: { ...p, ...v }, sure: false, error: "" });
  const bill = (i, v) => set({ bills: p.bills.map((b, n) => (n === i ? { ...b, ...v } : b)) });
  if (p.already.added) return (
    <div className={`${shell} border-[#f0c27a] bg-[#fffaf0] flex items-center gap-3`}>
      <AlertTriangle className="w-5 h-5 text-[#b45309] shrink-0" />
      <p className="min-w-0 flex-1 text-[15px] text-ink-secondary"><b>Already added.</b> {p.company}, payment {p.adviceNo}, {fmtDate(p.already.added)}, {rupees(p.amount)}</p>
      <button onClick={onDrop} aria-label="Close" className="w-9 h-9 grid place-items-center shrink-0"><X className="w-5 h-5 text-ink-mute" /></button>
    </div>
  );
  return (
    <form data-card onSubmit={(e) => (e.preventDefault(), onAdd())} className={`${shell} space-y-4 ${bad.length ? "border-error" : "border-[#15803d]"}`}>
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-[2fr_1.2fr_1fr_1.2fr] gap-3">
        <Field label="Company"><input list="payers" value={p.company} onChange={(e) => set({ company: e.target.value })} className={box} /></Field>
        <Field label="Payment no."><input value={p.adviceNo} onChange={(e) => set({ adviceNo: e.target.value })} className={box} /></Field>
        <Field label="Date"><input type="date" value={p.payDate} onChange={(e) => set({ payDate: e.target.value })} className={box} /></Field>
        <Field label="Amount received (₹)"><Money value={p.amount} onChange={(amount) => set({ amount })} /></Field>
      </div>
      <datalist id="payers">{companies.map((n) => <option key={n} value={n} />)}</datalist>
      {bad.length ? (
        <div role="alert" className="rounded-lg bg-[#fef2f2] text-error px-3 py-2.5 text-[14.5px] font-semibold space-y-1">{bad.map((t) => <p key={t}>{t}</p>)}</div>
      ) : (
        <p className="flex items-center gap-2 rounded-lg bg-[#e8f7ee] text-[#15803d] px-3 py-2.5 text-[14.5px] font-semibold"><CheckCircle2 className="w-5 h-5 shrink-0" /> {p.bills.length} bill{p.bills.length === 1 ? "" : "s"} add up to {rupees(sumBills(p.bills))}</p>
      )}
      {p.bills.length > 0 && (
        <details open={doubts.length > 0 || undefined} className="group rounded-lg border border-hairline">
          <summary className="px-3 h-11 flex items-center justify-between text-[14.5px] font-semibold text-ink-secondary cursor-pointer list-none">See the {p.bills.length} bills <ChevronDown className="w-4 h-4 group-open:rotate-180 transition-transform" /></summary>
          <ul className="divide-y divide-hairline border-t border-hairline">
            {p.bills.map((b, i) => (
              <li key={i} className="grid grid-cols-[92px_minmax(0,1fr)_32px] sm:grid-cols-[92px_minmax(0,1fr)_140px_32px] gap-2 items-center px-3 py-2">
                <input aria-label={`Bill number, row ${i + 1}`} value={b.billNo} onChange={(e) => bill(i, { billNo: e.target.value })} className={`${box} h-10`} />
                <span className="hidden sm:block text-[13.5px] text-ink-secondary truncate">{[b.poNo && `PO ${b.poNo}`, b.particulars].filter(Boolean).join(" · ")}</span>
                <Money aria-label={`Amount, row ${i + 1}`} value={b.net} onChange={(net) => bill(i, { net })} className={`${box} h-10`} />
                <button type="button" aria-label={`Remove row ${i + 1}`} onClick={() => set({ bills: p.bills.map((x, n) => (n === i ? null : x)).filter(Boolean) })} className="w-8 h-10 grid place-items-center"><X className="w-4 h-4 text-ink-mute" /></button>
              </li>
            ))}
          </ul>
        </details>
      )}
      {doubts.length > 0 && !missing.length && (
        <label className="flex items-center gap-3 text-[15px] font-semibold text-ink-secondary cursor-pointer"><input type="checkbox" checked={c.sure} onChange={(e) => onChange({ sure: e.target.checked })} className="w-5 h-5 accent-[#15803d]" /> I checked the paper, this is correct</label>
      )}
      {c.error && <p role="alert" className="text-[14px] font-semibold text-error">{c.error}</p>}
      <div className="flex gap-2 md:justify-end">
        <button type="button" onClick={onDrop} disabled={busy} className="h-12 px-5 rounded-lg border border-hairline text-[15px] font-semibold text-ink-secondary disabled:opacity-50">Do not add</button>
        <button type="submit" disabled={busy || !canAdd(c)} className="h-12 px-6 flex-1 md:flex-none rounded-lg bg-[#15803d] text-white text-[15px] font-semibold disabled:opacity-40">{busy ? "Adding…" : `Add ${p.amount > 0 ? rupees(p.amount) : ""}`}</button>
      </div>
    </form>
  );
}

function Payment({ r, hits, onGone }) {
  const [open, setOpen] = useState(false);
  return (
    <div data-pay={r.id} className="bg-white rounded-xl border border-hairline">
      <button aria-expanded={open} onClick={() => setOpen(!open)} className="w-full text-left p-3 md:p-4 flex items-center gap-3">
        <span className="min-w-0 flex-1">
          <span className="block text-[15px] font-semibold text-ink-secondary truncate">{r.company}</span>
          <span className="block text-[13.5px] text-ink-secondary">{[fmtDate(r.pay_date), r.advice_no && `No. ${r.advice_no}`, `${r.bills.length} bill${r.bills.length === 1 ? "" : "s"}`].filter(Boolean).join(" · ")}</span>
          {hits.slice(0, 4).map((b, i) => <span key={i} className="block text-[13.5px] font-semibold text-[#15803d]">Bill {b.bill_no} paid: {rupees(b.net)}</span>)}
        </span>
        <span className="text-[16px] md:text-[18px] font-bold text-[#15803d] whitespace-nowrap">{rupees(r.amount)}</span>
        <ChevronDown className={`w-5 h-5 text-ink-mute shrink-0 transition-transform ${open ? "rotate-180" : ""}`} />
      </button>
      {open && <Opened r={r} onGone={onGone} />}
    </div>
  );
}

function Opened({ r, onGone }) {
  const [papers, setPapers] = useState(null);
  const [error, setError] = useState("");
  const urls = useRef([]);
  useEffect(() => {
    let off = false;
    api.revenue.files(r.id).then(async ({ files }) => {
      const made = await Promise.all(files.map(async (src) => ({ pdf: src.startsWith("data:application/pdf"), url: URL.createObjectURL(await (await fetch(src)).blob()) })));
      urls.current = made.map((m) => m.url);
      if (off) return urls.current.forEach(URL.revokeObjectURL);
      setPapers(made);
    }).catch((e) => !off && setError(e.message));
    return () => { off = true; urls.current.forEach((u) => URL.revokeObjectURL(u)); };
  }, [r.id]);
  async function remove() {
    if (!(await askConfirm(`Delete this payment of ${rupees(r.amount)}? It will be taken out of the revenue.`, { careful: true }))) return;
    try { await api.revenue.remove(r.id); await onGone(); } catch (e) { setError(e.message); }
  }
  const tds = r.tds > 0 || r.bills.some((b) => b.tds > 0);
  return (
    <div className="border-t border-hairline p-3 md:p-4 space-y-4">
      {r.tds > 0 && <p className="text-[14.5px] font-semibold text-ink-secondary">TDS cut: {rupees(r.tds)}</p>}
      <ul className="divide-y divide-hairline">
        {r.bills.map((b, i) => (
          <li key={i} className="py-2 flex items-start gap-3 text-[14px] text-ink-secondary">
            <span className="w-16 shrink-0 font-bold">{b.bill_no || "No no."}</span>
            <span className="min-w-0 flex-1"><span className="block break-words">{b.particulars}</span><span className="block text-[13px] text-ink-mute">{[b.bill_date && fmtDate(b.bill_date), b.po_no && `PO ${b.po_no}`, tds && b.tds > 0 && `TDS ${rupees(b.tds)}`].filter(Boolean).join(" · ")}</span></span>
            <span className="font-semibold whitespace-nowrap">{rupees(b.net)}</span>
          </li>
        ))}
      </ul>
      {error && <p role="alert" className="text-[14px] font-semibold text-error">{error}</p>}
      <div className="flex flex-wrap items-center gap-2">
        {papers ? papers.map((f, i) => <a key={f.url} href={f.url} target="_blank" rel="noreferrer" className="inline-flex items-center gap-2 h-11 px-4 rounded-lg border border-primary text-primary text-[14.5px] font-semibold"><FileText className="w-4 h-4" /> Open {f.pdf ? "PDF" : papers.length > 1 ? `photo ${i + 1}` : "photo"}</a>) : !error && <Loader2 className="w-5 h-5 text-primary animate-spin" />}
        <button onClick={remove} className="ml-auto inline-flex items-center gap-2 h-11 px-4 rounded-lg text-error text-[14.5px] font-semibold"><Trash2 className="w-4 h-4" /> Delete</button>
      </div>
    </div>
  );
}
