import { api, idInput, money, oneOf, readBody, text, UserError } from "@/lib/api";
import { db } from "@/lib/db";
import { loadBalances, saveSnapshot } from "@/lib/finance";
import { accountName, BY_HAND } from "@/lib/merchant";
import { plaid, plaidEnabled } from "@/lib/plaid";
import { syncStatus } from "@/lib/sync-status";

const TYPES = ["depository", "credit", "investment", "loan", "other"] as const;

export const GET = api(async () => {
  const [accounts, balances, sync] = await Promise.all([
    db.account.findMany({ where: { status: "active" }, include: { holdings: { orderBy: { value: "desc" } }, plaidItem: true, _count: { select: { transactions: true } } }, orderBy: { createdAt: "asc" } }),
    loadBalances(), syncStatus(),
  ]);
  const { effective, items: _items, ...totals } = balances;
  return {
    sync, totals,
    accounts: accounts.map(({ plaidItem, plaidAccountId: _p, _count, ...a }) => ({
      id: a.id, label: accountName(a), institution: a.institution, mask: a.mask, type: a.type, subtype: a.subtype, source: a.source,
      balance: a.currentBalance, effective: effective[a.id], available: a.availableBalance, limit: a.creditLimit,
      lastSyncedAt: a.lastSyncedAt, holdings: a.holdings, transactions: _count.transactions,
      connection: plaidItem && { id: plaidItem.id, reconnect: plaidItem.status === "login_required", problem: plaidItem.errorMessage },
    })),
  };
});

/** Adds an account you'll keep up to date by hand. */
export const POST = api(async (req) => {
  const b = await readBody(req);
  const type = oneOf(b.type, TYPES, "Type");
  const balance = money(b.balance, "Balance", "any");
  const account = await db.account.create({ data: {
    name: text(b.name, "Name"), institution: typeof b.institution === "string" && b.institution.trim() ? text(b.institution, "Bank") : BY_HAND,
    type, subtype: type === "depository" ? (b.subtype === "savings" ? "savings" : "checking") : null,
    currentBalance: type === "loan" ? Math.abs(balance) : balance,
    creditLimit: type === "credit" && b.limit ? money(b.limit, "Limit") : null,
    source: "manual", lastSyncedAt: new Date(),
  } });
  await saveSnapshot();
  return { id: account.id };
});

export const PATCH = api(async (req) => {
  const b = await readBody(req);
  const account = await db.account.findUnique({ where: { id: idInput(b.id) } });
  if (!account) throw new UserError("That account was already removed.", 404);
  const data: { name?: string; currentBalance?: number; lastSyncedAt?: Date } = {};
  if (b.name !== undefined) data.name = text(b.name, "Name");
  if (b.balance !== undefined) {
    if (account.source !== "manual" || account.subtype === "cash") throw new UserError("This balance is updated for you.");
    data.currentBalance = money(b.balance, "Balance", "any");
    data.lastSyncedAt = new Date();
  }
  await db.account.update({ where: { id: account.id }, data });
  if (data.currentBalance !== undefined) await saveSnapshot();
});

export const DELETE = api(async (req) => {
  const id = idInput((await readBody(req)).id);
  const account = await db.account.findUnique({ where: { id }, include: { plaidItem: { include: { _count: { select: { accounts: true } } } } } });
  if (!account) throw new UserError("That account was already removed.", 404);
  if (account.source === "manual" && account.subtype === "cash") throw new UserError("Cash on Hand is kept for you, so it can't be removed.");

  const item = account.plaidItem;
  if (item && item._count.accounts <= 1) {
    // The bank's last account: end the connection at Plaid too, so it stops having access.
    if (plaidEnabled) await plaid.itemRemove({ access_token: item.accessToken }).catch((e) => console.warn("[plaid] itemRemove:", e?.response?.data?.error_code ?? e?.message));
    await db.plaidItem.delete({ where: { id: item.id } }); // its account and transactions go with it
  } else await db.account.delete({ where: { id } });
});
