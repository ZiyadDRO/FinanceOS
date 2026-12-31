import { classify } from "./classify";
import { db } from "./db";
import { getAliases, getSetting, resolveAlias, setSetting } from "./settings";

/** Raise this when the built-in rules change, to apply them to existing transactions once. */
const RULES_VERSION = 2;

/**
 * Re-applies the rules to transactions the app categorized by itself.
 * Anything you categorized by hand is left exactly as it is.
 */
export async function recategorizeAutomatic(): Promise<number> {
  const [rules, aliases, rows] = await Promise.all([
    db.categoryRule.findMany(), getAliases(),
    db.transaction.findMany({ where: { categorySource: "auto" }, include: { account: { select: { type: true } } } }),
  ]);
  const moves = new Map<string, string[]>(); // "category|source" → ids
  for (const r of rows) {
    const c = classify({ name: r.name, merchantName: r.merchantName, amount: r.amount, accountType: r.account.type }, rules);
    const category = resolveAlias(c.category, aliases);
    if (category === r.category && c.source === r.categorySource) continue;
    const k = JSON.stringify([category, c.source]);
    moves.set(k, [...(moves.get(k) ?? []), r.id]);
  }
  await db.$transaction([...moves].map(([k, ids]) => {
    const [category, categorySource] = JSON.parse(k) as [string, string];
    return db.transaction.updateMany({ where: { id: { in: ids } }, data: { category, categorySource } });
  }));
  return [...moves.values()].reduce((s, ids) => s + ids.length, 0);
}

export async function applyNewRules(): Promise<void> {
  if ((await getSetting("rulesVersion", 0)) >= RULES_VERSION) return;
  const changed = await recategorizeAutomatic();
  await setSetting("rulesVersion", RULES_VERSION);
  if (changed) console.log(`[start] improved the category of ${changed} automatically sorted transactions`);
}
