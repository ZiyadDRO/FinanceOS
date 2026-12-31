import { db } from "./db";
import { assetDisplayName, getKrakenBalance, krakenPriceForAsset } from "./kraken";
import { cents } from "./money";

/** Replaces the Kraken holdings with what the exchange reports now. */
export async function syncKraken(): Promise<{ total: number; assets: number }> {
  const balances = await getKrakenBalance();
  const account = (await db.account.findFirst({ where: { source: "kraken" } }))
    ?? await db.account.create({ data: { name: "Kraken", institution: "Kraken", type: "investment", subtype: "crypto", source: "kraken", currentBalance: 0 } });
  const before = new Map((await db.holding.findMany({ where: { accountId: account.id } })).map((h) => [h.name ?? h.symbol, h]));

  const holdings = await Promise.all(Object.entries(balances).map(async ([asset, quantity]) => {
    const { symbol, name } = assetDisplayName(asset);
    // If no price can be found, keep the last one rather than valuing it at nothing.
    const price = (await krakenPriceForAsset(asset)).price || before.get(name)?.price || 0;
    return { accountId: account.id, symbol, name, quantity, price, value: quantity * price, updatedAt: new Date() };
  }));
  const total = cents(holdings.reduce((s, h) => s + h.value, 0));

  // All or nothing: a failure part-way must never leave the account empty.
  await db.$transaction([
    db.holding.deleteMany({ where: { accountId: account.id } }),
    db.holding.createMany({ data: holdings }),
    db.account.update({ where: { id: account.id }, data: { currentBalance: total, lastSyncedAt: new Date(), status: "active" } }),
  ]);
  return { total, assets: holdings.length };
}
