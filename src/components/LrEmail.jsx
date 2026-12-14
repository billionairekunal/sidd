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
        if (x.canSend && !x.logs.length && ++tries < 4) timer = setTimeout(load, 4000);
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
          <p className="text-on-surface-variant">Email to client: sending…</p>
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
      {d.canSend && last && (
        <button onClick={again} disabled={busy} className="inline-flex items-center gap-1.5 px-md py-1.5 rounded-full border border-hairline font-medium disabled:opacity-50">
          <RefreshCw className={`w-4 h-4 ${busy ? "animate-spin" : ""}`} /> Send again
        </button>
      )}
    </section>
  );
}

// Settings (owner): switch, Gmail + app password, recipients, which clients, test mail, recent sends.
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
    setForm({ from: x.from, clientIds: x.clientIds });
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
    to: d.to,
    clientIds: form.clientIds,
    ...extra,
  });
  const save = (e) => {
    e.preventDefault();
    act("save", () => api.lrMail.save(body(pass.trim() ? { pass } : {})), pass.trim() ? "Saved. Gmail accepted the app password." : "Saved.").then(() => setPass(""));
  };
  const toggle = async () => {
    setSwitchMsg("");
    if (!d.on) {
      const names = d.clients.filter((c) => form.clientIds.includes(c.id)).map((c) => c.name);
      const warn = (m) => (setMsg(""), setSwitchMsg(m));
      if (!d.passSet) return warn("Save the Gmail app password first, then switch ON.");
      if (!d.to.length) return warn("Add at least one email in Send to first, then switch ON.");
      if (!names.length) return warn("Tick at least one client first, then switch ON.");
      const ok = await askConfirm(`Switch ON? From now on every new LR of ${names.join(", ")} is emailed to ${d.to.join(", ")}.`, {
        okLabel: "Switch ON",
        danger: false,
      });
      if (!ok) return;
    }
    act("on", () => api.lrMail.save(body({ on: !d.on })), d.on ? "Switched OFF: no LR emails go out." : "Switched ON.");
  };
  const tick = (id) =>
    setForm((f) => ({ ...f, clientIds: f.clientIds.includes(id) ? f.clientIds.filter((x) => x !== id) : [...f.clientIds, id] }));

  return (
    <section className="bg-surface rounded-xl border border-hairline p-lg space-y-md max-w-2xl" id="lr-email">
      <div className="flex items-start justify-between gap-md flex-wrap">
        <div>
          <h2 className="text-xl font-semibold text-ink-secondary">LR email</h2>
          <p className="text-sm text-on-surface-variant">
            Each new LR of a ticked client is emailed as a PDF. An important edit sends a REVISED copy, a cancel sends a CANCELLED copy.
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
        <Recipients list={d.to} onSave={(to, ok) => act("to", () => api.lrMail.save({ to }), ok, false)} busy={!!busy} />
        <div className="text-sm font-medium">
          Only LRs of these clients (consignor)
          <div className="mt-1 flex flex-wrap gap-sm">
            {d.clients.map((c) => (
              <label key={c.id} className={`px-md py-1.5 rounded-full border cursor-pointer font-normal ${form.clientIds.includes(c.id) ? "bg-primary text-on-primary border-primary" : "border-hairline"}`}>
                <input type="checkbox" className="sr-only" checked={form.clientIds.includes(c.id)} onChange={() => tick(c.id)} />
                {c.name}
              </label>
            ))}
          </div>
        </div>
        <div className="flex flex-wrap gap-sm">
          <button disabled={!!busy} className="px-lg py-sm rounded-full bg-primary text-on-primary font-medium disabled:opacity-50">
            {busy === "save" ? (pass.trim() ? "Checking with Gmail…" : "Saving…") : "Save"}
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

// Who gets the LR emails: each person can be changed or removed, new ones added. Every change saves at once.
function Recipients({ list, onSave, busy }) {
  const [add, setAdd] = useState("");
  const [edit, setEdit] = useState(null); // { i, value }
  const [err, setErr] = useState("");
  const check = (v, skip) => {
    const e = v.trim();
    if (!EMAIL.test(e)) return setErr(`"${e}" is not an email address.`), null;
    if (list.some((x, i) => i !== skip && x.toLowerCase() === e.toLowerCase())) return setErr(`${e} is already on the list.`), null;
    setErr("");
    return e;
  };
  const doAdd = (ev) => {
    ev?.preventDefault();
    const e = check(add);
    if (e) onSave([...list, e], `Added ${e}.`).then((ok) => ok && setAdd(""));
  };
  const doEdit = () => {
    const e = check(edit.value, edit.i);
    if (e) onSave(list.map((x, i) => (i === edit.i ? e : x)), `Changed to ${e}.`).then((ok) => ok && setEdit(null));
  };
  const remove = async (e) => {
    if (await askConfirm(`Remove ${e}? They will stop getting LR emails.`, { okLabel: "Remove" })) onSave(list.filter((x) => x !== e), `Removed ${e}.`);
  };

  return (
    <div className="text-sm">
      <p className="font-medium">Send to ({list.length} {list.length === 1 ? "person" : "people"})</p>
      <ul className="mt-1 divide-y divide-hairline border border-hairline rounded-lg">
        {!list.length && <li className="px-md py-sm text-on-surface-variant">Nobody yet: add an email below.</li>}
        {list.map((e, i) => (
          <li key={e} className="px-md py-1.5 flex items-center gap-sm">
            {edit?.i === i ? (
              <>
                <input
                  autoFocus
                  className="input flex-1 min-w-0"
                  type="email"
                  value={edit.value}
                  onChange={(ev) => setEdit({ i, value: ev.target.value })}
                  onKeyDown={(ev) => (ev.key === "Enter" ? (ev.preventDefault(), doEdit()) : ev.key === "Escape" && setEdit(null))}
                />
                <button type="button" disabled={busy} onClick={doEdit} className="text-primary font-semibold">Save</button>
                <button type="button" onClick={() => (setEdit(null), setErr(""))} className="text-on-surface-variant">Cancel</button>
              </>
            ) : (
              <>
                <Mail className="w-4 h-4 text-on-surface-variant shrink-0" />
                <span className="flex-1 min-w-0 break-all">{e}</span>
                <button type="button" disabled={busy} onClick={() => setEdit({ i, value: e })} className="text-primary font-medium" aria-label={`Edit ${e}`}>
                  <Pencil className="w-4 h-4" />
                </button>
                <button type="button" disabled={busy} onClick={() => remove(e)} className="text-error" aria-label={`Remove ${e}`}>
                  <Trash2 className="w-4 h-4" />
                </button>
              </>
            )}
          </li>
        ))}
      </ul>
      <div className="mt-sm flex gap-sm">
        <input
          className="input flex-1 min-w-0"
          type="email"
          placeholder="Add an email"
          value={add}
          onChange={(ev) => setAdd(ev.target.value)}
          onKeyDown={(ev) => ev.key === "Enter" && doAdd(ev)}
        />
        <button type="button" disabled={busy || !add.trim()} onClick={doAdd} className="inline-flex items-center gap-1 px-md py-sm rounded-full border border-hairline font-medium disabled:opacity-50">
          <Plus className="w-4 h-4" /> Add
        </button>
      </div>
      {err && <p className="text-error text-xs mt-1">{err}</p>}
    </div>
  );
}
