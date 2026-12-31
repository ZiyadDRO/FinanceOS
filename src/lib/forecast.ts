import { addDays, daysBetween, occurrencesBetween, type Cadence, type Day } from "./dates";
import { cents } from "./money";

// ---------------------------------------------------------------------------
// Looking ahead
// ---------------------------------------------------------------------------
// A day-by-day walk forward from today's balances. Paydays and bills land on
// their actual dates; everyday spending and investing are spread evenly.
//
// Two rules keep it honest:
//   • paying a bill lowers cash AND net worth: that money is gone
//   • paying off a card, or investing, lowers cash but not net worth
// ---------------------------------------------------------------------------

const DAYS_PER_MONTH = 30.4375;

export type PaydayRule = { name: string; amount: number; cadence: Cadence; last: Day };
export type BillRule = { name: string; amount: number; cadence: Cadence; next: Day; /** Moves money into savings or investments. */ keeps?: boolean };
export type DatedItem = { day: Day; name: string; /** + in, − out */ amount: number; payday?: boolean };

export type ForecastInputs = {
  start: Day;
  cash: number;
  netWorth: number;
  cardDebt: number;
  paydays: PaydayRule[];
  bills: BillRule[];
  dated: DatedItem[];
  /** Everyday spending per day, not counting the bills above. */
  dailySpend: number;
  monthlyInvest: number;
};

/** What-if changes. Everything is an amount to add to the current path. */
export type Changes = {
  income?: number;      // per month
  spending?: number;    // per month
  invest?: number;      // per month
  expense?: number;     // once, now
  windfall?: number;    // once, now
  yearlyReturn?: number; // on the extra money invested, e.g. 0.07
};

export type Point = { day: Day; cash: number; netWorth: number };
export type ForecastEvent = { day: Day; name: string; amount: number; kind: "payday" | "bill" | "cards" | "event" };
export type Projection = {
  points: Point[];
  events: ForecastEvent[];
  lowest: Point;
  end: Point;
  totals: { income: number; bills: number; spending: number; invested: number };
};

/** When card balances are assumed to be paid: within a normal billing cycle. */
const CARD_DUE_IN = 25;

export function project(input: ForecastInputs, horizon: number, changes: Changes = {}): Projection {
  const { start } = input;
  const end = addDays(start, horizon);
  const events: ForecastEvent[] = [];

  const datedPaydays = input.dated.filter((d) => d.payday).map((d) => d.day);
  for (const p of input.paydays) {
    for (const day of occurrencesBetween(p.last, p.cadence, addDays(start, 1), end)) {
      // A payday you put on the calendar replaces the predicted one beside it.
      if (datedPaydays.some((d) => Math.abs(daysBetween(d, day)) <= 3)) continue;
      events.push({ day, name: p.name, amount: p.amount, kind: "payday" });
    }
  }
  const kept = new Set<ForecastEvent>();
  for (const b of input.bills) {
    for (const day of occurrencesBetween(b.next, b.cadence, start, end)) {
      const e: ForecastEvent = { day, name: b.name, amount: -Math.abs(b.amount), kind: "bill" };
      if (b.keeps) kept.add(e);
      events.push(e);
    }
  }
  for (const d of input.dated) {
    if (d.day < start || d.day > end) continue;
    events.push({ day: d.day, name: d.name, amount: d.amount, kind: d.payday ? "payday" : d.amount < 0 ? "bill" : "event" });
  }
  if (input.cardDebt > 0 && horizon >= CARD_DUE_IN) {
    const e: ForecastEvent = { day: addDays(start, CARD_DUE_IN), name: "Pay off card balances", amount: -input.cardDebt, kind: "cards" };
    kept.add(e);
    events.push(e);
  }
  events.sort((a, b) => a.day.localeCompare(b.day));

  const extraIn = (changes.income ?? 0) / DAYS_PER_MONTH;
  const extraOut = (changes.spending ?? 0) / DAYS_PER_MONTH;
  const extraInvest = (changes.invest ?? 0) / DAYS_PER_MONTH;
  const invest = input.monthlyInvest / DAYS_PER_MONTH;
  const growth = Math.pow(1 + (changes.yearlyReturn ?? 0.07), 1 / 365) - 1;
  const once = (changes.windfall ?? 0) - (changes.expense ?? 0);

  let cash = input.cash, netWorth = input.netWorth, extraInvested = 0;
  const totals = { income: 0, bills: 0, spending: 0, invested: 0 };
  const points: Point[] = [{ day: start, cash: cents(cash), netWorth: cents(netWorth) }];
  let next = 0;

  for (let d = 1; d <= horizon; d++) {
    const day = addDays(start, d);
    if (d === 1) { cash += once; netWorth += once; }

    const flow = extraIn - extraOut - input.dailySpend;
    cash += flow - invest - extraInvest;
    netWorth += flow;
    const gain = extraInvested * growth;
    extraInvested += gain + extraInvest;
    netWorth += gain;

    totals.income += extraIn;
    totals.spending += input.dailySpend + extraOut;
    totals.invested += invest + extraInvest;

    // Anything due today is taken off tomorrow, so the first point is your real balance.
    for (; next < events.length && events[next].day <= day; next++) {
      const e = events[next];
      cash += e.amount;
      if (kept.has(e)) { if (e.kind === "bill") totals.invested -= e.amount; continue; }
      netWorth += e.amount;
      if (e.amount > 0) totals.income += e.amount; else totals.bills -= e.amount;
    }
    points.push({ day, cash: cents(cash), netWorth: cents(netWorth) });
  }

  return {
    points, events,
    lowest: points.reduce((low, p) => (p.cash < low.cash ? p : low), points[0]),
    end: points[points.length - 1],
    totals: { income: cents(totals.income), bills: cents(totals.bills), spending: cents(totals.spending), invested: cents(totals.invested) },
  };
}
