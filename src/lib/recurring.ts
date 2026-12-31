import { daysBetween, nextOccurrence, type Cadence, type Day } from "./dates";
import type { Flow } from "./flows";
import { cents } from "./money";

// ---------------------------------------------------------------------------
// Spotting things that repeat: paydays, bills and subscriptions
// ---------------------------------------------------------------------------
// Three grocery runs of about $60 are not a subscription. Something only counts
// as recurring when the gaps between charges fit a real billing cycle.
// ---------------------------------------------------------------------------

export type Occurrence = { day: Day; key: string; name: string; value: number; category: string; flow: Flow; person?: boolean };

const CYCLES: Array<{ cadence: Cadence; min: number; max: number }> = [
  { cadence: "weekly", min: 6, max: 8 },
  { cadence: "biweekly", min: 13, max: 15 },
  { cadence: "monthly", min: 26, max: 35 },
  { cadence: "quarterly", min: 85, max: 98 },
  { cadence: "semiannual", min: 175, max: 190 },
  { cadence: "annual", min: 355, max: 376 },
];

export function median(list: number[]): number {
  if (!list.length) return 0;
  const s = [...list].sort((a, b) => a - b);
  const mid = Math.floor(s.length / 2);
  return s.length % 2 ? s[mid] : (s[mid - 1] + s[mid]) / 2;
}

/** The billing cycle that a list of dates follows, or null if they follow none. */
export function fitCadence(days: Day[]): Cadence | null {
  const unique = [...new Set(days)].sort();
  if (unique.length < 2) return null;
  const gaps = unique.slice(1).map((d, i) => daysBetween(unique[i], d));
  const mid = median(gaps);
  const cycle = CYCLES.find((c) => mid >= c.min && mid <= c.max);
  if (!cycle) return null;
  // A skipped month makes a gap of two cycles, which still fits the pattern.
  const fits = gaps.filter((g) => [1, 2].some((k) => g >= cycle.min * k && g <= cycle.max * k)).length;
  return fits / gaps.length >= 0.7 ? cycle.cadence : null;
}

const CYCLE_DAYS: Record<Cadence, number> = { weekly: 7, biweekly: 14, monthly: 31, quarterly: 92, semiannual: 183, annual: 366 };

function groupByKey(list: Occurrence[]): Map<string, Occurrence[]> {
  const groups = new Map<string, Occurrence[]>();
  for (const o of list) {
    if (!o.key) continue;
    const g = groups.get(o.key);
    if (g) g.push(o); else groups.set(o.key, [o]);
  }
  for (const g of groups.values()) g.sort((a, b) => a.day.localeCompare(b.day));
  return groups;
}

// --- income ---------------------------------------------------------------

export type IncomeStream = { key: string; name: string; amount: number; cadence: Cadence; last: Day; count: number };

/**
 * Regular pay, worked out from deposits. `asOf` is the last day we have bank
 * data for: pay that stopped well before then is no longer expected.
 */
export function findIncome(list: Occurrence[], asOf: Day): IncomeStream[] {
  const streams: IncomeStream[] = [];
  for (const [key, group] of groupByKey(list.filter((o) => o.flow === "income" && o.value >= 50))) {
    const recent = group.slice(-12);
    if (recent.length < 2) continue;
    const typical = median(recent.slice(-4).map((o) => o.value));
    const steady = recent.filter((o) => Math.abs(o.value - typical) <= typical * (recent[0].person ? 0.1 : 0.5));
    if (steady.length < 2 || steady.length / recent.length < 0.7) continue;
    if (steady[0].person && steady.length < 3) continue;

    const days = [...new Set(steady.map((o) => o.day))];
    const last = days[days.length - 1];
    const gaps = days.slice(1).map((d, i) => daysBetween(days[i], d));
    const base = { key, name: steady[steady.length - 1].name, amount: cents(typical) };

    // Paid on the 15th and the last day: two monthly paydays, not one every two weeks.
    if (gaps.length >= 3 && median(gaps) > 14.5 && median(gaps) < 16.5) {
      if (daysBetween(last, asOf) > 28) continue;
      for (const anchor of days.slice(-2)) streams.push({ ...base, cadence: "monthly", last: anchor, count: Math.ceil(days.length / 2) });
      continue;
    }
    const cadence = fitCadence(days);
    if (!cadence || daysBetween(last, asOf) > CYCLE_DAYS[cadence] * 1.6 + 3) continue;
    streams.push({ ...base, cadence, last, count: days.length });
  }
  return streams.sort((a, b) => perMonth(b) - perMonth(a));
}

