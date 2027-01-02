import { db, withTransaction } from "../db.js";
import { dropSession, route } from "../auth.js";
import { isDate } from "../../lib/papers.js";
import { KINDS, payrollRow, normFor, isMonth, monthRange, monthLabel } from "../../lib/payroll.js";

const office = { roles: ["owner", "dispatcher"] };
const KIND_KEYS = KINDS.map((k) => k.key);
const num = (v) => (v === "" || v == null ? 0 : Number(v));
const text = (v, max = 80) => String(v ?? "").trim().slice(0, max) || null;

// LRs of a month with their driver: the driver saved on the LR, else the truck's current driver.
// (No question marks in SQL text except parameters: db.prepare turns each one into a parameter.)
export const LR_SQL = `
  SELECT l.id, l.lr_no, l.lr_date, l.status, l.category, l.from_location, l.to_location, l.consignee_name,
         l.vehicle_id, v.vehicle_no, v.vehicle_type,
         COALESCE(l.driver_id, (SELECT p.id FROM payees p WHERE p.vehicle_id = l.vehicle_id AND p.active
                                 AND p.kind <> 'staff' AND l.driver_name IS NULL ORDER BY p.id LIMIT 1)) AS driver_id
    FROM lrs l LEFT JOIN vehicles v ON v.id = l.vehicle_id
   WHERE l.lr_date BETWEEN ? AND ? AND l.status NOT IN ('Draft', 'Cancelled') AND l.category NOT IN ('other', 'coil') AND l.other_vehicle_no IS NULL`; // Other / Returnable Other = outside truck: not our drivers. Coil = typed drivers of the coil desk, per ton

// People with their per-trip rates, in one query.
const peopleWithRates = (where = "TRUE", ...params) =>
  db.prepare(
    `SELECT p.*, v.vehicle_no,
            COALESCE((SELECT json_agg(r ORDER BY r.id) FROM payee_rates r WHERE r.payee_id = p.id), '[]') AS rates
       FROM payees p LEFT JOIN vehicles v ON v.id = p.vehicle_id WHERE ${where} ORDER BY p.kind, p.name`
  ).all(...params);

// ---------- Monthly payroll ----------

// `who` narrows it to some people (SQL condition + params).
export async function loadMonth(month, ...who) {
  const [from, to] = monthRange(month);
  const [people, lrs, saved, sheets] = await Promise.all([
    peopleWithRates(...who),
    db.prepare(`${LR_SQL} ORDER BY l.lr_date, l.id`).all(from, to),
    db.prepare("SELECT * FROM payroll WHERE month = ?").all(month),
    db.prepare(
      `SELECT s.*, l.driver_id AS lr_driver FROM trip_sheets s JOIN lrs l ON l.id = s.lr_id
        WHERE s.given_on IS NOT NULL AND l.lr_date BETWEEN ? AND ?`
    ).all(from, to),
  ]);
  const rows = people
    .filter((p) => p.active || saved.some((s) => s.payee_id === p.id))
    .map((p) => {
      const s = saved.find((x) => x.payee_id === p.id) || {};
      const trips = p.kind === "staff" ? [] : lrs.filter((l) => l.driver_id === p.id);
      const calc = payrollRow(p, trips, p.rates, s);
      const tripSheets = sheets.filter((x) => x.payee_id === p.id);
      return {
        payee: p,
        saved: s.id ? s : null,
        ...calc,
        // Once paid, the amounts paid are what counts.
        net: s.paid_on ? s.net : calc.net,
        tripAdvances: tripSheets.reduce((t, x) => t + x.advance + x.maintenance, 0),
      };
    });
  return { month, label: monthLabel(month), rows, unassigned: lrs.filter((l) => !l.driver_id).length };
}

export const month = route(office, async (req, res) => {
  if (!isMonth(req.query.month)) return res.status(400).json({ error: "month (YYYY-MM) is required" });
  res.json(await loadMonth(req.query.month));
});

