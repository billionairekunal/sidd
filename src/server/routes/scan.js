import { requireRole, route } from "../auth.js";
import { COMPANY } from "../../lib/lrFields.js";
import { gstinOk } from "../../lib/gstin.js";
import { askOpenAI } from "../openai.js";
import { aiSettings, noteProblem } from "./voice.js";

// Reads a photo of a (often handwritten) lorry receipt / bilty / challan with
// OpenAI or Gemini (the owner picks in Settings) and returns the LR form fields. Nothing is saved here: the person
// reviews and edits the filled form before creating the LR.

const MAX_IMAGE_BYTES = 6 * 1024 * 1024; // client resizes first; this is a safety cap
const ALLOWED_TYPES = ["image/jpeg", "image/png", "image/webp"];
const FREIGHT_TERMS = ["Paid", "To Pay", "To Be Billed"];

// Tried in order. GEMINI_MODEL (in .env.local) goes first if set. Each must be a really different model:
// "flash-lite-latest" IS 3.5-flash-lite (Dec 2026), so when one is busy the other is too. The big flash
// models hang for a minute on the free tier: no use as a backup.
const MODELS = [...new Set([process.env.GEMINI_MODEL, "gemini-flash-lite-latest", "gemini-3.1-flash-lite"].filter(Boolean))];
const MODEL_TIMEOUT = 20_000; // a normal answer takes 3–7 s
const HEDGE = 7_000; // silent this long: ask the next model too, the first good answer wins
const pause = (ms) => new Promise((r) => setTimeout(r, ms));

const PROMPT = `You are reading a photo of an Indian transport document — usually a handwritten
lorry receipt (LR / bilty / consignment note), sometimes a delivery challan or tax invoice.
It may mix English, Hindi and Marathi. Extract the fields below.

Rules:
- Only report what is actually written. If a field is missing, unreadable or you are unsure,
  return "" for it. Never guess or invent values.
- Write names and places in English letters (transliterate Hindi/Marathi words).
- lrDate: the document date as YYYY-MM-DD ("" if not clear). Indian dates are day/month/year.
- consignor = sender / from party; consignee = receiver / to party.
- fromLocation = the town where the goods are LOADED: the consignor's / seller's factory or dispatch
  address (on a tax invoice: the company printed at the top, or "Dispatch from"). Write the town itself,
  NOT the taluka, district or state: "Gat No. 635, Kuruli Village, Chakan, Tal. Khed, Dist. Pune" -> "Chakan".
- toLocation = the town / city where the goods are DELIVERED: the consignee / "Ship to" / "Deliver at"
  address (not the Bill-to party when a separate ship-to is given). Big cities: the city name only,
  e.g. "Kandivali (E), Mumbai-400101" -> "Mumbai". Never copy the from town into toLocation unless
  the document really delivers in the same town.
- Ignore our own transporter's details (e.g. a GSTIN written under "Mode of Transport"); they are not a party.
- vehicleNo: truck number like MH-12-AB-1234, uppercase.
- freightTerms: exactly one of "Paid", "To Pay", "To Be Billed", or "".
- items: one entry per goods line / material. Numbers as plain digits without units or commas.
  saidToContain = what the goods ARE: the name / description printed on that line with its size, colour and part no., copied
  as printed. On many invoices it stands in small print UNDER the material code in the same box: look closely and copy
  those small rows too, together with the code. Leave out a row (or part no.) you cannot read letter by letter, never
  guess it: then write only the rest, or only the code, and put "saidToContain" in unclearFields.
  materialCode = the material / item code printed on that line (e.g. "PUN214000048100"), else "". Never the HSN code.
  noOfPkgs = the quantity (pieces / nos / packages) of that line.
  invoiceNo = the tax invoice number that line belongs to (on a tax invoice: the invoice's own number).
  invoiceValue = the transactional / taxable value of that line in rupees, BEFORE GST.
- taxAmount: on a tax invoice, the total GST of the whole document (CGST + SGST, or IGST), digits only.
- totalValue: on a tax invoice, the grand total / invoice value after tax, digits only.
- refNo: the purchase order no. ("PO No.", also written as Ref No. / order no.), if written.
- invoiceDate: the tax invoice date as YYYY-MM-DD.
- sealNo: the vehicle seal number. packing: the method of packing ONLY if written (e.g. loose, pallets,
  crates, boxes) — a unit like NOS / PCS / KGS / EA is not packing.
- ewayBillNo: "" when it is all zeros or blank.
- consignorGstin / consigneeGstin: the 15-character GST numbers of the two parties.
- On an e-WAY BILL: ewayBillNo = "e-Way Bill No" (digits only); vehicleNo = the truck in Part B
  ("Vehicle / Trans Doc No & Dt."); consignor = "GSTIN of Supplier" party, consignee = "GSTIN of Recipient"
  party (their GSTINs too); fromLocation = "Place of Dispatch" town, toLocation = "Place of Delivery" town;
  invoiceNo of the item = "Document No.", invoiceDate = "Document Date", invoiceValue = "Value of Goods";
  saidToContain = the HSN description. The "Transporter" line is us, not a party.
- topEdge: look at how the letters stand in the photo. Which edge of the PHOTO is the top of the page (where the title is)?
  "top" when the photo is upright, "right" / "left" when it is sideways, "bottom" when upside down.
- legible: false only if the photo is too blurry/dark/cropped to read the main fields.
- unclearFields: names of fields you saw but could not read with confidence.`;