export const perMonth = (s: { amount: number; cadence: Cadence }) => (s.amount * 30.4375) / (CYCLE_DAYS[s.cadence] === 31 ? 30.4375 : CYCLE_DAYS[s.cadence]);

// --- bills and subscriptions ------------------------------------------------

export type RecurringCharge = {
  key: string; name: string; amount: number; cadence: Cadence; category: string; count: number; last: Day; next: Day;
};

/** Shops you go back to anyway. Here only the very same price, again and again, is a subscription. */
const EVERYDAY = new Set(["Groceries", "Dining", "Transportation", "Shopping", "Cash", "Uncategorized", "Travel"]);

export function findCharges(list: Occurrence[], asOf: Day, today: Day): RecurringCharge[] {
  const out: RecurringCharge[] = [];
  const charges = list.filter((o) => o.flow === "spending" && o.value > 0.99 && !o.person && o.category !== "Fees");
  for (const [key, group] of groupByKey(charges)) {
    const whole = fitGroup(group, false);
    // One company can bill several things, so also look at each price on its own.
    const found = whole ? [whole] : clusterByAmount(group).map((c) => fitGroup(c, true)).filter((g) => g !== null);
    for (const { items, cadence, amount } of found) {
      const last = items[items.length - 1].day;
      if (daysBetween(last, asOf) > CYCLE_DAYS[cadence] * 1.5 + 5) continue; // cancelled
      out.push({
        key, name: items[items.length - 1].name, amount, cadence, category: commonest(items.map((i) => i.category)),
        count: items.length, last, next: nextOccurrence(last, cadence, today),
      });
    }
  }
  return out.sort((a, b) => b.amount - a.amount);
}

const isEveryday = (items: Occurrence[]) => EVERYDAY.has(commonest(items.map((i) => i.category)));

/** `mixed`: the same company also charged other amounts, so a match is more likely to be chance. */
function fitGroup(items: Occurrence[], mixed: boolean): { items: Occurrence[]; cadence: Cadence; amount: number } | null {
  const everyday = isEveryday(items), few = items.length < 3;
  if (items.length < 2 || (few && everyday && mixed)) return null;
  const amount = cents(median(items.slice(-3).map((i) => i.value)));
  const within = everyday && (mixed || few) ? 0.02 : Math.max(0.5, amount * (everyday || mixed || few ? 0.03 : 0.25));
  if (items.some((i) => Math.abs(i.value - amount) > within)) return null;
  const cadence = fitCadence(items.map((i) => i.day));
  if (!cadence || (few && (everyday || mixed) && cadence !== "monthly" && cadence !== "annual")) return null;
  // Two charges a week or two apart prove nothing. Two a month apart might.
  if (items.length < 4 && (cadence === "weekly" || cadence === "biweekly")) return null;
  return { items, cadence, amount };
}

function clusterByAmount(items: Occurrence[]): Occurrence[][] {
  const clusters: Occurrence[][] = [], everyday = isEveryday(items);
  for (const i of [...items].sort((a, b) => a.value - b.value)) {
    const c = clusters[clusters.length - 1];
    if (c && i.value - c[0].value <= (everyday ? 0.02 : Math.max(0.5, c[0].value * 0.03))) c.push(i); else clusters.push([i]);
  }
  return clusters.map((c) => c.sort((a, b) => a.day.localeCompare(b.day)));
}

function commonest(list: string[]): string {
  const count = new Map<string, number>();
  for (const v of list) count.set(v, (count.get(v) ?? 0) + 1);
  return [...count].sort((a, b) => b[1] - a[1])[0]?.[0] ?? "Subscriptions";
}
