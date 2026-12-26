
const FUEL_PROMPT = `This is a photo of a fuel receipt / pump slip / invoice from a diesel pump, petrol station or CNG station in India.
Extract:
- litres: the quantity of fuel in litres (digits only, no L suffix). CNG is sold by weight: then the quantity in kg (Kg / KGS / Qty), not the rate or the pressure.
- amount: the total amount paid in rupees (digits only, no ₹, no commas).
- stationName: the pump / station name as written on the receipt.
- fuelType: "Diesel" or "Petrol" or "CNG" — the fuel type shown, or "" if not visible.
- date: YYYY-MM-DD. Indian dates are day/month/year.
- vehicleNo: any vehicle number visible on the receipt (e.g. MH-14-AB-1234), or "".
Only report what is written; use "" when missing or unsure. legible: false only if you can't read the amount.`;

const S = { type: "STRING" };
const FUEL_SCHEMA = {
  type: "OBJECT",
  properties: {
    legible: { type: "BOOLEAN" },
    litres: S,
    amount: S,
    stationName: S,
    fuelType: S,
    date: S,
    vehicleNo: S,
  },
  required: ["legible", "amount"],
};

export function cleanFuel(raw = {}) {
  const s = (v) => (typeof v === "string" ? v.trim() : "");
  return {
    legible: raw.legible !== false,
    litres: s(raw.litres).replace(/[^\d.]/g, ""),
    amount: s(raw.amount).replace(/[^\d.]/g, ""),
    stationName: s(raw.stationName),
    fuelType: s(raw.fuelType),
    date: s(raw.date),
    vehicleNo: s(raw.vehicleNo),
  };
}

export { FUEL_PROMPT, FUEL_SCHEMA };
