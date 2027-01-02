import { db, withTransaction } from "../db.js";
import { route } from "../auth.js";
import { passwordProblem, setPassword } from "../passwords.js";
import { tripMoney, sumWeightKg } from "../../lib/transporters.js";

// Transporters = other companies whose trucks we hire (see src/lib/transporters.js for the money).
// Office manages them; LR Creator and the transporter's own login only read what New LR needs.
const office = { roles: ["owner", "dispatcher"] };
export const isOffice = (user) => user?.role === "owner" || user?.role === "dispatcher";

// Trip rows with their client rate-card routes (client name, rate, and the rate above the weight slab).
export const RATE_SQL = `
  SELECT r.*, rr.client_name, rr.rate AS route_rate, ra.rate AS route_rate_above
    FROM transporter_rates r
    LEFT JOIN rate_routes rr ON rr.id = r.route_id
    LEFT JOIN rate_routes ra ON ra.id = r.route_id_above`;

// A Line transporter's trips = its own + the shared Line rate list (transporter_id NULL).
const LIST_SQL = `
  SELECT t.*,
         (SELECT u.employee_id FROM users u WHERE u.transporter_id = t.id ORDER BY u.id LIMIT 1) AS login_id,
         COALESCE((SELECT json_agg(json_build_object('id', v.id, 'vehicle_no', v.vehicle_no, 'vehicle_type', v.vehicle_type)
                     ORDER BY v.vehicle_no) FROM vehicles v WHERE v.transporter_id = t.id AND v.status <> 'Sold'), '[]') AS vehicles,
         COALESCE((SELECT json_agg(x ORDER BY x.id) FROM (${RATE_SQL}) x
                    WHERE x.transporter_id = t.id OR (t.kind = 'line' AND x.transporter_id IS NULL)), '[]') AS rates
    FROM transporters t`;

const one = (id) => db.prepare(`${LIST_SQL} WHERE t.id = ?`).get(id);

// What each role may see of the rates: Office all, a transporter its own pay rate, LR Creator no money.
function forRole(t, user) {
  if (isOffice(user)) return t;
  const { login_id, ...rest } = t;
  return {
    ...rest,
    rates: t.rates.map(({ client_rate, route_rate, route_rate_above, pay_rate, pay_rate_above, ...r }) =>
      user?.role === "transporter" ? { ...r, pay_rate, pay_rate_above } : r
    ),
  };
}

export const list = route({ roles: ["owner", "dispatcher", "creator", "transporter"] }, async (req, res) => {
  const mine = req.user.role === "transporter";
  const rows = mine
    ? await db.prepare(`${LIST_SQL} WHERE t.id = ?`).all(req.user.transporterId ?? -1)
    : await db.prepare(`${LIST_SQL} ${isOffice(req.user) ? "" : "WHERE t.active"} ORDER BY t.active DESC, t.name`).all();
  res.json(rows.map((t) => forRole(t, req.user)));
});

const text = (v, max = 80) => String(v ?? "").trim().slice(0, max) || null;

function cleanTransporter(b = {}) {
  const out = { name: text(b.name), owner_name: text(b.owner_name), phone: text(b.phone, 20) };
  if (!out.name) return [null, "Company name is required"];
  const gst = Number(b.gst_pct ?? 0);
  if (!Number.isFinite(gst) || gst < 0 || gst > 28) return [null, "GST % must be between 0 and 28"];
  out.gst_pct = gst;
  if (b.code != null && b.code !== "") {
    out.code = String(b.code).trim().toUpperCase();
    if (!/^[A-Z0-9]{2,6}$/.test(out.code)) return [null, "LR prefix: 2–6 letters or numbers"];
  }
  if ("active" in b) out.active = !!b.active;
  if (b.kind === "local" || b.kind === "line") out.kind = b.kind;
  return [out, null];
}

// LR number prefix from the name: "Ganesh Transport" → GAN (GAN2, GAN3 … if taken).
async function freeCode(name) {
  const base = (name.replace(/[^A-Za-z]/g, "").slice(0, 3) || "TR").toUpperCase();
  const taken = new Set((await db.prepare("SELECT code FROM transporters WHERE code LIKE ?").all(`${base}%`)).map((r) => r.code));
  for (let i = 1; ; i++) if (!taken.has(i === 1 ? base : `${base}${i}`)) return i === 1 ? base : `${base}${i}`;
}

const duplicate = (err) => err?.code === "23505";

