import { api, dayInput, idInput, money, oneOf, optionalText, readBody, text, UserError } from "@/lib/api";
import { cashSummary, ensureCashAccount } from "@/lib/cash";
import { db } from "@/lib/db";
import { toDate, today } from "@/lib/dates";

export const GET = api(cashSummary);

/**
 *  spend    you paid for something in cash
 *  add      cash that never went through a bank (tips, a gift, cash you already had)
 *  deposit  cash you put back in the bank
 */
export const POST = api(async (req) => {
  const b = await readBody(req);
  const action = oneOf(b.action, ["spend", "add", "deposit"] as const, "Action");
  const amount = money(b.amount);
  const account = await ensureCashAccount();
  const names = { spend: "Cash spending", add: "Cash added", deposit: "Deposited to bank" };
  await db.transaction.create({ data: {
    accountId: account.id, date: toDate(b.day ? dayInput(b.day) : today()), categorySource: "user",
    name: optionalText(b.note, 80) ?? names[action],
    amount: action === "add" ? -amount : amount,
    category: action === "spend" ? text(b.category, "Category") : action === "add" && b.income ? "Income" : "Transfer",
  } });
  return cashSummary();
});

export const DELETE = api(async (req) => {
  const id = idInput((await readBody(req)).id);
  const account = await ensureCashAccount();
  const gone = await db.transaction.deleteMany({ where: { id, accountId: account.id } });
  if (!gone.count) throw new UserError("Only cash entries you added can be deleted here.");
  return cashSummary();
});
