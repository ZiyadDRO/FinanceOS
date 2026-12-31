import { test } from "node:test";
import assert from "node:assert/strict";
import {
  addDays, addMonths, dayOf, daysBetween, daysInMonth, isDay, monthlyEquivalent, nextOccurrence,
  occurrencesBetween, relativeDay, shiftMonth, shortDay, toDate, today, weekday,
} from "../src/lib/dates";

test("a bank date reads as the same day in every time zone", () => {
  assert.equal(dayOf(new Date("2026-09-01T00:00:00.000Z")), "2026-09-01");
  assert.equal(dayOf(toDate("2026-03-01")), "2026-03-01");
  assert.equal(shortDay("2026-09-01", "2026-12-29"), "Sep 1");
});

test("today is the local day, even late in the evening", () => {
  assert.equal(today(new Date(2026, 11, 31, 23, 30)), "2026-12-31");
  assert.equal(dayOf(new Date(2026, 11, 31, 23, 30, 15)), "2026-12-31");
});

test("day and month arithmetic", () => {
  assert.equal(addDays("2026-02-28", 1), "2026-03-01");
  assert.equal(addDays("2026-11-01", 1), "2026-11-02"); // clocks change here
  assert.equal(daysBetween("2026-03-01", "2026-04-01"), 31);
  assert.equal(daysInMonth("2028-02"), 29);
  assert.equal(shiftMonth("2026-01", -1), "2025-12");
  assert.equal(shiftMonth("2026-11", 14), "2028-01");
  assert.equal(addMonths("2026-01-31", 1), "2026-02-28");
  assert.equal(weekday("2026-12-29"), 2);
});

test("bills on the 31st don't drift after a short month", () => {
  assert.deepEqual(occurrencesBetween("2026-01-31", "monthly", "2026-02-01", "2026-05-31"),
    ["2026-02-28", "2026-03-31", "2026-04-30", "2026-05-31"]);
});

test("next occurrence includes today and works from anchors in the past or future", () => {
  assert.equal(nextOccurrence("2026-07-07", "monthly", "2026-12-07"), "2026-12-07");
  assert.equal(nextOccurrence("2026-07-07", "monthly", "2026-12-08"), "2027-01-07");
  assert.equal(nextOccurrence("2026-09-18", "biweekly", "2026-12-29"), "2027-01-08");
  assert.equal(nextOccurrence("2027-06-01", "semiannual", "2026-10-01"), "2026-12-01");
  assert.equal(nextOccurrence("2024-02-29", "annual", "2027-01-01"), "2027-02-28");
});

test("cadences convert to a monthly cost", () => {
  assert.equal(monthlyEquivalent(120, "annual"), 10);
  assert.equal(monthlyEquivalent(60, "semiannual"), 10);
  assert.equal(monthlyEquivalent(12, "weekly"), 52);
});

test("only real dates are accepted", () => {
  assert.equal(isDay("2026-02-30"), false);
  assert.equal(isDay("2026-2-3"), false);
  assert.equal(isDay("2026-02-28"), true);
});

test("relative names", () => {
  assert.equal(relativeDay("2026-12-29", "2026-12-29"), "Today");
  assert.equal(relativeDay("2026-12-28", "2026-12-29"), "Yesterday");
  assert.equal(relativeDay("2026-12-25", "2026-12-29"), "Friday, December 25");
  assert.equal(relativeDay("2025-12-25", "2026-12-29"), "Dec 25, 2025");
});
