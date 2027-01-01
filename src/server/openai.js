// Talks to OpenAI: reads a photo into our JSON shape. No database here: scan.js decides which AI is asked.
export const OAI = "https://api.openai.com/v1";

// Picked by a race on real and sample papers (Dec 2026, 576 details): this one got all upright photos right.
// The cheaper luna models read worse than Gemini; the bigger sol models cost double, are slower and no better.
const SCAN_MODEL = process.env.OPENAI_SCAN_MODEL || "gpt-6.1-terra";

// Our schemas are written for Gemini ("STRING", optional keys). OpenAI's strict mode: lower case, every key required.
function toStrict(s) {
  const type = s.type.toLowerCase();
  if (type === "array") return { type, items: toStrict(s.items) };
  if (type !== "object") return s.enum ? { type, enum: s.enum } : { type };
  return {
    type,
    additionalProperties: false,
    required: Object.keys(s.properties),
    properties: Object.fromEntries(Object.entries(s.properties).map(([k, v]) => [k, toStrict(v)])),
  };
}

// What went wrong: "key" (wrong / removed), "credit" (money or spend limit finished) or "busy" (anything that passes by itself).
function problemOf(status, code) {
  if (status === 401 || status === 403) return "key";
  if (status === 429 && /credit|quota|spend_limit|usage_limit/.test(code)) return "credit";
  return "busy";
}

async function chat(key, body, signal) {
  const r = await fetch(`${OAI}/chat/completions`, {
    method: "POST",
    headers: { "Content-Type": "application/json", Authorization: `Bearer ${key}` },
    signal,
    // "priority" = the fast lane: double price (about half a cent a photo), half the wait.
    body: JSON.stringify({ model: SCAN_MODEL, service_tier: "priority", reasoning_effort: "none", ...body }),
  });
  const data = await r.json().catch(() => ({}));
  if (r.ok) return { data };
  const code = `${data?.error?.code || ""} ${data?.error?.type || ""}`.trim();
  console.warn(`[scan] openai: ${r.status} ${code}`);
  return { problem: problemOf(r.status, code) };
}

const part = ({ image, mimeType }) =>
  mimeType === "application/pdf"
    ? { type: "file", file: { filename: "paper.pdf", file_data: `data:${mimeType};base64,${image}` } }
    : { type: "image_url", image_url: { url: `data:${mimeType};base64,${image}`, detail: "original" } };

// One photo (image, mimeType), or files: [{ image, mimeType }] = pages / a PDF read together. → { raw } or { problem }
export async function askOpenAI({ key, image, mimeType, files = [{ image, mimeType }], prompt, schema, signal, maxTokens = 6000 }) {
  try {
    const { data, problem } = await chat(key, {
      max_completion_tokens: maxTokens,
      // The prompt goes first and never changes, so OpenAI bills it at its cheap "cached" price.
      messages: [
        { role: "system", content: prompt },
        { role: "user", content: files.map(part) },
      ],
      response_format: { type: "json_schema", json_schema: { name: "paper", strict: true, schema: toStrict(schema) } },
    }, signal);
    if (problem) return { problem };
    const raw = JSON.parse(data.choices?.[0]?.message?.content || "null");
    return raw ? { raw, usage: data.usage } : { problem: "busy" };
  } catch (e) {
    if (e.name !== "AbortError") console.warn(`[scan] openai: ${e.name} ${e.cause?.code || ""}`);
    return { problem: "busy" };
  }
}

// Saving a key: one tiny question, so a key without credits is caught now and not at the first LR. → problem or null
export async function tryKey(key) {
  try {
    return (await chat(key, { max_completion_tokens: 16, messages: [{ role: "user", content: "Say ok" }] }, AbortSignal.timeout(15_000))).problem || null;
  } catch {
    return "busy";
  }
}
