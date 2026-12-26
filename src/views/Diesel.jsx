"use client";

import { useEffect, useState } from "react";
import { ChevronLeft, ChevronRight, Plus } from "lucide-react";
import { api } from "../lib/api";
import Skeleton from "../components/Skeleton";
import { fuelQty, isCng, oddPrice, savingAmount } from "../lib/diesel";
import { rupees } from "../lib/expenses";
import { compressPhoto } from "../lib/image";
import { fmtDate, todayIST } from "../lib/papers";
import { askConfirm } from "../components/confirm";
import { DieselBar, litres } from "../components/DieselCard";
import LogPhoto from "../components/LogPhoto";
import OfficeHeader from "../components/OfficeHeader";
import { Modal, Plate } from "./Fleet";
import { monthLabel } from "../lib/payroll";
import { shiftMonth } from "./MyAttendance";
import { Norms, PayDialog } from "./Payroll";

const officePhoto = (_kind, id) => api.diesel.photo(id);
const small = "h-10 px-3 rounded-lg border border-hairline bg-white text-[13px] font-semibold text-ink-secondary";
const primary = "h-11 px-5 rounded-lg bg-primary text-white text-[14px] font-semibold disabled:opacity-50";
const digits = (s) => s.replace(/[^\d.]/g, "");

