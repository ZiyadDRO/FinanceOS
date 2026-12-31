import { test } from "node:test";
import assert from "node:assert/strict";
import { categoryRows, runningSpend, summarize, yearView } from "../src/lib/totals";

type Row = Parameters<typeof summarize>[0][number];
const row = (day: string, category: string, value: number, over: Partial<Row> = {}): Row =>
  ({ day, category, value, amount: value, flow: "spending", key: category.toLowerCase(), ...over });

const txns: Row[] = [
  row("2026-09-01", "Housing", 900),
  row("2026-09-03", "Groceries", 40), row("2026-09-08", "Groceries", 50), row("2026-09-10", "Groceries", 30), row("2026-09-12", "Groceries", -10),
  row("2026-09-02", "Health", 50, { key: "harbor gym" }),
  row("2026-09-05", "Investments", 500, { flow: "investing" }),
  row("2026-09-05", "Income", 2000, { flow: "income", amount: -2000 }),
  row("2026-09-06", "Transfer", 0, { flow: "transfer", amount: 700 }),
  row("2026-08-20", "Groceries", 220),
];

test("a month's totals: refunds reduce spending, transfers and investing don't add to it", () => {
  assert.deepEqual(summarize(txns, "2026-09"), { month: "2026-09", income: 2000, spending: 1060, invested: 500, saved: 940, savingsRate: 0.47 });
  assert.equal(summarize(txns, "2026-09", "2026-09-03").spending, 990);
  assert.equal(summarize([], "2026-09").savingsRate, null);
});

test("running total by day", () => {
  const r = runningSpend(txns, "2026-09");
  assert.equal(r.length, 30);
  assert.deepEqual([r[0], r[1], r[2], r[29]], [900, 950, 990, 1060]);
});

test("category rows compare with budgets and project the month", () => {
  const rows = categoryRows({
    txns, month: "2026-09", through: "2026-09-15", kinds: {},
    budgets: [{ id: "b1", category: "Groceries", amount: 200, period: "monthly", kind: "commitment" }, { id: "b2", category: "Travel", amount: 100, period: "monthly", kind: "commitment" }],
    bills: [{ key: "harbor gym", category: "Health", amount: 50, cadence: "monthly" }, { key: "tv", category: "Entertainment", amount: 120, cadence: "annual" }],
  });
  const by = Object.fromEntries(rows.map((r) => [r.category, r]));
  assert.equal(by.Groceries.actual, 110);
  assert.equal(by.Groceries.projected, 220);       // half the month gone
  assert.equal(by.Groceries.lastMonth, 220);
  assert.equal(by.Housing.projected, 900);         // one charge isn't a trend
  assert.equal(by.Health.projected, 50);           // the bill is already paid
  assert.equal(by.Entertainment.projected, 10);    // annual bill, monthly share
  assert.equal(by.Travel.actual, 0);
  assert.equal(by.Investments.kind, "investing");
  assert.equal(by.Transfer, undefined);
  assert.equal(by.Income, undefined);
});

test("a per-paycheck budget is tracked from payday to payday", () => {
  const [r] = categoryRows({
    txns, month: "2026-09", through: "2026-09-15", kinds: {}, bills: [],
    budgets: [{ id: "b1", category: "Groceries", amount: 60, period: "monthly", kind: "flex" }],
    payPeriod: { start: "2026-09-08", end: "2026-09-22", elapsed: 0.5 },
  }).filter((x) => x.category === "Groceries");
  assert.equal(r.budget, 130);
  assert.equal(r.period?.spent, 70);
});

test("a year view averages only over months with data", () => {
  const y = yearView(txns, [{ id: "b", category: "Groceries", amount: 200, period: "monthly", kind: "commitment" }], {}, 2026, { from: 7, to: 8, partial: true });
  const g = y.categories.find((c) => c.category === "Groceries")!;
  assert.equal(g.total, 330);
  assert.equal(g.avg, 165);
  assert.equal(g.monthsOver, 1); // August only; September isn't finished
  assert.equal(g.peakMonth, 7);
  assert.equal(y.spending[8], 1060);
  assert.equal(y.invested[8], 500);
});
