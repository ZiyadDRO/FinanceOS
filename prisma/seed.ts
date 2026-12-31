import { PrismaClient } from "@prisma/client";
import { addDays, addMonths, dayOf, daysBetween, monthOf, today, toDate, weekday, type Day } from "../src/lib/dates";

// Made-up data for trying FinanceOS out, or showing it to someone: npm run demo.
// It goes in a database of its own, and refuses to touch one that already has accounts.

const db = new PrismaClient();
const now = today(), start = `${monthOf(addMonths(now, -11))}-01`;

/** The same "random" numbers every time. */
let seed = 7;
const random = () => { seed = (seed + 0x6d2b79f5) | 0; let t = Math.imul(seed ^ (seed >>> 15), 1 | seed); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
const between = (low: number, high: number) => Math.round((low + random() * (high - low)) * 100) / 100;
const pick = <T,>(list: readonly T[]) => list[Math.floor(random() * list.length)];

/** Merchant, category, how often it turns up in a week, and what it costs. */
const HABITS: [string[], string, number, number, number][] = [
  [["Trader Joe's", "Whole Foods Market", "Kroger"], "Groceries", 1.6, 24, 118],
  [["Chipotle", "Sweetgreen", "Blue Bottle Coffee", "Thai Orchid", "Shake Shack"], "Dining", 2.4, 6, 48],
  [["Shell", "Metro Transit", "Lyft"], "Transportation", 1.1, 5, 46],
  [["Target", "Uniqlo", "IKEA"], "Shopping", 0.45, 18, 140],
  [["CVS Pharmacy", "Northside Dental"], "Health", 0.2, 12, 90],
  [["AMC Theatres", "Ticketmaster", "Steam"], "Entertainment", 0.3, 14, 85],
];
const MONTHLY: [string, string, number, number][] = [
  ["Riverside Apartments", "Housing", 1, 1850], ["City Power & Light", "Utilities", 9, 96.4], ["Fiberlink Internet", "Utilities", 14, 65],
  ["Netflix", "Subscriptions", 11, 17.99], ["Spotify", "Subscriptions", 6, 11.99], ["iCloud+", "Subscriptions", 21, 2.99], ["Anytime Fitness", "Subscriptions", 3, 39],
];

async function main() {
  if (await db.account.count()) throw new Error("This database already has accounts in it, so nothing was added. Use: npm run demo");
  const synced = new Date();
  const account = (name: string, institution: string, mask: string, type: string, subtype: string, currentBalance: number, creditLimit?: number) =>
    db.account.create({ data: { name, institution, mask, type, subtype, currentBalance, availableBalance: type === "depository" ? currentBalance : null, creditLimit, source: "manual", lastSyncedAt: synced } });
  const checking = await account("Checking", "Harbor Bank", "4410", "depository", "checking", 6240.18);
  await account("Savings", "Harbor Bank", "9925", "depository", "savings", 14300);
  const card = await account("Travel Card", "Harbor Bank", "7032", "credit", "credit card", 812.44, 9000);
  const brokerage = await account("Brokerage", "Northwind", "1187", "investment", "brokerage", 31842.6);

  const rows: { accountId: string; date: Date; name: string; merchantName: string; amount: number; category: string; categorySource: string; pending: boolean }[] = [];
  const add = (accountId: string, day: Day, name: string, category: string, amount: number) =>
    day >= start && day <= now && rows.push({ accountId, date: toDate(day), name, merchantName: name, amount, category, categorySource: "auto", pending: daysBetween(day, now) < 2 });

  // Payday is every other Friday, the last one within the past two weeks.
  let payday = now;
  while (weekday(payday) !== 5) payday = addDays(payday, -1);
  for (let day = payday; day >= start; day = addDays(day, -14)) add(checking.id, day, "Brightside Studio Payroll", "Income", -2480);

  for (let day = start; day <= now; day = addDays(day, 1)) {
    for (const [names, category, perWeek, low, high] of HABITS) if (random() < perWeek / 7) add(card.id, day, pick(names), category, between(low, high));
    const date = Number(day.slice(8));
    for (const [name, category, on, amount] of MONTHLY) if (date === on) add(category === "Subscriptions" ? card.id : checking.id, day, name, category, name === "City Power & Light" ? between(72, 131) : amount);
    if (date === 16) { add(checking.id, day, "Northwind Investments", "Investments", 400); add(checking.id, day, "Transfer to Savings", "Transfer", 250); }
    if (date === 25) { const paid = between(700, 1050); add(checking.id, day, "Travel Card Payment", "Transfer", paid); add(card.id, day, "Payment Thank You", "Transfer", -paid); }
  }
  add(card.id, addDays(now, -34), "Delta Air Lines", "Travel", 412.6); add(card.id, addDays(now, -31), "Hotel Marlowe", "Travel", 388);
  add(card.id, addDays(now, -5), "Uniqlo", "Shopping", -34.9); add(card.id, addDays(now, -3), "SQ *PARKSIDE POPUP", "Uncategorized", 22); add(checking.id, addDays(now, -8), "Zelle from Sam R", "Uncategorized", -45);
  await db.transaction.createMany({ data: rows });

  await db.budget.createMany({ data: [["Housing", 1850], ["Groceries", 520], ["Dining", 260], ["Utilities", 210], ["Transportation", 160], ["Shopping", 150], ["Subscriptions", 80], ["Investments", 400]].map(([category, amount]) => ({ category: String(category), amount: Number(amount) })) });
  const next = (date: number) => { const day = `${monthOf(now)}-${String(date).padStart(2, "0")}`; return toDate(day > now ? day : addMonths(day, 1)); };
  await db.subscription.createMany({ data: MONTHLY.filter(([, category]) => category === "Subscriptions").slice(0, 3).map(([name, , on, amount]) => ({ name, amount, nextCharge: next(on), category: "Subscriptions" })) });
  await db.goal.createMany({ data: [
    { name: "Emergency fund", targetAmount: 20000, currentAmount: 14300, monthly: 450, targetDate: toDate(addMonths(now, 14)) },
    { name: "Trip to Portugal", targetAmount: 3600, currentAmount: 1250, monthly: 300, targetDate: toDate(addMonths(now, 6)) },
    { name: "New laptop", targetAmount: 1800, currentAmount: 1800 },
  ] });
  await db.holding.createMany({ data: [["VTI", "Total US stock market", 84, 281.5], ["VXUS", "International stocks", 72, 61.3], ["BND", "US bonds", 51.6, 72.9]].map(([symbol, name, quantity, price]) => ({ accountId: brokerage.id, symbol: String(symbol), name: String(name), quantity: Number(quantity), price: Number(price), value: Number(quantity) * Number(price) })) });
  await db.calendarEvent.createMany({ data: [{ title: "Travel Card payment", date: next(25), amount: 812.44, type: "cc_due" }, { title: "New tires", date: toDate(addDays(now, 17)), amount: 540, type: "purchase" }] });

  const worth = 6240.18 + 14300 + 31842.6 - 812.44, days = daysBetween(start, now);
  await db.financialSnapshot.createMany({ data: Array.from({ length: Math.floor(days / 6) + 1 }, (_, i) => {
    const day = addDays(now, -6 * i), netWorth = Math.round(worth - i * 6 * 34 + (i ? between(-420, 420) : 0));
    return { date: toDate(day), netWorth, totalAssets: netWorth + 812, totalLiabilities: 812, spendableCash: 6240 };
  }) });
  await db.setting.create({ data: { key: "rulesVersion", value: "2" } }); // these already have the right categories
  console.log(`Added ${rows.length} made-up transactions, from ${dayOf(start)} to ${now}.`);
}

main().catch((e) => { console.error(e instanceof Error ? e.message : e); process.exitCode = 1; }).finally(() => db.$disconnect());
