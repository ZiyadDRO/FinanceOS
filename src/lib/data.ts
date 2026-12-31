import { db } from "./db";
import type { Kind, Kinds } from "./categories";
import { addDays, dayOf, toDate, today, type Day } from "./dates";
import { flowOf, type Flow } from "./flows";
import { accountName, displayName, merchantKey, parsePersonPayment } from "./merchant";
import type { Occurrence } from "./recurring";

// ---------------------------------------------------------------------------
// Reading transactions
// ---------------------------------------------------------------------------
// The one place that turns database rows into what the rest of the app uses:
// a calendar day, a readable name, and which total the money belongs to.
// ---------------------------------------------------------------------------

export type Txn = {
  id: string;
  day: Day;
  /** Readable name. `raw` is exactly what the bank sent. */
  name: string;
  raw: string;
  merchantName: string | null;
  /** Same for every charge from one merchant. */
  key: string;
  person: boolean;
  /** Positive = money out, negative = money in. */
  amount: number;
  category: string;
  source: string;
  pending: boolean;
  excluded: boolean;
  notes: string | null;
  accountId: string;
  account: { name: string; institution: string; mask: string | null; type: string };
  flow: Flow;
  /** What it adds to its flow's total. Refunds are negative spending. */
  value: number;
};

export async function loadKinds(): Promise<Kinds> {
  const rows = await db.category.findMany({ select: { name: true, kind: true } });
  return Object.fromEntries(rows.map((r) => [r.name, r.kind as Kind]));
}

export async function loadTransactions(range: { from?: Day; to?: Day } = {}): Promise<Txn[]> {
  const { from, to } = range;
  const [rows, kinds] = await Promise.all([
    db.transaction.findMany({
      // One day of slack each side: older rows may hold a time of day. dayOf() settles it.
      where: { date: { gte: from ? toDate(addDays(from, -1)) : undefined, lte: to ? toDate(addDays(to, 2)) : undefined } },
      include: { account: { select: { name: true, institution: true, mask: true, type: true, subtype: true } } },
    }),
    loadKinds(),
  ]);
  const list: Txn[] = [];
  for (const r of rows) {
    const day = dayOf(r.date);
    if ((from && day < from) || (to && day > to)) continue;
    const { flow, value } = flowOf({ name: r.name, amount: r.amount, category: r.category, excluded: r.excluded, accountType: r.account.type }, kinds);
    list.push({
      id: r.id, day,
      name: displayName(r.name, r.merchantName), raw: r.name, merchantName: r.merchantName,
      key: merchantKey(r.name, r.merchantName), person: parsePersonPayment(r.name) !== null,
      amount: r.amount, category: r.category, source: r.categorySource,
      pending: r.pending, excluded: r.excluded, notes: r.notes, accountId: r.accountId,
      account: { name: accountName(r.account), institution: r.account.institution, mask: r.account.mask, type: r.account.type },
      flow, value,
    });
  }
  return list.sort((a, b) => b.day.localeCompare(a.day) || Number(b.pending) - Number(a.pending) || Math.abs(b.amount) - Math.abs(a.amount));
}

export const toOccurrences = (txns: Txn[]): Occurrence[] =>
  txns.map((t) => ({ day: t.day, key: t.key, name: t.name, value: t.value, category: t.category, flow: t.flow, person: t.person }));

/**
 * The last day we have bank data for. Averages and "is this still active?"
 * are measured from here, so a long gap between syncs doesn't read as zero spending.
 */
export async function dataDay(): Promise<Day> {
  const [sync, latest] = await Promise.all([
    db.plaidItem.aggregate({ _max: { lastSyncedAt: true } }),
    db.transaction.aggregate({ _max: { date: true } }),
  ]);
  const days = [sync._max.lastSyncedAt ? today(sync._max.lastSyncedAt) : null, latest._max.date ? dayOf(latest._max.date) : null]
    .filter((d): d is Day => d !== null);
  const last = days.sort().at(-1);
  const now = today();
  return last && last < now ? last : now;
}
