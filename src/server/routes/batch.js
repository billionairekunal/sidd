// POST /api/batch { paths: ["/lrs/stats/summary", "/vehicles", …] }: many GETs in one trip (src/lib/api.js
// sends together what a screen asks for at once). Each path runs its own route handler with the same login,
// so every role check stays where it is. Photos, settings and alerts are left out (big or rare): the
// browser fetches those on their own ({ skip: true }). A new GET route only needs a line here to join.
const ROUTES = {
  "attendance": () => import("@/app/api/attendance/route.js"),
  "attendance/me": () => import("@/app/api/attendance/me/route.js"),
  "billing/period": () => import("@/app/api/billing/period/route.js"),
  "billing/rates": () => import("@/app/api/billing/rates/route.js"),
  "bookings": () => import("@/app/api/bookings/route.js"),
  "bookings/open": () => import("@/app/api/bookings/open/route.js"),
  "claims": () => import("@/app/api/claims/route.js"),
  "coil": () => import("@/app/api/coil/route.js"),
  "coil/desk": () => import("@/app/api/coil/desk/route.js"),
  "clients": () => import("@/app/api/clients/route.js"),
  "diesel": () => import("@/app/api/diesel/route.js"),
  "driver": () => import("@/app/api/driver/route.js"),
  "driver/claims": () => import("@/app/api/driver/claims/route.js"),
  "driver/diesel": () => import("@/app/api/driver/diesel/route.js"),
  "driver/km-history": () => import("@/app/api/driver/km-history/route.js"),
  "driver/logs": () => import("@/app/api/driver/logs/route.js"),
  "driver/salary": () => import("@/app/api/driver/salary/route.js"),
  "driver/trips": () => import("@/app/api/driver/trips/route.js"),
  "employees": () => import("@/app/api/employees/route.js"),
  "employees/[id]/docs": () => import("@/app/api/employees/[id]/docs/route.js"),
  "expenses": () => import("@/app/api/expenses/route.js"),
  "expenses/suggest": () => import("@/app/api/expenses/suggest/route.js"),
  "gps/trips": () => import("@/app/api/gps/trips/route.js"),
  "gps/trips/[id]": () => import("@/app/api/gps/trips/[id]/route.js"),
  "in-transit": () => import("@/app/api/in-transit/route.js"),
  "om": () => import("@/app/api/om/route.js"),
  "logins": () => import("@/app/api/logins/route.js"),
  "lrs": () => import("@/app/api/lrs/route.js"),
  "lrs/[id]": () => import("@/app/api/lrs/[id]/route.js"),
  "lrs/[id]/emails": () => import("@/app/api/lrs/[id]/emails/route.js"),
  "lrs/crew": () => import("@/app/api/lrs/crew/route.js"),
  "lrs/others": () => import("@/app/api/lrs/others/route.js"),
  "lrs/extras": () => import("@/app/api/lrs/extras/route.js"),
  "lrs/places": () => import("@/app/api/lrs/places/route.js"),
  "lrs/delivery/log": () => import("@/app/api/lrs/delivery/log/route.js"),
  "lrs/delivery/pending": () => import("@/app/api/lrs/delivery/pending/route.js"),
  "lrs/reconciliation/summary": () => import("@/app/api/lrs/reconciliation/summary/route.js"),
  "lrs/routes": () => import("@/app/api/lrs/routes/route.js"),
  "lrs/stats/summary": () => import("@/app/api/lrs/stats/summary/route.js"),
  "maintenance": () => import("@/app/api/maintenance/route.js"),
  "maintenance/[id]/detail": () => import("@/app/api/maintenance/[id]/detail/route.js"),
  "maintenance/parts": () => import("@/app/api/maintenance/parts/route.js"),
  "payroll/line-trips": () => import("@/app/api/payroll/line-trips/route.js"),
  "payroll/month": () => import("@/app/api/payroll/month/route.js"),
  "payroll/norms": () => import("@/app/api/payroll/norms/route.js"),
  "payroll/people": () => import("@/app/api/payroll/people/route.js"),
  "revenue/trips": () => import("@/app/api/revenue/trips/route.js"),
  "revenue": () => import("@/app/api/revenue/route.js"),
  "transporters": () => import("@/app/api/transporters/route.js"),
  "transporters/line": () => import("@/app/api/transporters/line/route.js"),
  "transporters/summary": () => import("@/app/api/transporters/summary/route.js"),
  "vehicles": () => import("@/app/api/vehicles/route.js"),
  "vehicles/[id]/renewals": () => import("@/app/api/vehicles/[id]/renewals/route.js"),
};
const TABLE = Object.entries(ROUTES).map(([k, load]) => ({ parts: k.split("/"), load }));

// "lrs/123" → the "lrs/[id]" route with { id: "123" }; a fixed name ("lrs/routes") beats [id].
function find(segs) {
  let best = null;
  for (const r of TABLE) {
    if (r.parts.length !== segs.length) continue;
    const params = {};
    let fixed = 0;
    const ok = r.parts.every((p, i) => (p.startsWith("[") ? ((params[p.slice(1, -1)] = segs[i]), true) : p === segs[i] && ++fixed));
    if (ok && (!best || fixed > best.fixed)) best = { load: r.load, params, fixed };
  }
  return best;
}

export async function POST(request) {
  const auth = request.headers.get("authorization");
  const paths = (await request.json().catch(() => null))?.paths;
  if (!auth || !Array.isArray(paths) || !paths.length || paths.length > 25) {
    return Response.json({ error: "Bad batch" }, { status: 400 });
  }
  const origin = new URL(request.url).origin;
  const out = await Promise.all(
    paths.map(async (p) => {
      try {
        if (typeof p !== "string" || !p.startsWith("/")) return { skip: true };
        const url = new URL(`/api${p}`, origin);
        const segs = url.pathname.slice(5).split("/").map(decodeURIComponent);
        const hit = find(segs);
        const mod = hit && (await hit.load());
        if (!mod?.GET) return { skip: true };
        const r = await mod.GET(new Request(url, { headers: { authorization: auth } }), { params: Promise.resolve(hit.params) });
        const text = await r.text();
        return { s: r.status, b: text ? JSON.parse(text) : null };
      } catch (e) {
        console.error("[batch]", p, e);
        return { skip: true };
      }
    })
  );
  return Response.json(out);
}
