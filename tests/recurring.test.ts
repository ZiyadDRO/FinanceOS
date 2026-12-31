import { test } from "node:test";
import assert from "node:assert/strict";
import { findCharges, findIncome, fitCadence, perMonth, type Occurrence } from "../src/lib/recurring";
import { addDays } from "../src/lib/dates";

const occ = (key: string, days: string[], value: number | number[], over: Partial<Occurrence> = {}): Occurrence[] =>
  days.map((day, i) => ({ day, key, name: key, value: Array.isArray(value) ? value[i] : value, category: "Subscriptions", flow: "spending", ...over }));

test("a biweekly payday is found from deposits", () => {
  const pay = occ("northwind", ["2026-08-07", "2026-08-21", "2026-09-04", "2026-09-18"], [1840, 1840, 2100, 1840], { flow: "income", category: "Income" });
  const [s] = findIncome(pay, "2026-09-26");
  assert.equal(s.cadence, "biweekly");
  assert.equal(s.amount, 1840);
  assert.equal(s.last, "2026-09-18");
  assert.ok(Math.abs(perMonth(s) - 4000) < 5);
});

test("pay on the 15th and the last day is two paydays a month", () => {
  const pay = occ("acme", ["2026-06-15", "2026-06-30", "2026-07-15", "2026-07-31", "2026-08-15", "2026-08-31"], 2000, { flow: "income" });
  const s = findIncome(pay, "2026-09-05");
  assert.deepEqual(s.map((x) => [x.cadence, x.last]), [["monthly", "2026-08-15"], ["monthly", "2026-08-31"]]);
});

test("pay that stopped, and irregular gifts, are not expected again", () => {
  assert.equal(findIncome(occ("old job", ["2026-01-01", "2026-01-15", "2026-01-29"], 900, { flow: "income" }), "2026-09-26").length, 0);
  assert.equal(findIncome(occ("zelle from pat", ["2026-04-06", "2026-04-23", "2026-06-01", "2026-07-06"], [55, 110, 75, 45], { flow: "income", person: true }), "2026-07-12").length, 0);
});

test("a skipped month still looks monthly", () => {
  assert.equal(fitCadence(["2026-01-09", "2026-02-09", "2026-04-09", "2026-05-09"]), "monthly");
  assert.equal(fitCadence(["2026-01-09", "2026-01-11", "2026-02-25"]), null);
});

test("everyday spending is not mistaken for a subscription", () => {
  const gas = occ("shell", ["2026-07-06", "2026-07-24", "2026-08-14", "2026-09-05"], [47, 44, 50, 46], { category: "Transportation" });
  const taps = occ("metro tap", Array.from({ length: 12 }, (_, i) => addDays("2026-08-03", i * 3)), 2.75, { category: "Travel" });
  const food = occ("safeway", ["2026-07-09", "2026-08-10", "2026-09-08"], [33.4, 51, 24.6], { category: "Groceries" });
  assert.deepEqual(findCharges([...gas, ...taps, ...food], "2026-09-26", "2026-09-27"), []);
});

test("shopping trips that happen to cost the same are not a subscription, but a store membership is", () => {
  const trips = occ("safeway", ["2026-03-12", "2026-04-04", "2026-04-21", "2026-05-25", "2026-06-12", "2026-07-10", "2026-09-09"], [98.4, 36, 24.35, 77.2, 99.1, 58, 98.2], { category: "Groceries" });
  const pair = occ("target", ["2026-06-10", "2026-09-09"], [84, 84.1], { category: "Shopping" });
  assert.deepEqual(findCharges([...trips, ...pair], "2026-09-26", "2026-09-27"), []);
  const plus = occ("safeway", ["2026-06-17", "2026-07-17", "2026-08-17", "2026-09-17"], 9.95, { category: "Groceries" });
  assert.deepEqual(findCharges([...trips, ...plus], "2026-09-26", "2026-09-27").map((c) => [c.amount, c.cadence]), [[9.95, "monthly"]]);
  assert.equal(findCharges(occ("new app", ["2026-08-12", "2026-09-12"], 9.99, { category: "Uncategorized" }), "2026-09-26", "2026-09-27").length, 1);
});

test("real subscriptions are found, with their next date", () => {
  const gym = occ("harbor gym", ["2026-06-07", "2026-07-07", "2026-08-07", "2026-09-07"], 45, { category: "Health" });
  const [c] = findCharges(gym, "2026-09-26", "2026-12-29");
  assert.equal(c.cadence, "monthly");
  assert.equal(c.amount, 45);
  assert.equal(c.next, "2027-01-07");
});

test("one company billing two prices gives two results, and a cancelled one gives none", () => {
  const plan = occ("acme cloud", ["2026-07-12", "2026-08-12", "2026-09-12"], 15);
  const credits = occ("acme cloud", ["2026-07-14", "2026-07-15", "2026-09-03"], [6, 35, 12]);
  assert.deepEqual(findCharges([...plan, ...credits], "2026-09-26", "2026-09-27").map((c) => [c.amount, c.cadence]), [[15, "monthly"]]);
  assert.equal(findCharges(occ("old tv", ["2026-01-10", "2026-02-10", "2026-03-10"], 15), "2026-09-26", "2026-09-27").length, 0);
});