// Office: diesel of every round trip. Running → finish (saved litres × rate) → pay the driver.
export default function Diesel() {
  const [tab, setTab] = useState("trips");
  const [data, setData] = useState(null);
  const [error, setError] = useState("");
  const [box, setBox] = useState(null); // { kind, t | r } of the open dialog
  const load = () => api.diesel.list().then(setData).catch((e) => setError(e.message));
  useEffect(() => {
    if (tab === "trips") load();
  }, [tab]);

  async function run(fn) {
    setError("");
    try {
      await fn();
    } catch (e) {
      setError(e.message);
    }
    load();
  }
  const act = (t, action, more) => api.diesel.act({ lr_id: t.id, action, ...more });
  const close = () => setBox(null);
  const done = () => {
    close();
    setError("");
    load();
  };

  const running = data?.trips.filter((t) => !t.closed).reverse() || [];
  const toPay = data?.trips.filter((t) => t.closed && t.row.amount > 0 && !t.row.paid_on) || [];
  const settled = data?.trips.filter((t) => t.closed && !toPay.includes(t)).reverse() || [];

  return (
    <div className="flex-1 flex flex-col min-w-0">
      <OfficeHeader />
      <div className="p-4 md:px-xxl md:py-xl space-y-5">
        <header>
          <h1 className="text-[26px] font-bold text-ink-secondary">Diesel</h1>
          <p className="text-[14px] text-ink-mute">Diesel given per round trip. Receipts are taken off, and the driver is paid for what is saved.</p>
        </header>
        <nav className="flex gap-6 border-b border-hairline">
          {[["trips", "Trips"], ["list", "Trip list"], ["cng", "CNG"]].map(([k, label]) => (
            <button key={k} onClick={() => setTab(k)} aria-pressed={tab === k} className={`h-11 -mb-px border-b-2 text-[14.5px] font-semibold ${tab === k ? "border-primary text-ink-secondary" : "border-transparent text-ink-mute"}`}>{label}</button>
          ))}
        </nav>
        {error && <p className="text-error text-sm">{error}</p>}

        {tab === "list" ? (
          <Norms />
        ) : tab === "cng" ? (
          <Cng />
        ) : !data ? (
          !error && <Skeleton />
        ) : (
          <div className="space-y-7 max-w-3xl">
            {toPay.length > 0 && (
              <Section title={`To pay (${rupees(toPay.reduce((s, t) => s + t.row.amount, 0))})`}>
                {toPay.map((t) => (
                  <Card key={t.id} t={t}>
                    <button onClick={() => setBox({ kind: "pay", t })} className={`${primary} !bg-emerald-600`}>Pay {rupees(t.row.amount)}</button>
                    <button onClick={() => run(() => act(t, "reopen"))} className={small}>Open again</button>
                  </Card>
                ))}
              </Section>
            )}

            <Section title={`Running (${running.length})`} right={<button onClick={() => setBox({ kind: "give" })} className={`${small} inline-flex items-center gap-1.5`}><Plus className="w-4 h-4" /> Give diesel to another LR</button>}>
              {!running.length && <Empty>No running trips. A line LR to a place in the Trip list comes here by itself.</Empty>}
              {running.map((t) => (
                <Card key={t.id} t={t} onEdit={(r) => setBox({ kind: "edit", r })}>
                  <button onClick={() => setBox({ kind: "finish", t })} className={primary}>Finish trip</button>
                  <button onClick={() => setBox({ kind: "add", t })} className={small}>Add diesel</button>
                  <button onClick={() => setBox({ kind: "set", t })} className={small}>Change litres</button>
                </Card>
              ))}
            </Section>

            {data.loose.length > 0 && (
              <Section title={`Receipts on no trip (${data.loose.length})`}>
                <ul className="bg-white rounded-xl border border-hairline px-4 divide-y divide-hairline">
                  {data.loose.map((r) => (
                    <li key={r.id} className="py-3 flex flex-wrap items-center gap-3">
                      <Plate no={r.vehicle_no} small />
                      <ReceiptText r={r} />
                      <LogPhotoIf r={r} />
                      {running.filter((t) => t.vehicle_id === r.vehicle_id).map((t) => (
                        <button key={t.id} onClick={() => run(() => api.diesel.receipt({ id: r.id, lr_id: t.id }))} disabled={!r.litres} className={`${small} disabled:opacity-50`}>Add to {t.to_location} trip</button>
                      ))}
                      <button onClick={() => setBox({ kind: "edit", r })} className={small}>Edit litres</button>
                    </li>
                  ))}
                </ul>
              </Section>
            )}

            {settled.length > 0 && (
              <Section title="Done (last 60 days)">
                {settled.map((t) => (
                  <Card key={t.id} t={t}>
                    {t.row.paid_on ? (
                      <button onClick={async () => (await askConfirm(`Undo this payment of ${rupees(t.row.amount)}? It is also removed from Expenses.`, { okLabel: "Undo payment" })) && run(() => act(t, "undo"))} className={small}>Undo payment</button>
                    ) : (
                      <button onClick={() => run(() => act(t, "reopen"))} className={small}>Open again</button>
                    )}
                  </Card>
                ))}
              </Section>
            )}
          </div>
        )}

        {box?.kind === "finish" && <Finish t={box.t} rate={data.rate} onClose={close} onSave={(rate) => act(box.t, "finish", { rate, used: box.t.used, litres: box.t.litres }).then(done)} />}
        {box?.kind === "set" && <SetLitres t={box.t} onClose={close} onSave={(n) => act(box.t, "set", { litres: n }).then(done)} />}
        {box?.kind === "give" && <Give lrs={data.lrs} onClose={close} onSave={(id, n) => api.diesel.act({ lr_id: id, action: "set", litres: n }).then(done)} />}
        {box?.kind === "add" && <AddDiesel t={box.t} onClose={close} onDone={done} />}
        {box?.kind === "edit" && <EditReceipt r={box.r} onClose={close} onSave={(body) => api.diesel.receipt({ id: box.r.id, ...body }).then(done)} />}
        {box?.kind === "pay" && (
          <PayDialog title={`Pay ${box.t.driver}`} amount={box.t.row.amount} onClose={close} onConfirm={(p) => act(box.t, "pay", p).then(done)} />
        )}
      </div>
    </div>
  );
}

const Section = ({ title, right, children }) => (
  <section className="space-y-3">
    <div className="flex flex-wrap items-center justify-between gap-2">
      <h2 className="text-[16px] font-bold text-ink-secondary">{title}</h2>
      {right}
    </div>
    {children}
  </section>
);
const Empty = ({ children }) => <p className="rounded-lg border border-dashed border-hairline bg-white py-6 px-4 text-center text-[13px] text-ink-mute">{children}</p>;
const LogPhotoIf = ({ r }) => (r.has_photo ? <LogPhoto kind="fuel" id={r.id} load={officePhoto} label="Receipt" /> : null);

function ReceiptText({ r }) {
  return (
    <div className="flex-1 min-w-[150px]">
      <p className="text-[14.5px] font-semibold text-ink-secondary">{r.litres ? fuelQty(r) : "Litres not written"}{r.amount > 0 && ` · ${rupees(r.amount)}`}</p>
      <p className="text-[12.5px] text-ink-mute">{fmtDate(r.logged_date)}{r.driver && ` · ${r.driver}`}{r.station_name && ` · ${r.station_name}`}</p>
      {oddPrice(r) && <p className="text-[12.5px] font-semibold text-[#b45309]">₹{Math.round(r.amount / r.litres)} per {isCng(r) ? "kg" : "litre"}. Check the receipt</p>}
    </div>
  );
}

