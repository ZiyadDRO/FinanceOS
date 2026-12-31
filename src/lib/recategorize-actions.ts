import { UserError } from "./api";
import { BUILT_IN, isBuiltIn, type Kind } from "./categories";
import { ruleMatches } from "./classify";
import { db } from "./db";
import { isGenericKey, merchantKey } from "./merchant";
import { getAliases, setSetting } from "./settings";

export type Undo = {
  rows: { id: string; category: string; categorySource: string }[];
  rule: { match: string; before: string | null } | null;
  /** The category, if it was made just for this. */
  created: string | null;
};

/** Adds the category if it's missing. Returns whether it was. */
export async function ensureCategory(name: string, kind: Kind = "spending"): Promise<boolean> {
  if (name === "Cash") return false; // built in, listed only when it's used
  if (await db.category.findUnique({ where: { name } })) return false;
  await db.category.create({ data: { name, kind: isBuiltIn(name) ? BUILT_IN[name] : kind } });
  return true;
}

/**
 * Moves one transaction to a category, or every transaction from that merchant,
 * past and future. Exceptions you made by hand earlier are left alone.
 */
export async function setCategory(id: string, category: string, everywhere: boolean): Promise<{ count: number; undo: Undo }> {
  const target = await db.transaction.findUnique({ where: { id } });
  if (!target) throw new UserError("That transaction no longer exists.", 404);
  const undo: Undo = { rows: [], rule: null, created: (await ensureCategory(category)) ? category : null };
  let rows = [target];
  const match = merchantKey(target.name, target.merchantName);
  if (everywhere && !isGenericKey(match)) {
    const before = await db.categoryRule.findUnique({ where: { match } });
    undo.rule = { match, before: before?.category ?? null };
    if (category === "Uncategorized") await db.categoryRule.deleteMany({ where: { match } });
    else await db.categoryRule.upsert({ where: { match }, update: { category, hits: { increment: 1 } }, create: { match, category } });

    const others = await db.transaction.findMany({ where: { id: { not: id }, OR: [{ categorySource: { not: "user" } }, { category: target.category }] } });
    rows = [target, ...others.filter((t) => ruleMatches({ match, category }, t))];
  }
  rows = rows.filter((r) => r.category !== category || r.id === id);
  undo.rows = rows.map((r) => ({ id: r.id, category: r.category, categorySource: r.categorySource }));
  await db.transaction.updateMany({ where: { id: { in: rows.map((r) => r.id) } }, data: { category, categorySource: "user" } });
  return { count: rows.length, undo };
}

export async function undoCategory(undo: Undo): Promise<void> {
  const groups = new Map<string, string[]>();
  for (const r of undo.rows ?? []) {
    const k = JSON.stringify([r.category, r.categorySource]);
    groups.set(k, [...(groups.get(k) ?? []), r.id]);
  }
  await db.$transaction([...groups].map(([k, ids]) => {
    const [category, categorySource] = JSON.parse(k) as [string, string];
    return db.transaction.updateMany({ where: { id: { in: ids } }, data: { category, categorySource } });
  }));
  if (typeof undo.rule?.match === "string") {
    const { match, before } = undo.rule;
    if (before === null) await db.categoryRule.deleteMany({ where: { match } });
    else await db.categoryRule.upsert({ where: { match }, update: { category: before, hits: { decrement: 1 } }, create: { match, category: before } });
  }
  const name = undo.created;
  if (name && !(await db.transaction.count({ where: { category: name } })) && !(await db.budget.count({ where: { category: name } })))
    await db.category.deleteMany({ where: { name } });
}

/** Renames a category everywhere, or merges it into another one. */
export async function moveCategory(from: string, to: string, options: { keepBudget: boolean }): Promise<number> {
  const [aliases, oldBudgets, newBudgets, source] = await Promise.all([
    getAliases(), db.budget.findMany({ where: { category: from } }), db.budget.findMany({ where: { category: to } }), db.category.findUnique({ where: { name: from } }),
  ]);
  const taken = new Set(newBudgets.map((b) => b.period));
  const dropped = oldBudgets.filter((b) => !options.keepBudget || taken.has(b.period)).map((b) => b.id);
  const [, moved] = await db.$transaction([
    db.category.deleteMany({ where: { name: from } }),
    db.transaction.updateMany({ where: { category: from }, data: { category: to } }),
    to === "Uncategorized" ? db.categoryRule.deleteMany({ where: { category: from } }) : db.categoryRule.updateMany({ where: { category: from }, data: { category: to } }),
    db.subscription.updateMany({ where: { category: from }, data: { category: to } }),
    db.budget.deleteMany({ where: { id: { in: dropped } } }),
    db.budget.updateMany({ where: { category: from }, data: { category: to } }),
  ]);
  await ensureCategory(to, (source?.kind as Kind) ?? "spending");
  // Remembered, so the automatic rules don't bring the old name back.
  const { [to]: _loop, ...rest } = aliases;
  await setSetting("categoryAliases", { ...rest, [from]: to });
  return moved.count;
}