// A driver's own pay, worked out exactly like the office's Salaries screen.
export const mySalary = route({ roles: ["driver"] }, async (req, res) => {
  if (!isMonth(req.query.month)) return res.status(400).json({ error: "month (YYYY-MM) is required" });
  const { rows } = await loadMonth(req.query.month, "p.user_id = ? AND p.active AND p.kind <> 'staff'", req.user.id);
  const r = rows[0];
  if (!r) return res.status(404).json({ error: "Your salary isn't set up yet. Please call the office." });
  const paid = r.saved?.paid_on ? r.saved : null; // once paid, show the amounts that were paid
  res.json({
    kind: r.payee.kind,
    since: r.payee.created_at.slice(0, 7),
    fixed: paid?.fixed_salary ?? r.fixed,
    bhatta: paid?.bhatta ?? r.bhatta,
    tripCount: paid?.trip_count ?? r.tripCount,
    tripPay: paid?.trip_pay ?? r.tripPay,
    unpriced: r.unpriced,
    advance: r.advance,
    adjustment: r.adjustment,
    net: r.net,
    tripAdvances: r.tripAdvances,
    paidOn: paid?.paid_on ?? null,
    mode: paid?.mode ?? null,
  });
});

async function savedRow(month, payeeId) {
  return db.prepare("SELECT * FROM payroll WHERE month = ? AND payee_id = ?").get(month, payeeId);
}

// PATCH { month, payee_id, advance_taken, adjustment, note } — office inputs before paying.
export const saveInputs = route(office, async (req, res) => {
  const b = req.body || {};
  if (!isMonth(b.month)) return res.status(400).json({ error: "month is required" });
  const existing = await savedRow(b.month, b.payee_id);
  if (existing?.paid_on) return res.status(400).json({ error: "Already paid — undo the payment to change it" });
  const adv = num(b.advance_taken);
  if (!(adv >= 0)) return res.status(400).json({ error: "Advance taken must be 0 or more" });
  if (!Number.isFinite(num(b.adjustment))) return res.status(400).json({ error: "Adjustment must be a number" });
  await db.prepare(
    `INSERT INTO payroll (month, payee_id, advance_taken, adjustment, note) VALUES (?, ?, ?, ?, ?)
     ON CONFLICT (month, payee_id) DO UPDATE SET advance_taken = EXCLUDED.advance_taken, adjustment = EXCLUDED.adjustment, note = EXCLUDED.note`
  ).run(b.month, b.payee_id, adv, num(b.adjustment), text(b.note, 120));
  res.json({ ok: true });
});

// POST { month, payee_id, paid_on, paid_by, mode } — pay the month's net and write it into the
// expense book (Salary / Driver Payment). { month, payee_id, undo: true } reverses it.
export const pay = route(office, async (req, res) => {
  const b = req.body || {};
  if (!isMonth(b.month)) return res.status(400).json({ error: "month is required" });
  const existing = await savedRow(b.month, b.payee_id);

  if (b.undo) {
    if (!existing?.paid_on) return res.json({ ok: true });
    await withTransaction(async () => {
      if (existing.expense_id) await db.prepare("DELETE FROM expenses WHERE id = ?").run(existing.expense_id);
      await db.prepare(
        "UPDATE payroll SET paid_on = NULL, paid_by = NULL, mode = NULL, expense_id = NULL, fixed_salary = NULL, bhatta = NULL, trip_count = NULL, trip_pay = NULL, net = NULL WHERE id = ?"
      ).run(existing.id);
    });
    return res.json({ ok: true });
  }

  if (existing?.paid_on) return res.status(400).json({ error: "Already paid" });
  if (!isDate(b.paid_on)) return res.status(400).json({ error: "Paid date is required" });
  if (!text(b.paid_by)) return res.status(400).json({ error: "Paid by is required" });
  const data = await loadMonth(b.month);
  const row = data.rows.find((r) => r.payee.id === Number(b.payee_id));
  if (!row) return res.status(404).json({ error: "Person not found" });
  if (!(row.net > 0)) return res.status(400).json({ error: "Nothing to pay this month" });
  const p = row.payee;
  await withTransaction(async () => {
    const e = await db.prepare(
      "INSERT INTO expenses (exp_date, paid_by, paid_to, reason, amount, category, vehicle_id, created_by) VALUES (?, ?, ?, ?, ?, ?, ?, ?)"
    ).run(
      b.paid_on, text(b.paid_by), p.name,
      `${p.kind === "staff" ? "Salary" : "Driver pay"} ${data.label}${text(b.mode) ? ` (${text(b.mode)})` : ""}`,
      row.net, p.kind === "staff" ? "Salary" : "Driver Payment", p.vehicle_id, req.user.id
    );
    await db.prepare(
      `INSERT INTO payroll (month, payee_id, advance_taken, adjustment, fixed_salary, bhatta, trip_count, trip_pay, net, paid_on, paid_by, mode, expense_id)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT (month, payee_id) DO UPDATE SET fixed_salary = EXCLUDED.fixed_salary, bhatta = EXCLUDED.bhatta,
         trip_count = EXCLUDED.trip_count, trip_pay = EXCLUDED.trip_pay, net = EXCLUDED.net, paid_on = EXCLUDED.paid_on,
         paid_by = EXCLUDED.paid_by, mode = EXCLUDED.mode, expense_id = EXCLUDED.expense_id`
    ).run(b.month, p.id, row.advance, row.adjustment, row.fixed, row.bhatta, row.tripCount, row.tripPay, row.net, b.paid_on, text(b.paid_by), text(b.mode, 30), e.lastInsertRowid);
  });
  res.json({ ok: true });
});

