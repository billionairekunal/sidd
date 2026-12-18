// Shared by the LR print designs (browser) and the emailed LR PDF (server).
// LR type for the print: LOCAL / LINE / LOCAL TRANSPORTER / LINE TRANSPORTER / LOCAL OTHER / LINE OTHER.
export const lrKind = (lr) =>
  lr.category === "transporter" ? `${lr.transporter?.kind === "line" ? "Line" : "Local"} Transporter` : lr.category === "line" ? "Line" : lr.category === "local" ? "Local" : lr.category === "other" ? `${{ local: "Local ", line: "Line " }[lr.other_kind] || ""}Other` : "";

// Which Consignment Note design an LR prints and emails with: always the one it was first sent in, because paper copies
// are already out. "old" = LR 01-04 (before the big name went live, 16 Dec 2026 07:57:51 UTC), "big" = big SIDDHESHWAR
// TRANSPORT name (16-18 Dec 2026), "centred" = every LR made since (saved in lrs.print_look).
export const lrLook = (lr) => lr.print_look || (String(lr.created_at || "") < "2026-12-16 07:57:51" ? "old" : "big");

// Every other box the LR form fills (vehicle, driver, invoice, seal…), shared by the Classic and Creative designs.
export function lrDetails(lr) {
  const v = lr.vehicle || {};
  const tax = Number.parseFloat(lr.invoice_tax) || 0;
  return [
    ["Vehicle Type", v.vehicle_type],
    ["Driver", lr.driver?.name || v.driver_name],
    ["Driver Mob.", lr.driver?.phone || v.driver_phone],
    ["Invoice Date", lr.invoice_date ? String(lr.invoice_date).slice(0, 10).split("-").reverse().join("/") : ""],
    ["Taxes (GST)", tax ? `₹${tax.toLocaleString("en-IN")}` : ""],
    ["E-way Bill No.", lr.eway_bill_no],
    ["PO No.", lr.ref_no],
    ["Seal No.", lr.seal_no],
    ["Packing", lr.packing],
    ...(lr.transporter?.name ? [["Transporter", lr.transporter.name]] : []),
  ];
}

// Way Bill — same fields as the printed paper way bill, nothing extra.
// ponytail: blessing / cell are blank until confirmed from the paper; each line hides while empty.
export const COMPANY = {
  blessing: "",
  name: "SIDDHESHWAR TRANSPORT",
  address: "A/p. Kuruli, Tal. Khed, Dist. Pune – 410 501",
  gstin: "27AWVPM0141M1Z2",
  cell: "",
};

export const DECLARATION =
  "We confirm that neither credit on input/capital goods nor the benefit of notification 12/2017 has been availed by us.";

// Can this truck go on a new trip? Local trucks make many trips a day, so one that is on a trip can be picked again.
export const truckFree = (v) => v.status === "Available" || (v.category === "local" && v.status === "In Transit");
// Its running LRs, for the lists: "on trip now, LR 05" (trips = LR numbers, newest first).
export const tripNote = (t) => (t?.trips?.length ? `on trip now, LR ${t.trips[0]}${t.trips.length > 1 ? ` +${t.trips.length - 1}` : ""}` : "");

// Change LR: reasons to tap (or type another).
export const LR_REASONS = ["Truck breakdown", "Driver changed", "Truck changed", "Order cancelled by party", "Invoice changed", "Wrong entry"];

// "Change LR" is for the LR Creator and Office, until the LR is delivered or billed (the server checks it again).
export const lrCanChange = (lr, user) =>
  ["owner", "dispatcher", "creator"].includes(user?.role) && ["Draft", "In Transit"].includes(lr?.status) && !lr.bill_id;

// LR email: a change in one of these fields mails a REVISED LR (src/server/routes/lrmail.js).
// Money (freight, terms), remarks and our ref no. are left out on purpose.
const MAIL_FIELDS = [
  "lr_date", "consignor_name", "consignor_address", "consignor_gstin", "consignee_name", "consignee_address",
  "consignee_gstin", "vehicle_id", "from_location", "to_location", "invoice_no", "invoice_value", "invoice_tax",
  "invoice_total", "invoice_date", "eway_bill_no", "seal_no", "packing",
];
const same = (a, b) => String(a ?? "").trim() === String(b ?? "").trim() || (a != null && b != null && a !== "" && b !== "" && Number(a) === Number(b));
export const mailChanged = (before, after) => MAIL_FIELDS.filter((f) => !same(before?.[f], after?.[f]));

// Invoice No. and E-way Bill No.: exactly 12 digits each (more than one: comma between them).
export const is12 = (s) => String(s ?? "").split(",").every((x) => /^\d{12}$/.test(x.trim()));
// Props for those boxes: numbers and commas only, the browser blocks Continue/Save, red while wrong (globals.css).
export const no12Props = (value, set, required = true) => ({
  value,
  inputMode: "numeric",
  pattern: "\\d{12}(\\s*,\\s*\\d{12})*",
  required,
  title: "12 digits, numbers only. More than one: put a comma between them.",
  "aria-invalid": Boolean(String(value).trim()) && !is12(value),
  onChange: (e) => set(e.target.value.replace(/[^\d,\s]/g, "")),
});
