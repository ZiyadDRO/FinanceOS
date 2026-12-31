import { test } from "node:test";
import assert from "node:assert/strict";
import { project, type ForecastInputs } from "../src/lib/forecast";

const base = (over: Partial<ForecastInputs> = {}): ForecastInputs =>
  ({ start: "2026-12-29", cash: 1000, netWorth: 5000, cardDebt: 0, paydays: [], bills: [], dated: [], dailySpend: 0, monthlyInvest: 0, ...over });

test("starts from today's real balance", () => {
  const f = project(base({ dailySpend: 10 }), 30);
  assert.deepEqual(f.points[0], { day: "2026-12-29", cash: 1000, netWorth: 5000 });
  assert.equal(f.points.length, 31);
  assert.equal(f.end.cash, 700);
  assert.equal(f.end.netWorth, 4700);
});

test("a bill lowers net worth, because the money is gone", () => {
  const f = project(base({ dated: [{ day: "2026-12-30", name: "Rent", amount: -400 }] }), 7);
  assert.equal(f.points[1].cash, 600); // due tomorrow, and not skipped
  assert.equal(f.end.netWorth, 4600);
});

test("a bill due today is still counted", () => {
  const f = project(base({ dated: [{ day: "2026-12-29", name: "Rent", amount: -400 }] }), 7);
  assert.equal(f.points[0].cash, 1000);
  assert.equal(f.end.cash, 600);
});

test("investing and paying cards move cash, not net worth", () => {
  const f = project(base({ cardDebt: 200, monthlyInvest: 304.375 }), 30);
  assert.equal(f.end.cash, 500);
  assert.equal(f.end.netWorth, 5000);
});

test("paydays land on their real dates", () => {
  const f = project(base({ paydays: [{ name: "Pay", amount: 1100, cadence: "biweekly", last: "2026-09-18" }] }), 30);
  assert.deepEqual(f.events.map((e) => e.day), ["2027-01-08", "2027-01-22"]);
  assert.equal(f.end.cash, 3200);
});

test("a payday on the calendar replaces the predicted one", () => {
  const f = project(base({
    paydays: [{ name: "Pay", amount: 1100, cadence: "biweekly", last: "2026-09-18" }],
    dated: [{ day: "2027-01-07", name: "Pay", amount: 1500, payday: true }],
  }), 10);
  assert.equal(f.end.cash, 2500);
});

test("subscriptions keep their own cycle", () => {
  const f = project(base({ bills: [
    { name: "Gym", amount: 45, cadence: "monthly", next: "2027-01-07" }, { name: "Domain", amount: 12, cadence: "annual", next: "2027-03-01" },
  ] }), 90);
  assert.deepEqual(f.events.map((e) => `${e.day} ${e.name}`), ["2027-01-07 Gym", "2027-02-07 Gym", "2027-03-01 Domain", "2027-03-07 Gym"]);
  assert.equal(f.end.cash, 853);
});

test("the lowest point is found", () => {
  const f = project(base({ cash: 300, dailySpend: 20, paydays: [{ name: "Pay", amount: 1000, cadence: "biweekly", last: "2026-12-29" }] }), 30);
  assert.deepEqual([f.lowest.day, f.lowest.cash], ["2027-01-11", 40]); // the day before the next payday
});

test("what-if: extra investing costs cash but grows net worth", () => {
  const a = project(base({ cash: 20000, netWorth: 20000 }), 365);
  const b = project(base({ cash: 20000, netWorth: 20000 }), 365, { invest: 500 });
  assert.ok(Math.abs(a.end.cash - b.end.cash - 5996) < 2);
  assert.ok(b.end.netWorth > a.end.netWorth + 150 && b.end.netWorth < a.end.netWorth + 260);
});

test("what-if: one-off costs and raises", () => {
  assert.equal(project(base(), 30, { expense: 400 }).end.netWorth, 4600);
  assert.equal(project(base(), 30, { windfall: 400 }).end.cash, 1400);
  assert.ok(Math.abs(project(base(), 365, { income: 100 }).end.cash - 1000 - 1199.2) < 1);
});
