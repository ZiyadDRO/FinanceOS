import { fromPlaid, type PlaidCategory } from "./categories";
import { instantTransferSender, isGenericKey, merchantKey, parsePersonPayment, words } from "./merchant";

// ---------------------------------------------------------------------------
// Choosing a category
// ---------------------------------------------------------------------------
// Order matters. What you taught the app wins; then the bank's own wording for
// card payments, pay and transfers; then well-known merchants; then Plaid's
// guess. Money sent to a person stays "Uncategorized" on purpose: only you know
// what it was for.
// ---------------------------------------------------------------------------

export type Classifiable = {
  name: string;
  merchantName?: string | null;
  /** Positive = money out, negative = money in. */
  amount: number;
  accountType?: string | null;
  plaidCategory?: PlaidCategory | null;
};
export type Rule = { match: string; category: string };
export type Classified = { category: string; source: "user" | "auto" | "plaid" };

const ISSUER = /\b(?:chase|citi|citicard|amex|american express|discover|capital one|barclay(?:s|card)?|synchrony|wells fargo|wf|bank of america|bk of amer|applecard|apple card|us bank|credit one|comenity|usaa)\b/;
const PAY_WORD = /\b(?:payment|paymnt|pymt|pmt|epay|e pay|autopay|auto pay|ccpymt|crcardpmt|pay)\b/;
const CARD_WORD = /\b(?:credit card|creditcard|credit crd|card payment|ccpymt|crcardpmt|card online|visa|mastercard)\b/;
const CARD_CREDIT = /\b(?:payment|paymnt|pymt|pmt|autopay|auto pay|directpay|thank you|internet transfer)\b/;

/** One side of paying off a credit card: money leaving the bank, or arriving at the card. */
export function isCardPayment(t: Classifiable): boolean {
  const text = words(`${t.name} ${t.merchantName ?? ""}`);
  if (t.accountType === "credit") return t.amount < 0 && CARD_CREDIT.test(text) && !/\b(?:refund|return|adjustment|reversal)\b/.test(text);
  if (t.amount <= 0) return false;
  if (/\bpayment to\b.*\bcard\b/.test(text)) return true;
  return PAY_WORD.test(text) && (CARD_WORD.test(text) || ISSUER.test(text)) && !/\b(?:insurance|mortgage|auto loan|payroll)\b/.test(text);
}

/** Descriptions of how money moved, which only make sense with its direction and account. */
function byWording(t: Classifiable, text: string): string | null {
  const incoming = t.amount < 0;
  const onCard = t.accountType === "credit";

  if (isCardPayment(t)) return "Transfer";
  if (onCard) {
    if (/\blast statement bal|\bbalance transfer\b/.test(text)) return "Transfer";
    if (incoming && /\b(?:cash ?back|cash back|rewards?|redemption|statement credit)\b/.test(text)) return "Income";
    if (/\b(?:interest charge|late fee|annual (?:membership )?fee|foreign transaction fee|cash advance fee)\b/.test(text)) return "Fees";
    return null;
  }

  if (/\b(?:fee|fees|service charge)\b/.test(text)) return "Fees";
  if (/\b(?:kraken|coinbase|robinhood|fidelity|vanguard|schwab|webull|etrade|e trade|acorns|betterment|wealthfront|gemini|binance|brokerage|401k|roth)\b/.test(text)) return "Investments";
  if (/\b(?:online|internal|mobile|account)? ?(?:transfer|xfer) (?:from|to) (?:sav|savings|chk|checking|acct|account|share|xxx)/.test(text)) return "Transfer";
  if (/\batm\b.*\bdeposit\b|\bcash deposit\b/.test(text) && incoming) return "Transfer";
  if (!incoming && /\batm\b|\bcash withdrawal\b|\bcounter withdrawal\b/.test(text)) return "Cash";

  if (parsePersonPayment(t.name) || /^(?:venmo|cash app|zelle)\b/.test(text)) return incoming ? "Income" : "Uncategorized";
  if (incoming) {
    if (/\b(?:payroll|salary|wages|direct dep(?:osit)?|dir dep|interest (?:paid|payment|earned|credit)|dividend|tax ref(?:und)?|irs treas)\b/.test(text)) return "Income";
    if (instantTransferSender(t.name)) return "Income";
    if (/\b(?:reversal|refund|return|returned)\b/.test(text)) return null; // belongs with the original purchase
    if (/\bdeposit\b/.test(text)) return "Income";
  }
  return null;
}

