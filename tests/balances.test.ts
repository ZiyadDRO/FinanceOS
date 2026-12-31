import { test } from "node:test";
import assert from "node:assert/strict";
import { computeBalances, type BalanceAccount, type BalanceTxn } from "../src/lib/balances";

const checking = (over: Partial<BalanceAccount> = {}): BalanceAccount =>
  ({ id: "chk", name: "Checking", institution: "Chase", type: "depository", subtype: "checking", source: "plaid", currentBalance: 1000, availableBalance: 1000, ...over });
const visa = (over: Partial<BalanceAccount> = {}): BalanceAccount =>
  ({ id: "wf", name: "Everyday Card", institution: "Wells Fargo", type: "credit", subtype: "credit card", source: "plaid", currentBalance: 500, creditLimit: 2000, ...over });
let n = 0;
const txn = (accountId: string, amount: number, name: string, over: Partial<BalanceTxn> = {}): BalanceTxn =>
  ({ id: `t${++n}`, accountId, amount, name, day: "2026-09-25", pending: true, ...over });

test("net worth is assets minus debts", () => {
  const b = computeBalances([checking(), visa(), { ...checking(), id: "inv", type: "investment", subtype: "crypto", currentBalance: 4000 }], []);
  assert.equal(b.netWorth, 4500);
  assert.equal(b.available, 1000);
  assert.equal(b.cardDebt, 500);
});

test("a card that owes you money is not a debt", () => {
  const b = computeBalances([checking(), visa({ currentBalance: -40 })], []);
  assert.equal(b.cardDebt, 0);
  assert.equal(b.cardCredit, 40);
  assert.equal(b.netWorth, 1040);
});

test("a payment both sides call pending is counted once", () => {
  const b = computeBalances([checking({ availableBalance: 500 }), visa()], [
    txn("chk", 500, "WELLS FARGO CARD CCPYMT 123456"), txn("wf", -500, "ONLINE ACH PAYMENT THANK YOU"),
  ]);
  assert.equal(b.available, 500);
  assert.equal(b.cardDebt, 0);
  assert.equal(b.netWorth, 500); // paying a debt changes nothing
  assert.equal(b.items.length, 1);
});

test("a payment only the card can see still comes off cash", () => {
  const b = computeBalances([checking(), visa()], [txn("wf", -500, "ONLINE ACH PAYMENT THANK YOU")]);
  assert.equal(b.available, 500);
  assert.equal(b.cardDebt, 0);
  assert.equal(b.netWorth, 500);
});

test("a payment the bank already posted isn't taken off cash again", () => {
  const b = computeBalances([checking({ currentBalance: 500, availableBalance: 500 }), visa()], [
    txn("chk", 500, "WELLS FARGO CARD CCPYMT 123456", { pending: false, day: "2026-09-24" }), txn("wf", -500, "ONLINE ACH PAYMENT THANK YOU"),
  ]);
  assert.equal(b.available, 500);
  assert.equal(b.netWorth, 500);
});

test("a payment the card already posted doesn't lower the debt twice", () => {
  const b = computeBalances([checking({ availableBalance: 500 }), visa({ currentBalance: 0 })], [
    txn("chk", 500, "WELLS FARGO CARD CCPYMT 123456"), txn("wf", -500, "ONLINE ACH PAYMENT THANK YOU", { pending: false }),
  ]);
  assert.equal(b.cardDebt, 0);
  assert.equal(b.cardCredit, 0);
  assert.equal(b.netWorth, 500);
});

test("two equal payments are two payments", () => {
  const b = computeBalances([checking({ availableBalance: 600 }), visa()], [
    txn("chk", 200, "WELLS FARGO CARD CCPYMT 1", { day: "2026-09-24" }), txn("chk", 200, "WELLS FARGO CARD CCPYMT 2"),
    txn("wf", -200, "ONLINE ACH PAYMENT THANK YOU", { day: "2026-09-24", pending: false }),
  ]);
  assert.equal(b.available, 600);
  assert.equal(b.cardDebt, 300); // one is already in the 500, the other is on its way
});

test("a pending refund on a card is not a payment", () => {
  const b = computeBalances([checking(), visa()], [txn("wf", -80, "Target")]);
  assert.equal(b.available, 1000);
  assert.equal(b.cardDebt, 500);
  assert.equal(b.items[0].kind, "deposit");
});

test("without an available balance, pending charges are used instead", () => {
  const b = computeBalances([checking({ availableBalance: null })], [txn("chk", 30, "SAFEWAY"), txn("chk", -100, "PAYROLL")]);
  assert.equal(b.clearing, 30);
  assert.equal(b.available, 970);
});
