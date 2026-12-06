
const TYRE_PROMPT = `This is a close-up photo of a tyre sidewall showing the DOT (DOT code) serial number or any tyre identification number.
Extract:
- tyreNo: the DOT code or serial number on the tyre (e.g. DOT ABC123XY4 2024). Include the full code as shown.
- brand: the tyre brand name if visible (e.g. MRF, Apollo, CEAT, JK, Birla), or "".
- size: the tyre size marking if visible (e.g. 295/80R22.5), or "".
Only report what is clearly visible; use "" when missing or unsure. legible: false only if you can't read any number.`;

const S = { type: "STRING" };
const TYRE_SCHEMA = {
  type: "OBJECT",
  properties: {
    legible: { type: "BOOLEAN" },
    tyreNo: S,
    brand: S,
    size: S,
  },
  required: ["legible"],
};

export function cleanTyre(raw = {}) {
  const s = (v) => (typeof v === "string" ? v.trim() : "");
  return {
    legible: raw.legible !== false,
    tyreNo: s(raw.tyreNo),
    brand: s(raw.brand),
    size: s(raw.size),
  };
}

export { TYRE_PROMPT, TYRE_SCHEMA };
