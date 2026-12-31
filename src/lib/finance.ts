import { db } from "./db";
import { computeBalances, type Balances } from "./balances";
import {
  addDays, dayOf, daysInMonth, lastOfMonth, monthOf, shiftMonth, toDate, today as todayIs, type Day, type Month,
} from "./dates";
import { dataDay, loadKinds, loadTransactions, type Txn } from "./data";
import { cents, usd, usdc } from "./money";
import { forecastBasis, loadBills, loadIncome, loadUpcoming, payPeriod, type Bill, type Upcoming } from "./planning";
import { project } from "./forecast";
import type { IncomeStream } from "./recurring";
import { syncStatus, type SyncStatus } from "./sync-status";
import { budgetPerMonth, categoryRows, runningSpend, summarize, type CategoryRow, type MonthSummary } from "./totals";

// ---------------------------------------------------------------------------
// Everything the screens need, worked out from one shared set of facts
// ---------------------------------------------------------------------------

export async function loadBalances(): Promise<Balances> {
  const [accounts, pending] = await Promise.all([
    db.account.findMany({ where: { status: "active" } }),
    db.transaction.findMany({ where: { pending: true } }),
  ]);
  // Settled rows are only needed close to a pending one, to pair up card payments.
  const days = pending.map((p) => dayOf(p.date)).sort();
  const nearby = days.length
    ? await db.transaction.findMany({ where: { pending: false, date: { gte: toDate(addDays(days[0], -8)), lte: toDate(addDays(days.at(-1)!, 9)) } } })
    : [];
  return computeBalances(accounts, [...pending, ...nearby].map((t) => ({ ...t, day: dayOf(t.date) })));
}

export type Facts = {
  today: Day;
  /** Last day with bank data. */
  asOf: Day;
  txns: Txn[];
  bills: Bill[];
  streams: IncomeStream[];
};

export async function loadFacts(today: Day = todayIs()): Promise<Facts> {
  const [asOf, txns] = await Promise.all([dataDay(), loadTransactions()]);
  return { today, asOf, txns, bills: await loadBills(txns, today, asOf), streams: loadIncome(txns, asOf) };
}

export async function loadCategoryRows(facts: Facts, month: Month): Promise<CategoryRow[]> {
  const [budgets, kinds] = await Promise.all([db.budget.findMany(), loadKinds()]);
  const end = lastOfMonth(month);
  return categoryRows({
    txns: facts.txns, month, budgets, kinds, bills: facts.bills.filter((b) => b.flag !== "stopped"),
    through: facts.today < end ? facts.today : end,
    payPeriod: month === monthOf(facts.today) ? payPeriod(facts.streams, facts.today) : null,
  });
}

/** The current month, or the last one with data when the app hasn't synced for a while. */
export function monthToShow(facts: Facts): Month {
  const now = monthOf(facts.today);
  if (facts.txns.some((t) => monthOf(t.day) === now)) return now;
  return facts.txns.length ? monthOf(facts.txns[0].day) : now;
}

export type Notice = { id: string; tone: "warn" | "bad" | "info"; title: string; detail: string; href: string };

export type Overview = {
  today: Day;
  month: Month;
  currentMonth: Month;
  sync: SyncStatus;
  balances: Omit<Balances, "effective">;
  history: { day: Day; netWorth: number }[];
  summary: MonthSummary;
  /** Same stretch of the month before, for a fair comparison. */
  previous: { month: Month; spending: number; full: number };
  pace: { days: number; current: (number | null)[]; previous: number[] };
  categories: CategoryRow[];
  upcoming: Upcoming[];
  recent: Txn[];
  review: ReviewGroup[];
  notices: Notice[];
  counts: { accounts: number; transactions: number };
};

export type ReviewGroup = { key: string; name: string; ids: string[]; count: number; total: number; lastDay: Day; person: boolean };

/** Uncategorized spending, grouped so one answer sorts out several transactions. */
export function reviewGroups(txns: Txn[]): ReviewGroup[] {
  const groups = new Map<string, ReviewGroup>();
  for (const t of txns) {
    if (t.category !== "Uncategorized" || t.excluded) continue;
    const g = groups.get(t.key || t.id);
    if (g) { g.ids.push(t.id); g.count++; g.total = cents(g.total + t.amount); }
    else groups.set(t.key || t.id, { key: t.key, name: t.name, ids: [t.id], count: 1, total: cents(t.amount), lastDay: t.day, person: t.person });
  }
  return [...groups.values()].sort((a, b) => Math.abs(b.total) - Math.abs(a.total));
}

