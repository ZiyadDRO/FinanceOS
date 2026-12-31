import { db } from "./db";
import { ruleMatches } from "./classify";
import {
  addDays, addMonths, dayOf, daysBetween, isCadence, monthlyEquivalent, nextOccurrence, occurrence, occurrencesBetween,
  type Cadence, type Day,
} from "./dates";
import { toOccurrences, type Txn } from "./data";
import type { ForecastInputs } from "./forecast";
import { displayName, merchantKey } from "./merchant";
import { cents } from "./money";
import { findIncome, type IncomeStream } from "./recurring";

// ---------------------------------------------------------------------------
// What's coming: bills, paydays and dated events
// ---------------------------------------------------------------------------

export type Bill = {
  id: string; name: string; key: string; amount: number; cadence: Cadence; category: string;
  next: Day | null;
  monthly: number;
  /** The most recent matching charge at the bank. */
  last: { day: Day; amount: number } | null;
  /** The bank charged a different amount, or stopped charging. */
  flag: "price" | "stopped" | null;
};

const CYCLE: Record<Cadence, number> = { weekly: 7, biweekly: 14, monthly: 31, quarterly: 92, semiannual: 183, annual: 366 };

export async function loadBills(txns: Txn[], today: Day, asOf: Day): Promise<Bill[]> {
  const rows = await db.subscription.findMany({ where: { active: true }, orderBy: { createdAt: "asc" } });
  return rows.map((r) => {
    const cadence: Cadence = isCadence(r.cadence) ? r.cadence : "monthly";
    const key = r.match || merchantKey(r.name);
    const last = txns.find((t) => t.flow === "spending" && t.value > 0 && Math.abs(t.value - r.amount) <= Math.max(1, r.amount * 0.4)
      && (t.key === key || ruleMatches({ match: key, category: "" }, { name: t.raw, merchantName: t.merchantName }))) ?? null;

    const anchor = r.nextCharge ? dayOf(r.nextCharge) : last?.day ?? null;
    let next = anchor ? nextOccurrence(anchor, cadence, today) : null;
    // Already charged this cycle, a day or two early.
    if (next && last && daysBetween(last.day, next) < CYCLE[cadence] / 2) next = nextOccurrence(anchor!, cadence, addDays(next, 1));

    const stopped = last !== null && daysBetween(last.day, asOf) > CYCLE[cadence] * 1.5 + 5;
    const price = last !== null && Math.abs(last.value - r.amount) > Math.max(0.5, r.amount * 0.02);
    return {
      id: r.id, name: displayName(r.name), key, amount: r.amount, cadence, category: r.category, next,
      monthly: cents(monthlyEquivalent(r.amount, cadence)),
      last: last && { day: last.day, amount: cents(last.value) },
      flag: stopped ? "stopped" : price ? "price" : null,
    };
  });
}

export const loadIncome = (txns: Txn[], asOf: Day): IncomeStream[] =>
  findIncome(toOccurrences(txns.filter((t) => t.day >= addDays(asOf, -200) && !t.pending)), asOf);

/** The current stretch from one payday to the next, for per-paycheck budgets. */
export function payPeriod(streams: IncomeStream[], today: Day): { start: Day; end: Day; elapsed: number } | null {
  const main = streams[0];
  if (!main) return null;
  const days = streams.filter((s) => s.key === main.key)
    .flatMap((s) => occurrencesBetween(s.last, s.cadence, addDays(today, -40), addDays(today, 40))).sort();
  const start = days.filter((d) => d <= today).at(-1), end = days.find((d) => d > today);
  if (!start || !end) return null;
  return { start, end, elapsed: daysBetween(start, today) / daysBetween(start, end) };
}

// --- calendar ---------------------------------------------------------------

export const EVENT_TYPES = ["payday", "cc_due", "rent", "utility", "insurance", "purchase", "goal"] as const;
export type EventType = (typeof EVENT_TYPES)[number] | "subscription";

export type Upcoming = {
  id: string; day: Day; title: string;
  /** + in, − out, or null when no amount was given. */
  amount: number | null;
  type: EventType;
  /** Only events you typed in can be deleted from the calendar. */
  eventId: string | null;
  category?: string;
  /** Predicted from past deposits rather than entered. */
  predicted?: boolean;
};