const S = { type: "STRING" };
const TOP_EDGE = { type: "STRING", enum: ["top", "right", "bottom", "left"] };
const RESPONSE_SCHEMA = {
  type: "OBJECT",
  properties: {
    topEdge: TOP_EDGE,
    legible: { type: "BOOLEAN" },
    lrDate: S,
    consignorName: S,
    consignorAddress: S,
    consigneeName: S,
    consigneeAddress: S,
    fromLocation: S,
    toLocation: S,
    vehicleNo: S,
    invoiceNo: S,
    ewayBillNo: S,
    refNo: S,
    invoiceDate: S,
    sealNo: S,
    packing: S,
    consignorGstin: S,
    consigneeGstin: S,
    freightTerms: S,
    remarks: S,
    taxAmount: S,
    totalValue: S,
    items: {
      type: "ARRAY",
      items: {
        type: "OBJECT",
        properties: {
          noOfPkgs: S,
          materialCode: S,
          saidToContain: S,
          weightKg: S,
          ratePerKg: S,
          freightAmount: S,
          remarks: S,
          invoiceNo: S,
          invoiceValue: S,
        },
        required: ["materialCode", "saidToContain", "noOfPkgs", "invoiceNo", "invoiceValue"],
      },
    },
    unclearFields: { type: "ARRAY", items: S },
  },
  // Lite models skip optional keys (often the whole goods list), so ask for the main ones always.
  required: ["topEdge", "legible", "consignorName", "consigneeName", "invoiceNo", "items", "taxAmount"],
};

const str = (v) => (typeof v === "string" ? v.trim() : "");
// A GST number carries its own check letter: one wrong letter and it is left empty instead of going on the LR.
const gst = (v) => { const g = str(v).replace(/\s/g, "").toUpperCase(); return gstinOk(g) ? g : ""; };
const num = (v) => str(v).replace(/[^\d.]/g, ""); // "1,200 kg" -> "1200"

function clean(raw) {
  const date = str(raw.lrDate);
  const terms = FREIGHT_TERMS.find((t) => t.toLowerCase() === str(raw.freightTerms).toLowerCase()) || "";
  const items = (Array.isArray(raw.items) ? raw.items : [])
    .map((i) => ({
      noOfPkgs: num(i.noOfPkgs),
      saidToContain: str(i.saidToContain).replace(/\s+/g, " ") || str(i.materialCode), // name too small to read: its code, never an empty box
      weightKg: num(i.weightKg),
      ratePerKg: num(i.ratePerKg),
      freightAmount: num(i.freightAmount),
      remarks: str(i.remarks),
      invoiceNo: str(i.invoiceNo) || str(raw.invoiceNo),
      invoiceValue: num(i.invoiceValue),
    }))
    .filter(({ invoiceNo, ...rest }) => Object.values(rest).some(Boolean));
  return {
    topEdge: str(raw.topEdge) || "top",
    legible: raw.legible !== false,
    fields: {
      lrDate: /^\d{4}-\d{2}-\d{2}$/.test(date) ? date : "",
      consignorName: str(raw.consignorName),
      consignorAddress: str(raw.consignorAddress),
      consigneeName: str(raw.consigneeName),
      consigneeAddress: str(raw.consigneeAddress),
      fromLocation: str(raw.fromLocation),
      toLocation: str(raw.toLocation),
      vehicleNo: str(raw.vehicleNo).toUpperCase(),
      invoiceNo: str(raw.invoiceNo),
      ewayBillNo: /^[0\s-]*$/.test(str(raw.ewayBillNo)) ? "" : str(raw.ewayBillNo).replace(/\s/g, ""), // all zeros = no e-way bill
      refNo: str(raw.refNo),
      invoiceDate: /^\d{4}-\d{2}-\d{2}$/.test(str(raw.invoiceDate)) ? str(raw.invoiceDate) : "",
      sealNo: str(raw.sealNo),
      packing: /^(nos?|pcs?|pieces?|kgs?|ea|each|sets?|units?)\.?$/i.test(str(raw.packing)) ? "" : str(raw.packing), // a unit isn't packing
      consignorGstin: gst(raw.consignorGstin),
      consigneeGstin: gst(raw.consigneeGstin),
      freightTerms: terms,
      remarks: str(raw.remarks),
      taxAmount: num(raw.taxAmount),
      totalValue: num(raw.totalValue),
    },
    items,
    unclearFields: Array.isArray(raw.unclearFields) ? raw.unclearFields.map(str).filter(Boolean) : [],
  };
}

