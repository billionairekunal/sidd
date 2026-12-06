import { listParts, upsertPart, removePart, overview } from "@/server/routes/maintenance.js";

export const GET = overview;
export const POST = upsertPart;
