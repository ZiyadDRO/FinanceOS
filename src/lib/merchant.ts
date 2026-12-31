// ---------------------------------------------------------------------------
// Reading bank descriptions
// ---------------------------------------------------------------------------
// "TST* THAI ORCHID - DOWNT DAYTON OH 03/09" is a restaurant called Thai Orchid.
// This file turns raw descriptions into a name worth showing, and into a stable
// key that is the same for every charge from the same merchant.
// ---------------------------------------------------------------------------

/** Prefixes added by card processors. The real merchant comes after the "*". */
const PROCESSOR = /^(?:tst|sq|sp|pp|py|in|ctlp|cke|fsp|dd|eb|gdp|paypal|apl|ppl|zsk)\s*\*\s*/i;
/** Reference numbers that banks tack onto the end. */
const ACH_TAIL = /\s+(?:web|ppd|tel|ccd|ach|co|indn|orig)\s*id:.*$/i;
const PAYPAL = /^paypal\s+(?:purchase|payment|des:?|\*)\s*/i;
const REVERSAL = /^(?:reversal|return|refund|credit)\s*:\s*/i;
const RTP = /^real[- ]?time (?:transfer|payment).*?\bfrom:\s*(.+?)(?:\s+ref:.*)?$/i;

export type PersonPayment = { service: string; direction: "to" | "from"; person: string };

const P2P = /^(zelle|venmo|cash ?app|apple cash|paypal)\b(?:\s+(?:instant\s+)?(?:payment|transfer|money))?\s+(to|from)\s+(.+)$/i;