function Card({ t, onEdit, children }) {
  return (
    <div className="bg-white rounded-xl border border-hairline p-4">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="text-[15.5px] font-bold text-ink-secondary">{t.to_location} · {t.driver || "No driver"}</p>
          <div className="mt-1 flex flex-wrap items-center gap-2 text-[12.5px] text-ink-mute">
            <Plate no={t.vehicle_no} small /> LR {t.lr_no} · {fmtDate(t.lr_date)}
          </div>
        </div>
        <p className="text-right shrink-0">
          <span className={`block text-[22px] font-extrabold leading-tight ${t.left < 0 ? "text-[#b91c1c]" : "text-ink-secondary"}`}>{litres(Math.abs(t.left))}</span>
          <span className="block text-[12.5px] text-ink-mute">{t.left < 0 ? "extra used" : t.closed ? "saved" : "left"}</span>
        </p>
      </div>
      <div className="mt-3"><DieselBar t={t} /></div>
      <p className="mt-1.5 text-[13px] text-[#46525c]">
        Given {litres(t.litres)} · used {litres(t.used)}
        {t.row?.amount > 0 && ` · ${rupees(t.row.amount)} at ₹${t.row.rate} per litre`}
        {t.row?.paid_on && <span className="font-semibold text-emerald-700"> · Paid {fmtDate(t.row.paid_on)}</span>}
      </p>
      {t.receipts.length > 0 && (
        <details className="mt-2" open={!t.closed}>
          <summary className="cursor-pointer py-1 text-[13px] font-semibold text-ink-secondary">{t.receipts.length} receipt{t.receipts.length > 1 && "s"}</summary>
          <ul className="divide-y divide-hairline">
            {t.receipts.map((r) => (
              <li key={r.id} className="py-2.5 flex flex-wrap items-center gap-2">
                <ReceiptText r={r} />
                <LogPhotoIf r={r} />
                {onEdit && <button onClick={() => onEdit(r)} className={small}>Edit</button>}
              </li>
            ))}
          </ul>
        </details>
      )}
      <div className="mt-3 pt-3 border-t border-hairline flex flex-wrap gap-2">{children}</div>
    </div>
  );
}

// Small form in a popup: shows the server's message and keeps what was typed.
function Form({ title, onClose, onSubmit, label, disabled, children }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  async function go(e) {
    e.preventDefault();
    setBusy(true);
    setError("");
    try {
      await onSubmit();
    } catch (err) {
      setError(err.message);
      setBusy(false);
    }
  }
  return (
    <Modal title={title} onClose={onClose}>
      <form onSubmit={go} className="space-y-4">
        {children}
        {error && <p className="text-error text-sm">{error}</p>}
        <button disabled={busy || disabled} className={`${primary} w-full !h-12`}>{busy ? "Saving…" : label}</button>
      </form>
    </Modal>
  );
}
const Field = ({ label, children }) => (
  <label className="block">
    <span className="block text-[13px] font-semibold text-ink-secondary mb-1">{label}</span>
    {children}
  </label>
);
const Num = ({ value, onChange, ...p }) => <input inputMode="decimal" className="input" value={value} onChange={(e) => onChange(digits(e.target.value))} placeholder="0" {...p} />;

