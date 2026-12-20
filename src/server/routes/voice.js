import { db } from "../db.js";
import { route } from "../auth.js";
import { CATEGORY_KEYS } from "../../lib/expenses.js";
import { OAI, tryKey } from "../openai.js";

// Voice note on Add Expense: office staff say why they paid (Marathi, Hindi or English) →
// OpenAI writes it down → a small model picks reason / category / truck. Nothing is saved here.
// Cost per note (Dec 2026 prices): ~15 s of speech ≈ $0.0011 + ~600 tokens ≈ $0.0001 → about ₹0.1.
const STT_MODEL = process.env.OPENAI_STT_MODEL || "gpt-transcribe"; // $0.0045/min, many languages
const TEXT_MODEL = process.env.OPENAI_TEXT_MODEL || "gpt-6-luna"; // $0.10 in / $0.50 out per 1M tokens
const MAX_AUDIO_CHARS = 3_000_000; // base64 ≈ 2.2 MB; the phone stops recording at 60 s (~0.3 MB)
// app_meta rows, set by the owner in Settings. The env key is only the fallback.
const KEY_ROW = "openai_key";
const AI_ROW = "scan_ai"; // who reads LR photos first: "openai" (default once there is a key) or "gemini"
const PROBLEM_ROW = "openai_problem"; // { what: "key" | "credit", at }: why Gemini had to step in
const UPSERT = "INSERT INTO app_meta (key, value) VALUES (?, ?) ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value RETURNING key";
const envKey = () => process.env.OPENAI_API_KEY || process.env.OPEN_AI_API_KEY || "";

export async function aiSettings() {
  const rows = await db.prepare("SELECT key, value FROM app_meta WHERE key IN (?, ?, ?)").all(KEY_ROW, AI_ROW, PROBLEM_ROW);
  const at = Object.fromEntries(rows.map((r) => [r.key, r.value]));
  const key = at[KEY_ROW] || envKey();
  return {
    key,
    from: at[KEY_ROW] ? "settings" : key ? "server" : "",
    ai: key && at[AI_ROW] !== "gemini" ? "openai" : "gemini",
    problem: at[PROBLEM_ROW] ? JSON.parse(at[PROBLEM_ROW]) : null,
  };
}

export const noteProblem = (what) =>
  what
    ? db.prepare(UPSERT).run(PROBLEM_ROW, JSON.stringify({ what, at: new Date().toISOString() }))
    : db.prepare("DELETE FROM app_meta WHERE key = ?").run(PROBLEM_ROW);

// OpenAI's error → a sentence the office understands.
function oaiError(status) {
  if (status === 401) return "The OpenAI key is wrong or was removed. Owner: change it in Settings → AI for scanning.";
  if (status === 429) return "OpenAI credits are finished (or too many tries). Owner: check billing at platform.openai.com.";
  return "Voice service didn't answer. Try again, or type the reason.";
}

async function oai(path, key, init) {
  const r = await fetch(`${OAI}${path}`, { ...init, headers: { Authorization: `Bearer ${key}`, ...init.headers } });
  const data = await r.json().catch(() => ({}));
  if (!r.ok) {
    console.error("openai", path, r.status, data?.error?.message);
    throw Object.assign(new Error(oaiError(r.status)), { status: r.status === 401 || r.status === 429 ? 503 : 502 });
  }
  return data;
}

const ANALYSE = `Office staff of an Indian truck company (Khed, Pune) said why they made a payment, in Marathi, Hindi or English.
Return:
- reason: a short English reason, 2-6 words, in the style of the past reasons (e.g. "tyre puncture", "1238 diesel", "fastag recharge").
- category: the best one from the list.
- vehicle_no: the truck the speech is about, from the list only. Trucks are often named by their last 3-4 digits. "" if none is named.`;

// POST /api/expenses/voice — three small calls so the screen can show each part as soon as it is ready:
//   { warm: 1 }                         when the mic opens: wakes this server + the OpenAI connection while staff speak
//   { audio (base64), mimeType, paidTo } → { text }                          (~1-1.5 s)
//   { text, paidTo, amount }            → { reason, category, vehicle_id }  (~1-1.5 s)
const trucks = () => db.prepare("SELECT id, vehicle_no, driver_name FROM vehicles WHERE status <> 'Sold' ORDER BY vehicle_no").all();

