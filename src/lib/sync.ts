import type { AccountBase, RemovedTransaction, Transaction as PlaidTransaction } from "plaid";
import type { PlaidItem, Prisma } from "@prisma/client";
import { cashSummary } from "./cash";
import { classify, type Rule } from "./classify";
import { toDate } from "./dates";
import { db } from "./db";
import { saveSnapshot } from "./finance";
import { krakenEnabled } from "./kraken";
import { syncKraken } from "./kraken-sync";
import { accountType, plaid, plaidEnabled, plaidProblem } from "./plaid";
import { getAliases, resolveAlias } from "./settings";
import { currentSync, lookAgain, setCurrentSync } from "./sync-status";

// ---------------------------------------------------------------------------
// Syncing
// ---------------------------------------------------------------------------
//   • Everything for one bank is downloaded first, then saved in a single
//     database transaction together with its cursor. An interruption leaves the
//     old state intact, and the next sync picks up from the same place.
//   • A failed sync is recorded and simply tried again next time. A connection
//     is never switched off because of one bad request.
//   • When a pending charge settles, its row is updated rather than replaced,
//     so the category and note you gave it survive.
// ---------------------------------------------------------------------------

export type SyncResult = { name: string; ok: boolean; message?: string; reconnect?: boolean };
export type SyncReport = { at: string; added: number; updated: number; removed: number; results: SyncResult[]; /** A new bank is still sending its history. */ preparing: boolean };

/** Runs a sync, or joins the one already in progress. */
export function syncAll(): Promise<SyncReport> {
  const running = currentSync() as Promise<SyncReport> | null;
  if (running) return running;
  const run = syncEverything().finally(() => setCurrentSync(null));
  setCurrentSync(run);
  return run;
}

async function syncEverything(): Promise<SyncReport> {
  const report: SyncReport = { at: new Date().toISOString(), added: 0, updated: 0, removed: 0, results: [], preparing: false };

  if (plaidEnabled) {
    const items = await db.plaidItem.findMany({ where: { status: { not: "disconnected" } } });
    // Banks are contacted at the same time but saved one after another.
    const downloads = await Promise.all(items.map(async (item) => {
      try { return { item, data: await download(item.accessToken, item.cursor) }; } catch (e) { return { item, problem: plaidProblem(e) }; }
    }));
    report.preparing = downloads.some((d) => "data" in d && d.data?.preparing);
    const [rules, aliases] = await Promise.all([db.categoryRule.findMany(), getAliases()]);
    for (const d of downloads) {
      let problem = "problem" in d ? d.problem : undefined;
      if ("data" in d && d.data) {
        try {
          const n = await save(d.item, d.data, rules, aliases);
          report.added += n.added; report.updated += n.updated; report.removed += n.removed;
        } catch (e) {
          console.error(`[sync] saving ${d.item.institution} failed:`, e);
          problem = { code: "SAVE_FAILED", reconnect: false, message: "The new data couldn't be saved." };
        }
      }
      if (problem) {
        console.warn(`[sync] ${d.item.institution}: ${problem.code}`);
        await db.plaidItem.update({ where: { id: d.item.id }, data: {
          status: problem.reconnect ? "login_required" : "active", errorCode: problem.code, errorMessage: problem.message,
        } });
      }
      report.results.push({ name: d.item.institution, ok: !problem, message: problem?.message, reconnect: problem?.reconnect });
    }
  }

  if (krakenEnabled) {
    try { await syncKraken(); report.results.push({ name: "Kraken", ok: true }); }
    catch (e) {
      console.warn("[sync] Kraken:", e instanceof Error ? e.message : e);
      report.results.push({ name: "Kraken", ok: false, message: e instanceof Error ? e.message : "Couldn't reach Kraken." });
    }
  }

  await cashSummary();
  // A point on the chart should only ever be a balance we actually checked.
  if (report.results.some((r) => r.ok)) await saveSnapshot();
  lookAgain(report.preparing, syncAll);
  return report;
}

// --- Plaid --------------------------------------------------------------------

type Download = { added: PlaidTransaction[]; modified: PlaidTransaction[]; removed: RemovedTransaction[]; accounts: AccountBase[]; cursor: string; preparing: boolean };

