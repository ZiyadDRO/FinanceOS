import { api, dayInput, idInput, money, oneOf, readBody, text } from "@/lib/api";
import { addDays, CADENCES, firstOfMonth, isMonth, lastOfMonth, monthOf, toDate, weekday, type Cadence } from "@/lib/dates";
import { db } from "@/lib/db";
import { loadFacts } from "@/lib/finance";
import { cents } from "@/lib/money";
import { EVENT_TYPES, loadUpcoming } from "@/lib/planning";
import { ensureCategory } from "@/lib/recategorize-actions";

export const GET = api(async (req) => {
  const facts = await loadFacts();
  const asked = new URL(req.url).searchParams.get("month");
  const month = isMonth(asked) ? asked : monthOf(facts.today);
  // Whole weeks, Sunday to Saturday, that cover the month.
  const from = addDays(firstOfMonth(month), -weekday(firstOfMonth(month)));
  const to = addDays(lastOfMonth(month), 6 - weekday(lastOfMonth(month)));

  const days: Record<string, { spent: number; received: number }> = {};
  for (const t of facts.txns) {
    if (t.day < from || t.day > to || (t.flow !== "spending" && t.flow !== "income")) continue;
    const d = (days[t.day] ??= { spent: 0, received: 0 });
    if (t.flow === "spending") d.spent = cents(d.spent + t.value); else d.received = cents(d.received + t.value);
  }
  return {
    month, today: facts.today, from, to, days,
    events: await loadUpcoming(from, to, facts.bills, facts.streams),
    next: await loadUpcoming(facts.today, addDays(facts.today, 60), facts.bills, facts.streams),
  };
});

const CATEGORY: Record<string, string> = { rent: "Housing", utility: "Utilities", insurance: "Insurance" };

export const POST = api(async (req) => {
  const b = await readBody(req);
  const title = text(b.title, "Name"), day = dayInput(b.day), type = oneOf(b.type ?? "purchase", EVENT_TYPES, "Type");
  const amount = b.amount === undefined || b.amount === "" || b.amount === null ? null : money(b.amount);

  // Something that repeats and costs money is a bill, so it's kept with the others.
  if (b.repeats && b.repeats !== "never" && type !== "payday" && amount !== null) {
    const category = CATEGORY[type] ?? "Subscriptions";
    await ensureCategory(category);
    await db.subscription.create({ data: { name: title, amount, cadence: oneOf<Cadence>(b.repeats, CADENCES, "Repeats"), nextCharge: toDate(day), category } });
    return { bill: true };
  }
  await db.calendarEvent.create({ data: { title, date: toDate(day), amount, type } });
  return { bill: false };
});

export const DELETE = api(async (req) => {
  const { id, all } = await readBody<{ id?: string; all?: boolean }>(req);
  if (all) return { removed: (await db.calendarEvent.deleteMany()).count };
  await db.calendarEvent.delete({ where: { id: idInput(id) } });
});