export const create = route(office, async (req, res) => {
  const [v, error] = cleanTransporter(req.body);
  if (error) return res.status(400).json({ error });
  v.code ??= await freeCode(v.name);
  try {
    const r = await db
      .prepare("INSERT INTO transporters (name, owner_name, phone, gst_pct, code, kind) VALUES (?, ?, ?, ?, ?, ?)")
      .run(v.name, v.owner_name, v.phone, v.gst_pct, v.code, v.kind || "local");
    res.status(201).json(await one(r.lastInsertRowid));
  } catch (err) {
    if (duplicate(err)) return res.status(409).json({ error: "That company name or LR prefix is already used" });
    throw err;
  }
});

export const update = route(office, async (req, res) => {
  const [v, error] = cleanTransporter(req.body);
  if (error) return res.status(400).json({ error });
  const cols = Object.keys(v);
  try {
    const r = await db
      .prepare(`UPDATE transporters SET ${cols.map((c) => `${c} = ?`).join(", ")} WHERE id = ?`)
      .run(...cols.map((c) => v[c]), req.params.id);
    if (!r.changes) return res.status(404).json({ error: "Transporter not found" });
    res.json(await one(req.params.id));
  } catch (err) {
    if (duplicate(err)) return res.status(409).json({ error: "That company name or LR prefix is already used" });
    throw err;
  }
});

// ---------- Trucks ----------

// "mh 14 ab 1234" → "MH-14-AB-1234" (the fleet's style); anything else is kept as typed.
export const plateNo = (s) => {
  const v = String(s ?? "").trim().toUpperCase();
  const m = v.match(/^([A-Z]{2})[\s-]*(\d{1,2})[\s-]*([A-Z]{0,3})[\s-]*(\d{1,4})$/);
  return m ? [m[1], m[2].padStart(2, "0"), m[3], m[4].padStart(4, "0")].filter(Boolean).join("-") : v.replace(/\s+/g, " ");
};

export const addVehicle = route(office, async (req, res) => {
  const no = plateNo(req.body?.vehicle_no);
  if (!no) return res.status(400).json({ error: "Vehicle number is required" });
  const t = await db.prepare("SELECT id, owner_name FROM transporters WHERE id = ?").get(req.params.id);
  if (!t) return res.status(404).json({ error: "Transporter not found" });
  // One of our own trucks that we sold (and now hire back): the same row moves to the transporter,
  // so its old expenses stay with it.
  const sold = await db
    .prepare("SELECT id FROM vehicles WHERE regexp_replace(vehicle_no, '[^A-Z0-9]', '', 'g') = ? AND status = 'Sold' AND transporter_id IS NULL")
    .get(no.replace(/[^A-Z0-9]/g, ""));
  if (sold) {
    await db
      .prepare("UPDATE vehicles SET category = 'transporter', status = 'Available', transporter_id = ?, owner_name = ?, vehicle_type = COALESCE(?, vehicle_type) WHERE id = ?")
      .run(t.id, t.owner_name, text(req.body?.vehicle_type, 40), sold.id);
    return res.status(201).json(await one(t.id));
  }
  try {
    await db
      .prepare(
        "INSERT INTO vehicles (vehicle_no, vehicle_type, owner_name, category, status, transporter_id) VALUES (?, ?, ?, 'transporter', 'Available', ?)"
      )
      .run(no, text(req.body?.vehicle_type, 40), t.owner_name, t.id);
  } catch (err) {
    if (duplicate(err)) return res.status(409).json({ error: `${no} is already in the system (our fleet or another transporter)` });
    throw err;
  }
  res.status(201).json(await one(t.id));
});

export const removeVehicle = route(office, async (req, res) => {
  const { id, vid } = req.params;
  const v = await db.prepare("SELECT id FROM vehicles WHERE id = ? AND transporter_id = ?").get(vid, id);
  if (!v) return res.status(404).json({ error: "Truck not found" });
  const used = await db.prepare("SELECT 1 AS x FROM lrs WHERE vehicle_id = ? LIMIT 1").get(vid);
  // Trucks with LRs stay in the database (old LRs show their number) but leave the lists.
  if (used) await db.prepare("UPDATE vehicles SET status = 'Sold' WHERE id = ?").run(vid);
  else await db.prepare("DELETE FROM vehicles WHERE id = ?").run(vid);
  res.json(await one(id));
});

// ---------- Trips and rates ----------
// /transporters/[id]/rates = that transporter's own trips; /transporters/line/rates = the shared Line rate list.

const money = (v) => {
  const t = String(v ?? "").replace(/,/g, "").trim();
  return t === "" ? null : Number(t);
};
const idOrNull = (v) => Number(v) || null;

