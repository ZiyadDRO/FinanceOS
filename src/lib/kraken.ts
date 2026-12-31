import crypto from "node:crypto";

const API = "https://api.kraken.com";
const TIMEOUT = 20_000;

export const krakenEnabled = Boolean(process.env.KRAKEN_API_KEY && process.env.KRAKEN_API_SECRET);

function sign(path: string, nonce: string, body: string) {
  const hash = crypto.createHash("sha256").update(nonce + body).digest();
  return crypto.createHmac("sha512", Buffer.from(process.env.KRAKEN_API_SECRET || "", "base64")).update(path).update(hash).digest("base64");
}

let lastNonce = 0;

async function privateCall(method: string): Promise<Record<string, string>> {
  const path = `/0/private/${method}`;
  lastNonce = Math.max(lastNonce + 1, Date.now()); // Kraken rejects a nonce it has already seen
  const nonce = String(lastNonce);
  const body = new URLSearchParams({ nonce }).toString();
  const res = await fetch(API + path, {
    method: "POST", body, signal: AbortSignal.timeout(TIMEOUT),
    headers: { "API-Key": process.env.KRAKEN_API_KEY || "", "API-Sign": sign(path, nonce, body), "Content-Type": "application/x-www-form-urlencoded" },
  });
  const json = await res.json();
  if (json.error?.length) {
    const text = json.error.join(", ");
    throw new Error(/Invalid key|Invalid signature|Permission/i.test(text) ? "Kraken didn't accept your API key. Check the Kraken keys in .env." : `Kraken: ${text}`);
  }
  return json.result ?? {};
}

export async function getKrakenBalance(): Promise<Record<string, number>> {
  const out: Record<string, number> = {};
  for (const [asset, amount] of Object.entries(await privateCall("Balance"))) {
    const n = parseFloat(amount);
    if (n > 0) out[asset] = n;
  }
  return out;
}

const NAMES: Record<string, string> = {
  XBT: "Bitcoin", BTC: "Bitcoin", ETH: "Ethereum", SOL: "Solana", ADA: "Cardano", DOT: "Polkadot", LTC: "Litecoin", XRP: "Ripple",
  DOGE: "Dogecoin", XDG: "Dogecoin", LINK: "Chainlink", MATIC: "Polygon", AVAX: "Avalanche", ATOM: "Cosmos", ALGO: "Algorand",
  TRX: "Tron", XLM: "Stellar", XMR: "Monero", UNI: "Uniswap", SHIB: "Shiba Inu", TON: "Toncoin",
  PAXG: "PAX Gold", XAUT: "Tether Gold", TBTC: "tBTC", USDT: "Tether", USDC: "USD Coin", USD: "US Dollar",
};

export function assetDisplayName(asset: string): { symbol: string; name: string } {
  const symbol = cleanSymbol(asset.split(".")[0]);
  return { symbol, name: (NAMES[symbol] || symbol) + (asset.includes(".") ? " (staked)" : "") };
}

const cleanSymbol = (code: string) => code.replace(/^[XZ](?=[A-Z]{3,})/, "");
const STABLE = ["USD", "ZUSD", "USDT", "USDC", "DAI", "USDG", "PYUSD", "USDR"];
const QUOTES = ["ZUSD", "USD", "USDT", "USDC"]; // best first

type PairIndex = { at: number; baseToPair: Record<string, string>; altToCode: Record<string, string> };
let pairIndex: PairIndex | null = null;

const publicCall = async (path: string) =>
  (await (await fetch(`${API}/0/public/${path}`, { signal: AbortSignal.timeout(TIMEOUT) })).json()).result ?? {};

/** Kraken's own list of markets, so pair names are looked up rather than guessed. Kept for an hour. */
async function getPairIndex(): Promise<PairIndex> {
  if (pairIndex && Date.now() - pairIndex.at < 3_600_000) return pairIndex;
  const [pairs, assets] = await Promise.all([publicCall("AssetPairs"), publicCall("Assets")]);
  const altToCode: Record<string, string> = {}, baseToPair: Record<string, string> = {}, rank: Record<string, number> = {};
  for (const [code, a] of Object.entries<{ altname?: string }>(assets)) if (a?.altname) altToCode[a.altname] = code;
  for (const [name, p] of Object.entries<{ base?: string; quote?: string }>(pairs)) {
    const r = QUOTES.indexOf(p?.quote ?? "");
    if (!p?.base || r < 0 || (rank[p.base] ?? 99) <= r) continue;
    baseToPair[p.base] = name;
    rank[p.base] = r;
  }
  pairIndex = { at: Date.now(), baseToPair, altToCode };
  return pairIndex;
}

async function tickerPrice(pair: string): Promise<number> {
  try {
    const result = await publicCall(`Ticker?pair=${encodeURIComponent(pair)}`);
    const first = Object.values<{ c?: string[] }>(result)[0]?.c?.[0];
    return first ? parseFloat(first) : 0;
  } catch { return 0; }
}

/** Stocks, funds and metals that Kraken has no dollar market for. */
async function yahooPrice(symbol: string): Promise<{ price: number; symbol: string }> {
  for (const s of new Set([symbol, `${symbol}-USD`])) {
    try {
      const res = await fetch(`https://query1.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(s)}?interval=1d&range=1d`, {
        headers: { "User-Agent": "Mozilla/5.0" }, signal: AbortSignal.timeout(TIMEOUT),
      });
      if (!res.ok) continue;
      const meta = (await res.json())?.chart?.result?.[0]?.meta;
      const price = meta?.regularMarketPrice ?? meta?.previousClose;
      if (typeof price === "number" && price > 0) return { price, symbol: s };
    } catch { /* try the next spelling */ }
  }
  return { price: 0, symbol };
}

/** Dollar price of an asset, or 0 when no market has one. */
export async function krakenPriceForAsset(asset: string): Promise<{ price: number; pair: string | null }> {
  const code = asset.split(".")[0].replace(/\d+$/, ""); // drops ".S"/".F" and numbered variants
  if (STABLE.includes(code)) return { price: 1, pair: null };
  try {
    const { baseToPair, altToCode } = await getPairIndex();
    for (const c of [code, `X${code}`, `Z${code}`, code.replace(/^[XZ]/, "")]) {
      const pair = baseToPair[c] ?? baseToPair[altToCode[c]];
      const price = pair ? await tickerPrice(pair) : 0;
      if (price > 0) return { price, pair };
    }
  } catch { /* the market list is unavailable; fall through */ }
  const yahoo = await yahooPrice(cleanSymbol(code));
  return yahoo.price > 0 ? { price: yahoo.price, pair: `yahoo:${yahoo.symbol}` } : { price: 0, pair: null };
}
