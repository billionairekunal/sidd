import { info, subscribe, unsubscribe } from "@/server/routes/push.js";

export const GET = info;
export const POST = subscribe;
export const DELETE = unsubscribe;
