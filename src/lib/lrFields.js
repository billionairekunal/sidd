// Shared by the LR print designs (browser) and the emailed LR PDF (server).

// Every goods line needs its name: "Said to Contain" is printed on the LR. items = the form's lines. → what to say, or "".
export const NO_GOODS = "Fill Said to Contain (goods name) in every goods line. It is printed on the LR.";
export const goodsProblem = (items) => (items?.length && items.every((i) => String(i?.saidToContain ?? "").trim()) ? "" : NO_GOODS);

// LR type for the print: LOCAL / LINE / LOCAL TRANSPORTER / LINE TRANSPORTER / RETURNABLE / LOCAL OTHER / LINE OTHER /
// RETURNABLE OTHER / RETURNABLE LINE TRANSPORTER OTHER.
export const lrKind = (lr) =>
  lr.category === "coil" ? "Coil" : lr.category === "transporter" ? `${lr.transporter?.kind === "line" ? "Line" : "Local"} Transporter` : lr.category === "line" ? "Line" : lr.category === "local" ? "Local" : lr.category === "returnable" ? ({ returnable: "Returnable Other", transporter: "Returnable Other Line Transporter" }[lr.other_kind] || "Returnable") : lr.category === "other" ? `${{ local: "Local ", line: "Line " }[lr.other_kind] || ""}Other` : "";

// Which Consignment Note design an LR prints and emails with: always the one it was first sent in, because paper copies
// are already out. "old" = LR 01-04 (before the big name went live, 16 Dec 2026 07:57:51 UTC), "big" = big SIDDHESHWAR
// TRANSPORT name (16-18 Dec 2026), "centred" = 18-22 Dec 2026, "short" = every LR made since: like "centred", with the LR no. and
// date beside their names and no second goods description, "named" = since 31 Dec 2026: "short" with the transporter's name (lrs.print_look).
// The small place names beside From / To print in every look: only LRs that have them (from_place, to_place) show them.
export const lrLook = (lr) => lr.print_look || (String(lr.created_at || "") < "2026-12-16 07:57:51" ? "old" : "big");

// Whose truck it is, printed on the LR: only a Local / Line Transporter's or an "Other" truck, never our own.
export const hiredFrom = (lr) => (["transporter", "coil"].includes(lr.category) ? lr.transporter?.name : lr.other_company) || "";

// Returnable LR: packing material (pallets, rings, bags…) coming back on our truck against the party's returnable document.
// No invoice, e-way bill or value; lrs.doc_no = its Returnable Doc No., lrs.invoice_date = its date.
export const isReturn = (lr) => lr?.category === "returnable";
// The client an LR belongs to (Billing, LR email): who sends the goods; for a Returnable LR who gets its material back.
export const lrParty = (lr) => (isReturn(lr) ? lr.consignee_name : lr.consignor_name);
// "Invoice No." columns of the lists: a Returnable LR shows its Doc No. there.
export const billNoOf = (lr) => lr.invoice_no || (lr.doc_no ? `Doc ${lr.doc_no}` : "");

// Om Logistic desk (login role "om"): its LRs have their own numbers T01, T02 … and lrs.om_trip: "out" = our client's plant → Om,
// "back" = Om → the plant, "line" = Om → a line place. Every other LR has none.
export const isOm = (place) => /\bo[mn]\b.*logistic/i.test(place || ""); // "On Logistics" is typed too
export const omTripOf = (from, to, consignor) =>
  isOm(to) ? "out" : String(to || "").trim().toLowerCase().split(/\s+/)[0] === String(consignor || "").trim().toLowerCase().split(/\s+/)[0] ? "back" : "line";
// Between the plant and Om the goods go on a delivery challan, not an invoice: its number is kept in invoice_no.
export const isChallan = (lr) => lr?.om_trip === "out" || lr?.om_trip === "back";
export const paperOf = (lr) => (isChallan(lr) ? "Challan" : "Invoice"); // "Invoice No." / "Challan No." on screens, prints and emails
export const challansOf = (v) => [...new Set(String(v ?? "").toUpperCase().split(/[,&]/).map((x) => x.trim()).filter(Boolean))];
export const challanOk = (v) => challansOf(v).length > 0 && challansOf(v).every((x) => /^(?=.*\d)[A-Z0-9][A-Z0-9/ -]{2,29}$/.test(x));
export const challanProps = (value, set, required = true) => ({
  value,
  required,
  maxLength: 200,
  autoCapitalize: "characters",
  "aria-invalid": Boolean(String(value).trim()) && !challanOk(value),
  onChange: (e) => set(e.target.value.toUpperCase()),
});

