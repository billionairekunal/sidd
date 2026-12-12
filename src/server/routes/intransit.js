import { db } from "../db.js";
import { route } from "../auth.js";
import { todayIST } from "../../lib/papers.js";
import { openClaims } from "./claims.js";
import { load as loadDiesel } from "./diesel.js";

// GET /api/in-transit → one screen for the office: own trucks on the road now, drivers' spends to check / pay,
// diesel savings to pay and what drivers got this month. Hired (transporter) trucks are left out: we don't pay their drivers.
export const overview = route({ roles: ["owner", "dispatcher"] }, async (_req, res) => {
  const month = todayIST().slice(0, 7);
  const [onRoad, claims, diesel, paid] = await Promise.all([
    db.prepare(
      `SELECT l.id, l.lr_no, l.lr_date, l.category, l.from_location, l.to_location, l.consignee_name, l.vehicle_id,
              v.vehicle_no, v.vehicle_type, p.id AS driver_id, p.name AS driver, p.phone AS driver_phone,
              s.advance, s.maintenance, s.given_on
         FROM lrs l JOIN vehicles v ON v.id = l.vehicle_id
         LEFT JOIN payees p ON p.id = COALESCE(l.driver_id, (SELECT q.id FROM payees q WHERE q.vehicle_id = l.vehicle_id AND q.active
                                                              AND q.kind <> 'staff' ORDER BY q.id LIMIT 1))
         LEFT JOIN trip_sheets s ON s.lr_id = l.id
        WHERE l.status = 'In Transit' AND v.transporter_id IS NULL
        ORDER BY l.lr_date, l.id`
    ).all(),
    openClaims(),
    loadDiesel(),
    db.prepare(
      `SELECT (SELECT COALESCE(SUM(approved_amount), 0) FROM driver_claims WHERE paid_on LIKE ?) AS claims,
              (SELECT COALESCE(SUM(advance + maintenance), 0) FROM trip_sheets WHERE given_on LIKE ?) AS advance,
              (SELECT COALESCE(SUM(amount), 0) FROM diesel_trips WHERE paid_on LIKE ?) AS diesel`
    ).get(`${month}%`, `${month}%`, `${month}%`),
  ]);
  const dieselOf = (lrId) => diesel.trips.find((t) => t.lr_ids.includes(lrId) && !t.closed);
  res.json({
    today: todayIST(),
    onRoad: onRoad.map((l) => {
      const d = dieselOf(l.id);
      return { ...l, diesel: d ? { litres: d.litres, used: d.used, left: d.left } : null };
    }),
    claims,
    dieselToPay: diesel.trips
      .filter((t) => t.closed && t.row.amount > 0 && !t.row.paid_on)
      .map(({ id, lr_no, to_location, vehicle_no, driver, litres, used, row }) => ({ id, lr_no, to_location, vehicle_no, driver, litres, used, rate: row.rate, amount: row.amount, closed_on: row.closed_on })),
    paid: { ...paid, total: paid.claims + paid.advance + paid.diesel },
  });
});