// ---------- Line trips: standard issue per trip ----------

const SHEET_COLS = ["advance", "maintenance", "diesel_litres", "diesel_amount", "adblue"];

export const lineTrips = route(office, async (req, res) => {
  if (!isMonth(req.query.month)) return res.status(400).json({ error: "month (YYYY-MM) is required" });
  const [from, to] = monthRange(req.query.month);
  const [lrs, norms, people, sheets] = await Promise.all([
    db.prepare(`${LR_SQL} AND l.category = 'line' ORDER BY l.lr_date, l.id`).all(from, to),
    db.prepare("SELECT * FROM trip_norms ORDER BY sort, id").all(),
    db.prepare("SELECT id, name FROM payees").all(),
    db.prepare("SELECT s.* FROM trip_sheets s JOIN lrs l ON l.id = s.lr_id WHERE l.lr_date BETWEEN ? AND ?").all(from, to),
  ]);
  res.json({
    month: req.query.month,
    norms,
    trips: lrs.map((l) => ({
      ...l,
      driver: people.find((p) => p.id === l.driver_id)?.name || null,
      norm: normFor(l, norms),
      sheet: sheets.find((s) => s.lr_id === l.id) || null,
    })),
  });
});

// POST { lr_id, advance, maintenance, diesel_litres, diesel_amount, diesel_paid, adblue, notes }
//   + give: { given_on, paid_by } → hand it over: cash (advance + maintenance, and diesel if paid in
//     cash) goes into the expense book.   { lr_id, undo: true } → take back (removes those entries).
export const saveSheet = route(office, async (req, res) => {
  const b = req.body || {};
  const lr = await db.prepare(`${LR_SQL} AND l.id = ?`).get("1900-01-01", "2999-12-31", b.lr_id);
  if (!lr) return res.status(404).json({ error: "Trip not found" });
  const sheet = await db.prepare("SELECT * FROM trip_sheets WHERE lr_id = ?").get(lr.id);

  if (b.undo) {
    if (!sheet?.given_on) return res.json({ ok: true });
    await withTransaction(async () => {
      for (const id of [sheet.expense_id, sheet.diesel_expense_id]) if (id) await db.prepare("DELETE FROM expenses WHERE id = ?").run(id);
      await db.prepare("UPDATE trip_sheets SET given_on = NULL, paid_by = NULL, expense_id = NULL, diesel_expense_id = NULL WHERE id = ?").run(sheet.id);
    });
    return res.json({ ok: true });
  }
  if (sheet?.given_on) return res.status(400).json({ error: "Already given — take it back first to change it" });

  const v = Object.fromEntries(SHEET_COLS.map((k) => [k, num(b[k])]));
  if (SHEET_COLS.some((k) => !(v[k] >= 0))) return res.status(400).json({ error: "Amounts must be 0 or more" });
  const dieselPaid = b.diesel_paid === "cash" ? "cash" : "credit";
  const give = b.give;
  if (give && (!isDate(give.given_on) || !text(give.paid_by))) return res.status(400).json({ error: "Date and paid by are required" });
  const driverName = lr.driver_id ? (await db.prepare("SELECT name FROM payees WHERE id = ?").get(lr.driver_id))?.name : null;

  await withTransaction(async () => {
    let expenseId = null;
    let dieselExpenseId = null;
    if (give) {
      const add = (amount, category, what) =>
        db.prepare(
          "INSERT INTO expenses (exp_date, paid_by, paid_to, reason, amount, category, vehicle_id, created_by) VALUES (?, ?, ?, ?, ?, ?, ?, ?)"
        ).run(give.given_on, text(give.paid_by), driverName || lr.vehicle_no || "Driver", `${what} ${lr.lr_no} to ${lr.to_location}`, amount, category, lr.vehicle_id, req.user.id);
      if (v.advance + v.maintenance > 0) expenseId = (await add(v.advance + v.maintenance, "Driver Payment", "Trip advance")).lastInsertRowid;
      if (dieselPaid === "cash" && v.diesel_amount > 0) dieselExpenseId = (await add(v.diesel_amount, "Diesel & Fuel", `Diesel ${v.diesel_litres} L,`)).lastInsertRowid;
    }
    await db.prepare(
      `INSERT INTO trip_sheets (lr_id, payee_id, advance, maintenance, diesel_litres, diesel_amount, diesel_paid, adblue, notes, given_on, paid_by, expense_id, diesel_expense_id)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT (lr_id) DO UPDATE SET payee_id = EXCLUDED.payee_id, advance = EXCLUDED.advance, maintenance = EXCLUDED.maintenance,
         diesel_litres = EXCLUDED.diesel_litres, diesel_amount = EXCLUDED.diesel_amount, diesel_paid = EXCLUDED.diesel_paid,
         adblue = EXCLUDED.adblue, notes = EXCLUDED.notes, given_on = EXCLUDED.given_on, paid_by = EXCLUDED.paid_by,
         expense_id = EXCLUDED.expense_id, diesel_expense_id = EXCLUDED.diesel_expense_id`
    ).run(lr.id, lr.driver_id, v.advance, v.maintenance, v.diesel_litres, v.diesel_amount, dieselPaid, v.adblue, text(b.notes, 120),
      give ? give.given_on : null, give ? text(give.paid_by) : null, expenseId, dieselExpenseId);
  });
  res.json({ ok: true });
});

