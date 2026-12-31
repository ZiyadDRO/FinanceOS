import { api, dayInput, idInput, money, readBody, text, UserError } from "@/lib/api";
import { addMonths, dayOf, daysBetween, toDate, today } from "@/lib/dates";
import { db } from "@/lib/db";
import { cents } from "@/lib/money";

export const GET = api(async () => {
  const now = today();
  return {
    goals: (await db.goal.findMany({ orderBy: { createdAt: "asc" } })).map((g) => {
      const left = cents(Math.max(0, g.targetAmount - g.currentAmount));
      const by = g.targetDate ? dayOf(g.targetDate) : null;
      const months = left > 0 && g.monthly ? Math.ceil(left / g.monthly) : null;
      const doneBy = months !== null && months <= 1200 ? addMonths(now, months) : null;
      const monthsToTarget = by && by > now ? Math.max(1, daysBetween(now, by) / 30.4375) : null;
      return {
        id: g.id, name: g.name, target: g.targetAmount, saved: g.currentAmount, monthly: g.monthly, by, left,
        progress: g.targetAmount > 0 ? Math.min(1, g.currentAmount / g.targetAmount) : 0,
        doneBy, needed: left > 0 && monthsToTarget ? cents(left / monthsToTarget) : null,
      };
    }),
  };
});

export const POST = api(async (req) => {
  const b = await readBody(req);
  await db.goal.create({ data: {
    name: text(b.name, "Name"), targetAmount: money(b.target, "Target"),
    currentAmount: b.saved ? money(b.saved, "Saved so far", "not-negative") : 0,
    monthly: b.monthly ? money(b.monthly, "Monthly amount") : null,
    targetDate: b.by ? toDate(dayInput(b.by, "Target date")) : null,
  } });
});

export const PATCH = api(async (req) => {
  const b = await readBody(req);
  const goal = await db.goal.findUniqueOrThrow({ where: { id: idInput(b.id) } });
  let saved = b.saved !== undefined ? money(b.saved || 0, "Saved so far", "not-negative") : goal.currentAmount;
  if (b.add !== undefined) saved = cents(saved + money(b.add, "Amount", "any"));
  if (saved < 0) throw new UserError(`You've only saved ${goal.currentAmount.toLocaleString("en-US", { style: "currency", currency: "USD" })} so far.`);
  await db.goal.update({ where: { id: goal.id }, data: {
    currentAmount: saved,
    name: b.name !== undefined ? text(b.name, "Name") : undefined,
    targetAmount: b.target !== undefined ? money(b.target, "Target") : undefined,
    monthly: b.monthly !== undefined ? (b.monthly ? money(b.monthly, "Monthly amount") : null) : undefined,
    targetDate: b.by !== undefined ? (b.by ? toDate(dayInput(b.by, "Target date")) : null) : undefined,
  } });
});

export const DELETE = api(async (req) => {
  const id = idInput((await readBody(req)).id);
  await db.goal.delete({ where: { id } });
});