/** Whole-word merchant lists. The first match wins, so specific names come before general ones. */
const MERCHANTS: Array<[RegExp, string]> = ([
  ["uber eats|ubereats|doordash|grubhub|just eat|deliveroo|postmates|seamless", "Dining"],
  ["costco gas|sams club gas|shell oil|gas station|gasoline|fuel", "Transportation"],
  ["enterprise rent|rent a car|hertz|avis|turo|budget rent", "Travel"],
  ["donations?|donate|gofundme|charity|charities|relief|red cross|unicef|united way|salvation army|habitat for humanity|(?<!falls )church|synagogue|mosque|masjid|islamic|tithes?|zakat", "Charity"],
  ["amazon prime|prime membership|apple com bill|linkedin|patreon|substack|tradingview\\w*|nytimes|new york times|washington post|wsj", "Subscriptions"],
  ["openai|chatgpt|anthropic|claude|ai|github|notion|figma|adobe|google one|google cloud|google workspace|gsuite|microsoft 365|dropbox|icloud|1password|vercel|cursor|digitalocean|godaddy|namecheap|canva|zoom us|slack", "Software"],
  ["netflix|spotify|hulu|disney ?plus|disney|hbo|youtube|amc|cinemas?|cinemark|regal|theatre|theater|prime video|paramount|peacock|steam|steampowered|playstation|xbox|nintendo|twitch|ticketmaster|eventbrite|stubhub|audible|topgolf|bowling", "Entertainment"],
  ["starbucks|chipotle|mcdonalds?|olive garden|restaurants?|grill|cafe|coffee|panera|chick fil a?|dunkin|pizza|pizzeria|burgers?|tacos?|taqueria|sushi|kebabs?|kabob|shawarma|bbq|bakery|diner|bistro|kitchen|wingstop|wendys|kfc|popeyes|subway|dominos|papa johns?|ihop|waffle|creamery|ice cream|smoothies?|boba|chicken|steakhouse|eatery|ramen|noodles?|cantina|shake shack|five guys|panda express|jimmy johns?|jersey mikes?|applebees|chilis|cheesecake|dennys|arbys|zaxbys|cava|sweetgreen|crumbl|krispy kreme|donuts?|doughnuts?|in n out|whataburger|raising canes|culvers|jack in the box|qdoba|tim hortons|peets", "Dining"],
  ["publix|kroger|whole foods|trader joes?|safeway|aldi|grocery|groceries|grocer|groce|wegmans|costco|walmart|wal mart|wm supercenter|sams club|supermarket|food lion|h ?mart|heb|lidl|sprouts|harris teeter|albertsons|ralphs|vons|meijer|giant food|stop and shop|shoprite|winco|hy vee|fred meyer|winn dixie|piggly wiggly|instacart|butchers?|halal meats?|kosher market|carniceria|farmers market|bjs wholesale", "Groceries"],
  ["uber|lyft|shell|chevron|exxon|exxonmobil|mobil|bp|arco|conoco|texaco|sunoco|citgo|racetrac|quiktrip|qt|sheetz|wawa|circle k|speedway|valero|gas(?! (?:co|company|service|and electric))|parking|parkmobile|spothero|transit|metro|mta|mbta|septa|wmata|marta|bart|caltrain|nj ?transit|amtrak|tolls?|e ?zpass|fastrak|peach pass|sunpass|greyhound|flixbus|jiffy lube|valvoline|autozone|car wash", "Transportation"],
  ["delta air|united air\\w*|american air\\w*|southwest|jetblue|spirit air\\w*|frontier air\\w*|alaska air\\w*|hawaiian air\\w*|air canada|airlines?|airways|lufthansa|emirates|ryanair|airbnb|vrbo|hotels?|motel|marriott|hilton|hyatt|holiday inn|hampton inn|expedia|booking com|priceline", "Travel"],
  ["gym|fitness|equinox|peloton|crossfit|yoga|pilates|life ?time|golds gym|pharmacy|cvs|walgreens|rite aid|dental|dentist|medical|hospital|clinic|urgent care|optical|labcorp|barber|salon", "Health"],
  ["amazon|amzn|target|best buy|ebay|etsy|nike|adidas|apple store|tiktok shop|shein|temu|ikea|home depot|lowes|macys|nordstrom|t ?j ?maxx|marshalls|old navy|zara|uniqlo|jd sports|foot ?locker|sephora|ulta|dollar (?:tree|general)|five below|kohls|gamestop|micro center|staples|office depot|usps|u s post office|fedex|ups store|shop", "Shopping"],
  ["geico|state farm|progressive|allstate|insurance|liberty mutual|nationwide|lemonade", "Insurance"],
  ["duke energy|dominion energy|georgia power|florida power|con ?ed|con edison|xcel energy|national grid|electric|power co(?:mpany)?|gas (?:co|company|service)|water (?:dept|works|authority|utility|bill)|comcast|xfinity|at and t|verizon|t ?mobile|spectrum|internet|utility|utilities|mint mobile|sewer|waste management", "Utilities"],
  ["rent|landlord|apartments?|mortgage|hoa|property m(?:anagement|gmt)|realty|leasing", "Housing"],
] as Array<[string, string]>).map(([list, category]) => [new RegExp(`\\b(?:${list})\\b`), category]);

/** Whether a learned rule covers a transaction. Matches whole words only. */
export function ruleMatches(rule: Rule, t: Pick<Classifiable, "name" | "merchantName">): boolean {
  const match = rule.match.trim();
  if (isGenericKey(match)) return false;
  const key = merchantKey(t.name, t.merchantName);
  if (key === match) return true;
  // Payments to people, and instant transfers, only match their exact key.
  if (/^(?:zelle|venmo|cash app|apple cash|paypal) (?:to|from) |^from /.test(`${key} `) || /^(?:zelle|venmo|cash app|apple cash|paypal) (?:to|from) |^from /.test(match)) return false;
  const texts = [t.merchantName, t.name].filter(Boolean).flatMap((s) => [
    words(s!),
    s!.toLowerCase().replace(/[^a-z0-9 ]/g, "").replace(/\s+/g, " ").trim(), // how rules were saved before
  ]);
  return texts.some((text) => ` ${text} `.includes(` ${match} `));
}

export function classify(t: Classifiable, rules: Rule[] = []): Classified {
  let best: Rule | null = null;
  for (const r of rules) if ((!best || r.match.length > best.match.length) && ruleMatches(r, t)) best = r;
  if (best) return { category: best.category, source: "user" };

  const text = words(`${t.merchantName ?? ""} ${t.name}`);
  const worded = byWording(t, text);
  if (worded) return { category: worded, source: "auto" };

  for (const [re, category] of MERCHANTS) if (re.test(text)) return { category, source: "auto" };

  const plaid = fromPlaid(t.plaidCategory);
  if (plaid) return { category: plaid, source: "plaid" };
  return { category: "Uncategorized", source: "auto" };
}