// ---------- People (drivers, office staff) and their per-trip rates ----------

function cleanPerson(b = {}) {
  const out = {
    kind: b.kind,
    name: text(b.name, 60),
    phone: text(b.phone, 20),
    vehicle_id: Number(b.vehicle_id) || null,
    fixed_salary: num(b.fixed_salary),
    bhatta: num(b.bhatta),
    default_rate: b.default_rate === "" || b.default_rate == null ? null : Number(b.default_rate),
    active: b.active !== false,
    notes: text(b.notes, 200),
  };
  if (!KIND_KEYS.includes(out.kind)) return [null, "Pick driver type or office staff"];
  if (!out.name) return [null, "Name is required"];
  if (![out.fixed_salary, out.bhatta, out.default_rate ?? 0].every((n) => n >= 0)) return [null, "Amounts must be 0 or more"];
  const rates = (Array.isArray(b.rates) ? b.rates : [])
    .map((r) => ({ place: text(r.place, 60), rate: num(r.rate) }))
    .filter((r) => r.place);
  if (rates.some((r) => !(r.rate >= 0))) return [null, "Rates must be 0 or more"];
  return [{ ...out, rates }, null];
}
const PERSON_COLS = ["kind", "name", "phone", "vehicle_id", "fixed_salary", "bhatta", "default_rate", "active", "notes"];

async function writeRates(payeeId, rates) {
  await db.prepare("DELETE FROM payee_rates WHERE payee_id = ?").run(payeeId);
  if (rates.length) {
    await db.prepare(`INSERT INTO payee_rates (payee_id, place, rate) VALUES ${rates.map(() => "(?, ?, ?)").join(", ")}`)
      .run(...rates.flatMap((r) => [payeeId, r.place, r.rate]));
  }
}

export const listPeople = route(office, async (req, res) => res.json(await peopleWithRates()));

export const createPerson = route(office, async (req, res) => {
  const [v, error] = cleanPerson(req.body);
  if (error) return res.status(400).json({ error });
  const id = await withTransaction(async () => {
    const r = await db.prepare(`INSERT INTO payees (${PERSON_COLS}) VALUES (${PERSON_COLS.map(() => "?")})`).run(...PERSON_COLS.map((k) => v[k]));
    await writeRates(r.lastInsertRowid, v.rates);
    return r.lastInsertRowid;
  });
  res.status(201).json((await peopleWithRates("p.id = ?", id))[0]);
});

