import { mailSettings, saveMailSettings, removeMailPass, testMail } from "@/server/routes/lrmail.js";

export const GET = mailSettings;
export const PUT = saveMailSettings;
export const DELETE = removeMailPass;
export const POST = testMail;
