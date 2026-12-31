import { api, oneOf, readBody, text, UserError } from "@/lib/api";
import { DEFAULT_CATEGORIES, isBuiltIn, kindOf, type Kind } from "@/lib/categories";
import { loadKinds } from "@/lib/data";
import { db } from "@/lib/db";
import { ensureCategory, moveCategory } from "@/lib/recategorize-actions";
import { getAliases, setSetting } from "@/lib/settings";

const KINDS = ["spending", "income", "transfer"] as const;

export const GET = api(async () => {
  if ((await db.category.count()) === 0) await db.category.createMany({ data: DEFAULT_CATEGORIES.map((name) => ({ name, kind: kindOf(name) })) });
  const [kinds, used, budgets, subs] = await Promise.all([
    loadKinds(), db.transaction.groupBy({ by: ["category"], _count: true }), db.budget.findMany(), db.subscription.findMany({ where: { active: true } }),
  ]);
  // Anything in use is listed, even if it was never formally added.
  const count = new Map(used.map((u) => [u.category, u._count]));
  const names = new Set([...Object.keys(kinds), ...count.keys(), ...budgets.map((b) => b.category), ...subs.map((s) => s.category), "Income", "Transfer", "Investments", "Uncategorized"]);
  return {
    categories: [...names].sort((a, b) => a.localeCompare(b)).map((name) => ({ name, kind: kindOf(name, kinds), builtIn: isBuiltIn(name), count: count.get(name) ?? 0 })),
  };
});

const existing = async (name: string) =>
  (await db.category.findMany()).find((c) => c.name.toLowerCase() === name.toLowerCase())?.name ?? null;

export const POST = api(async (req) => {
  const b = await readBody(req);
  const name = text(b.name, "Name", 40);
  if (await existing(name)) throw new UserError(`You already have “${await existing(name)}”.`);
  await ensureCategory(name, b.kind === undefined ? "spending" : (oneOf(b.kind, KINDS, "Type") as Kind));
  const { [name]: _gone, ...aliases } = await getAliases(); // it's a real category again
  await setSetting("categoryAliases", aliases);
  return { name };
});

/** Renames a category, or changes how it counts. */
export const PATCH = api(async (req) => {
  const b = await readBody(req);
  const name = text(b.name, "Category", 40);
  if (isBuiltIn(name)) throw new UserError(`${name} is built in, so it can't be changed.`);
  await ensureCategory(name);
  if (b.kind !== undefined) await db.category.update({ where: { name }, data: { kind: oneOf(b.kind, KINDS, "Type") } });
  if (b.to === undefined) return;
  const to = text(b.to, "New name", 40);
  if (to === name) return;
  const clash = await existing(to);
  if (clash && clash !== name) throw new UserError(`You already have “${clash}”. To combine them, delete this one and move its transactions there.`);
  await moveCategory(name, to, { keepBudget: true });
});

export const DELETE = api(async (req) => {
  const b = await readBody(req);
  const name = text(b.name, "Category", 40);
  if (isBuiltIn(name)) throw new UserError(`${name} is built in, so it can't be deleted.`);
  const to = b.moveTo ? text(b.moveTo, "Category", 40) : "Uncategorized";
  if (to === name) throw new UserError("Choose a different category to move to.");
  return { moved: await moveCategory(name, to, { keepBudget: false }) };
});
