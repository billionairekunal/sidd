import { share, startShare, stopShare } from "@/server/routes/track.js";

export const GET = share;
export const POST = startShare;
export const DELETE = stopShare;
