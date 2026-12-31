import { api, idInput, readBody, UserError } from "@/lib/api";
import { db } from "@/lib/db";
import { cents } from "@/lib/money";

/** An account made of holdings is worth exactly what they add up to. */
async function refreshAccount(accountId: string) {
  const total = (await db.holding.aggregate({ where: { accountId }, _sum: { value: true } }))._sum.value ?? 0;
  await db.account.update({ where: { id: accountId }, data: { currentBalance: cents(total) } });
}

export const PATCH = api(async (req) => {
  const b = await readBody(req), id = idInput(b.id);
  // Prices can have more than two decimals, so this isn't read as money.
  const n = Number(String(b.price ?? "").replace(/[$,\s]/g, "") || NaN);
  if (!Number.isFinite(n) || n < 0) throw new UserError("Price should be a number.");
  const h = await db.holding.findUnique({ where: { id } });
  if (!h) throw new UserError("That holding was already removed.", 404);
  await db.holding.update({ where: { id }, data: { price: n, value: n * h.quantity, updatedAt: new Date() } });
  await refreshAccount(h.accountId);
});

export const DELETE = api(async (req) => {
  const id = idInput((await readBody(req)).id);
  const h = await db.holding.delete({ where: { id } });
  await refreshAccount(h.accountId);
});
