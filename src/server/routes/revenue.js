import { db, withTransaction } from "../db.js";
import { route } from "../auth.js";
import { askOpenAI } from "../openai.js";
import { askGemini } from "./scan.js";
import { aiSettings, noteProblem } from "./voice.js";
import { MAX_CHARS, MAX_FILES, PROMPT, SCHEMA, checkPayment, cleanPayment, companyKey, sameCompany } from "../../lib/revenue.js";

// Revenue: payments companies made to us, read from their paper (PDF or photos). Rules and the AI's question: src/lib/revenue.js.
const OFFICE = { roles: ["owner", "dispatcher"] };
const MAGIC = { "application/pdf": "JVBERi0", "image/jpeg": "/9j/", "image/png": "iVBORw0KGgo", "image/webp": "UklGR" }; // first letters of such a file in base64
const today = () => new Date(Date.now() + 5.5 * 3600e3).toISOString().slice(0, 10); // India
const dmy = (d) => d.split("-").reverse().join("/");

// → error text or null
function badFiles(files) {
  if (!Array.isArray(files) || !files.length) return "Choose a PDF or photo first.";
  if (files.length > MAX_FILES) return `Only ${MAX_FILES} photos for one payment.`;
  if (files.reduce((n, f) => n + String(f?.data || "").length, 0) > MAX_CHARS) return "This file is too big (limit 3 MB).";
  const ok = (f) => typeof f?.data === "string" && MAGIC[f.mimeType] && f.data.startsWith(MAGIC[f.mimeType]) && /^[A-Za-z0-9+/]+=*$/.test(f.data);
  return files.every(ok) ? null : "Only PDF, JPG, PNG or WebP files can be added.";
}

const companies = async () => (await db.prepare("SELECT name FROM clients UNION SELECT company FROM revenue").all()).map((r) => r.name);

// What we already have of this payment: same payment number, or bills that another payment of this company already paid.
async function already(p) {
  const key = companyKey(p.company);
  const [same, twin, paid] = await Promise.all([
    p.adviceNo ? db.prepare("SELECT id, pay_date FROM revenue WHERE company_key = ? AND upper(advice_no) = upper(?)").get(key, p.adviceNo) : null,
    db.prepare("SELECT id FROM revenue WHERE company_key = ? AND pay_date = ? AND amount = ? AND (advice_no IS NULL OR ?::text IS NULL)").get(key, p.payDate, p.amount || 0, p.adviceNo || null),
    db.prepare("SELECT b.bill_no, r.pay_date FROM revenue_bills b JOIN revenue r ON r.id = b.revenue_id WHERE r.company_key = ? AND upper(b.bill_no) = ANY(?::text[]) ORDER BY b.id LIMIT 5")
      .all(key, p.bills.map((b) => b.billNo.toUpperCase()).filter(Boolean)),
  ]);
  const doubts = paid.map((b) => `Bill ${b.bill_no} was already paid on ${dmy(b.pay_date)}`);
  if (twin) doubts.unshift("A payment of this company with the same date and amount is already added");
  return { added: same ? same.pay_date : null, doubts };
}

// POST { files: [{ data, mimeType }] } → { payments }. Saves nothing: the office looks first.
export const read = route(OFFICE, async (req, res) => {
  const { files } = req.body || {};
  const bad = badFiles(files);
  if (bad) return res.status(400).json({ error: bad });
  const clean = (raw) => ({ isPayment: raw.isPayment !== false, payments: merge((Array.isArray(raw.payments) ? raw.payments : []).map(cleanPayment)) });
  // Good = the bills make the total. When they don't, the other AI reads it too.
  const good = (r) => r.isPayment && r.payments.length > 0 && r.payments.every((p) => { const c = checkPayment(p, today()); return !c.missing.length && !c.doubts.length; });
  const { key, ai, problem: old } = await aiSettings();
  let openaiFault = null;
  const openai = async () => {
    const { raw, problem } = await askOpenAI({ key, files: files.map((f) => ({ image: f.data, mimeType: f.mimeType })), prompt: PROMPT, schema: SCHEMA, signal: AbortSignal.timeout(75_000), maxTokens: 20_000 });
    if (raw) {
      if (old) await noteProblem(null);
      return { result: clean(raw) };
    }
    openaiFault = problem;
    if (problem !== "busy" && old?.what !== problem) await noteProblem(problem);
    return {};
  };
  const gemini = () => askGemini([...files.map((f) => ({ inline_data: { mime_type: f.mimeType, data: f.data } })), { text: PROMPT }], SCHEMA, clean, good, 60_000);
  const readers = !key ? [gemini] : ai === "gemini" ? [gemini, openai] : [openai, gemini];
  let best = null, fault = null;
  for (const ask of readers) {
    const out = await ask();
    if (out.error) fault = out;
    if (out.result && (!best || good(out.result))) best = out.result;
    if (best && (good(best) || !best.isPayment)) break;
  }
  if (!best) {
    const why = openaiFault === "credit" ? "OpenAI credits are finished. " : openaiFault === "key" ? "The OpenAI key is not working. " : "";
    return res.status(fault?.status || 502).json({ error: why + (fault?.error || "The paper could not be read. Please try again in a minute.") });
  }
  if (!best.isPayment || !best.payments.length) return res.status(422).json({ error: "This does not look like a payment paper, so nothing was added." });
  const known = await companies();
  res.json({
    companies: known,
    payments: await Promise.all(best.payments.map(async (p) => {
      p.company = sameCompany(p.company, known);
      return { ...p, already: await already(p) };
    })),
  });
});

