// Shared by the LR print designs (browser) and the emailed LR PDF (server).
// LR type for the print: LOCAL / LINE / LOCAL TRANSPORTER / LINE TRANSPORTER.
export const lrKind = (lr) =>
  lr.category === "transporter" ? `${lr.transporter?.kind === "line" ? "Line" : "Local"} Transporter` : lr.category === "line" ? "Line" : lr.category === "local" ? "Local" : "";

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
    ["Ref No.", lr.ref_no],
    ["Seal No.", lr.seal_no],
    ["Packing", lr.packing],
    ...(lr.transporter?.name ? [["Transporter", lr.transporter.name]] : []),
  ];
}

// Way Bill — same fields as the printed paper way bill, nothing extra.
// ponytail: blessing / cell are blank until confirmed from the paper; each line hides while empty.
export const COMPANY = {
  blessing: "",
  name: "SIDDHESHWER TRANSPORT",
  address: "A/p. Kuruli, Tal. Khed, Dist. Pune – 410 501",
  gstin: "27AWVPM0141M1Z2",
  cell: "",
};

export const DECLARATION =
  "We confirm that neither credit on input/capital goods nor the benefit of notification 12/2017 has been availed by us.";