function cleanRate(b = {}) {
  const out = { place: text(b.place), from_location: text(b.from_location), to_location: text(b.to_location) };
  if (!out.place || !out.from_location || !out.to_location) return [null, "Trip name, From and To are required"];
  out.unit = b.unit === "ton" ? "ton" : "trip";
  out.client_rate = money(b.client_rate) ?? 0;
  out.pay_rate = money(b.pay_rate) ?? 0;
  out.axle = b.axle === "single" || b.axle === "multi" ? b.axle : null;
  out.route_id = idOrNull(b.route_id);
  out.slab_kg = money(b.slab_kg);
  out.pay_rate_above = out.slab_kg == null ? null : money(b.pay_rate_above);
  out.route_id_above = out.slab_kg == null ? null : idOrNull(b.route_id_above);
  for (const k of ["client_rate", "pay_rate", "slab_kg", "pay_rate_above"]) {
    if (out[k] != null && !(Number.isFinite(out[k]) && out[k] >= 0)) return [null, "Rates and weight must be numbers"];
  }
  if (out.slab_kg != null && out.pay_rate_above == null) return [null, "Fill what we pay above the weight limit"];
  return [out, null];
}

// The shared Line rate list and every client rate-card route (to link trips to Billing).
const lineData = async () => {
  const [rates, routes] = await Promise.all([
    db.prepare(`${RATE_SQL} WHERE r.transporter_id IS NULL ORDER BY r.id`).all(),
    db.prepare("SELECT id, client_name, from_location, to_location, axle, rate FROM rate_routes ORDER BY client_name, id").all(),
  ]);
  return { rates, routes };
};
export const line = route(office, async (req, res) => res.json(await lineData()));

// Shared Line rate list when there's no transporter id in the URL.
const owner = async (req) => {
  if (req.params.id == null) return { id: null, answer: lineData };
  const t = await db.prepare("SELECT id FROM transporters WHERE id = ?").get(req.params.id);
  return t && { id: t.id, answer: () => one(t.id) };
};
const badRoute = (err) => err?.code === "23503"; // route no longer exists

export const addRate = route(office, async (req, res) => {
  const [v, error] = cleanRate(req.body);
  if (error) return res.status(400).json({ error });
  const o = await owner(req);
  if (!o) return res.status(404).json({ error: "Transporter not found" });
  const cols = Object.keys(v);
  try {
    await db
      .prepare(`INSERT INTO transporter_rates (transporter_id, ${cols.join(", ")}) VALUES (?, ${cols.map(() => "?").join(", ")})`)
      .run(o.id, ...cols.map((c) => v[c]));
  } catch (err) {
    if (badRoute(err)) return res.status(400).json({ error: "That rate-card route doesn't exist any more" });
    throw err;
  }
  res.status(201).json(await o.answer());
});

export const updateRate = route(office, async (req, res) => {
  const [v, error] = cleanRate(req.body);
  if (error) return res.status(400).json({ error });
  const o = await owner(req);
  if (!o) return res.status(404).json({ error: "Transporter not found" });
  const cols = Object.keys(v);
  try {
    const r = await db
      .prepare(`UPDATE transporter_rates SET ${cols.map((c) => `${c} = ?`).join(", ")} WHERE id = ? AND transporter_id IS NOT DISTINCT FROM ?`)
      .run(...cols.map((c) => v[c]), req.params.rid, o.id);
    if (!r.changes) return res.status(404).json({ error: "Trip not found" });
  } catch (err) {
    if (badRoute(err)) return res.status(400).json({ error: "That rate-card route doesn't exist any more" });
    throw err;
  }
  res.json(await o.answer());
});

// LRs keep their own copy of the rates, so deleting a trip never changes past money.
export const removeRate = route(office, async (req, res) => {
  const o = await owner(req);
  if (!o) return res.status(404).json({ error: "Transporter not found" });
  await db.prepare("DELETE FROM transporter_rates WHERE id = ? AND transporter_id IS NOT DISTINCT FROM ?").run(req.params.rid, o.id);
  res.json(await o.answer());
});

// ---------- Login ----------
// Creates the transporter's login, or changes its ID / password. It can only make their LRs.

