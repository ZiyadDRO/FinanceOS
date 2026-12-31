import { api, UserError } from "@/lib/api";
import { db } from "@/lib/db";
import { plaid, PLAID_COUNTRY_CODES, PLAID_PRODUCTS, plaidEnabled, plaidProblem } from "@/lib/plaid";

/** Opens Plaid for a new bank, or for one that wants you to sign in again. */
export const POST = api(async (req) => {
  if (!plaidEnabled) throw new UserError("Add your Plaid keys to .env first, then restart FinanceOS.");
  const { connection } = (await req.json().catch(() => ({}))) as { connection?: string };
  const item = connection ? await db.plaidItem.findUnique({ where: { id: connection } }) : null;
  if (connection && !item) throw new UserError("That connection was already removed.", 404);
  try {
    const { data } = await plaid.linkTokenCreate({
      user: { client_user_id: "owner" }, client_name: "FinanceOS", country_codes: PLAID_COUNTRY_CODES, language: "en" as never,
      // Two years of history instead of Plaid's usual 90 days. It can only be asked for when a bank is first connected.
      ...(item ? { access_token: item.accessToken } : { products: PLAID_PRODUCTS, transactions: PLAID_PRODUCTS.includes("transactions" as never) ? { days_requested: 730 } : undefined }),
    });
    return { link_token: data.link_token };
  } catch (e) { throw new UserError(plaidProblem(e).message, 502); }
});