function Finish({ t, rate: last, onClose, onSave }) {
  const [rate, setRate] = useState(last ? String(last) : "");
  const amount = savingAmount(t.left, rate);
  const saved = t.left > 0;
  return (
    <Form title={`Finish ${t.to_location} trip`} onClose={onClose} onSubmit={() => onSave(Number(rate) || 0)} disabled={!t.used || (saved && !(Number(rate) > 0))} label={!t.used ? "Add the diesel receipts first" : saved ? `Finish, ${rupees(amount)} to pay` : "Finish trip"}>
      <dl className="text-[14.5px] text-[#46525c] space-y-1.5">
        {[["Diesel given", litres(t.litres)], [`Diesel used (${t.receipts.length} receipt${t.receipts.length === 1 ? "" : "s"})`, `− ${litres(t.used)}`]].map(([k, v]) => (
          <div key={k} className="flex justify-between"><dt>{k}</dt><dd>{v}</dd></div>
        ))}
        <div className={`flex justify-between pt-2 border-t border-hairline font-bold text-[16px] ${t.left < 0 ? "text-[#b91c1c]" : "text-ink-secondary"}`}><dt>{t.left < 0 ? "Extra used" : "Saved"}</dt><dd>{litres(Math.abs(t.left))}</dd></div>
      </dl>
      {saved ? (
        <>
          <Field label="Rate per litre (₹)"><Num value={rate} onChange={setRate} placeholder="Example: 90" /></Field>
          <p className="rounded-lg bg-emerald-50 border border-emerald-200 px-3 py-2.5 text-[14px] text-emerald-900">{t.driver || "Driver"} gets <b>{rupees(amount)}</b></p>
        </>
      ) : (
        <p className="text-[13.5px] text-ink-mute">No saving on this trip, so nothing to pay.</p>
      )}
      <p className="rounded-lg bg-[#fffbec] border border-[#f3df9c] px-3 py-2 text-[13px] text-[#854d0e]">First check that the truck is back and every pump bill is added. A missing bill looks like saved diesel.</p>
    </Form>
  );
}

function SetLitres({ t, onClose, onSave }) {
  const [n, setN] = useState(String(t.litres));
  return (
    <Form title={`Diesel for ${t.to_location} trip`} onClose={onClose} onSubmit={() => onSave(n)} disabled={n === ""} label="Save">
      <Field label="Litres given for this round trip"><Num value={n} onChange={setN} autoFocus /></Field>
      <p className="text-[13px] text-ink-mute">Only this trip changes. Write 0 to take this LR off the diesel list.</p>
    </Form>
  );
}

function Give({ lrs, onClose, onSave }) {
  const [id, setId] = useState("");
  const [n, setN] = useState("");
  return (
    <Form title="Give diesel to an LR" onClose={onClose} onSubmit={() => onSave(Number(id), n)} disabled={!id || !(Number(n) > 0)} label="Save">
      <Field label="LR (line trips not in the trip list)">
        <select className="input" value={id} onChange={(e) => setId(e.target.value)}>
          <option value="">Choose</option>
          {lrs.map((l) => <option key={l.id} value={l.id}>{l.lr_no} · {l.to_location} · {l.vehicle_no}</option>)}
        </select>
      </Field>
      <Field label="Diesel for the round trip (litres)"><Num value={n} onChange={setN} /></Field>
    </Form>
  );
}

function AddDiesel({ t, onClose, onDone }) {
  const [f, setF] = useState(() => ({ client_id: crypto.randomUUID(), litres: "", amount: "", station_name: "", logged_date: todayIST(), photo: null }));
  const [error, setError] = useState("");
  const set = (k) => (v) => setF((x) => ({ ...x, [k]: v }));
  return (
    <Form title={`Add diesel to ${t.to_location} trip`} onClose={onClose} onSubmit={() => api.diesel.receipt({ ...f, litres: Number(f.litres), lr_id: t.id }).then(onDone)} disabled={!(Number(f.litres) > 0)} label={`Add ${litres(f.litres)}`}>
      <div className="grid grid-cols-2 gap-3">
        <Field label="Litres"><Num value={f.litres} onChange={set("litres")} autoFocus /></Field>
        <Field label="Amount (₹)"><Num value={f.amount} onChange={set("amount")} /></Field>
      </div>
      <Field label="Date"><input type="date" max={todayIST()} className="input" value={f.logged_date} onChange={(e) => set("logged_date")(e.target.value)} required /></Field>
      <Field label="Pump or note"><input className="input" value={f.station_name} onChange={(e) => set("station_name")(e.target.value)} placeholder="Example: credit pump bill" /></Field>
      <Field label="Bill photo (if you have it)">
        <input type="file" accept="image/*" className="block w-full text-[13px]" onChange={(e) => {
          const file = e.target.files[0];
          setError("");
          if (file) compressPhoto(file).then(set("photo")).catch((err) => setError(err.message));
          else set("photo")(null);
        }} />
      </Field>
      {error && <p className="text-error text-sm">{error}</p>}
    </Form>
  );
}

