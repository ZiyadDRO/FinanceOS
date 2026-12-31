import type { Kind, Kinds } from "./categories";
import { kindOf } from "./categories";
import { daysInMonth, monthlyEquivalent, monthOf, shiftMonth, type Day, type Month } from "./dates";
import type { Txn } from "./data";
import { cents } from "./money";

// Pure sums over a list of transactions. No database here, so it is easy to test.

type Row = Pick<Txn, "day" | "flow" | "value" | "category" | "key" | "amount">;

export type MonthSummary = { month: Month; income: number; spending: number; invested: number; saved: number; savingsRate: number | null };

export function summarize(txns: Row[], month: Month, through?: Day): MonthSummary {
  let income = 0, spending = 0, invested = 0;
  for (const t of txns) {
    if (monthOf(t.day) !== month || (through && t.day > through)) continue;
    if (t.flow === "income") income += t.value;
    else if (t.flow === "spending") spending += t.value;
    else if (t.flow === "investing") invested += t.value;
  }
  const saved = cents(income - spending);
  return { month, income: cents(income), spending: cents(spending), invested: cents(invested), saved, savingsRate: income > 0 ? saved / income : null };
}

/** Running total of spending for each day of the month. */
export function runningSpend(txns: Row[], month: Month): number[] {
  const perDay = Array(daysInMonth(month)).fill(0) as number[];
  for (const t of txns) if (t.flow === "spending" && monthOf(t.day) === month) perDay[Number(t.day.slice(8)) - 1] += t.value;
  let sum = 0;
  return perDay.map((n) => cents((sum += n)));
}

export type BudgetInput = { id: string; category: string; amount: number; period: string; kind: string };
export type BillInput = { key: string; category: string; amount: number; cadence: string };

export type CategoryRow = {
  category: string;
  kind: Kind;
  actual: number;
  count: number;
  /** For the whole month; 0 when there is none. */
  budget: number;
  budgetId: string | null;
  /** As typed: per month, or per paycheck. */
  amount: number;
  mode: "monthly" | "paycheck";
  /** Tracked bills in this category, per month. */
  recurring: number;
  /** Where the month is heading. */
  projected: number;
  lastMonth: number;
  /** Set when the budget runs from payday to payday. */
  period: { start: Day; end: Day; spent: number; elapsed: number } | null;
};

export function budgetPerMonth(b: Pick<BudgetInput, "amount" | "period" | "kind">): number {
  return cents(b.kind === "flex" ? monthlyEquivalent(b.amount, "biweekly") : monthlyEquivalent(b.amount, b.period));
}

type RowsInput = {
  txns: Row[];
  month: Month;
  /** Last day with data in that month; everything after it is still to come. */
  through: Day;
  budgets: BudgetInput[];
  bills: BillInput[];
  kinds: Kinds;
  payPeriod?: { start: Day; end: Day; elapsed: number } | null;
};