/** Money sent to or received from a person through Zelle, Venmo and the like. */
export function parsePersonPayment(raw: string): PersonPayment | null {
  const m = raw.trim().match(P2P);
  if (!m) return null;
  let person = m[3]
    .replace(/\s+(?:conf(?:irmation)?\s*#?|ref\s*#?|on\s+\d|for\s+["“]|memo:?).*$/i, "")
    .trim();
  // Drop trailing reference codes: any last word that contains a digit.
  while (/\s\S*\d\S*$/.test(person)) person = person.replace(/\s+\S*\d\S*$/, "");
  if (!person || /^\S*\d\S*$/.test(person)) return null;
  const service = m[1].toLowerCase().replace(/\s/g, "");
  return {
    service: { zelle: "Zelle", venmo: "Venmo", cashapp: "Cash App", applecash: "Apple Cash", paypal: "PayPal" }[service] ?? m[1],
    direction: m[2].toLowerCase() as "to" | "from",
    person: titleCase(person),
  };
}

/** Lowercase words only, so punctuation never decides a match. */
export function words(s: string): string {
  return s.toLowerCase().replace(/&/g, " and ").replace(/['’]/g, "").replace(/[^a-z0-9]+/g, " ").trim();
}

/** Who sent a real-time bank transfer, when the description says. */
export function instantTransferSender(raw: string): string | null {
  return raw.replace(/\s+/g, " ").trim().match(RTP)?.[1].trim() || null;
}

function core(raw: string): string {
  let s = raw.replace(/\s+/g, " ").trim().replace(REVERSAL, "");
  s = s.replace(ACH_TAIL, "").replace(PAYPAL, "");
  s = PROCESSOR.test(s) ? s.replace(PROCESSOR, "") : s.split("*")[0];
  return s.trim() || raw.trim();
}

/**
 * The same key for every charge from one merchant, whatever store number, city
 * or date the bank added. For person-to-person payments it includes both the
 * person and the direction, so "to Sam" is never mixed up with "from Sam".
 */
export function merchantKey(name: string, merchantName?: string | null): string {
  const person = parsePersonPayment(name);
  if (person) return words(`${person.service} ${person.direction} ${person.person}`);
  // An instant transfer *from* a company is not a purchase there.
  const sender = instantTransferSender(name);
  if (sender) return `from ${words(sender)}`;
  const list = words(core(merchantName || name)).split(" ").filter((w, i, all) => w && w !== all[i - 1]);
  const named = list.filter((w) => !/\d/.test(w));
  const firstNumber = list.findIndex((w) => /\d/.test(w));
  // Everything after the first number is a store id, date or reference code.
  const lead = firstNumber > 0 ? list.slice(0, firstNumber) : named.length ? named : list;
  return lead.slice(0, 2).join(" ");
}

/** Keys that describe how money moved rather than who it went to. */
const GENERIC_KEYS = new Set([
  "zelle payment", "zelle to", "zelle from", "venmo payment", "cash app", "online transfer", "online payment",
  "transfer from", "transfer to", "real time", "ach transfer", "ach payment", "wire transfer", "mobile deposit",
  "deposit", "payment", "purchase", "paypal purchase", "check", "atm withdrawal", "debit card", "pos purchase",
]);
export const isGenericKey = (key: string) => !key || GENERIC_KEYS.has(key);

// --- display names ----------------------------------------------------------

const KEEP_UPPER = new Set([
  "ach", "atm", "usa", "us", "uk", "eu", "bbq", "llc", "inc", "bp", "qt", "wf", "usps", "ups", "cvs", "amc", "att",
  "hbo", "nyc", "irs", "dmv", "ikea", "kfc", "ihop", "cd", "tv", "ai", "hoa", "rei", "ymca",
]);
const STATES = new Set(("al ak az ar ca co ct de fl ga hi id il in ia ks ky la me md ma mi mn ms mo mt ne nv nh nj nm ny nc nd oh ok or pa "
  + "ri sc sd tn tx ut vt va wa wv wi wy dc").split(" "));
const KEEP_LOWER = new Set(["and", "of", "the", "to", "from", "for", "at", "in", "on", "by"]);

export function titleCase(s: string): string {
  const letters = s.replace(/[^a-zA-Z]/g, "");
  const shouting = letters.length > 0 && letters === letters.toUpperCase();
  if (!shouting) return s;
  return s.toLowerCase().split(" ").map((w, i, all) => {
    const bare = w.replace(/[^a-z]/g, "");
    if (KEEP_UPPER.has(bare) || (i > 0 && i === all.length - 1 && STATES.has(bare))) return bare === "inc" ? "Inc" : w.toUpperCase();
    if (i > 0 && KEEP_LOWER.has(bare)) return w;
    return w.replace(/[a-z]/, (c) => c.toUpperCase()).replace(/([-/.&])([a-z])/g, (whole, sep: string, c: string) =>
      sep === "." ? whole : sep + c.toUpperCase());
  }).join(" ");
}

const ABBREVIATIONS: Array<[RegExp, string]> = [
  [/\bccpymt\b/i, "PAYMENT"], [/\bpymt\b/i, "PAYMENT"], [/\bpmt\b/i, "PAYMENT"], [/\bxfer\b/i, "TRANSFER"],
  [/\brecd\b/i, "RECEIVED"], [/\bbal\b/i, "BALANCE"], [/\bacct\b/i, "ACCOUNT"], [/\binst\b/i, "INSTANT"], [/\bsav\b/i, "SAVINGS"],
];

/** Spells out bank shorthand and drops words the bank repeated. */
function expand(s: string): string {
  for (const [re, full] of ABBREVIATIONS) s = s.replace(re, (m) => (m === m.toUpperCase() ? full : full[0] + full.slice(1).toLowerCase()));
  const seen = new Set<string>();
  return s.split(" ").filter((w) => {
    const k = w.toLowerCase();
    if (k.length > 1 && seen.has(k) && !KEEP_LOWER.has(k)) return false;
    seen.add(k);
    return true;
  }).join(" ");
}

/**
 * "BLUEBIRD FITNESS BLUEBIRDFITNE OH": some banks follow the name with a squashed
 * copy or web address, then the state. Everything from there on adds nothing.
 */
function cutRepeat(s: string): string {
  const list = s.split(" ");
  const squash = (w: string) => w.toLowerCase().replace(/[^a-z0-9]/g, "");
  let joined = "";
  for (const [i, raw] of list.entries()) {
    const w = squash(raw);
    const copied = w.length >= 6 && joined.length >= 6 && (joined.startsWith(w) || w.startsWith(joined));
    if (copied && !list.slice(0, i).some((x) => squash(x) === w)) return list.slice(0, i).join(" ");
    joined += w;
  }
  return s;
}

/** A name worth reading: "Zelle to Sam Lee" instead of "Zelle payment to SAM LEE 10000000001". */
export function displayName(name: string, merchantName?: string | null): string {
  const person = parsePersonPayment(name);
  if (person) return `${person.service} ${person.direction} ${person.person}`;
  const sender = instantTransferSender(name);
  if (sender) return titleCase(sender);
  const isReversal = REVERSAL.test(name.trim());
  if (merchantName?.trim()) return titleCase(merchantName.trim()) + (isReversal ? " (refund)" : "");

  let s = core(name);
  s = s.replace(/\s+#.*$/, "");
  s = s.replace(/\s+\d{2}\/\d{2}.*$/, "");           // date, and whatever follows it
  s = s.replace(/(\s+x{3,}\d*|\s+\d{3,}\S*).*$/i, ""); // store number or reference onwards
  s = s.replace(/\s+-\s*$/, "").replace(/\s{2,}/g, " ").trim() || name.trim();
  s = titleCase(expand(cutRepeat(s)));
  if (s.length > 48) s = `${s.slice(0, 47).trimEnd()}…`;
  return s + (isReversal ? " (refund)" : "");
}

// --- accounts ---------------------------------------------------------------

/** Kept as the bank of accounts that don't have one. Never shown as part of a name. */
export const BY_HAND = "Added by you", CASH = "Physical Cash";
export const hasBank = (institution: string) => institution !== BY_HAND && institution !== CASH;

/** "Harbor Bank Checking", or just the name when there's no bank or the name already says it. */
export const withBank = (a: { institution: string; name: string }) =>
  !hasBank(a.institution) || a.name.toLowerCase().includes(a.institution.toLowerCase()) ? a.name : `${a.institution} ${a.name}`;

type NamedAccount = { name: string; institution: string; subtype?: string | null; type?: string; mask?: string | null };

/** Tidies names like "credit Account 1234" or "REWARDS VISA\uFFFD\uFFFD CARD ...1234". */
export function accountName(a: NamedAccount): string {
  let s = a.name
    .replace(/\uFFFD+/g, "")
    .replace(/[®™]/g, "")
    .replace(/[.\s•x*]*\d{4}\s*$/i, "")
    .replace(/\s{2,}/g, " ")
    .trim();
  if (/^(credit|depository|loan|investment)?\s*account$/i.test(s) || !s)
    s = a.type === "credit" ? "Credit Card" : a.subtype ? a.subtype : "Account";
  s = titleCase(s);
  // "Chase" is shown beside the name everywhere, so it needn't repeat inside it.
  const inst = a.institution?.trim();
  const rest = inst && s.toLowerCase().startsWith(inst.toLowerCase() + " ") ? s.slice(inst.length + 1) : "";
  if (rest && !/^it\b/i.test(rest)) s = rest; // but "Discover it" is the card's actual name
  return s.charAt(0).toUpperCase() + s.slice(1);
}
