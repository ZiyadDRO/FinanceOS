import { db } from "./db";
import { addDays, monthOf, shiftMonth } from "./dates";
import { loadBalances, loadCategoryRows, loadFacts, loadForecastBasis, monthToShow } from "./finance";
import { project } from "./forecast";
import { accountName, withBank } from "./merchant";
import { cents } from "./money";
import { loadUpcoming } from "./planning";
import { perMonth } from "./recurring";
import { summarize } from "./totals";

/**
 * The facts the copilot answers from. It goes to Groq with each question, so
 * it leaves out account numbers and the names of people you've sent money to.
 */
export async function copilotContext() {
  const facts = await loadFacts();
  const { today, asOf, txns, bills, streams } = facts;
  const month = monthToShow(facts);
  const months = [month, shiftMonth(month, -1), shiftMonth(month, -2)];
  const [balances, accounts, goals, rows, upcoming, basis] = await Promise.all([
    loadBalances(), db.account.findMany({ where: { status: "active" } }), db.goal.findMany(),
    loadCategoryRows(facts, month), loadUpcoming(today, addDays(today, 30), bills, streams), loadForecastBasis(facts),
  ]);
  const in30 = project(basis, 30), in90 = project(basis, 90), inYear = project(basis, 365);

  const merchants = (m: string) => {
    const sums = new Map<string, number>();
    for (const t of txns) if (monthOf(t.day) === m && t.flow === "spending")
      sums.set(t.person ? "Payments to people" : t.name, (sums.get(t.person ? "Payments to people" : t.name) ?? 0) + t.value);
    return Object.fromEntries([...sums].filter(([, n]) => n > 0).sort((a, b) => b[1] - a[1]).slice(0, 25).map(([k, n]) => [k, cents(n)]));
  };

  return {
    today,
    bankDataIsCurrentTo: asOf,
    definitions: {
      availableCash: "cash in bank accounts minus charges still clearing; card balances are NOT subtracted",
      spending: "money out, net of refunds; excludes card payments, transfers and investing",
      monthOnScreen: month,
    },
    balances: {
      netWorth: balances.netWorth, cashInAccounts: balances.cash, stillClearing: balances.clearing, availableCash: balances.available,
      investments: balances.investments, owedOnCards: balances.cardDebt, loans: balances.loans,
    },
    accounts: accounts.map((a) => ({ name: withBank({ institution: a.institution, name: accountName(a) }), type: a.type, balance: cents(a.currentBalance), creditLimit: a.creditLimit ?? undefined })),
    months: months.map((m) => summarize(txns, m)),
    categoriesThisMonth: rows.map((r) => ({ category: r.category, spent: r.actual, monthlyBudget: r.budget || undefined, onPaceFor: r.projected, monthBefore: r.lastMonth })),
    topMerchantsByMonth: Object.fromEntries(months.map((m) => [m, merchants(m)])),
    regularIncome: streams.map((s) => ({ cadence: s.cadence, typicalAmount: s.amount, perMonth: cents(perMonth(s)) })),
    subscriptionsAndBills: bills.map((b) => ({ name: b.name, amount: b.amount, cadence: b.cadence, perMonth: b.monthly, next: b.next })),
    next30Days: upcoming.map((u) => ({ day: u.day, what: u.type === "payday" ? "Payday" : u.title, amount: u.amount })),
    goals: goals.map((g) => ({ name: g.name, target: g.targetAmount, saved: g.currentAmount, monthly: g.monthly, by: g.targetDate?.toISOString().slice(0, 10) })),
    forecast: {
      assumes: { everydaySpendingPerDay: basis.dailySpend, investedPerMonth: basis.monthlyInvest },
      in30Days: in30.end, lowestCashIn30Days: in30.lowest, in90Days: in90.end, inOneYear: inYear.end,
    },
  };
}
