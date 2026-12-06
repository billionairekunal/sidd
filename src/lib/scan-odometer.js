
const ODO_PROMPT = `This is a photo of a vehicle's odometer / speedometer showing the current km reading.
Extract:
- kmReading: the current odometer reading in kilometres (digits only, no commas, no km suffix). If the odometer shows meters (5 digits), multiply by 10 to get km.
Only report what is clearly visible; use "" when missing or unsure. legible: false only if you can't read any number.`;

const S = { type: "STRING" };
const ODO_SCHEMA = {
  type: "OBJECT",
  properties: {
    legible: { type: "BOOLEAN" },
    kmReading: S,
  },
  required: ["legible"],
};

export function cleanOdo(raw = {}) {
  const s = (v) => (typeof v === "string" ? v.trim() : "");
  const km = s(raw.kmReading).replace(/[^\d]/g, "");
  return {
    legible: raw.legible !== false,
    kmReading: km,
  };
}

export { ODO_PROMPT, ODO_SCHEMA };