export async function overview(): Promise<Overview> {
  const facts = await loadFacts();
  const { today, asOf, txns } = facts;
  const [balances, sync, history, accounts] = await Promise.all([
    loadBalances(), syncStatus(), loadHistory(), db.account.count({ where: { status: "active" } }),
  ]);

  const month = monthToShow(facts), before = shiftMonth(month, -1);
  const through = month === monthOf(today) ? today : asOf < lastOfMonth(month) && monthOf(asOf) === month ? asOf : lastOfMonth(month);
  const dayNumber = Number(through.slice(8));
  const sameDay = `${before}-${String(Math.min(dayNumber, daysInMonth(before))).padStart(2, "0")}`;
  const running = runningSpend(txns, month);
  const [categories, upcoming] = await Promise.all([
    loadCategoryRows(facts, month),
    loadUpcoming(today, addDays(today, 45), facts.bills, facts.streams),
  ]);

  const { effective: _effective, ...shown } = balances;
  return {
    today, month, currentMonth: monthOf(today), sync, balances: shown,
    // The chart always ends on the figure shown beside it.
    history: [...history.filter((h) => h.day < asOf), { day: asOf, netWorth: balances.netWorth }],
    summary: summarize(txns, month),
    previous: { month: before, spending: summarize(txns, before, sameDay).spending, full: summarize(txns, before).spending },
    pace: { days: Math.max(daysInMonth(month), daysInMonth(before)), current: running.map((n, i) => (i < dayNumber ? n : null)), previous: runningSpend(txns, before) },
    categories, upcoming,
    recent: txns.slice(0, 10),
    review: reviewGroups(txns),
    notices: await notices(facts, balances, categories, month),
    counts: { accounts, transactions: txns.length },
  };
}

/** One value per day. Old rows were saved at local midnight, new ones at midnight UTC. */
export async function loadHistory(): Promise<{ day: Day; netWorth: number }[]> {
  const rows = await db.financialSnapshot.findMany({ orderBy: { date: "asc" } });
  return [...new Map(rows.map((r) => [dayOf(r.date), cents(r.netWorth)]))].map(([day, netWorth]) => ({ day, netWorth }));
}

export async function saveSnapshot(day: Day = todayIs()): Promise<void> {
  const b = await loadBalances();
  const data = { totalAssets: b.assets, totalLiabilities: b.liabilities, netWorth: b.netWorth, spendableCash: b.available };
  const near = await db.financialSnapshot.findMany({ where: { date: { gte: toDate(addDays(day, -1)), lte: toDate(addDays(day, 1)) } } });
  const existing = near.find((r) => dayOf(r.date) === day);
  if (existing) await db.financialSnapshot.update({ where: { id: existing.id }, data });
  else await db.financialSnapshot.create({ data: { date: toDate(day), ...data } });
}

export async function loadForecastBasis(facts: Facts) {
  const [balances, investing] = await Promise.all([loadBalances(), db.budget.findMany({ where: { category: "Investments" } })]);
  return forecastBasis({
    ...facts, available: balances.available, netWorth: balances.netWorth, cardDebt: balances.cardDebt,
    investBudget: investing.reduce((s, b) => s + budgetPerMonth(b), 0),
  });
}

/** "Dining is", "Dining and Shopping are", "4 budgets are" */
const names = (rows: CategoryRow[]) => (rows.length > 3 ? `${rows.length} budgets are` : `${rows.map((r) => r.category).join(", ").replace(/, ([^,]*)$/, " and $1")} ${rows.length === 1 ? "is" : "are"}`);

async function notices(facts: Facts, balances: Balances, rows: CategoryRow[], month: Month): Promise<Notice[]> {
  const out: Notice[] = [];
  const current = month === monthOf(facts.today);
  if (balances.available < 0)
    out.push({ id: "overdrawn", tone: "bad", title: "You've spent more than you have", detail: `Your cash is ${usd(-balances.available)} short once everything clears.`, href: "/accounts" });
  else if (facts.streams.length) {
    const f = project(await loadForecastBasis(facts), 30);
    if (f.lowest.cash < 0) out.push({ id: "low", tone: "bad", title: "Cash may run out this month", detail: `It could be ${usd(-f.lowest.cash)} short before your next payday.`, href: "/forecast" });
  }
  // A budget from a month that's over isn't news.
  const watched = current ? rows.filter((r) => r.budget > 0 && r.kind === "spending" && r.mode === "monthly") : [];
  const over = watched.filter((r) => r.actual > r.budget + 0.5), heading = watched.filter((r) => !over.includes(r) && r.projected > r.budget * 1.1 + 5);
  if (over.length) out.push({ id: "over", tone: "bad", href: "/budgets", title: `${names(over)} over budget`,
    detail: over.length === 1 ? `${usd(over[0].actual)} spent of ${usd(over[0].budget)}.` : `${over.map((r) => `${r.category} by ${usd(r.actual - r.budget)}`).join(", ")}.` });
  if (heading.length) out.push({ id: "pace", tone: "warn", href: "/budgets", title: `${names(heading)} heading over budget`,
    detail: `On pace for ${heading.map((r) => `${usd(r.projected)} against ${usd(r.budget)}${heading.length > 1 ? ` in ${r.category}` : ""}`).join(", ")}.` });
  for (const b of facts.bills) {
    if (b.flag === "price" && b.last) out.push({ id: `price-${b.id}`, tone: "warn", title: `${b.name} changed price`, detail: `You were charged ${usdc(b.last.amount)}, not ${usdc(b.amount)}.`, href: "/subscriptions" });
  }
  return out.slice(0, 3);
}
