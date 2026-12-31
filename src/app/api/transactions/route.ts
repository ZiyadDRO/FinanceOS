import { api, idInput, optionalText, readBody, text } from "@/lib/api";
import { loadTransactions } from "@/lib/data";
import { isDay } from "@/lib/dates";
import { db } from "@/lib/db";
import type { Flow } from "@/lib/flows";
import { isGenericKey, words } from "@/lib/merchant";
import { cents, parseMoney } from "@/lib/money";
import { setCategory } from "@/lib/recategorize-actions";

export const GET = api(async (req) => {
  const p = new URL(req.url).searchParams;
  const from = p.get("from"), to = p.get("to"), account = p.get("account"), category = p.get("category"), flow = p.get("flow") as Flow | null;
  const q = (p.get("q") ?? "").trim();
  const all = await loadTransactions();

  const counts = new Map<string, number>();
  for (const t of all) counts.set(t.key, (counts.get(t.key) ?? 0) + 1);

  const terms = words(q).split(" ").filter(Boolean);
  const amount = /^[$\d.,]+$/.test(q) ? parseMoney(q) : null;
  const list = all.filter((t) => {
    if (from && isDay(from) && t.day < from) return false;
    if (to && isDay(to) && t.day > to) return false;
    if (account && t.accountId !== account) return false;
    if (category && t.category !== category) return false;
    if (flow && t.flow !== flow) return false;
    if (!q) return true;
    if (amount !== null && (Math.abs(Math.abs(t.amount) - amount) < 0.005 || (Number.isInteger(amount) && Math.floor(Math.abs(t.amount)) === amount))) return true;
    const hay = ` ${words(`${t.name} ${t.raw} ${t.category} ${t.notes ?? ""} ${t.account.institution} ${t.account.name}`)}`;
    return terms.length > 0 && terms.every((w) => hay.includes(` ${w}`) || (w.length > 3 && hay.includes(w)));
  });

  const sum = (f: Flow) => cents(list.reduce((s, t) => s + (t.flow === f ? t.value : 0), 0));
  const offset = Math.max(0, Number(p.get("offset")) || 0);
  const limit = Math.min(5000, Math.max(1, Number(p.get("limit")) || 100));
  return {
    total: list.length,
    sums: { spending: sum("spending"), income: sum("income"), investing: sum("investing") },
    first: all.at(-1)?.day ?? null,
    transactions: list.slice(offset, offset + limit).map((t) => ({ ...t, similar: isGenericKey(t.key) ? 1 : counts.get(t.key) ?? 1 })),
  };
});

/** Changes the category (here or for the whole merchant), the note, or whether it counts. */
export const PATCH = api(async (req) => {
  const b = await readBody<{ id: string; category?: string; everywhere?: boolean; notes?: string | null; excluded?: boolean }>(req);
  const id = idInput(b.id);
  if (b.notes !== undefined || b.excluded !== undefined) {
    await db.transaction.update({ where: { id }, data: {
      ...(b.notes !== undefined ? { notes: optionalText(b.notes) } : {}),
      ...(b.excluded !== undefined ? { excluded: Boolean(b.excluded) } : {}),
    } });
  }
  if (b.category !== undefined) return setCategory(id, text(b.category, "Category", 40), b.everywhere !== false);
});
