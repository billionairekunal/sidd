"use client";

import { useEffect, useState } from "react";
import { Mail, Pencil, Plus, RefreshCw, Trash2 } from "lucide-react";
import { api } from "../lib/api";
import { useAuth } from "../lib/AuthContext";
import { askConfirm } from "./confirm";

const KIND = { new: "LR", revised: "Revised LR", cancelled: "Cancel notice" };
// Stored as UTC 'YYYY-MM-DD HH:MM:SS' → India time.
const when = (t) =>
  new Date(`${String(t).replace(" ", "T")}Z`).toLocaleString("en-IN", { timeZone: "Asia/Kolkata", day: "2-digit", month: "short", hour: "2-digit", minute: "2-digit" });

// LR page (office): "Emailed to … at …", or the error with Send again.
export function LrEmailStatus({ id }) {
  const { user } = useAuth();
  const office = user?.role === "owner" || user?.role === "dispatcher";
  const [d, setD] = useState(null);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState("");

  useEffect(() => {
    if (!office) return;
    let tries = 0;
    let timer;
    const load = () =>
      api.lrMail.log(id).then((x) => {
        setD(x);
        // A new LR is mailed just after it is saved: look again a few times.
        if (x.canSend && x.justMade && !x.logs.length && ++tries < 8) timer = setTimeout(load, 4000);
      }).catch(() => {});
    load();
    return () => clearTimeout(timer);
  }, [id, office]);

  if (!office || !d || (!d.logs.length && !d.canSend)) return null;
  const last = d.logs[0];

  async function again() {
    setBusy(true);
    setMsg("");
    try {
      await api.lrMail.again(id);
      setMsg("Sent.");
    } catch (e) {
      setMsg(e.message);
    }
    setD(await api.lrMail.log(id).catch(() => d));
    setBusy(false);
  }

  return (
    <section className={`rounded-xl border p-md flex flex-wrap items-center gap-md text-sm ${last && !last.ok ? "border-error/40 bg-error/5" : "border-hairline bg-surface"}`}>
      <Mail className="w-5 h-5 text-on-surface-variant" strokeWidth={1.8} />
      <div className="flex-1 min-w-[200px]">
        {!last ? (
          <p className="text-on-surface-variant">{d.justMade ? "LR email: sending…" : "This LR was not emailed."}</p>
        ) : last.ok ? (
          <p><b className="text-[#15803d]">✓ {KIND[last.kind]} emailed</b> to {last.recipients} · {when(last.created_at)}</p>
        ) : (
          <p><b className="text-error">✗ {KIND[last.kind]} not emailed:</b> {last.error}</p>
        )}
        {d.logs.length > 1 && (
          <details className="text-xs text-on-surface-variant mt-1">
            <summary className="cursor-pointer">All emails ({d.logs.length})</summary>
            {d.logs.map((l) => (
              <p key={l.id}>{l.ok ? "✓" : "✗"} {KIND[l.kind]} · {when(l.created_at)}{l.error ? ` · ${l.error}` : ""}</p>
            ))}
          </details>
        )}
        {msg && <p className="text-xs mt-1">{msg}</p>}
      </div>
      {d.canSend && (last || !d.justMade) && (
        <button onClick={again} disabled={busy} className="inline-flex items-center gap-1.5 px-md py-1.5 rounded-full border border-hairline font-medium disabled:opacity-50">
          <RefreshCw className={`w-4 h-4 ${busy ? "animate-spin" : ""}`} /> {last ? "Send again" : "Send now"}
        </button>
      )}
    </section>
  );
}

