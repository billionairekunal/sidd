import { requireRole, route } from "../auth.js";

// Reads a photo of a (often handwritten) lorry receipt / bilty / challan with
// Gemini and returns the LR form fields. Nothing is saved here: the person
// reviews and edits the filled form before creating the LR.

const MAX_IMAGE_BYTES = 6 * 1024 * 1024; // client resizes first; this is a safety cap
const ALLOWED_TYPES = ["image/jpeg", "image/png", "image/webp"];
const FREIGHT_TERMS = ["Paid", "To Pay", "To Be Billed"];

// Tried in order. GEMINI_MODEL (in .env.local) goes first if set.
const MODELS = [
  ...new Set(
    [process.env.GEMINI_MODEL, "gemini-flash-lite-latest", "gemini-3.5-flash-lite", "gemini-flash-latest"].filter(Boolean)
  ),
];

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
- legible: false only if the photo is too blurry/dark/cropped to read the main fields.
- unclearFields: names of fields you saw but could not read with confidence.`;

const S = { type: "STRING" };
const RESPONSE_SCHEMA = {
  type: "OBJECT",
  properties: {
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
          saidToContain: S,
          weightKg: S,
          ratePerKg: S,
          freightAmount: S,
          remarks: S,
          invoiceNo: S,
          invoiceValue: S,
        },
        required: ["saidToContain", "noOfPkgs", "invoiceNo", "invoiceValue"],
      },
    },
    unclearFields: { type: "ARRAY", items: S },
  },
  // Lite models skip optional keys (often the whole goods list), so ask for the main ones always.
  required: ["legible", "consignorName", "consigneeName", "invoiceNo", "items", "taxAmount"],
};

const str = (v) => (typeof v === "string" ? v.trim() : "");
const num = (v) => str(v).replace(/[^\d.]/g, ""); // "1,200 kg" -> "1200"

function clean(raw) {
  const date = str(raw.lrDate);
  const terms = FREIGHT_TERMS.find((t) => t.toLowerCase() === str(raw.freightTerms).toLowerCase()) || "";
  const items = (Array.isArray(raw.items) ? raw.items : [])
    .map((i) => ({
      noOfPkgs: num(i.noOfPkgs),
      saidToContain: str(i.saidToContain),
      weightKg: num(i.weightKg),
      ratePerKg: num(i.ratePerKg),
      freightAmount: num(i.freightAmount),
      remarks: str(i.remarks),
      invoiceNo: str(i.invoiceNo) || str(raw.invoiceNo),
      invoiceValue: num(i.invoiceValue),
    }))
    .filter(({ invoiceNo, ...rest }) => Object.values(rest).some(Boolean));
  return {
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
      consignorGstin: str(raw.consignorGstin).replace(/\s/g, "").toUpperCase(),
      consigneeGstin: str(raw.consigneeGstin).replace(/\s/g, "").toUpperCase(),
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
export async function askGemini(parts, schema, clean, good = () => true) {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) return { status: 503, error: "Photo scanning isn't set up yet (GEMINI_API_KEY is missing)." };
  const body = JSON.stringify({
    contents: [{ parts }],
    generationConfig: { responseMimeType: "application/json", responseSchema: schema, temperature: 0 },
  });

  let response;
  let fallback = null;
  // Free models are sometimes busy (503), have per-model daily limits (429), and the lite one
  // now and then answers with nothing found — in all those cases try the next model.
  for (const model of MODELS) {
    try {
      response = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`, {
        method: "POST",
        headers: { "Content-Type": "application/json", "X-goog-api-key": apiKey },
        body,
        signal: AbortSignal.timeout(25_000),
      });
    } catch {
      response = null; // network error or timeout: try the next model
      continue;
    }
    if ([404, 429, 500, 503].includes(response.status)) continue; // 404 = model retired
    if (!response.ok) break;
    const data = await response.json().catch(() => null);
    const text = data?.candidates?.[0]?.content?.parts?.map((p) => p.text || "").join("") || "";
    let result;
    try {
      result = clean(JSON.parse(text));
    } catch {
      continue;
    }
    if (good(result)) return { result };
    fallback ??= result;
  }
  if (fallback) return { result: fallback };

  if (!response) return { status: 504, error: "Couldn't reach the scanning service. Check the internet and try again." };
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

export const scan = route(requireRole(["owner", "dispatcher", "creator", "transporter"]), async (req, res) => {
  const bad = badImage(req.body);
  if (bad) return res.status(bad.includes("large") ? 413 : 400).json({ error: bad });
  const { image, mimeType } = req.body;
  const parts = [{ inline_data: { mime_type: mimeType, data: image } }, { text: PROMPT }];
  // Every LR / invoice has goods lines, so an answer without them is a last resort.
  const { result, status, error } = await askGemini(parts, RESPONSE_SCHEMA, clean, (r) => r.items.length);
  if (error) return res.status(status).json({ error });
  res.json(result);
});
