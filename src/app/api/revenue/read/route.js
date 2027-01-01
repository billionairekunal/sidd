import { read } from "@/server/routes/revenue.js";

export const maxDuration = 180; // two AIs may read one after the other
export const POST = read;
