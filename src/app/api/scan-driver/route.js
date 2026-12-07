import { requireRole, route } from "@/server/auth.js";
import { askGemini, badImage } from "@/server/routes/scan.js";
import { FUEL_PROMPT, FUEL_SCHEMA, cleanFuel } from "@/lib/scan-fuel.js";
import { TYRE_PROMPT, TYRE_SCHEMA, cleanTyre } from "@/lib/scan-tyre.js";
import { ODO_PROMPT, ODO_SCHEMA, cleanOdo } from "@/lib/scan-odometer.js";

const PROMPTS = {
  fuel: { prompt: FUEL_PROMPT, schema: FUEL_SCHEMA, clean: cleanFuel, amountKey: "amount" },
  tyre: { prompt: TYRE_PROMPT, schema: TYRE_SCHEMA, clean: cleanTyre, amountKey: "tyreNo" },
  odo: { prompt: ODO_PROMPT, schema: ODO_SCHEMA, clean: cleanOdo, amountKey: "kmReading" },
};

export const POST = route(requireRole(["driver"]), async (req, res) => {
  const bad = badImage(req.body);
  if (bad) return res.status(bad.includes("large") ? 413 : 400).json({ error: bad });
  const kind = String(req.body.kind || "fuel");
  const cfg = PROMPTS[kind] || PROMPTS.fuel;
  const parts = [{ inline_data: { mime_type: req.body.mimeType, data: req.body.image } }, { text: cfg.prompt }];
  const { result, status, error } = await askGemini(parts, cfg.schema, cfg.clean, (r) => r[cfg.amountKey]);
  if (error) return res.status(status).json({ error });
  res.json(result);
});
