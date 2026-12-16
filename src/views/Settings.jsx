"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { api } from "../lib/api";
import OfficeHeader from "../components/OfficeHeader";
import { askConfirm } from "../components/confirm";
import { useAuth } from "../lib/AuthContext";
import { LrEmailPanel } from "../components/LrEmail";
import { BookingSeriesPanel } from "./TruckBooking";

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
      <OwnerOnly><BookingSeriesPanel /></OwnerOnly>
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

// Owner only: the OpenAI key for the voice note on Add Expense. The saved key is never shown again, only its end.
function AiKeyPanel() {
  const { user } = useAuth();
  const [info, setInfo] = useState(null); // { set, last4, from }
  const [key, setKey] = useState("");
  const [msg, setMsg] = useState("");
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    if (user?.role === "owner") api.aiKey.get().then(setInfo).catch((e) => setMsg(e.message));
  }, [user?.role]);
  if (user?.role !== "owner") return null;

  async function save(e) {
    e.preventDefault();
    setBusy(true);
    setMsg("");
    try {
      setInfo(await api.aiKey.save(key.trim()));
      setKey("");
      setMsg("Saved. Voice notes use this key from now on.");
    } catch (err) {
      setMsg(err.message);
    }
    setBusy(false);
  }

  async function remove() {
    if (!await askConfirm("Remove the AI voice key? The mic on Add Expense stops working until a new key is added.")) return;
    await api.aiKey.remove();
    setInfo(await api.aiKey.get());
    setMsg("Removed.");
  }

  return (
    <section className="bg-surface rounded-xl border border-hairline p-lg space-y-sm max-w-2xl">
      <h2 className="text-xl font-semibold text-ink-secondary">AI voice key (OpenAI)</h2>
      <p className="text-sm text-on-surface-variant">
        Used by the mic on Add Expense (Marathi, Hindi, English). About ₹0.1 per voice note. Get or change a key at
        platform.openai.com → API keys.
      </p>
      <p className="text-sm">
        {info?.set
          ? <>Key in use: <b>sk-…{info.last4}</b>{info.from === "server" ? " (from the server settings)" : ""}</>
          : <b className="text-error">No key yet: the mic won't work.</b>}
      </p>
      <form onSubmit={save} className="flex flex-wrap gap-sm">
        <input
          className="input flex-1 min-w-[240px]"
          type="password"
          autoComplete="off"
          placeholder={info?.set ? "Paste a new key to change it" : "Paste the key (sk-…)"}
          value={key}
          onChange={(e) => setKey(e.target.value)}
        />
        <button disabled={busy || !key.trim()} className="px-lg py-sm rounded-full bg-primary text-on-primary font-medium disabled:opacity-50">
          {busy ? "Checking…" : "Save key"}
        </button>
        {info?.from === "settings" && (
          <button type="button" onClick={remove} className="px-md text-error text-sm">Remove</button>
        )}
      </form>
      {msg && <p className="text-sm text-ink-secondary">{msg}</p>}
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
