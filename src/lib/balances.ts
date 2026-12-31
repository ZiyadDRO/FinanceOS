import { daysBetween, type Day } from "./dates";
import { isCardPayment } from "./classify";
import { accountName, displayName, withBank } from "./merchant";
import { cents } from "./money";

// ---------------------------------------------------------------------------
// Balances, including money that is still clearing
// ---------------------------------------------------------------------------
// Banks report a settled balance that lags by a few days. Pay a card today and
// your cash still looks untouched until it posts. This closes that gap.
//
// It can't subtract the same money twice, because nothing is remembered: every
// adjustment is worked out from transactions the bank currently calls pending,
// and disappears in the same sync that delivers the new settled balance.
//
// Each cash account uses exactly one method: the bank's own "available" figure
// (which already takes off pending holds), or our own sum of pending charges
// when the bank doesn't give one.
// ---------------------------------------------------------------------------

export type BalanceAccount = {
  id: string; name: string; institution: string; type: string; subtype?: string | null; mask?: string | null;
  source: string; currentBalance: number; availableBalance?: number | null; creditLimit?: number | null;
};
export type BalanceTxn = {
  id: string; accountId: string; day: Day; name: string; merchantName?: string | null; amount: number; pending: boolean;
};
export type ClearingItem = {
  id: string; day: Day; name: string; amount: number; account: string;
  kind: "card_payment" | "charge" | "deposit";
  /** Whether it is taken off available cash. */
  offCash: boolean;
  note: string;
};
export type Balances = {
  cash: number;        // settled, as your bank app shows it
  clearing: number;    // already spent, not settled yet
  available: number;   // cash − clearing
  investments: number;
  otherAssets: number;
  cardDebt: number;    // what you owe on cards, after payments on their way
  cardCredit: number;  // what cards owe you
  loans: number;
  assets: number;
  liabilities: number;
  netWorth: number;
  creditLimit: number;
  items: ClearingItem[];
  /** Balance per account after anything still clearing. */
  effective: Record<string, number>;
};

/** Money you could spend today. CDs and health accounts are assets, but not that. */
export const isCashAccount = (a: { type: string; subtype?: string | null }) =>
  a.type === "depository" && !["cd", "gic", "hsa", "ebt", "health reimbursement arrangement"].includes((a.subtype ?? "").toLowerCase());

const MATCH_DAYS = 7;