// CNG receipts of a month: each truck's kg and money, then every receipt.
function Cng() {
  const [month, setMonth] = useState(todayIST().slice(0, 7));
  const [rows, setRows] = useState(null);
  const [error, setError] = useState("");
  const [edit, setEdit] = useState(null);
  const load = () => api.diesel.cng(month).then((d) => (setRows(d), setError(""))).catch((e) => setError(e.message));
  useEffect(() => {
    setRows(null);
    load();
  }, [month]);
  const trucks = Object.values(
    (rows || []).reduce((m, r) => {
      const t = (m[r.vehicle_id] ??= { no: r.vehicle_no, fuel_type: "CNG", litres: 0, amount: 0, n: 0 });
      t.litres += r.litres || 0;
      t.amount += r.amount || 0;
      t.n++;
      return m;
    }, {})
  ).sort((a, b) => b.amount - a.amount);
  const arrow = "w-11 h-11 rounded-lg border border-hairline bg-white flex items-center justify-center text-ink-secondary disabled:opacity-40";
  return (
    <div className="space-y-6 max-w-3xl">
      <div className="flex items-center gap-3">
        <button onClick={() => setMonth(shiftMonth(month, -1))} aria-label="Month before" className={arrow}><ChevronLeft className="w-5 h-5" /></button>
        <p className="min-w-[150px] text-center text-[16px] font-bold text-ink-secondary">{monthLabel(month)}</p>
        <button onClick={() => setMonth(shiftMonth(month, 1))} disabled={month >= todayIST().slice(0, 7)} aria-label="Month after" className={arrow}><ChevronRight className="w-5 h-5" /></button>
      </div>
      {error && <p className="text-error text-sm">{error}</p>}
      {!rows ? (
        !error && <Skeleton />
      ) : !rows.length ? (
        <Empty>No CNG receipts in this month. The driver of a CNG truck sends them from his Home: CNG Receipt.</Empty>
      ) : (
        <>
          <Section title={`Total: ${rupees(trucks.reduce((s, t) => s + t.amount, 0))}`}>
            <div className="grid sm:grid-cols-2 gap-3">
              {trucks.map((t) => (
                <div key={t.no} className="bg-white rounded-xl border border-hairline p-4">
                  <Plate no={t.no} small />
                  <p className="mt-2 text-[22px] font-extrabold text-ink-secondary">{rupees(t.amount)}</p>
                  <p className="text-[13.5px] text-ink-mute">{fuelQty(t)} · {t.n} receipt{t.n === 1 ? "" : "s"}</p>
                </div>
              ))}
            </div>
          </Section>
          <Section title="Receipts">
            <ul className="bg-white rounded-xl border border-hairline px-4 divide-y divide-hairline">
              {rows.map((r) => (
                <li key={r.id} className="py-3 flex flex-wrap items-center gap-3">
                  <Plate no={r.vehicle_no} small />
                  <ReceiptText r={r} />
                  <LogPhotoIf r={r} />
                  <button onClick={() => setEdit(r)} className={small}>Correct</button>
                </li>
              ))}
            </ul>
          </Section>
        </>
      )}
      {edit && <EditReceipt r={edit} onClose={() => setEdit(null)} onSave={(body) => api.diesel.receipt({ id: edit.id, ...body }).then(() => (setEdit(null), load()))} />}
    </div>
  );
}

function EditReceipt({ r, onClose, onSave }) {
  const [n, setN] = useState(r.litres ? String(r.litres) : "");
  const [rs, setRs] = useState(r.amount ? String(r.amount) : "");
  const [error, setError] = useState("");
  return (
    <Form title="Correct receipt" onClose={onClose} onSubmit={() => onSave({ litres: Number(n), ...(isCng(r) && { amount: Number(rs) }) })} disabled={!(Number(n) > 0) || (isCng(r) && !(Number(rs) > 0))} label="Save">
      <ReceiptText r={r} />
      <LogPhotoIf r={r} />
      <Field label={`${isCng(r) ? "Kg" : "Litres"} on the receipt`}><Num value={n} onChange={setN} autoFocus /></Field>
      {isCng(r) && <Field label="Amount (₹)"><Num value={rs} onChange={setRs} /></Field>}
      {error && <p className="text-error text-sm">{error}</p>}
      {r.lr_id && <button type="button" onClick={() => onSave({ lr_id: null }).catch((e) => setError(e.message))} className="h-10 text-[13.5px] font-semibold text-error">Take off this trip</button>}
    </Form>
  );
}
