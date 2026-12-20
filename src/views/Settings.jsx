"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { api } from "../lib/api";
import OfficeHeader from "../components/OfficeHeader";
import { askConfirm } from "../components/confirm";
import { useAuth } from "../lib/AuthContext";
import { LrEmailPanel } from "../components/LrEmail";

const OwnerOnly = ({ children }) => (useAuth().user?.role === "owner" ? children : null);

// Vehicles moved to their own section: /fleet (Fleet & Renewals).
export default function Settings() {
  return (
    <div className="flex-1 flex flex-col">
      <OfficeHeader />
      <div className="p-lg md:p-xxl space-y-xl">
      <header>
        <h1 className="text-3xl font-semibold text-ink-secondary">Clients</h1>
        <p className="text-on-surface-variant text-sm mt-xs">
          Consignor companies and their payment terms. Trucks and their papers are in{" "}
          <Link href="/fleet" className="text-primary font-semibold">Fleet &amp; Renewals</Link>.
        </p>
      </header>
      <ClientsPanel />
      <LrEmailPanel />
      <LrDefaultPanel />
      <LrExtrasPanel />
      <AiKeyPanel />
      </div>
    </div>
  );
}

function ClientsPanel() {
  const [clients, setClients] = useState([]);
  const [error, setError] = useState("");
  const [form, setForm] = useState({ name: "", gstin: "", address: "", paymentTermsDays: 21 });

  function reload() {
    api.clients.list().then(setClients).catch((err) => setError(err.message));
  }
  useEffect(reload, []);

  async function handleAdd(e) {
    e.preventDefault();
    setError("");
    try {
      await api.clients.create(form);
      setForm({ name: "", gstin: "", address: "", paymentTermsDays: 21 });
      reload();
    } catch (err) {
      setError(err.message);
    }
  }

  async function handleDelete(id) {
    if (!await askConfirm("Remove this client?")) return;
    await api.clients.remove(id);
    reload();
  }

  return (
    <div className="space-y-lg">
      {error && <p className="text-error">{error}</p>}
      <form onSubmit={handleAdd} className="bg-surface rounded-xl border border-hairline p-lg grid grid-cols-2 md:grid-cols-5 gap-md items-end">
        <input className="input" placeholder="Client Name" value={form.name} onChange={(e) => setForm((f) => ({ ...f, name: e.target.value }))} required />
        <input className="input" placeholder="GSTIN" value={form.gstin} onChange={(e) => setForm((f) => ({ ...f, gstin: e.target.value }))} />
        <input className="input" placeholder="Address" value={form.address} onChange={(e) => setForm((f) => ({ ...f, address: e.target.value }))} />
        <input
          className="input"
          type="number"
          placeholder="Payment Terms (days)"
          value={form.paymentTermsDays}
          onChange={(e) => setForm((f) => ({ ...f, paymentTermsDays: Number(e.target.value) }))}
        />
        <button type="submit" className="px-lg py-sm rounded-full bg-primary text-on-primary font-medium">Add Client</button>
      </form>

      <div className="bg-surface rounded-xl border border-hairline overflow-hidden">
        <table className="w-full text-left border-collapse text-sm">
          <thead>
            <tr className="text-xs text-on-surface-variant uppercase tracking-wider border-b border-hairline bg-canvas-soft">
              <th className="py-sm px-lg">Name</th>
              <th className="py-sm px-lg">GSTIN</th>
              <th className="py-sm px-lg">Address</th>
              <th className="py-sm px-lg">Payment Terms</th>
              <th className="py-sm px-lg"></th>
            </tr>
          </thead>
          <tbody className="divide-y divide-hairline">
            {clients.map((c) => (
              <tr key={c.id}>
                <td className="py-sm px-lg font-medium">{c.name}</td>
                <td className="py-sm px-lg text-on-surface-variant">{c.gstin || "—"}</td>
                <td className="py-sm px-lg text-on-surface-variant">{c.address || "—"}</td>
                <td className="py-sm px-lg text-on-surface-variant">{c.payment_terms_days} days</td>
                <td className="py-sm px-lg">
                  <button onClick={() => handleDelete(c.id)} className="text-error text-xs">
                    Remove
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

// Owner only: which AI reads LR photos, and the OpenAI key (also used by the mic on Add Expense).
// The saved key is never shown again, only its end.
const AIS = [
  ["openai", "OpenAI (ChatGPT)", "Most correct. Uses your credits. Gemini takes over if it fails."],
  ["gemini", "Gemini", "Free. OpenAI helps only if Gemini fails."],
];
const PROBLEMS = {
  credit: "OpenAI credits are finished. Add credits at platform.openai.com, or save a new key.",
  key: "The OpenAI key is not working. Save a new key.",
};

function AiKeyPanel() {
  const { user } = useAuth();
  const [info, setInfo] = useState(null); // { set, last4, from, ai, problem }
  const [key, setKey] = useState("");
  const [msg, setMsg] = useState({});
  const [busy, setBusy] = useState("");
  useEffect(() => {
    if (user?.role === "owner") api.aiKey.get().then(setInfo).catch((e) => setMsg({ bad: e.message }));
  }, [user?.role]);
  if (user?.role !== "owner") return null;

  async function run(what, job, done) {
    setBusy(what);
    setMsg({});
    try {
      setInfo(await job());
      setMsg({ good: done });
      return true;
    } catch (err) {
      setMsg({ bad: err.message });
    } finally {
      setBusy("");
    }
  }

  async function save(e) {
    e.preventDefault();
    if (await run("key", () => api.aiKey.save(key.trim()), "Key saved. It works from now on.")) setKey("");
  }

  async function remove() {
    if (!await askConfirm("Remove the OpenAI key? Gemini will read the LR photos, and the mic on Add Expense stops working.")) return;
    run("key", api.aiKey.remove, "Key removed.");
  }

  return (
    <section id="ai" className="bg-surface rounded-xl border border-hairline p-lg space-y-md max-w-2xl">
      <h2 className="text-xl font-semibold text-ink-secondary">AI for scanning</h2>
      {info?.problem && (
        <p role="alert" className="rounded-xl border-2 border-[#f8b4b4] bg-[#fdf2f2] px-md py-sm font-bold text-[#991b1b]">
          {PROBLEMS[info.problem.what]} Gemini is reading the photos now.
        </p>
      )}
      <div role="radiogroup" aria-label="AI that reads LR photos" className="grid sm:grid-cols-2 gap-sm">
        {AIS.map(([id, name, about]) => {
          const on = info?.ai === id;
          return (
            <button
              key={id}
              type="button"
              role="radio"
              aria-checked={on}
              disabled={!info || !!busy || (id === "openai" && !info.set)}
              onClick={() => !on && run("ai", () => api.aiKey.use(id), `${name} reads the LR photos from now on.`)}
              className={`text-left rounded-xl border-2 p-md transition disabled:opacity-60 ${on ? "border-primary bg-primary-container" : "border-hairline bg-white"}`}
            >
              <span className="flex items-center justify-between gap-sm text-[16px] font-bold text-ink-secondary">
                {name}
                {on && <span className="rounded-full bg-primary px-sm py-[2px] text-[12px] text-white">In use</span>}
              </span>
              <span className="block mt-xs text-sm text-on-surface-variant">{about}</span>
            </button>
          );
        })}
      </div>
      <form onSubmit={save} className="space-y-sm">
        <p className="text-sm font-semibold text-ink-secondary">
          {info?.set ? `OpenAI key: sk-…${info.last4}` : info ? "OpenAI key: not added yet" : "OpenAI key"}
        </p>
        <div className="flex flex-wrap gap-sm">
          <input
            className="input flex-1 min-w-[240px]"
            type="password"
            autoComplete="off"
            aria-label="OpenAI key"
            placeholder={info?.set ? "Paste a new key to change it" : "Paste the key (sk-…)"}
            value={key}
            onChange={(e) => setKey(e.target.value)}
          />
          <button disabled={!!busy || !key.trim()} className="px-lg py-sm rounded-full bg-primary text-on-primary font-medium disabled:opacity-50">
            {busy === "key" ? "Checking…" : "Save key"}
          </button>
          {info?.from === "settings" && (
            <button type="button" disabled={!!busy} onClick={remove} className="px-md text-error text-sm">Remove</button>
          )}
        </div>
      </form>
      {(msg.good || msg.bad) && <p className={`text-sm font-semibold ${msg.bad ? "text-error" : "text-[#166534]"}`}>{msg.bad || msg.good}</p>}
    </section>
  );
}

// New LR: the company (and its From place) already filled in when the screen opens.
function LrDefaultPanel() {
  const [clients, setClients] = useState([]);
  const [v, setV] = useState(null);
  const [msg, setMsg] = useState("");
  useEffect(() => {
    Promise.all([api.lrs.extras(), api.clients.list()])
      .then(([x, list]) => (setV(x), setClients(list)))
      .catch((e) => setMsg(e.message));
  }, []);
  async function save() {
    setMsg("");
    try {
      setV(await api.lrs.saveExtras({ client: v.client, from: v.from }));
      setMsg("Saved. New LR starts with this.");
    } catch (e) {
      setMsg(e.message);
    }
  }
  return (
    <section className="bg-surface rounded-xl border border-hairline p-lg space-y-sm">
      <h2 className="text-lg font-semibold text-ink-secondary">New LR default company</h2>
      <p className="text-[13px] text-on-surface-variant">This company and From place are filled in when New LR opens. They can still be changed on each LR.</p>
      {v && (
        <div className="grid grid-cols-1 md:grid-cols-[2fr_1fr_auto] gap-sm items-end">
          <label className="flex flex-col gap-xs text-sm font-medium text-on-surface-variant">
            Company
            <select className="input" value={v.client || ""} onChange={(e) => setV({ ...v, client: Number(e.target.value) || null })}>
              <option value="">No default</option>
              {clients.map((c) => (
                <option key={c.id} value={c.id}>{c.name}</option>
              ))}
            </select>
          </label>
          <label className="flex flex-col gap-xs text-sm font-medium text-on-surface-variant">
            From
            <input className="input" value={v.from} maxLength={80} onChange={(e) => setV({ ...v, from: e.target.value })} />
          </label>
          <button type="button" onClick={save} className="px-lg min-h-11 rounded-full bg-primary text-on-primary font-medium">
            Save
          </button>
        </div>
      )}
      {msg && <p className="text-[13px]">{msg}</p>}
    </section>
  );
}

// New LR: boxes that are hidden unless Office ticks them here.
function LrExtrasPanel() {
  const [v, setV] = useState(null);
  const [msg, setMsg] = useState("");
  useEffect(() => {
    api.lrs.extras().then(setV).catch((e) => setMsg(e.message));
  }, []);
  async function toggle(key) {
    const before = v;
    const next = { ...v, [key]: !v[key] };
    setV(next);
    setMsg("");
    try {
      setV(await api.lrs.saveExtras({ [key]: next[key] }));
      setMsg("Saved. New LR shows the ticked boxes.");
    } catch (e) {
      setV(before);
      setMsg(e.message);
    }
  }
  return (
    <section className="bg-surface rounded-xl border border-hairline p-lg space-y-sm">
      <h2 className="text-lg font-semibold text-ink-secondary">New LR extra boxes</h2>
      <p className="text-[13px] text-on-surface-variant">Tick a box to show it on New LR. Untick to hide it.</p>
      {v &&
        [
          ["packing", "Method of Packing"],
          ["seal", "Vehicle Seal No."],
          ["webcam", "Webcam / live camera button (Scan)"],
        ].map(([k, label]) => (
          <label key={k} className="flex items-center gap-3 min-h-11 cursor-pointer">
            <input type="checkbox" className="w-5 h-5 accent-primary" checked={v[k]} onChange={() => toggle(k)} />
            <span className="text-[15px] font-medium text-ink-secondary">{label}</span>
          </label>
        ))}
      {msg && <p className="text-[13px]">{msg}</p>}
    </section>
  );
}
