import jwt from "jsonwebtoken";
import { db } from "./db.js";

// The fallback is only for local development. On Vercel the code is public on
// GitHub, so a missing JWT_SECRET must not fall back to a known value.
export const JWT_SECRET = process.env.JWT_SECRET || (process.env.VERCEL ? null : "dev-secret-change-me");

// LR Creator, transporter and attendance logins sit on people's phones: log in once, stay logged in.
// v = the login's password version: a new password makes every older token useless (sessionOk).
export const signToken = (user) =>
  jwt.sign(
    { id: user.id, employeeId: user.employee_id, name: user.name, role: user.role, transporterId: user.transporter_id ?? undefined, vehicleId: user.role === "coil" ? user.vehicle_id : undefined, v: user.pw_version },
    JWT_SECRET,
    { expiresIn: ["creator", "om", "coil", "transporter", "staff"].includes(user.role) ? "365d" : "12h" }
  );

// Is this token still from the login's present password? Looked up at most every 10 s per login and server.
const sessions = new Map(); // user id → { at, version: Promise }
export const dropSession = (id) => sessions.delete(id);
async function sessionOk(user) {
  let s = sessions.get(user.id);
  if (!s || Date.now() - s.at > 10_000) {
    s = { at: Date.now(), version: db.prepare("SELECT pw_version FROM users WHERE id = ?").get(user.id).then((r) => r?.pw_version) };
    sessions.set(user.id, s);
    s.version.catch(() => sessions.delete(user.id));
  }
  return (await s.version) === (user.v ?? 0); // tokens from before this rule have no v
}

// Minimal Express-style `res` so the route handlers in ./routes stay unchanged.
function recorder() {
  const res = {
    code: 200,
    out: null,
    status(code) {
      res.code = code;
      return res;
    },
    json(data) {
      res.out = Response.json(data, { status: res.code });
      return res;
    },
    end() {
      res.out = new Response(null, { status: res.code });
      return res;
    },
  };
  return res;
}

export const requireRole = (roles) => ({ roles });

/**
 * Wrap an Express-style (req, res) handler as a Next.js route handler.
 * route([options,] handler)
 * options.auth  — require a valid Bearer token (default true)
 * options.roles — if set, user.role must be one of these (403 otherwise)
 */
export function route(...args) {
  const handler = args.pop();
  const { auth = true, roles } = args[0] || {};
  return async (request, ctx) => {
    if (!JWT_SECRET) {
      return Response.json({ error: "Server setup incomplete: JWT_SECRET is not set." }, { status: 500 });
    }
    const res = recorder();
    const url = new URL(request.url);
    const req = {
      params: (await ctx?.params) || {},
      query: Object.fromEntries(url.searchParams),
      body: undefined,
      user: undefined,
    };

    if (auth) {
      const header = request.headers.get("authorization") || "";
      const token = header.startsWith("Bearer ") ? header.slice(7) : null;
      if (!token) return Response.json({ error: "Missing token" }, { status: 401 });
      try {
        req.user = jwt.verify(token, JWT_SECRET);
      } catch {
        return Response.json({ error: "Invalid or expired token" }, { status: 401 });
      }
      try {
        if (!(await sessionOk(req.user))) return Response.json({ error: "Please log in again" }, { status: 401 });
      } catch (err) {
        console.error("[api] session check:", err);
        return Response.json({ error: "Something went wrong on the server. Please try again." }, { status: 500 });
      }
    }

    // Drivers, attendance-only staff, the Om Logistic and the coil truck logins only reach routes that name them; "any login" routes (LRs, clients, vehicles) stay closed.
    const allowed = roles ? roles.includes(req.user?.role) : !["driver", "staff", "om", "coil"].includes(req.user?.role);
    if (!allowed) {
      return Response.json({ error: "Not authorized for this action" }, { status: 403 });
    }

    if (request.method !== "GET" && request.method !== "DELETE") {
      req.body = await request.json().catch(() => undefined);
    }

    const started = Date.now();
    try {
      await handler(req, res); // sync handlers work too
      // Slow answers show in Vercel → Logs (search "[slow]"), so we fix the slowest first.
      const ms = Date.now() - started;
      if (ms > 1000) console.warn(`[slow] ${request.method} ${url.pathname} ${ms} ms`);
    } catch (err) {
      console.error(`[api] ${request.method} ${url.pathname}:`, err);
      return Response.json({ error: "Something went wrong on the server. Please try again." }, { status: 500 });
    }
    return res.out || Response.json({ error: "No response" }, { status: 500 });
  };
}
