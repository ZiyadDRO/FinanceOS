import { api, dayInput, idInput, money, oneOf, optionalText, readBody, text } from "@/lib/api";
import { classify } from "@/lib/classify";
import { toOccurrences } from "@/lib/data";
import { CADENCES, toDate, type Cadence } from "@/lib/dates";
import { db } from "@/lib/db";
import { loadFacts } from "@/lib/finance";
import { merchantKey } from "@/lib/merchant";
import { cents } from "@/lib/money";
import { ensureCategory, setCategory } from "@/lib/recategorize-actions";
import { findCharges } from "@/lib/recurring";
import { getSetting, setSetting } from "@/lib/settings";

const ignored = () => getSetting<string[]>("ignoredCharges", []);

export const GET = api(async () => {
  const facts = await loadFacts();
  const skip = new Set([...(await ignored()), ...facts.bills.map((b) => `${b.key}|${b.amount}`)]);
  const tracked = new Set(facts.bills.map((b) => b.key));
  const active = facts.bills.filter((b) => b.flag !== "stopped");
  const monthly = cents(active.reduce((s, b) => s + b.monthly, 0));
  return {
    today: facts.today, asOf: facts.asOf,
    bills: facts.bills.sort((a, b) => (a.next ?? "9").localeCompare(b.next ?? "9")),
    monthly, yearly: cents(monthly * 12),
    suggestions: findCharges(toOccurrences(facts.txns.filter((t) => !t.pending)), facts.asOf, facts.today)
      .filter((c) => !tracked.has(c.key) && !skip.has(c.key)),
  };
});

type Input = { name?: unknown; match?: unknown; amount?: unknown; cadence?: unknown; category?: unknown; next?: unknown };

export const POST = api(async (req) => {
  const body = await readBody<Input | Input[]>(req);
  const rules = await db.categoryRule.findMany();
  for (const b of Array.isArray(body) ? body : [body]) {
    const name = text(b.name, "Name");
    const amount = money(b.amount);
    const guess = classify({ name, amount, accountType: "credit" }, rules).category;
    const category = b.category ? text(b.category, "Category", 40) : guess === "Uncategorized" ? "Subscriptions" : guess;
    await ensureCategory(category);
    await db.subscription.create({ data: {
      name, amount, category, match: optionalText(b.match, 80) ?? merchantKey(name), cadence: oneOf<Cadence>(b.cadence ?? "monthly", CADENCES, "How often"),
      nextCharge: b.next ? toDate(dayInput(b.next, "Next charge")) : null,
    } });
  }
});

export const PATCH = api(async (req) => {
  const b = await readBody<Input & { id?: string; ignore?: string }>(req);
  if (b.ignore) return setSetting("ignoredCharges", [...new Set([...(await ignored()), String(b.ignore)])]);
  const before = await db.subscription.findUniqueOrThrow({ where: { id: idInput(b.id) } });
  const category = b.category !== undefined ? text(b.category, "Category", 40) : before.category;
  await ensureCategory(category);
  const match = before.match || merchantKey(before.name);
  await db.subscription.update({ where: { id: before.id }, data: {
    category, match,
    name: b.name !== undefined ? text(b.name, "Name") : undefined,
    amount: b.amount !== undefined ? money(b.amount) : undefined,
    cadence: b.cadence !== undefined ? oneOf<Cadence>(b.cadence, CADENCES, "How often") : undefined,
    nextCharge: b.next !== undefined ? (b.next ? toDate(dayInput(b.next, "Next charge")) : null) : undefined,
  } });
  // Its past charges move too, so the budget matches what you actually paid.
  if (category !== before.category) {
    const charge = (await db.transaction.findMany({ orderBy: { date: "desc" } })).find((t) => merchantKey(t.name, t.merchantName) === match);
    if (charge) return { moved: (await setCategory(charge.id, category, true)).count };
  }
});

export const DELETE = api(async (req) => {
  const id = idInput((await readBody(req)).id);
  const s = await db.subscription.delete({ where: { id } });
  return { name: s.name, match: s.match, amount: s.amount, cadence: s.cadence, category: s.category, next: s.nextCharge?.toISOString().slice(0, 10) ?? null };
});