export function categoryRows({ txns, month, through, budgets, bills, kinds, payPeriod }: RowsInput): CategoryRow[] {
  const previous = shiftMonth(month, -1);
  const billKeys = new Set(bills.map((b) => b.key).filter(Boolean));
  type Sum = { actual: number; count: number; billed: number; variable: number; variableCount: number; last: number; period: number };
  const sums = new Map<string, Sum>();
  const at = (c: string) => {
    if (!sums.has(c)) sums.set(c, { actual: 0, count: 0, billed: 0, variable: 0, variableCount: 0, last: 0, period: 0 });
    return sums.get(c)!;
  };
  for (const t of txns) {
    // Cash withdrawals aren't spending, but a "Cash" budget still tracks them.
    const value = t.flow === "spending" || t.flow === "investing" ? t.value : t.category === "Cash" && t.amount > 0 ? t.amount : null;
    if (value === null) continue;
    const m = monthOf(t.day);
    if (payPeriod && t.day >= payPeriod.start && t.day < payPeriod.end) at(t.category).period += value;
    if (m === previous) at(t.category).last += value;
    if (m !== month) continue;
    const s = at(t.category);
    s.actual += value;
    s.count++;
    if (billKeys.has(t.key)) s.billed += value; else { s.variable += value; s.variableCount++; }
  }

  const recurring = new Map<string, number>();
  for (const b of bills) recurring.set(b.category, (recurring.get(b.category) ?? 0) + monthlyEquivalent(b.amount, b.cadence));
  const budgetFor = new Map(budgets.map((b) => [b.category, b]));

  const days = daysInMonth(month);
  const elapsed = monthOf(through) > month ? days : monthOf(through) < month ? 0 : Number(through.slice(8));
  const complete = elapsed >= days;

  const names = new Set([...budgetFor.keys(), ...recurring.keys()]);
  for (const [c, s] of sums) if (s.count > 0 || Math.abs(s.last) > 0.004) names.add(c);
  names.delete("Income");
  names.delete("Transfer");
  if (!budgetFor.has("Cash")) names.delete("Cash");

  return [...names].map((category): CategoryRow => {
    const s = at(category);
    const b = budgetFor.get(category);
    const kind = kindOf(category, kinds);
    const bill = recurring.get(category) ?? 0;
    // Rent paid once shouldn't be multiplied by the days left in the month.
    const projectable = !complete && kind === "spending" && s.variableCount >= 3 && elapsed >= 5;
    const variable = projectable ? (Math.max(0, s.variable) / elapsed) * days : s.variable;
    const mode = b?.kind === "flex" ? "paycheck" : "monthly";
    return {
      category, kind,
      actual: cents(s.actual), count: s.count,
      budget: b ? budgetPerMonth(b) : 0, budgetId: b?.id ?? null, amount: b?.amount ?? 0, mode,
      recurring: cents(bill),
      projected: cents(complete ? s.actual : variable + Math.max(s.billed, bill)),
      lastMonth: cents(s.last),
      period: mode === "paycheck" && payPeriod ? { ...payPeriod, spent: cents(s.period) } : null,
    };
  }).sort((a, b) => b.actual - a.actual || b.budget - a.budget || a.category.localeCompare(b.category));
}

export type YearCategory = {
  category: string; kind: Kind; budget: number; total: number; byMonth: number[]; avg: number; monthsOver: number; peakMonth: number | null;
};
export type YearView = {
  year: number;
  /** First and last months (0–11) that have data, so averages ignore the rest. */
  from: number; to: number;
  /** The last month is still running. */
  partial: boolean;
  categories: YearCategory[];
  spending: number[]; income: number[]; invested: number[];
};

export function yearView(txns: Row[], budgets: BudgetInput[], kinds: Kinds, year: number, span: { from: number; to: number; partial: boolean }): YearView {
  const blank = () => Array(12).fill(0) as number[];
  const rows = new Map<string, number[]>();
  const spending = blank(), income = blank(), invested = blank();
  for (const t of txns) {
    if (Number(t.day.slice(0, 4)) !== year) continue;
    const m = Number(t.day.slice(5, 7)) - 1;
    if (t.flow === "income") income[m] += t.value;
    if (t.flow === "investing") invested[m] += t.value;
    if (t.flow === "spending") spending[m] += t.value;
    if (t.flow !== "spending" && t.flow !== "investing") continue;
    if (!rows.has(t.category)) rows.set(t.category, blank());
    rows.get(t.category)![m] += t.value;
  }
  const budgetFor = new Map(budgets.map((b) => [b.category, budgetPerMonth(b)]));
  for (const c of budgetFor.keys()) if (!rows.has(c)) rows.set(c, blank());

  const months = Math.max(1, span.to - span.from + 1);
  const finished = span.partial ? span.to : span.to + 1;
  const categories = [...rows].map(([category, raw]): YearCategory => {
    const byMonth = raw.map(cents);
    const budget = budgetFor.get(category) ?? 0;
    const total = cents(byMonth.reduce((s, n) => s + n, 0));
    const top = Math.max(...byMonth);
    return {
      category, kind: kindOf(category, kinds), budget, total, byMonth, avg: cents(total / months),
      monthsOver: budget > 0 ? byMonth.slice(span.from, finished).filter((n) => n > budget).length : 0,
      peakMonth: top > 0 ? byMonth.indexOf(top) : null,
    };
  }).sort((a, b) => b.total - a.total || a.category.localeCompare(b.category));

  return { year, ...span, categories, spending: spending.map(cents), income: income.map(cents), invested: invested.map(cents) };
}