async function download(accessToken: string, saved: string | null): Promise<Download> {
  for (let attempt = 1; ; attempt++) {
    try {
      const out: Download = { added: [], modified: [], removed: [], accounts: [], cursor: saved ?? "", preparing: false };
      for (let more = true; more;) {
        const { data } = await plaid.transactionsSync({ access_token: accessToken, cursor: out.cursor || undefined, count: 500 });
        out.added.push(...data.added); out.modified.push(...data.modified); out.removed.push(...data.removed);
        out.cursor = data.next_cursor;
        out.preparing = ["NOT_READY", "INITIAL_UPDATE_COMPLETE"].includes(data.transactions_update_status);
        more = data.has_more;
      }
      out.accounts = (await plaid.accountsGet({ access_token: accessToken })).data.accounts;
      return out;
    } catch (e) {
      // The bank's data changed between pages. Plaid says to start this round again.
      if (plaidProblem(e).code === "TRANSACTIONS_SYNC_MUTATION_DURING_PAGINATION" && attempt < 4) continue;
      throw e;
    }
  }
}

export const accountFields = (a: AccountBase) => ({
  currentBalance: a.balances.current ?? 0,
  availableBalance: a.balances.available ?? null,
  creditLimit: a.balances.limit ?? null,
  lastSyncedAt: new Date(),
  status: "active",
});

export const newAccount = (a: AccountBase, item: Pick<PlaidItem, "id" | "institution">): Prisma.AccountUncheckedCreateInput => ({
  plaidAccountId: a.account_id, plaidItemId: item.id, institution: item.institution,
  name: a.name, officialName: a.official_name, mask: a.mask, type: accountType(a.type), subtype: a.subtype,
  isoCurrency: a.balances.iso_currency_code ?? "USD", source: "plaid", ...accountFields(a),
});

async function save(item: PlaidItem, data: Download, rules: Rule[], aliases: Record<string, string>) {
  return db.$transaction(async (tx) => {
    // Only accounts you kept: one you removed must not come back by itself.
    const kept = await tx.account.findMany({ where: { plaidAccountId: { in: data.accounts.map((a) => a.account_id) } } });
    const accounts = new Map(kept.map((a) => [a.plaidAccountId!, a]));
    for (const a of data.accounts) {
      const row = accounts.get(a.account_id);
      if (row) await tx.account.update({ where: { id: row.id }, data: accountFields(a) });
    }

    const ids = [...data.added, ...data.modified].flatMap((t) => [t.transaction_id, t.pending_transaction_id].filter((x): x is string => !!x));
    const known = new Map<string, { id: string; categorySource: string }>();
    for (let i = 0; i < ids.length; i += 500) {
      const rows = await tx.transaction.findMany({ where: { plaidTxnId: { in: ids.slice(i, i + 500) } }, select: { id: true, plaidTxnId: true, categorySource: true } });
      for (const r of rows) known.set(r.plaidTxnId!, r);
    }

    const fresh: Prisma.TransactionCreateManyInput[] = [];
    const freshIds = new Set<string>();
    let updated = 0;
    for (const t of [...data.added, ...data.modified]) {
      const account = accounts.get(t.account_id);
      if (!account) continue;
      const fields = {
        plaidTxnId: t.transaction_id, accountId: account.id, date: toDate(t.date),
        authorizedDate: t.authorized_date ? toDate(t.authorized_date) : null,
        name: t.name, merchantName: t.merchant_name ?? null, amount: t.amount, pending: t.pending, isoCurrency: t.iso_currency_code ?? "USD",
      };
      const guess = classify({ name: t.name, merchantName: t.merchant_name, amount: t.amount, accountType: account.type, plaidCategory: t.personal_finance_category }, rules);
      const chosen = { category: resolveAlias(guess.category, aliases), categorySource: guess.source };
      const row = known.get(t.transaction_id) ?? (t.pending_transaction_id ? known.get(t.pending_transaction_id) : undefined);
      if (row) {
        await tx.transaction.update({ where: { id: row.id }, data: row.categorySource === "user" ? fields : { ...fields, ...chosen } });
        known.set(t.transaction_id, row);
        updated++;
      } else if (!freshIds.has(t.transaction_id)) {
        freshIds.add(t.transaction_id);
        fresh.push({ ...fields, ...chosen });
      }
    }
    if (fresh.length) await tx.transaction.createMany({ data: fresh });

    // A settled charge already took over its pending row, so this only clears real removals.
    const gone = data.removed.map((r) => r.transaction_id).filter((x): x is string => !!x);
    let removed = 0;
    for (let i = 0; i < gone.length; i += 500)
      removed += (await tx.transaction.deleteMany({ where: { plaidTxnId: { in: gone.slice(i, i + 500) } } })).count;

    await tx.plaidItem.update({ where: { id: item.id }, data: { cursor: data.cursor, status: "active", errorCode: null, errorMessage: null, lastSyncedAt: new Date() } });
    return { added: fresh.length, updated, removed };
  }, { timeout: 120_000, maxWait: 30_000 });
}