// Settings (owner): switch, Gmail + app password, the people and which LRs each one gets, test mail, recent sends.
export function LrEmailPanel() {
  const { user } = useAuth();
  const [d, setD] = useState(null);
  const [form, setForm] = useState(null);
  const [pass, setPass] = useState("");
  const [msg, setMsg] = useState("");
  const [busy, setBusy] = useState("");
  const [switchMsg, setSwitchMsg] = useState(""); // why it can't switch on yet, shown under the switch

  const take = (x) => {
    setD(x);
    setForm({ from: x.from });
  };
  useEffect(() => {
    if (user?.role === "owner") api.lrMail.get().then(take).catch((e) => setMsg(e.message));
  }, [user?.role]);
  if (user?.role !== "owner" || !form) return msg ? <p className="text-error text-sm">{msg}</p> : null;

  // reset = false keeps what is typed in the other boxes (only the saved list changes).
  async function act(name, fn, ok, reset = true) {
    setBusy(name);
    setMsg("");
    try {
      const x = await fn();
      if (x?.clients) reset ? take(x) : setD(x);
      setMsg(typeof ok === "function" ? ok(x) : ok);
      setBusy("");
      return true;
    } catch (e) {
      setMsg(e.message);
    }
    setBusy("");
    return false;
  }
  const body = (extra = {}) => ({
    from: form.from,
    ...extra,
  });
  const save = (e) => {
    e.preventDefault();
    act("save", () => api.lrMail.save(body(pass.trim() ? { pass } : {})), pass.trim() ? "Saved. Gmail accepted the app password." : "Saved.").then(() => setPass(""));
  };
  const toggle = async () => {
    setSwitchMsg("");
    if (!d.on) {
      const warn = (m) => (setMsg(""), setSwitchMsg(m));
      if (!d.passSet) return warn("Save the Gmail app password first, then switch ON.");
      if (!d.people.length) return warn("Add at least one person first, then switch ON.");
      const ok = await askConfirm(`Switch ON? From now on new LRs are emailed by themselves to ${d.people.map((p) => p.email).join(", ")}, each as chosen below.`, {
        okLabel: "Switch ON",
        danger: false,
      });
      if (!ok) return;
    }
    act("on", () => api.lrMail.save(body({ on: !d.on })), d.on ? "Switched OFF: no LR emails go out." : "Switched ON.");
  };

  return (
    <section className="bg-surface rounded-xl border border-hairline p-lg space-y-md max-w-2xl" id="lr-email">
      <div className="flex items-start justify-between gap-md flex-wrap">
        <div>
          <h2 className="text-xl font-semibold text-ink-secondary">LR email</h2>
          <p className="text-sm text-on-surface-variant">
            Each new LR is emailed as a PDF, by itself, to the people you choose. An important edit sends a REVISED copy, a cancel sends a CANCELLED copy.
          </p>
        </div>
        <button
          onClick={toggle}
          disabled={!!busy}
          className={`px-lg py-sm rounded-full font-semibold text-sm ${d.on ? "bg-[#15803d] text-white" : "bg-surface-container text-ink-secondary border border-hairline"}`}
        >
          {d.on ? "ON · tap to switch off" : "OFF · tap to switch on"}
        </button>
      </div>
      {switchMsg && <p className="text-sm font-medium text-error">{switchMsg}</p>}
      {!d.on && <p className="text-xs text-on-surface-variant">While OFF nothing is emailed: safe for demos and practice LRs.</p>}

      <form onSubmit={save} className="space-y-md">
        <label className="block text-sm font-medium">
          Send from (Gmail)
          <input className="input w-full mt-1" type="email" placeholder="name@gmail.com" value={form.from} onChange={(e) => setForm({ ...form, from: e.target.value })} />
        </label>
        <label className="block text-sm font-medium">
          Gmail app password {d.passSet && <span className="text-[#15803d]">· saved ✓</span>}
          <input
            className="input w-full mt-1"
            type="password"
            autoComplete="new-password"
            placeholder={d.passSet ? "Paste a new one only to change it" : "16 letters, e.g. abcd efgh ijkl mnop"}
            value={pass}
            onChange={(e) => setPass(e.target.value)}
          />
          <span className="block text-xs text-on-surface-variant font-normal mt-1">
            Make it at myaccount.google.com/apppasswords (signed in as the Gmail above; 2-Step Verification must be on). It is
            checked with Gmail, stored on the server and never shown again.
          </span>
        </label>
        <People list={d.people} clients={d.clients} onSave={(people, ok) => act("to", () => api.lrMail.save({ people }), ok, false)} busy={!!busy} />
        <div className="flex flex-wrap gap-sm">
          <button disabled={!!busy} className="px-lg py-sm rounded-full bg-primary text-on-primary font-medium disabled:opacity-50">
            {busy === "save" ? (pass.trim() ? "Checking with Gmail…" : "Saving…") : "Save Gmail"}
          </button>
          {d.passSet && (
            <button type="button" disabled={!!busy} onClick={() => act("test", api.lrMail.test, (x) => `Test PDF of LR ${x.lr_no} sent to ${x.sentTo}. Check that inbox.`)} className="px-lg py-sm rounded-full border border-hairline font-medium disabled:opacity-50">
              {busy === "test" ? "Sending…" : "Send test to our Gmail"}
            </button>
          )}
          {d.passSet && (
            <button
              type="button"
              disabled={!!busy}
              onClick={async () => (await askConfirm("Remove the app password? LR email switches OFF.", { okLabel: "Remove" })) && act("rm", api.lrMail.removePass, "Removed. LR email is OFF.")}
              className="px-md text-error text-sm"
            >
              Remove password
            </button>
          )}
        </div>
      </form>
      {msg && <p className="text-sm text-ink-secondary">{msg}</p>}

      {d.logs.length > 0 && (
        <details className="text-sm">
          <summary className="cursor-pointer font-medium">Recent emails</summary>
          <ul className="mt-1 space-y-0.5 text-xs">
            {d.logs.map((l) => (
              <li key={l.id}>
                {l.ok ? "✓" : "✗"} <a className="text-primary" href={`/lrs/${l.lr_id}`}>{l.lr_no}</a> · {KIND[l.kind]} · {when(l.created_at)}
                {l.error ? ` · ${l.error}` : ""}
              </li>
            ))}
          </ul>
        </details>
      )}
    </section>
  );
}