// Checks the photo in a scan request. Returns an error message or null.
export function badImage({ image, mimeType } = {}) {
  if (typeof image !== "string" || !image || !ALLOWED_TYPES.includes(mimeType)) return "Please upload a JPG, PNG or WebP photo.";
  if (image.length * 0.75 > MAX_IMAGE_BYTES) return "Photo is too large. Please try a smaller photo.";
  return null;
}

// Sends parts (photo + prompt) to Gemini with a JSON schema; tries the free models in turn.
// clean(raw) tidies the answer; an answer that fails good() is kept only if no model does better.
// Returns { result } or { status, error }.
export async function askGemini(parts, schema, clean, good = () => true, timeout = MODEL_TIMEOUT) {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) return { status: 503, error: "Photo scanning isn't set up yet (GEMINI_API_KEY is missing)." };
  const body = JSON.stringify({
    contents: [{ parts }],
    generationConfig: { responseMimeType: "application/json", responseSchema: schema, temperature: 0 },
  });

  let response; // the last answer we did get, for the error message
  let fallback = null;
  const stop = new AbortController(); // a good answer came: the slower one isn't needed
  // One try → { result } or { again } (worth asking this model once more?) or { fatal }.
  const ask = async (model) => {
    try {
      const r = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`, {
        method: "POST",
        headers: { "Content-Type": "application/json", "X-goog-api-key": apiKey },
        body,
        signal: AbortSignal.any([stop.signal, AbortSignal.timeout(timeout)]),
      });
      response = r;
      if (!r.ok) {
        console.warn(`[scan] ${model}: ${r.status}`);
        if (r.status === 500 || r.status === 503) return { again: true };
        return { fatal: r.status !== 404 && r.status !== 429 }; // 404 retired, 429 today's limit used up: only this model is out
      }
      const data = await r.json();
      return { result: clean(JSON.parse(data?.candidates?.[0]?.content?.parts?.map((p) => p.text || "").join("") || "")) };
    } catch (e) {
      if (!stop.signal.aborted) console.warn(`[scan] ${model}: ${e.name}`);
      return { again: e.name !== "SyntaxError" }; // network error or timeout; SyntaxError = it answered nonsense
    }
  };

  // Free models are sometimes busy (503) or hang, have per-model daily limits (429), and the lite one now and
  // then answers with nothing found. So: next model when one fails, or beside it when it is silent for HEDGE.
  // Busy spells are short: each busy one is asked once more.
  let queue = MODELS.map((model) => ({ model, round: 1 }));
  const running = new Set();
  while (queue.length || running.size) {
    const next = queue.shift();
    if (next) {
      const job = (next.round > 1 ? pause(1500) : Promise.resolve()).then(() => ask(next.model)).then((out) => ({ ...out, ...next, job }));
      running.add(job);
    }
    const done = await Promise.race([...running, pause(HEDGE)]);
    if (!done) continue;
    running.delete(done.job);
    if (done.result && good(done.result)) {
      stop.abort();
      return { result: done.result };
    }
    if (done.fatal) break;
    fallback ??= done.result;
    if (done.again && done.round === 1) queue.push({ model: done.model, round: 2 });
    if (fallback) queue = queue.filter((q) => q.round === 1);
  }
  stop.abort();
  if (fallback) return { result: fallback };

  if (!response) return { status: 504, error: "The scanning service didn't answer. Please try again in a minute." };
  if (response.ok) return { status: 502, error: "Couldn't understand this photo. Please retake it with everything visible." };
  const status = response.status;
  const error =
    status === 429
      ? "Today's free scanning limit is used up. Please fill it by hand or try again later."
      : status === 503 || status === 500
        ? "The scanning service is busy right now. Please try again in a minute."
      : status === 401 || status === 403
        ? "The scanning key was rejected. Please check GEMINI_API_KEY."
        : "The scanning service couldn't read this photo. Please try again.";
  return { status: status === 429 ? 429 : 502, error };
}

// ---- LR photos: the AI the owner picked in Settings, the other one when it fails ----
const OPENAI_TIMEOUT = 25_000; // a normal answer takes 3–6 s
const OPENAI_HEDGE = 12_000; // silent this long: Gemini is asked too, the first good answer wins
const NAMES_WAIT = 12_000; // longest wait for Gemini when only a goods name is missing
const NOTICE = {
  credit: "OpenAI credits are finished. Please ask the admin to add credits or change the key ASAP.",
  key: "The OpenAI key is not working. Please ask the admin to change it ASAP.",
  busy: "OpenAI did not answer. If you see this again, please ask the admin to change the AI in Settings.",
};

// Goods lines the AI read without their name ("Said to Contain"): take the name from another reading of the same photo.
// Same place in the list first, else the only line with the same quantity.
export function fillNames(items, other) {
  const same = (a, b) => b?.saidToContain && b.noOfPkgs === a.noOfPkgs;
  return items.map((i, n) => {
    if (i.saidToContain) return i;
    const alike = other.filter((o) => same(i, o));
    const from = items.length === other.length && same(i, other[n]) ? other[n] : alike.length === 1 ? alike[0] : null;
    return from ? { ...i, saidToContain: from.saidToContain } : i;
  });
}
const named = (r) => r.items.every((i) => i.saidToContain);

// → { result, notice } or { status, error }. notice = shown to the LR creator when the backup had to read the photo.
async function askScan({ image, mimeType, prompt, schema, clean }) {
  const good = (r) => r.items.length && named(r); // every LR / invoice has goods lines, each with a name
  const gemini = () => askGemini([{ inline_data: { mime_type: mimeType, data: image } }, { text: prompt }], schema, clean, good);
  const { key, ai, problem: old } = await aiSettings();
  const openai = async () => {
    const { text, ...properties } = schema.properties; // OpenAI reads right without writing the paper out first: half the wait and price
    const signal = AbortSignal.timeout(OPENAI_TIMEOUT);
    const ask = () => askOpenAI({ key, image, mimeType, prompt, schema: { ...schema, properties }, signal });
    const t = Date.now();
    let out = await ask();
    if (out.problem === "busy" && Date.now() - t < 5_000) out = await ask(); // a short hiccup: once more
    if (!out.raw) return out;
    return { result: clean(out.raw) };
  };

  if (!key) return gemini();
  if (ai === "gemini") {
    const g = await gemini();
    if (!g.error) return g;
    const o = await openai();
    return o.result ? o : g;
  }
  const viaGemini = (g, what = "busy") => ({ ...g, notice: `${NOTICE[what]} Gemini read this photo.` });
  const first = openai();
  let o = await Promise.race([first, pause(OPENAI_HEDGE)]);
  let g;
  if (!o) {
    const second = gemini();
    const win = (p, yes) => p.then((x) => (yes(x) ? x : Promise.reject()));
    const fast = await Promise.any([win(first, (x) => x.result && named(x.result)), win(second, (x) => !x.error).then((x) => viaGemini(x))]).catch(() => null);
    if (fast) return fast;
    [o, g] = await Promise.all([first, second]);
  }
  if (o.result) {
    if (old) await noteProblem(null); // works again
    if (!named(o.result)) {
      // A goods name is missing: Gemini reads the photo too and its names fill the empty ones.
      g ??= await Promise.race([gemini(), pause(NAMES_WAIT)]);
      if (g?.result) o.result.items = fillNames(o.result.items, g.result.items);
    }
    return o;
  }
  if (o.problem !== "busy" && old?.what !== o.problem) await noteProblem(o.problem); // the owner sees it in Settings
  g ??= await gemini();
  return g.error ? { status: g.status, error: `${NOTICE[o.problem]} Gemini could not read it either: ${g.error}` } : viaGemini(g, o.problem);
}

// ---- Returnable LR: the party's returnable-material document (pallets, rings, separators, bags coming back) ----
const RET_PROMPT = `You are reading a photo of an Indian RETURNABLE MATERIAL document: a company or warehouse sends empty
packing material (pallets, rings, separators, covers, bags, top layers) back on a truck. It is usually a printed
form titled "RETURNABLE MATERIAL" / "STEEL RETURNABLE MATERIAL", sometimes a handwritten note, a delivery challan
or a transporter's lorry receipt. The photo may be sideways or upside down: turn it in your mind first and read it all.

Rules:
- topEdge: look at how the letters stand in the photo. Which edge of the PHOTO is the top of the page (where the title and
  sender's name are)? "top" when the photo is upright, "right" / "left" when it is sideways, "bottom" when upside down.
- text: FIRST write out the whole document line by line, from the top of the upright page to the bottom (a description's
  second line such as "(PART NO …)" directly after its own row). Take every other field from this text.
- Only report what is actually written. If a field is missing or unreadable return "". Never guess or invent.
- Write names and places in English letters.
- consignor = the SENDER: the company / warehouse whose name and address is printed first, at the top.
  When it says "X C/O Y", keep the full name "X C/O Y".
- consignee = the RECEIVER: the second company block (often after "To"), where the material goes back.
- consignorAddress / consigneeAddress: the address only, without the company name and without the GST number.
- consignorGstin / consigneeGstin: the 15-character GST number written in each company's own block.
- fromLocation = only the town of the sender's address; toLocation = only the town of the receiver's address
  (not a small village, district or state; a village under a town's mandal / nagar panchayat -> that town): "Kuruli Village, Chakan, Tal. Khed, Dist. Pune" -> "Chakan".
- docNo: the document number ("RETURNABLE MATERIAL DOC NO", "DOC NO", "Challan No", "Sr. No."), exactly as written.
- docDate: the document date as YYYY-MM-DD. Indian dates are day first: 18-12-2026 and 18.12.2026 -> 2026-12-18.
- vehicleNo: the truck number like MH-12-AB-1234, uppercase.
- driverPhone: the driver's 10-digit mobile number ("Mobile Phone", "Driver Number"), digits only. driverName if written.
- sealNo: the seal number exactly as written, e.g. "ST-1234".
- items: EVERY row of the table in order, also rows with quantity 0.
  saidToContain = the full description of that row, with its size, colour and "(PART NO …)" when written below it.
  quantity = that row's number in the QUANTITY column, digits only, "0" when it is 0, "" when nothing is written.
- totalQty: the number printed beside the word TOTAL, digits only. "" when the paper has no TOTAL row: never add it up yourself.
- remarks: the text after REMARK. Not the seal number.
- legible: false only if the photo is too blurry/dark/cropped to read the main fields.
- unclearFields: names of fields you saw but could not read with confidence.`;
const RET_KEYS = [
  "consignorName", "consignorAddress", "consignorGstin", "consigneeName", "consigneeAddress", "consigneeGstin",
  "fromLocation", "toLocation", "docNo", "docDate", "vehicleNo", "driverName", "driverPhone", "sealNo", "totalQty", "remarks",
];
const RET_SCHEMA = {
  type: "OBJECT",
  properties: {
    topEdge: TOP_EDGE,
    text: S, // read out first: without it the small models mix up rows and parties on sideways photos
    legible: { type: "BOOLEAN" },
    ...Object.fromEntries(RET_KEYS.map((k) => [k, S])),
    items: { type: "ARRAY", items: { type: "OBJECT", properties: { saidToContain: S, quantity: S }, required: ["saidToContain", "quantity"] } },
    unclearFields: { type: "ARRAY", items: S },
  },
  required: ["topEdge", "text", "legible", ...RET_KEYS, "items"],
  propertyOrdering: ["topEdge", "text", "legible", ...RET_KEYS, "items", "unclearFields"],
};
function cleanReturn(raw) {
  const fields = Object.fromEntries(RET_KEYS.map((k) => [k, str(raw[k])]));
  for (const k of ["consignorGstin", "consigneeGstin"]) {
    fields[k] = gst(fields[k]);
    if (fields[k] === COMPANY.gstin) fields[k] = ""; // ours, printed on our own old LR book
  }
  fields.vehicleNo = fields.vehicleNo.toUpperCase();
  fields.docDate = /^\d{4}-\d{2}-\d{2}$/.test(fields.docDate) ? fields.docDate : "";
  const phone = fields.driverPhone.replace(/\D/g, "").slice(-10);
  fields.driverPhone = phone.length === 10 ? phone : "";
  fields.totalQty = raw.text === undefined || /total/i.test(str(raw.text)) ? num(fields.totalQty) : ""; // no TOTAL on the paper: the AI made it up
  return {
    topEdge: str(raw.topEdge) || "top", // sideways photo: ScanLR turns it and asks once more (rows and parties get mixed up otherwise)
    legible: raw.legible !== false,
    fields,
    // Rows printed on the form but not sent this time (quantity 0) are left out.
    items: (Array.isArray(raw.items) ? raw.items : [])
      .map((i) => ({ saidToContain: str(i.saidToContain).replace(/\s+/g, " "), noOfPkgs: num(i.quantity) }))
      .filter((i) => i.saidToContain && Number(i.noOfPkgs || 1) > 0),
    unclearFields: Array.isArray(raw.unclearFields) ? raw.unclearFields.map(str).filter(Boolean) : [],
  };
}

// ---- Om Logistic LR: a delivery challan (or invoice / e-way bill), often with the truck and driver written on it by hand ----
const OM_PROMPT = `${PROMPT}
- On a DELIVERY CHALLAN: invoiceNo = the "Challan No." exactly as printed (e.g. "45470700" or "ABCD-760"), also as every
  item's invoiceNo; invoiceDate = the challan date; ewayBillNo stays "" when that box is blank. The consignee may be the
  same company as the consignor at another address: copy each block's own address.
- Written BY HAND, often at the top: a 4-digit number alone is the END of the truck number. When no full truck number is
  on the paper, vehicleNo = just those 4 digits. A person's name beside it = driverName.
- driverName: the driver's name if written, else "". Never a signature of the sender or security.`;
const OM_SCHEMA = { ...RESPONSE_SCHEMA, properties: { ...RESPONSE_SCHEMA.properties, driverName: S }, required: [...RESPONSE_SCHEMA.required, "vehicleNo", "driverName", "ewayBillNo", "invoiceDate"] };
function cleanOm(raw) {
  const r = clean(raw);
  r.fields.driverName = str(raw.driverName);
  return r;
}

// ---- Coil LR: a steel company's invoice (or e-way bill / weigh slip) for the coils on the truck ----
const COIL_PROMPT = `${PROMPT}
- This paper is mostly a STEEL company's tax invoice for coils, sheets or plates.
  netTons = the total NET weight of all the goods on this paper, in metric tons with 3 decimals ("33.704"). MT, TO, T and TNE
  are tons; 33,704 KG -> "33.704". Never the gross weight, a rate or an amount. "" when no net weight is written.
- saidToContain = the product's name with its thickness and width (e.g. "HR Coil 3.20 x 1250"). noOfPkgs = the number of coils / bundles, never the weight.
- driverName: the driver's name if written, else "".`;
const COIL_SCHEMA = { ...OM_SCHEMA, properties: { ...OM_SCHEMA.properties, netTons: S }, required: [...OM_SCHEMA.required, "netTons"] };
function cleanCoil(raw) {
  const r = cleanOm(raw);
  const t = Number(num(raw.netTons));
  r.fields.tons = t >= 1000 ? String(Math.round(t) / 1000) : t > 0 ? String(Math.round(t * 1000) / 1000) : ""; // kilos written as tons
  return r;
}
const KINDS = { coil: [COIL_PROMPT, COIL_SCHEMA, cleanCoil], returnable: [RET_PROMPT, RET_SCHEMA, cleanReturn], om: [OM_PROMPT, OM_SCHEMA, cleanOm] };

export const scan = route(requireRole(["owner", "dispatcher", "creator", "transporter", "om", "coil"]), async (req, res) => {
  const bad = badImage(req.body);
  if (bad) return res.status(bad.includes("large") ? 413 : 400).json({ error: bad });
  const { image, mimeType } = req.body;
  const [prompt, schema, tidy] = KINDS[["om", "coil"].includes(req.user.role) ? req.user.role : req.body.kind] || [PROMPT, RESPONSE_SCHEMA, clean];
  const { result, notice, status, error } = await askScan({
    image,
    mimeType,
    prompt,
    schema,
    clean: tidy,
  });
  if (error) return res.status(status).json({ error });
  res.json(notice ? { ...result, notice } : result);
});