// Every other box the LR form fills (vehicle, driver, invoice, seal…), shared by the Classic and Creative designs.
export function lrDetails(lr) {
  const v = lr.vehicle || {};
  const tax = Number.parseFloat(lr.invoice_tax) || 0;
  return [
    ["Vehicle Type", v.vehicle_type],
    ["Driver", lr.driver?.name || v.driver_name],
    ["Driver Mob.", lr.driver?.phone || v.driver_phone],
    ...(isReturn(lr)
      ? [
          ["Returnable Doc No.", lr.doc_no],
          ["Doc Date", lr.invoice_date ? String(lr.invoice_date).slice(0, 10).split("-").reverse().join("/") : ""],
          ["Seal No.", lr.seal_no],
        ]
      : [
          [`${paperOf(lr)} Date`, lr.invoice_date ? String(lr.invoice_date).slice(0, 10).split("-").reverse().join("/") : ""],
          ["Taxes (GST)", tax ? `₹${tax.toLocaleString("en-IN")}` : ""],
          ["E-way Bill No.", lr.eway_bill_no],
          ["PO No.", lr.ref_no],
          ["Seal No.", lr.seal_no],
          ["Packing", lr.packing],
        ]),
    ...(lr.transporter?.name ? [["Transporter", lr.transporter.name]] : lrLook(lr) === "named" && hiredFrom(lr) ? [["Transporter", hiredFrom(lr)]] : []),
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
// ret = a Returnable LR: the truck loads it where it has just unloaded, so its first LR is often still In Transit.
export const truckFree = (v, ret = false) => v.status === "Available" || ((ret || v.category === "local") && v.status === "In Transit");
// Another truck (its category) for a booking whose LR is made: like the truck now, or of the LR's own type; any for a Returnable LR.
export const fitsLr = (b, category) => [b.category, b.lr_category].includes(category) || b.lr_category === "returnable";
// Its running LRs, for the lists: "on trip now, LR 05" (trips = LR numbers, newest first).
export const tripNote = (t) => (t?.trips?.length ? `on trip now, LR ${t.trips[0]}${t.trips.length > 1 ? ` +${t.trips.length - 1}` : ""}` : "");

// Change LR: reasons to tap (or type another).
export const LR_REASONS = ["Truck breakdown", "Driver changed", "Truck changed", "Order cancelled by party", "Invoice changed", "Wrong entry"];

// "Change LR" is for the LR Creator and Office, until the LR is delivered or billed (the server checks it again).
export const lrCanChange = (lr, user) =>
  ["owner", "dispatcher", ...(lr?.category === "coil" ? [] : ["creator"])].includes(user?.role) && ["Draft", "In Transit"].includes(lr?.status) && !lr.bill_id; // a coil LR: Office only (views/CoilLR.jsx)

// "Cancel LR" is for Office, until the LR is paid or billed (the server checks it again, with money given for its trip), with a real reason.
export const lrCanCancel = (lr, user) =>
  ["owner", "dispatcher"].includes(user?.role) && ["Draft", "In Transit", "Delivered", "Disputed"].includes(lr?.status) && !lr.bill_id;
export const reasonOk = (s) => (String(s ?? "").match(/[\p{L}\p{N}]/gu) || []).length >= 3;

// LR email: a change in one of these fields mails a REVISED LR (src/server/routes/lrmail.js).
// Money (freight, terms), remarks and our ref no. are left out on purpose.
const MAIL_FIELDS = [
  "lr_date", "consignor_name", "consignor_address", "consignor_gstin", "consignee_name", "consignee_address",
  "consignee_gstin", "vehicle_id", "from_location", "to_location", "from_place", "to_place", "invoice_no", "invoice_value", "invoice_tax",
  "invoice_total", "invoice_date", "eway_bill_no", "seal_no", "packing", "doc_no",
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

// Coil LR: the load in tons, as typed ("33.704"). → number, or null when it can't be right for one truck.
export const coilTons = (v) => {
  const s = String(v ?? "").trim(), n = Number(s);
  return /^\d{1,2}(\.\d{1,3})?$/.test(s) && n >= 1 && n <= 60 ? n : null;
};
// A steel company's invoice number: letters and digits as printed (not our client's 12 digits).
export const coilInvoiceOk = (v) => challanOk(v);

// Scanned photos kept with one LR. 15 × 200 KB (ScanLR shrinks them) still fits the live server's 4.5 MB request.
export const MAX_LR_PHOTOS = 15;