export const voiceExpense = route({ roles: ["owner", "dispatcher"] }, async (req, res) => {
  const { warm, audio, text, mimeType = "", paidTo = "", amount = "" } = req.body || {};
  const { key } = await aiSettings();
  if (!key) return res.status(503).json({ error: "Voice isn't set up yet. Owner: add the OpenAI key in Settings → AI for scanning." });
  if (warm) {
    await fetch(`${OAI}/models/${TEXT_MODEL}`, { headers: { Authorization: `Bearer ${key}` } }).catch(() => {}); // free; keeps the line open
    return res.json({ ok: true });
  }
  try {
    if (typeof text === "string") return res.json(await analyse(key, text.slice(0, 2000), paidTo, amount));
    if (typeof audio !== "string" || audio.length < 100) return res.status(400).json({ error: "Nothing was recorded. Try again." });
    if (audio.length > MAX_AUDIO_CHARS) return res.status(413).json({ error: "Too long. Speak for less than a minute." });
    // Speech → text. Keywords help it spell truck numbers and trade words right.
    const vehicles = await trucks();
    const ext = /mp4|m4a|aac/.test(mimeType) ? "m4a" : /ogg/.test(mimeType) ? "ogg" : /wav/.test(mimeType) ? "wav" : "webm";
    const form = new FormData();
    form.append("model", STT_MODEL);
    form.append("file", new Blob([Buffer.from(audio, "base64")], { type: mimeType.split(";")[0] || "audio/webm" }), `voice.${ext}`);
    for (const l of ["mr", "hi", "en"]) form.append("languages[]", l);
    const words = ["FASTag", "diesel", "AdBlue", "mathadi", "puncture", "RTO", "advance", paidTo, ...vehicles.map((v) => v.vehicle_no.replace(/\D/g, "").slice(-4))];
    for (const w of [...new Set(words.map((w) => String(w).replace(/[<>\r\n]/g, "").trim()).filter(Boolean))].slice(0, 60)) form.append("keywords[]", w);
    const out = await oai("/audio/transcriptions", key, { method: "POST", body: form });
    res.json({ text: String(out.text || "").trim() });
  } catch (e) {
    res.status(e.status || 500).json({ error: e.status ? e.message : "Voice failed. Try again, or type the reason." });
  }
});

// Text → reason, category, truck (the answer can only be one of our lists).
async function analyse(key, text, paidTo, amount) {
  const [vehicles, reasons] = await Promise.all([
    trucks(),
    db.prepare(
      `SELECT mode() WITHIN GROUP (ORDER BY btrim(reason)) AS reason, mode() WITHIN GROUP (ORDER BY category) AS category, COUNT(*) AS n
       FROM expenses WHERE btrim(coalesce(reason, '')) <> '' GROUP BY lower(btrim(reason)) ORDER BY n DESC LIMIT 40`
    ).all(),
  ]);
  const truckList = vehicles.map((v) => v.vehicle_no + (v.driver_name ? ` (driver ${v.driver_name})` : "")).join(", ");
  const past = reasons.map((r) => `${r.reason} (${r.category})`).join("; ");
  const out = await oai("/chat/completions", key, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      model: TEXT_MODEL,
      reasoning_effort: "none",
      max_completion_tokens: 80,
      messages: [
        { role: "system", content: `${ANALYSE}\nCategories: ${CATEGORY_KEYS.join(", ")}\nTrucks: ${truckList}\nPast reasons: ${past}` },
        { role: "user", content: `Speech: "${text}"\nPaid to: ${paidTo}\nAmount: ₹${amount}` },
      ],
      response_format: {
        type: "json_schema",
        json_schema: {
          name: "expense",
          strict: true,
          schema: {
            type: "object",
            additionalProperties: false,
            required: ["reason", "category", "vehicle_no"],
            properties: {
              reason: { type: "string" },
              category: { type: "string", enum: CATEGORY_KEYS },
              vehicle_no: { type: "string", enum: ["", ...vehicles.map((v) => v.vehicle_no)] },
            },
          },
        },
      },
    }),
  });
  const a = JSON.parse(out.choices?.[0]?.message?.content || "{}");
  const truck = vehicles.find((v) => v.vehicle_no === a.vehicle_no);
  return {
    reason: String(a.reason || "").trim().slice(0, 120),
    category: CATEGORY_KEYS.includes(a.category) ? a.category : "Other",
    vehicle_id: truck?.id || null,
  };
}

// Settings → AI for scanning (owner only). The key itself never goes back to the browser.
const owner = { roles: ["owner"] };
const shown = async () => {
  const { key, from, ai, problem } = await aiSettings();
  return { set: !!key, last4: key.slice(-4), from, ai, problem };
};

export const getKey = route(owner, async (req, res) => res.json(await shown()));

// PUT { ai: "openai" | "gemini" } picks who reads first; PUT { key } saves a new key.
export const saveKey = route(owner, async (req, res) => {
  const { ai } = req.body || {};
  if (ai !== undefined) {
    if (!["openai", "gemini"].includes(ai)) return res.status(400).json({ error: "Pick OpenAI or Gemini." });
    if (ai === "openai" && !(await aiSettings()).key) return res.status(400).json({ error: "Add the OpenAI key first." });
    await db.prepare(UPSERT).run(AI_ROW, ai);
    return res.json(await shown());
  }
  const k = String(req.body?.key || "").trim();
  if (!/^sk-[\w-]{20,}$/.test(k)) return res.status(400).json({ error: "That doesn't look like an OpenAI key (it starts with sk-)." });
  const bad = await tryKey(k);
  if (bad) {
    return res.status(400).json({
      error: { key: "OpenAI says this key is wrong.", credit: "This key has no credits. Add credits at platform.openai.com, then save it again." }[bad] || "OpenAI didn't answer. Try again in a minute.",
    });
  }
  await db.prepare(UPSERT).run(KEY_ROW, k);
  await noteProblem(null);
  res.json(await shown());
});

export const removeKey = route(owner, async (req, res) => {
  await db.prepare("DELETE FROM app_meta WHERE key IN (?, ?)").run(KEY_ROW, PROBLEM_ROW);
  res.json(await shown());
});
