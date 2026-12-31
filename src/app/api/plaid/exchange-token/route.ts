import { api, idInput, readBody, text, UserError } from "@/lib/api";
import { db } from "@/lib/db";
import { plaid, plaidProblem } from "@/lib/plaid";
import { accountFields, newAccount } from "@/lib/sync";

/** Finishes connecting a bank. The first sync is a separate request, so this one stays quick. */
export const POST = api(async (req) => {
  const b = await readBody<{ public_token?: string; institution?: string; accounts?: { mask?: string | null }[]; allowDuplicate?: boolean; connection?: string }>(req);

  // Signing in again keeps the same connection; there is nothing to exchange.
  if (b.connection) {
    await db.plaidItem.update({ where: { id: idInput(b.connection) }, data: { status: "active", errorCode: null, errorMessage: null } });
    return { institution: null };
  }

  const institution = text(b.institution ?? "Bank", "Bank");
  const masks = (b.accounts ?? []).map((a) => a.mask).filter((m): m is string => !!m);
  if (!b.allowDuplicate && masks.length) {
    const twin = await db.account.findFirst({ where: { institution, mask: { in: masks }, source: "plaid" } });
    if (twin) throw new UserError(`${institution} is already connected (account ending ${twin.mask}). Adding it twice would count its money twice.`, 409);
  }
  try {
    const { data } = await plaid.itemPublicTokenExchange({ public_token: text(b.public_token, "Plaid's token", 500) });
    const item = await db.plaidItem.upsert({
      where: { itemId: data.item_id },
      update: { accessToken: data.access_token, status: "active", errorCode: null, errorMessage: null },
      create: { itemId: data.item_id, accessToken: data.access_token, institution },
    });
    const { accounts } = (await plaid.accountsGet({ access_token: data.access_token })).data;
    for (const a of accounts)
      await db.account.upsert({ where: { plaidAccountId: a.account_id }, update: accountFields(a), create: newAccount(a, item) });
    return { institution: item.institution, accounts: accounts.length };
  } catch (e) { if (e instanceof UserError) throw e; throw new UserError(plaidProblem(e).message, 502); }
});
