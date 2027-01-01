// Revenue: money companies paid us (payment advices). Rules shared by the page and the server; no database here.
// Nothing is made for one company: a new company's paper goes through the same reading and the same checks.
export const MAX_FILES = 6;
export const MAX_CHARS = 4_000_000; // base64 of one payment's files: Vercel takes 4.5 MB in one request

const str = (v, max = 200) => String(v ?? "").replace(/\s+/g, " ").trim().slice(0, max);
// "10,084,173.00" → 10084173, "(500.00)" / "500.00-" → -500, unreadable → null. Rounded to paise.
export function money(v) {
  const s = String(v ?? "").trim();
  const d = s.replace(/[^\d.]/g, "").replace(/^\.+/, ""); // "Rs. 500": the dot of Rs. is not a decimal point
  if (!/^\d+(\.\d+)?$/.test(d)) return null;
  return (Math.round(Number(d) * 100) / 100) * (/^\(.*\)$|^\D*-|-$/.test(s) ? -1 : 1);
}
const isDay = (s) => /^\d{4}-\d{2}-\d{2}$/.test(s) && !Number.isNaN(Date.parse(s)) && new Date(s).toISOString().slice(0, 10) === s;
const day = (v) => (isDay(str(v)) ? str(v) : "");

// "ABC WHEELS PRIVATE LIMITED" and "Abc Wheels Pvt. Ltd." are one company.
export const companyKey = (name) => str(name).toLowerCase().split(/[^a-z0-9]+/).filter((w) => w && !/^(pvt|private|ltd|limited|llp|the|m|s)$/.test(w)).join("");
export const sameCompany = (name, known) => known.find((k) => companyKey(k) && companyKey(k) === companyKey(name)) || str(name);

const add = (bills, k) => Math.round(bills.reduce((n, b) => n + (b[k] || 0), 0) * 100) / 100;
export const sumBills = (bills) => add(bills, "net");

// One payment as the AI read it, or as the page sends it → our shape.
export function cleanPayment(p = {}) {
  const bills = (Array.isArray(p.bills) ? p.bills : []).slice(0, 500).map((b) => {
    const net = money(b.net);
    return {
      billNo: str(b.billNo, 40), billDate: day(b.billDate), poNo: str(b.poNo, 40).replace(/^P\.?O\.?\s*(no\.?)?\s*(-|:)?\s*/i, ""), particulars: str(b.particulars), docNo: str(b.docNo, 40),
      gross: money(b.gross) ?? net, tds: money(b.tds) ?? 0, net,
    };
  }).filter((b) => b.billNo || b.net !== null);
  return { company: str(p.company, 120), adviceNo: str(p.adviceNo, 60), payDate: day(p.payDate), tds: money(p.tds) || add(bills, "tds"), amount: money(p.amount), bills }; // many papers print TDS per bill only
}

// missing = cannot be saved; doubts = the person must look and say "I checked it".
export function checkPayment(p, today) {
  const missing = [], doubts = [];
  if (!companyKey(p.company)) missing.push("Company name is empty");
  if (!p.payDate) missing.push("Payment date is empty");
  if (!(p.amount > 0)) missing.push("Amount is empty");
  if (p.bills.some((b) => !b.billNo)) doubts.push("A bill number is empty");
  if (p.bills.some((b) => b.net === null)) doubts.push("A bill amount is empty");
  const off = Math.round((sumBills(p.bills) - (p.amount || 0)) * 100) / 100;
  if (!p.bills.length) doubts.push("No bill list on this paper, so the amount could not be checked");
  else if (p.amount > 0 && Math.abs(off) >= 1) doubts.push(`Bills make ₹${sumBills(p.bills).toLocaleString("en-IN")}, but the payment is ₹${p.amount.toLocaleString("en-IN")} (₹${Math.abs(off).toLocaleString("en-IN")} ${off > 0 ? "more" : "less"})`);
  const nos = p.bills.map((b) => b.billNo.toUpperCase()).filter(Boolean), twice = [...new Set(nos.filter((n, i) => nos.indexOf(n) !== i))];
  if (twice.length) doubts.push(`Bill ${twice.join(", ")} is written two times`);
  if (p.payDate && p.payDate > today) doubts.push("The payment date is in the future");
  return { missing, doubts };
}

// Indian money year: April to March. "2026-11-25" → 2026 (2026-27).
export const moneyYear = (d) => Number(d.slice(0, 4)) - (d.slice(5, 7) < "04" ? 1 : 0);
export const yearName = (y) => `${y}-${String(y + 1).slice(2)}`;

// ---- What the AI is asked ----
export const PROMPT = `You are reading a paper that shows money a company PAID TO a transport company in India: a payment advice,
remittance advice, a payment e-mail, or a bank / UPI credit message. It is a PDF or photos; it may have several pages.

Rules:
- Only report what is written. Missing or unreadable -> "". Never guess, never calculate a number yourself.
- isPayment: false when the paper does not show money paid to a transport company (for example an invoice, a lorry receipt
  or a bill that still has to be paid).
- payments: one entry per payment. Pages of one advice (same advice number) are ONE payment: join their bill lists.
- company = the company that PAID (on an advice: the letterhead at the top, not the "To" / vendor block).
- adviceNo = the payment advice number, else the UTR / transaction / reference number.
- payDate = the date of the advice or payment. All dates as YYYY-MM-DD; Indian papers write day first: 05.11.2026 -> 2026-11-05.
- amount = the net amount paid in the whole payment: the amount in the letter or the last "Net Amount".
  The "Total" at the end of each page is a running total: never use it as amount and never as a bill.
- tds = the total tax deducted (TDS) of the whole payment, "0" when nothing is deducted.
- bills: EVERY row of the table on EVERY page, in order, none left out and none twice.
  billNo = OUR bill number ("Party's Bill No.", "Invoice No.", "Your ref"), copied digit by digit. docNo = the payer's own document number.
  billDate = the bill's date (not the posting date). poNo = the purchase order number only ("PO-123456 ABC" -> "123456").
  particulars = the rest of the description of that row. Its small lines can go on at the top of the next page, without a number
  or amount: they belong to the last row of the page before, they are not a new row.
  gross, tds, net = that row's amounts. A deduction or debit note is its own row, with a minus sign: "-500.00".
- Amounts as written, e.g. "1,250.00".`;
const S = { type: "STRING" };
const need = (properties) => ({ type: "OBJECT", properties, required: Object.keys(properties) });
export const SCHEMA = need({
  isPayment: { type: "BOOLEAN" },
  payments: {
    type: "ARRAY",
    items: need({
      company: S, adviceNo: S, payDate: S, amount: S, tds: S,
      bills: { type: "ARRAY", items: need({ billNo: S, billDate: S, poNo: S, particulars: S, docNo: S, gross: S, tds: S, net: S }) },
    }),
  },
});
