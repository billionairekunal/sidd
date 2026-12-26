import { createHash, createHmac } from "node:crypto";

// Driver videos live in Cloudflare R2 (private bucket), not in our database. The phone uploads and the office plays through
// short-lived signed links (AWS Signature V4, query form); the keys never leave the server.
const env = (k) => String(process.env[k] || "").trim();
export const r2Ready = () => ["R2_ACCOUNT_ID", "R2_ACCESS_KEY_ID", "R2_SECRET_ACCESS_KEY", "R2_BUCKET"].every(env);

const hmac = (key, s) => createHmac("sha256", key).update(s).digest();
const enc = (s) => encodeURIComponent(s).replace(/[!'()*]/g, (c) => `%${c.charCodeAt(0).toString(16).toUpperCase()}`);

// headers: must be sent exactly like this by whoever uses the link (type and size of an upload are fixed that way).
export function r2Url(method, key, { seconds = 600, headers = {} } = {}) {
  const base = process.env.R2_ENDPOINT || `https://${env("R2_ACCOUNT_ID")}.r2.cloudflarestorage.com`; // R2_ENDPOINT: tests only
  const { host } = new URL(base);
  const now = new Date().toISOString().replace(/[-:]|\.\d{3}/g, "");
  const scope = `${now.slice(0, 8)}/auto/s3/aws4_request`;
  const h = Object.entries({ host, ...headers }).map(([k, v]) => [k.toLowerCase(), String(v)]).sort(([a], [b]) => (a < b ? -1 : 1));
  const signed = h.map(([k]) => k).join(";");
  const query = Object.entries({
    "X-Amz-Algorithm": "AWS4-HMAC-SHA256",
    "X-Amz-Credential": `${env("R2_ACCESS_KEY_ID")}/${scope}`,
    "X-Amz-Date": now,
    "X-Amz-Expires": seconds,
    "X-Amz-SignedHeaders": signed,
  }).map(([k, v]) => `${k}=${enc(v)}`).join("&");
  const path = `/${enc(env("R2_BUCKET"))}/${key.split("/").map(enc).join("/")}`;
  const request = [method, path, query, ...h.map(([k, v]) => `${k}:${v}`), "", signed, "UNSIGNED-PAYLOAD"].join("\n");
  const sign = ["AWS4-HMAC-SHA256", now, scope, createHash("sha256").update(request).digest("hex")].join("\n");
  const k = [scope.slice(0, 8), "auto", "s3", "aws4_request"].reduce(hmac, `AWS4${env("R2_SECRET_ACCESS_KEY")}`);
  return `${base}${path}?${query}&X-Amz-Signature=${hmac(k, sign).toString("hex")}`;
}

// → { size, type } of a stored file, or null.
export async function r2Head(key) {
  const r = await fetch(r2Url("HEAD", key), { method: "HEAD", signal: AbortSignal.timeout(10_000) });
  return r.ok ? { size: Number(r.headers.get("content-length")), type: r.headers.get("content-type") } : null;
}
export const r2Delete = (key) => fetch(r2Url("DELETE", key), { method: "DELETE", signal: AbortSignal.timeout(10_000) }).then((r) => r.ok);