export function computeBalances(accounts: BalanceAccount[], txns: BalanceTxn[]): Balances {
  const byId = new Map(accounts.map((a) => [a.id, a]));
  const label = (a: BalanceAccount) => withBank({ institution: a.institution, name: accountName(a) });
  const withAccount = txns.flatMap((t) => { const account = byId.get(t.accountId); return account ? [{ ...t, account }] : []; });
  type T = (typeof withAccount)[number];
  const isPayment = (t: T) => isCardPayment({ ...t, accountType: t.account.type });

  // Pair each payment leaving the bank with the same amount arriving at a card.
  // One-to-one, so two identical payments aren't mistaken for a single one.
  const debits = withAccount.filter((t) => isCashAccount(t.account) && t.amount > 0 && isPayment(t));
  const credits = withAccount.filter((t) => t.account.type === "credit" && t.amount < 0 && isPayment(t));
  const partner = new Map<string, T>();
  const pairs = debits.flatMap((d) => credits
    .filter((c) => Math.abs(d.amount + c.amount) < 0.005 && Math.abs(daysBetween(d.day, c.day)) <= MATCH_DAYS)
    .map((c) => ({ d, c, gap: Math.abs(daysBetween(d.day, c.day)) })));
  for (const { d, c } of pairs.sort((a, b) => a.gap - b.gap)) {
    if (partner.has(d.id) || partner.has(c.id)) continue;
    partner.set(d.id, c);
    partner.set(c.id, d);
  }

  const items: ClearingItem[] = [];
  const paidOff = new Map<string, number>(); // card id → payments on their way
  const pay = (id: string, amount: number) => paidOff.set(id, (paidOff.get(id) ?? 0) + amount);
  let unseen = 0; // the card shows the payment, the bank doesn't yet

  for (const t of withAccount.filter((x) => x.pending)) {
    const base = { id: t.id, day: t.day, name: displayName(t.name, t.merchantName), amount: Math.abs(t.amount), account: label(t.account) };
    if (credits.includes(t)) {
      pay(t.accountId, base.amount);
      const seen = partner.has(t.id);
      if (!seen) unseen += base.amount;
      if (seen && partner.get(t.id)!.pending) continue; // the bank's half of it is listed instead
      items.push({ ...base, kind: "card_payment", offCash: !seen, note: seen ? "Your bank has already sent it" : "Not showing at your bank yet" });
    } else if (debits.includes(t)) {
      if (!partner.has(t.id)) { const card = guessCard(t, accounts); if (card) pay(card.id, t.amount); }
      items.push({ ...base, kind: "card_payment", offCash: true, note: "Leaving your account" });
    } else if (t.amount > 0) {
      const cash = isCashAccount(t.account);
      items.push({ ...base, kind: "charge", offCash: cash, note: cash ? "Leaving your account" : "Will be added to the card" });
    } else {
      items.push({ ...base, kind: "deposit", offCash: false, note: t.account.type === "credit" ? "Will come off the card" : "Counted when it arrives" });
    }
  }

  let cash = 0, clearing = 0, investments = 0, otherAssets = 0, cardDebt = 0, cardCredit = 0, loans = 0, creditLimit = 0;
  const effective: Record<string, number> = {};
  for (const a of accounts) {
    let eff = a.currentBalance;
    if (a.type === "credit") {
      // A negative balance means the card owes you, so it must not become debt.
      eff -= Math.min(paidOff.get(a.id) ?? 0, Math.max(0, a.currentBalance));
      if (eff >= 0) cardDebt += eff; else cardCredit -= eff;
      creditLimit += a.creditLimit ?? 0;
    } else if (a.type === "loan") {
      eff = Math.abs(a.currentBalance);
      loans += eff;
    } else if (isCashAccount(a)) {
      const hold = a.source === "plaid" && a.availableBalance != null
        ? Math.max(0, a.currentBalance - a.availableBalance)
        : withAccount.filter((t) => t.accountId === a.id && t.pending && t.amount > 0).reduce((s, t) => s + t.amount, 0);
      cash += a.currentBalance;
      clearing += hold;
      eff -= hold;
    } else if (a.type === "investment") investments += a.currentBalance;
    else otherAssets += a.currentBalance;
    effective[a.id] = cents(eff);
  }
  clearing += unseen;

  const available = cents(cash - clearing);
  const assets = cents(available + investments + otherAssets + cardCredit);
  const liabilities = cents(cardDebt + loans);
  return {
    cash: cents(cash), clearing: cents(clearing), available,
    investments: cents(investments), otherAssets: cents(otherAssets),
    cardDebt: cents(cardDebt), cardCredit: cents(cardCredit), loans: cents(loans),
    assets, liabilities, netWorth: cents(assets - liabilities), creditLimit: cents(creditLimit),
    items: items.sort((a, b) => b.day.localeCompare(a.day)),
    effective,
  };
}

/** Which card a payment is probably for: its last four digits, then the bank's name. */
function guessCard(t: BalanceTxn, accounts: BalanceAccount[]): BalanceAccount | undefined {
  const text = t.name.toLowerCase();
  const cards = accounts.filter((a) => a.type === "credit");
  const byMask = cards.find((c) => c.mask && new RegExp(`\\b${c.mask}\\b`).test(text));
  if (byMask) return byMask;
  const sameBank = cards.filter((c) => {
    const bank = c.institution.toLowerCase();
    return text.includes(bank) || (bank === "wells fargo" && /\bwf\b/.test(text)) || (bank === "american express" && /\bamex\b/.test(text));
  });
  const pool = sameBank.length ? sameBank : cards.length === 1 ? cards : [];
  return pool.sort((a, b) => Math.abs(a.currentBalance - t.amount) - Math.abs(b.currentBalance - t.amount))[0];
}
