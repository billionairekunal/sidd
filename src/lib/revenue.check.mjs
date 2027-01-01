// node src/lib/revenue.check.mjs
import assert from "node:assert/strict";
import { checkPayment, cleanPayment, companyKey, money, moneyYear, sameCompany, yearName } from "./revenue.js";

assert.deepEqual(["10,084,173.00", "₹ 1,250.50", "(500.00)", "-500", "500.00-", "Rs. 80", "", "abc", "1.2.3"].map(money), [10084173, 1250.5, -500, -500, -500, 80, null, null, null]);
assert.equal(companyKey("M/s ABC WHEELS PRIVATE LIMITED"), companyKey("Abc Wheels Pvt. Ltd."));
assert.notEqual(companyKey("ABC Wheels"), companyKey("ABC Steels"));
assert.equal(sameCompany("ABC WHEELS PRIVATE LIMITED", ["Xyz", "Abc Wheels"]), "Abc Wheels");
assert.deepEqual([moneyYear("2026-03-31"), moneyYear("2026-04-01"), yearName(2026)], [2025, 2026, "2026-27"]);

const paper = { company: "ABC", adviceNo: "7", payDate: "2026-11-25", amount: "1,500.00", bills: [{ billNo: "1", poNo: "PO-123", net: "1,000.00" }, { billNo: "2", net: "1,000.00", tds: "20" }, { billNo: "D1", net: "-500.00" }, { billNo: "", net: "" }] };
const p = cleanPayment(paper);
assert.deepEqual([p.bills.length, p.bills[0].poNo, p.amount, p.tds], [3, "123", 1500, 20]);
assert.deepEqual(checkPayment(p, "2026-12-01"), { missing: [], doubts: [] });
assert.match(checkPayment({ ...p, amount: 1600 }, "2026-12-01").doubts[0], /₹100 less/);
assert.match(checkPayment({ ...p, bills: [p.bills[0], { ...p.bills[0], net: 500 }] }, "2026-12-01").doubts[0], /two times/);
assert.equal(checkPayment({ ...p, bills: [] }, "2026-12-01").doubts.length, 1);
assert.match(checkPayment(p, "2026-11-01").doubts[0], /future/);
assert.equal(checkPayment(cleanPayment({ payDate: "2026-02-31" }), "2026-12-01").missing.length, 3);
console.log("revenue rules ok");