export const updatePerson = route(office, async (req, res) => {
  const [v, error] = cleanPerson(req.body);
  if (error) return res.status(400).json({ error });
  await withTransaction(async () => {
    await db.prepare(`UPDATE payees SET ${PERSON_COLS.map((k) => `${k} = ?`)} WHERE id = ?`).run(...PERSON_COLS.map((k) => v[k]), req.params.id);
    await writeRates(Number(req.params.id), v.rates);
    if (!v.active) {
      await db.prepare("DELETE FROM attendance_faces WHERE payee_id = ?").run(req.params.id); // left: wipe the saved face
      await logOut(req.params.id);
    }
  });
  res.json((await peopleWithRates("p.id = ?", req.params.id))[0]);
});

// Somebody who left: their phone is logged out too (auth.js checks pw_version).
async function logOut(payeeId) {
  const u = await db.prepare("UPDATE users SET pw_version = pw_version + 1 WHERE id = (SELECT user_id FROM payees WHERE id = ?) RETURNING id").get(payeeId);
  if (u) dropSession(u.id);
}

// Someone with paid months, trip spends, diesel trips or attendance is kept (marked left) so the pay history stays; others are deleted.
export const removePerson = route(office, async (req, res) => {
  await logOut(req.params.id);
  const paid = await db.prepare("SELECT 1 FROM payroll WHERE payee_id = ? AND paid_on IS NOT NULL UNION ALL SELECT 1 FROM driver_claims WHERE payee_id = ? UNION ALL SELECT 1 FROM diesel_trips WHERE payee_id = ? UNION ALL SELECT 1 FROM attendance WHERE payee_id = ? LIMIT 1").get(req.params.id, req.params.id, req.params.id, req.params.id);
  if (paid) {
    await db.prepare("UPDATE payees SET active = false WHERE id = ?").run(req.params.id);
    await db.prepare("DELETE FROM attendance_faces WHERE payee_id = ?").run(req.params.id);
    return res.json({ ok: true, kept: true });
  }
  await db.prepare("DELETE FROM payees WHERE id = ?").run(req.params.id);
  res.json({ ok: true });
});

// ---------- Line trip norms ----------

function cleanNorm(b = {}) {
  const out = {
    trip: text(b.trip, 80),
    destination: text(b.destination, 60),
    axle: b.axle === "single" || b.axle === "multi" ? b.axle : null,
    advance: num(b.advance),
    diesel_litres: num(b.diesel_litres),
    adblue: num(b.adblue),
    maintenance: num(b.maintenance),
    sort: Number.parseInt(b.sort, 10) || 0,
  };
  if (!out.trip || !out.destination) return [null, "Trip and destination are required"];
  if (["advance", "diesel_litres", "adblue", "maintenance"].some((k) => !(out[k] >= 0))) return [null, "Amounts must be 0 or more"];
  return [out, null];
}
const NORM_COLS = ["trip", "destination", "axle", "advance", "diesel_litres", "adblue", "maintenance", "sort"];

export const listNorms = route(office, async (req, res) => res.json(await db.prepare("SELECT * FROM trip_norms ORDER BY sort, id").all()));

export const createNorm = route(office, async (req, res) => {
  const [v, error] = cleanNorm(req.body);
  if (error) return res.status(400).json({ error });
  const r = await db.prepare(`INSERT INTO trip_norms (${NORM_COLS}) VALUES (${NORM_COLS.map(() => "?")})`).run(...NORM_COLS.map((k) => v[k]));
  res.status(201).json(await db.prepare("SELECT * FROM trip_norms WHERE id = ?").get(r.lastInsertRowid));
});

export const updateNorm = route(office, async (req, res) => {
  const [v, error] = cleanNorm(req.body);
  if (error) return res.status(400).json({ error });
  await db.prepare(`UPDATE trip_norms SET ${NORM_COLS.map((k) => `${k} = ?`)} WHERE id = ?`).run(...NORM_COLS.map((k) => v[k]), req.params.id);
  res.json(await db.prepare("SELECT * FROM trip_norms WHERE id = ?").get(req.params.id));
});

export const removeNorm = route(office, async (req, res) => {
  await db.prepare("DELETE FROM trip_norms WHERE id = ?").run(req.params.id);
  res.json({ ok: true });
});