// The AI sometimes makes two of one advice (a page each): same company and number = one payment.
function merge(list) {
  const out = [];
  for (const p of list) {
    const same = p.adviceNo && out.find((x) => x.adviceNo === p.adviceNo && companyKey(x.company) === companyKey(p.company));
    if (same) same.bills.push(...p.bills);
    else out.push(p);
  }
  return out;
}

// POST { company, adviceNo, payDate, tds, amount, bills, files, sure } → saved. sure = the office looked at the doubts.
export const create = route(OFFICE, async (req, res) => {
  const b = req.body || {};
  const bad = badFiles(b.files);
  if (bad) return res.status(400).json({ error: bad });
  const p = cleanPayment(b);
  const { missing, doubts } = checkPayment(p, today());
  if (missing.length) return res.status(400).json({ error: `${missing.join(". ")}.` });
  p.company = sameCompany(p.company, await companies());
  const twice = () => res.status(409).json({ error: `Payment ${p.adviceNo} of ${p.company} is already added.`, added: true });
  const had = await already(p);
  if (had.added) return twice();
  const all = [...doubts, ...had.doubts];
  if (all.length && b.sure !== true) return res.status(409).json({ error: "Please check this payment first.", doubts: all });
  try {
    const id = await withTransaction(async () => {
      const r = await db.prepare("INSERT INTO revenue (company, company_key, advice_no, pay_date, tds, amount, created_by) VALUES (?, ?, ?, ?, ?, ?, ?)")
        .run(p.company, companyKey(p.company), p.adviceNo || null, p.payDate, p.tds, p.amount, req.user.id);
      const rid = r.lastInsertRowid;
      if (p.bills.length)
        await db.prepare(`INSERT INTO revenue_bills (revenue_id, bill_no, bill_date, po_no, particulars, doc_no, gross, tds, net) VALUES ${p.bills.map(() => "(?, ?, ?, ?, ?, ?, ?, ?, ?)").join(", ")}`)
          .run(...p.bills.flatMap((x) => [rid, x.billNo, x.billDate || null, x.poNo || null, x.particulars || null, x.docNo || null, x.gross ?? 0, x.tds, x.net ?? 0]));
      for (const f of b.files) await db.prepare("INSERT INTO revenue_files (revenue_id, mime, file) VALUES (?, ?, decode(?, 'base64'))").run(rid, f.mimeType, f.data);
      return rid;
    });
    res.status(201).json({ id });
  } catch (err) {
    if (err.code === "23505") return twice(); // two people at the same moment
    throw err;
  }
});

// ponytail: every payment with its bills in one answer (about 30 payments a year per company); by year when it gets slow.
export const list = route(OFFICE, async (req, res) => {
  const [rows, bills] = await Promise.all([
    db.prepare("SELECT r.id, r.company, r.advice_no, r.pay_date, r.tds::float8 AS tds, r.amount::float8 AS amount, r.created_at, u.name AS by FROM revenue r LEFT JOIN users u ON u.id = r.created_by ORDER BY r.pay_date DESC, r.id DESC").all(),
    db.prepare("SELECT revenue_id, bill_no, bill_date, po_no, particulars, gross::float8 AS gross, tds::float8 AS tds, net::float8 AS net FROM revenue_bills ORDER BY id").all(),
  ]);
  const by = new Map(rows.map((r) => [r.id, (r.bills = [])]));
  for (const { revenue_id, ...b } of bills) by.get(revenue_id)?.push(b);
  res.json(rows);
});

// The paper itself, only when someone opens the payment.
export const files = route(OFFICE, async (req, res) => {
  if (!/^\d{1,9}$/.test(req.params.id)) return res.status(404).json({ error: "Payment not found" });
  const rows = await db.prepare("SELECT 'data:' || mime || ';base64,' || replace(encode(file, 'base64'), chr(10), '') AS src FROM revenue_files WHERE revenue_id = ? ORDER BY id").all(req.params.id);
  res.json({ files: rows.map((r) => r.src) });
});

export const remove = route(OFFICE, async (req, res) => {
  if (!/^\d{1,9}$/.test(req.params.id)) return res.status(404).json({ error: "Payment not found" });
  const r = await db.prepare("DELETE FROM revenue WHERE id = ?").run(req.params.id);
  if (!r.changes) return res.status(404).json({ error: "Payment not found" });
  res.json({ ok: true });
});
