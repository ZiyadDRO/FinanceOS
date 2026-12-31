import { api, UserError } from "@/lib/api";
import { assetDisplayName, getKrakenBalance, krakenEnabled, krakenPriceForAsset } from "@/lib/kraken";
import { cents } from "@/lib/money";

/** Open /api/kraken/debug to see what Kraken calls each asset and how it was priced. */
export const GET = api(async () => {
  if (!krakenEnabled) throw new UserError("Add your Kraken keys to .env, then restart FinanceOS.");
  const assets = await Promise.all(Object.entries(await getKrakenBalance()).map(async ([asset, quantity]) => {
    const { price, pair } = await krakenPriceForAsset(asset);
    return { asset, ...assetDisplayName(asset), quantity, price, pricedFrom: pair, value: cents(quantity * price), needsPrice: price === 0 };
  }));
  return { total: cents(assets.reduce((s, a) => s + a.value, 0)), assets };
});