const EMAIL = /^[^\s@<>,;"]+@[^\s@<>,;"]+\.[a-z]{2,}$/i;

// Who gets what: each person has "All LRs" or some clients, and / or the Truck Booking emails. Every change saves at once.
function People({ list, clients, onSave, busy }) {
  const [edit, setEdit] = useState(null); // { i, email, all, clientIds, om, books }; i = list.length for a new person
  const [err, setErr] = useState("");
  const name = (id) => clients.find((c) => c.id === id)?.name;
  const gets = (p) => [p.all ? "All LRs" : [...p.clientIds.map(name).filter(Boolean), p.om && "Om Logistic LRs"].filter(Boolean).join(", "), p.coil && "Coil LRs", p.books && "Truck booking emails"].filter(Boolean).join(" · ");
  const open = (i, p) => (setErr(""), setEdit({ i, ...p }));

  const save = () => {
    const email = edit.email.trim();
    if (!EMAIL.test(email)) return setErr(`"${email}" is not an email address.`);
    if (list.some((x, i) => i !== edit.i && x.email.toLowerCase() === email.toLowerCase())) return setErr(`${email} is already on the list.`);
    if (!edit.all && !edit.clientIds.length && !edit.om && !edit.coil && !edit.books) return setErr("Choose at least one: which LRs should this person get?");
    setErr("");
    const p = { email, all: edit.all, clientIds: edit.all ? [] : edit.clientIds, om: !edit.all && !!edit.om, coil: !!edit.coil, books: edit.books };
    const next = [...list];
    next[edit.i] = p;
    onSave(next, `Saved: ${email} gets ${gets(p)}.`).then((ok) => ok && setEdit(null));
  };
  const remove = async (p) => {
    if (await askConfirm(`Remove ${p.email}? They will stop getting these emails.`, { okLabel: "Remove" }))
      onSave(list.filter((x) => x !== p), `Removed ${p.email}.`).then((ok) => ok && setEdit(null));
  };
  const chip = (on, label, onClick, key) => (
    <button type="button" key={key} aria-pressed={on} onClick={onClick} className={`px-md py-1.5 rounded-full border ${on ? "bg-primary text-on-primary border-primary" : "border-hairline bg-surface"}`}>
      {on && "✓ "}{label}
    </button>
  );

  const editor = edit && (
    <div className="p-md space-y-md bg-surface-container rounded-lg">
      <input
        autoFocus
        className="input w-full"
        type="email"
        aria-label="Email address"
        placeholder="name@company.com"
        value={edit.email}
        onChange={(e) => setEdit({ ...edit, email: e.target.value })}
        onKeyDown={(e) => e.key === "Enter" && (e.preventDefault(), save())}
      />
      <div>
        <p className="font-medium">Which LRs should they get?</p>
        <div className="mt-1 flex flex-wrap gap-sm">{chip(!!edit.coil, "Coil LRs too (C numbers)", () => setEdit({ ...edit, coil: !edit.coil }))}</div>
        <div className="mt-1 flex flex-wrap gap-sm">{chip(edit.all, "All LRs (every company)", () => setEdit({ ...edit, all: !edit.all }))}</div>
        {!edit.all && (
          <>
            <p className="mt-sm text-xs text-on-surface-variant">or only the LRs of the Om Logistic login (T numbers):</p>
            <div className="mt-1">{chip(!!edit.om, "Only Om Logistic LRs", () => setEdit({ ...edit, om: !edit.om }))}</div>
            <p className="mt-sm text-xs text-on-surface-variant">or only LRs of these companies (consignor):</p>
            <div className="mt-1 flex flex-wrap gap-sm">
              {clients.map((c) => {
                const on = edit.clientIds.includes(c.id);
                return chip(on, c.name, () => setEdit({ ...edit, clientIds: on ? edit.clientIds.filter((x) => x !== c.id) : [...edit.clientIds, c.id] }), c.id);
              })}
            </div>
          </>
        )}
      </div>
      <div>
        <p className="font-medium">Truck booking too?</p>
        <div className="mt-1">{chip(edit.books, "Truck booking emails", () => setEdit({ ...edit, books: !edit.books }))}</div>
      </div>
      {err && <p className="text-error font-medium">{err}</p>}
      <div className="flex gap-md items-center">
        <button type="button" disabled={busy} onClick={save} className="px-lg py-sm rounded-full bg-primary text-on-primary font-medium disabled:opacity-50">Save person</button>
        <button type="button" onClick={() => setEdit(null)} className="text-on-surface-variant">Cancel</button>
      </div>
    </div>
  );

  return (
    <div className="text-sm">
      <p className="font-medium">Who gets the emails ({list.length} {list.length === 1 ? "person" : "people"})</p>
      <ul className="mt-1 divide-y divide-hairline border border-hairline rounded-lg">
        {!list.length && <li className="px-md py-sm text-on-surface-variant">Nobody yet: add a person below.</li>}
        {list.map((p, i) => (
          <li key={p.email}>
            {edit?.i === i ? editor : (
              <div className="px-md py-sm flex items-center gap-sm">
                <Mail className="w-4 h-4 text-on-surface-variant shrink-0" />
                <div className="flex-1 min-w-0">
                  <p className="break-all font-medium">{p.email}</p>
                  <p className={`text-xs ${gets(p) ? "text-on-surface-variant" : "text-error"}`}>{gets(p) || "Gets nothing: tap the pencil and choose"}</p>
                </div>
                <button type="button" disabled={busy} onClick={() => open(i, p)} className="p-sm text-primary" aria-label={`Change ${p.email}`}>
                  <Pencil className="w-4 h-4" />
                </button>
                <button type="button" disabled={busy} onClick={() => remove(p)} className="p-sm text-error" aria-label={`Remove ${p.email}`}>
                  <Trash2 className="w-4 h-4" />
                </button>
              </div>
            )}
          </li>
        ))}
      </ul>
      <div className="mt-sm">
        {edit?.i === list.length ? editor : (
          <button type="button" disabled={busy} onClick={() => open(list.length, { email: "", all: false, clientIds: [], om: false, coil: false, books: false })} className="inline-flex items-center gap-1 px-md py-sm rounded-full border border-hairline font-medium disabled:opacity-50">
            <Plus className="w-4 h-4" /> Add person
          </button>
        )}
      </div>
    </div>
  );
}