export const setLogin = route(office, async (req, res) => {
  const loginId = String(req.body?.loginId ?? "").trim().toLowerCase();
  const password = String(req.body?.password ?? "");
  if (!/^[a-z0-9._-]{3,30}$/.test(loginId)) return res.status(400).json({ error: "Login ID: 3–30 letters or numbers, no spaces" });
  const t = await db.prepare("SELECT id, name FROM transporters WHERE id = ?").get(req.params.id);
  if (!t) return res.status(404).json({ error: "Transporter not found" });
  const u = await db.prepare("SELECT id, password_hash FROM users WHERE transporter_id = ? ORDER BY id LIMIT 1").get(t.id);
  const problem = (!u || password) && passwordProblem(password, { role: "transporter", employee_id: loginId, password_hash: u?.password_hash });
  if (problem) return res.status(400).json({ error: problem });
  const taken = await db
    .prepare("SELECT id FROM users WHERE lower(employee_id) = ? AND id IS DISTINCT FROM ?")
    .get(loginId, u?.id ?? null);
  if (taken) return res.status(409).json({ error: `Login ID "${loginId}" is already used` });

  await withTransaction(async () => {
    if (u) {
      await db.prepare("UPDATE users SET employee_id = ?, name = ? WHERE id = ?").run(loginId, t.name, u.id);
      if (password) await setPassword({ id: u.id, role: "transporter" }, password, req.user);
    } else {
      const n = await db
        .prepare("INSERT INTO users (employee_id, name, role, password_hash, transporter_id) VALUES (?, ?, 'transporter', '', ?)")
        .run(loginId, t.name, t.id);
      await setPassword({ id: n.lastInsertRowid, role: "transporter" }, password, req.user, "created");
    }
  });
  res.json(await one(t.id));
});

// ---------- Month summary (Office): trips, tons, what we get, what we pay, profit ----------

export const summary = route(office, async (req, res) => {
  const month = /^\d{4}-\d{2}$/.test(req.query.month || "") ? req.query.month : new Date().toISOString().slice(0, 7);
  const [rows, transporters] = await Promise.all([
    db
      .prepare(
        `SELECT l.id, l.lr_no, l.lr_date, l.status, l.transporter_id, l.from_location, l.to_location, l.consignor_name,
                l.t_place, l.t_unit, l.t_gst_pct, v.vehicle_no,
                -- our pay not set when the LR was made: the trip's rate today (0 = still not set)
                COALESCE(l.t_pay_rate, NULLIF(tr.pay_rate, 0)) AS t_pay_rate,
                -- client rate not known when the LR was made: today's rate of its rate-card route
                COALESCE(l.t_client_rate, rr.rate) AS t_client_rate,
                COALESCE((SELECT json_agg(json_build_object('weight_kg', i.weight_kg)) FROM lr_items i WHERE i.lr_id = l.id), '[]') AS items
           FROM lrs l LEFT JOIN vehicles v ON v.id = l.vehicle_id LEFT JOIN rate_routes rr ON rr.id = l.route_id
                LEFT JOIN transporter_rates tr ON tr.id = l.t_rate_id
          WHERE (l.category = 'transporter' OR (l.category = 'coil' AND l.transporter_id IS NOT NULL)) AND l.status <> 'Cancelled' AND l.lr_date LIKE ?
          ORDER BY l.lr_date, l.id`
      )
      .all(`${month}-%`),
    db.prepare("SELECT id, name, owner_name, gst_pct, kind FROM transporters ORDER BY name").all(),
  ]);

  // missing = trips with a rate not known yet (client or our pay); left out of that side and of profit.
  const zero = () => ({ trips: 0, tons: 0, get: 0, pay: 0, gst: 0, payTotal: 0, profit: 0, missing: 0 });
  const add = (a, m, tons) => {
    a.trips += 1;
    a.tons += tons;
    if (m.get == null || m.pay == null) a.missing += 1;
    for (const k of ["get", "pay", "gst", "payTotal", "profit"]) a[k] += m[k] ?? 0;
  };
  const by = new Map(transporters.map((t) => [t.id, { ...t, ...zero(), lrs: [] }]));
  const total = zero();
  const kinds = { local: zero(), line: zero() };
  for (const l of rows) {
    const weightKg = sumWeightKg(l.items);
    const m = tripMoney({ unit: l.t_unit, clientRate: l.t_client_rate, payRate: l.t_pay_rate, gstPct: l.t_gst_pct, weightKg });
    const tons = weightKg / 1000;
    const t = by.get(l.transporter_id);
    const { items, ...lr } = l;
    if (t) {
      add(t, m, tons);
      add(kinds[t.kind] || kinds.local, m, tons);
      t.lrs.push({ ...lr, tons, ...m });
    }
    add(total, m, tons);
  }
  const round = (o) => {
    for (const k of ["tons", "get", "pay", "gst", "payTotal", "profit"]) o[k] = Math.round(o[k] * 1000) / 1000;
    return o;
  };
  res.json({ month, total: round(total), kinds: { local: round(kinds.local), line: round(kinds.line) }, transporters: [...by.values()].map(round) });
});
