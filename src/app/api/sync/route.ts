import { api, UserError } from "@/lib/api";
import { krakenEnabled } from "@/lib/kraken";
import { plaidEnabled } from "@/lib/plaid";
import { syncAll } from "@/lib/sync";

export const maxDuration = 300;

export const POST = api(async () => {
  if (!plaidEnabled && !krakenEnabled) throw new UserError("Add your Plaid or Kraken keys to .env first, then restart FinanceOS.");
  return syncAll();
});