export async function loadUpcoming(from: Day, to: Day, bills: Bill[], streams: IncomeStream[]): Promise<Upcoming[]> {
  const stored = await db.calendarEvent.findMany({ orderBy: { date: "asc" } });
  const list: Upcoming[] = stored.map((e) => ({
    id: e.id, eventId: e.id, day: dayOf(e.date), title: e.title, type: e.type as EventType,
    amount: e.amount == null ? null : e.type === "payday" ? Math.abs(e.amount) : -Math.abs(e.amount),
  })).filter((e) => e.day >= from && e.day <= to);
  const paydays = list.filter((e) => e.type === "payday").map((e) => e.day);

  for (const b of bills) {
    if (!b.next || b.flag === "stopped") continue;
    // Before its next date a bill is history, and history is in your transactions.
    for (const day of occurrencesBetween(b.next, b.cadence, from > b.next ? from : b.next, to))
      list.push({ id: `bill-${b.id}-${day}`, eventId: null, day, title: b.name, amount: -b.amount, type: "subscription", category: b.category });
  }
  for (const s of streams) {
    for (const day of occurrencesBetween(s.last, s.cadence, from > s.last ? from : addDays(s.last, 1), to)) {
      if (paydays.some((p) => Math.abs(daysBetween(p, day)) <= 3)) continue;
      list.push({ id: `pay-${s.key}-${day}`, eventId: null, day, title: s.name, amount: s.amount, type: "payday", predicted: true });
    }
  }
  return list.sort((a, b) => a.day.localeCompare(b.day) || (b.amount ?? 0) - (a.amount ?? 0));
}

// --- forecast ----------------------------------------------------------------

export type ForecastBasis = ForecastInputs & {
  /** First day of the stretch that everyday spending is averaged over. */
  averagedFrom: Day;
  averagedTo: Day;
  investSource: "budget" | "average" | null;
  /** Money in that has no pattern, per month. Shown, but not counted on. */
  irregularIncome: number;
};

export async function forecastBasis(input: {
  txns: Txn[]; today: Day; asOf: Day; bills: Bill[]; streams: IncomeStream[];
  available: number; netWorth: number; cardDebt: number; investBudget: number;
}): Promise<ForecastBasis> {
  const { txns, today, asOf, bills, streams } = input;
  const first = txns.at(-1)?.day ?? asOf;
  const from = first > addDays(asOf, -89) ? first : addDays(asOf, -89);
  const days = Math.max(14, daysBetween(from, asOf) + 1);
  const window = txns.filter((t) => t.day >= from && t.day <= asOf);
  const months = days / 30.4375;

  const billKeys = new Set(bills.map((b) => b.key));
  const everyday = window.filter((t) => t.flow === "spending" && !billKeys.has(t.key)).reduce((s, t) => s + t.value, 0);
  const invested = window.filter((t) => t.flow === "investing").reduce((s, t) => s + t.value, 0);
  const streamKeys = new Set(streams.map((s) => s.key));
  const irregular = window.filter((t) => t.flow === "income" && !streamKeys.has(t.key)).reduce((s, t) => s + t.value, 0);

  const horizon = addMonths(today, 13);
  const events = await db.calendarEvent.findMany();
  return {
    start: today, cash: input.available, netWorth: input.netWorth, cardDebt: input.cardDebt,
    paydays: streams.map((s) => ({ name: s.name, amount: s.amount, cadence: s.cadence, last: s.last })),
    bills: bills.filter((b) => b.flag !== "stopped").map((b) => ({
      name: b.name, amount: b.amount, cadence: b.cadence, keeps: b.category === "Investments",
      next: b.next ?? occurrence(today, b.cadence, 1),
    })),
    dated: events.map((e) => ({ day: dayOf(e.date), name: e.title, payday: e.type === "payday", amount: (e.type === "payday" ? 1 : -1) * Math.abs(e.amount ?? 0) }))
      .filter((e) => e.amount !== 0 && e.day >= today && e.day <= horizon),
    dailySpend: cents(Math.max(0, everyday) / days),
    monthlyInvest: cents(input.investBudget || Math.max(0, invested) / months),
    investSource: input.investBudget ? "budget" : invested > 0 ? "average" : null,
    averagedFrom: from, averagedTo: asOf,
    irregularIncome: cents(Math.max(0, irregular) / months),
  };
}
