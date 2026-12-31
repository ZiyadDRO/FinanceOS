import { db } from "./db";
import { dayOf, type Day } from "./dates";
import { CASH, displayName } from "./merchant";
import { cents } from "./money";

// ---------------------------------------------------------------------------
// Physical cash
// ---------------------------------------------------------------------------
// ATM withdrawals from linked banks flow in on their own (category "Cash").
// What you spend it on is invisible to a bank, so you log that by hand. The
// "Cash on Hand" balance is worked out from both.
// ---------------------------------------------------------------------------

export async function ensureCashAccount() {
  return (await db.account.findFirst({ where: { source: "manual", subtype: "cash" } }))
    ?? db.account.create({ data: {
      name: "Cash on Hand", institution: CASH, type: "depository", subtype: "cash",
      source: "manual", currentBalance: 0, lastSyncedAt: new Date(),
    } });
}

export type CashEntry = { id: string; day: Day; name: string; amount: number; category: string; kind: "withdrawal" | "spent" | "added" | "deposited"; removable: boolean };

export async function cashSummary() {
  const account = await ensureCashAccount();
  const [withdrawals, logged] = await Promise.all([
    db.transaction.findMany({ where: { category: "Cash", excluded: false, amount: { gt: 0 }, accountId: { not: account.id } }, orderBy: { date: "desc" } }),
    db.transaction.findMany({ where: { accountId: account.id }, orderBy: [{ date: "desc" }, { createdAt: "desc" }] }),
  ]);
  const sum = (list: { amount: number }[]) => cents(list.reduce((s, t) => s + Math.abs(t.amount), 0));
  const withdrawn = sum(withdrawals);
  const added = sum(logged.filter((t) => t.amount < 0));
  const deposited = sum(logged.filter((t) => t.amount > 0 && t.category === "Transfer"));
  const spent = sum(logged.filter((t) => t.amount > 0 && t.category !== "Transfer"));
  const raw = cents(withdrawn + added - deposited - spent);

  // You can't hold negative cash. A shortfall means some cash was never recorded coming in.
  const balance = Math.max(0, raw);
  if (Math.abs(account.currentBalance - balance) > 0.004)
    await db.account.update({ where: { id: account.id }, data: { currentBalance: balance, lastSyncedAt: new Date() } });

  const entries: CashEntry[] = [
    ...withdrawals.map((t) => ({ id: t.id, day: dayOf(t.date), name: displayName(t.name, t.merchantName), amount: t.amount, category: t.category, kind: "withdrawal" as const, removable: false })),
    ...logged.map((t) => ({
      id: t.id, day: dayOf(t.date), name: t.name, amount: Math.abs(t.amount), category: t.category,
      kind: t.amount < 0 ? ("added" as const) : t.category === "Transfer" ? ("deposited" as const) : ("spent" as const), removable: true,
    })),
  ].sort((a, b) => b.day.localeCompare(a.day));
  return { accountId: account.id, balance, shortfall: raw < 0 ? -raw : 0, withdrawn, added, deposited, spent, entries: entries.slice(0, 50) };
}
