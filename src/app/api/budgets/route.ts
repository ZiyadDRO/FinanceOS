import { api, idInput, money, readBody, text, UserError } from "@/lib/api";
import { isMonth, monthOf } from "@/lib/dates";
import { db } from "@/lib/db";
import { loadCategoryRows, loadFacts, monthToShow } from "@/lib/finance";
import { payPeriod } from "@/lib/planning";
import { ensureCategory } from "@/lib/recategorize-actions";
import { summarize } from "@/lib/totals";

export const GET = api(async (req) => {
  const facts = await loadFacts();
  const asked = new URL(req.url).searchParams.get("month");
  const current = monthOf(facts.today);
  const month = isMonth(asked) && asked <= current ? asked : monthToShow(facts);
  return {
    month, current, today: facts.today,
    first: facts.txns.length ? monthOf(facts.txns.at(-1)!.day) : current,
    summary: summarize(facts.txns, month),
    rows: await loadCategoryRows(facts, month),
    /** Per-paycheck budgets need a payday to count from. */
    payPeriod: payPeriod(facts.streams, facts.today),
  };
});

export const POST = api(async (req) => {
  const b = await readBody(req);
  const category = text(b.category, "Category", 40);
  if (["Income", "Transfer", "Uncategorized"].includes(category)) throw new UserError(`${category} can't have a budget.`);
  const amount = money(b.amount, "Budget");
  const kind = b.mode === "paycheck" ? "flex" : "commitment";
  await ensureCategory(category);
  const { id } = await db.budget.upsert({
    where: { category_period: { category, period: "monthly" } },
    update: { amount, kind }, create: { category, amount, kind, period: "monthly" },
  });
  return { id };
});

export const DELETE = api(async (req) => {
  const id = idInput((await readBody(req)).id);
  const { category, amount, kind } = await db.budget.delete({ where: { id } });
  return { category, amount, mode: kind === "flex" ? "paycheck" : "monthly" };
});
