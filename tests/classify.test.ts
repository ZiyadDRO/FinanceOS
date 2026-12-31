import { test } from "node:test";
import assert from "node:assert/strict";
import { classify, isCardPayment, ruleMatches, type Classifiable } from "../src/lib/classify";
import { flowOf } from "../src/lib/flows";

// Every name, amount and number here is made up. Only the bank's own wording is real.

const bank = (name: string, amount: number, merchantName?: string): Classifiable => ({ name, amount, merchantName, accountType: "depository" });
const card = (name: string, amount: number, merchantName?: string): Classifiable => ({ name, amount, merchantName, accountType: "credit" });
const cat = (t: Classifiable) => classify(t).category;

test("sending money to a person is not income", () => {
  assert.equal(cat(bank("Zelle payment to Jordan Rivers JPM99ab12cd3", 40)), "Uncategorized");
  assert.equal(cat(bank("Zelle payment from JORDAN RIVERS 10000000001", -40)), "Income");
  assert.equal(cat(bank("VENMO PAYMENT 1000000002", 12)), "Uncategorized");
});

test("both sides of a card payment are transfers", () => {
  for (const t of [
    bank("WELLS FARGO CARD CCPYMT 12345678901234 WEB ID: 1234567890", 210.75),
    bank("WF Credit Card AUTO PAY PPD ID: 12345678", 25),
    bank("CHASE CREDIT CRD AUTOPAY PPD ID: 1234567890", 300),
    bank("AMERICAN EXPRESS ACH PMT M1234 WEB ID: 1234567890", 90),
    bank("Payment to Chase card ending in 1234 03/12", 60),
    bank("DISCOVER E-PAYMENT 1234 WEB ID: 1234567890", 60),
    card("ONLINE ACH PAYMENT THANK YOU", -210.75),
    card("AUTOMATIC PAYMENT - THANK YOU", -25),
    card("ONLINE PYMT FROM NON-WFB ACCOUNT", -210.75),
  ]) { assert.equal(cat(t), "Transfer", t.name); assert.equal(isCardPayment(t), true, t.name); }
  assert.equal(cat(card("LAST STATEMENT BAL FROM ACCT ENDING 1234", 80)), "Transfer");
});

test("bills on autopay are not card payments", () => {
  assert.equal(cat(bank("DUKE ENERGY AUTOPAY 123", 90)), "Utilities");
  assert.equal(cat(bank("VERIZON WIRELESS PAYMENTS", 60)), "Utilities");
  assert.equal(cat(bank("STATE FARM INSURANCE PAYMENT", 120)), "Insurance");
  assert.equal(isCardPayment(card("PAYMENT ADJUSTMENT TO YOUR ACCOUNT", -20)), false);
});

test("words only match whole words", () => {
  assert.notEqual(cat(card("VEGAS SOUVENIRS", 10)), "Transportation");
  assert.notEqual(cat(card("CURRENT TRENDS", 10)), "Housing");
  assert.equal(cat(card("IN *GREEN VALLEY RELIEF FUNDDAYTON", 20, "Green Valley Relief Fund")), "Charity");
  assert.equal(cat(card("Costco Gas", 41, "Costco")), "Transportation");
  assert.equal(cat(card("COSTCO WHSE #0123", 41, "Costco")), "Groceries");
  assert.equal(cat(card("UBER   EATS", 22)), "Dining");
  assert.equal(cat(card("UBER TRIP", 22)), "Transportation");
});

test("a town's name doesn't decide, and a gas bill isn't a gas station", () => {
  assert.equal(cat(card("SAFEWAY #1234 FALLS CHURCH VA", 30)), "Groceries");
  assert.equal(cat(card("FIRST CHURCH OF DAYTON", 30)), "Charity");
  assert.equal(cat(bank("LAKESIDE GAS COMPANY WEB PMTS", 45)), "Utilities");
  assert.equal(cat(card("HILLTOP GAS 24", 45)), "Transportation");
});

test("pay, instant transfers, cash and investing", () => {
  assert.equal(cat(bank("NORTHWIND INC PAYROLL PPD ID: 1234567890", -1840.5)), "Income");
  assert.equal(cat(bank("REAL TIME TRANSFER RECD FROM ABA/CONTR BNK-000000000 FROM: EBAY.COM REF: 123ABC", -75, "eBay")), "Income");
  assert.equal(cat(bank("ATM WITHDRAWAL 001234 MAIN ST", 60)), "Cash");
  assert.equal(cat(bank("NON-CHASE ATM FEE-WITH", 3)), "Fees");
  assert.equal(cat(bank("Kraken KRAKEN TX WEB ID: 1234567890", 900)), "Investments");
  assert.equal(cat(bank("Transfer from SAV XXXXXX1234", -50)), "Transfer");
  assert.equal(cat(card("CASH BACK REDEMPTION REF 123456789", -25)), "Income");
  assert.equal(cat(bank("FOREIGN EXCHANGE RATE ADJUSTMENT FEE 05/14LISBON CA", 0.4)), "Fees");
});

test("Plaid's category is used only when nothing else matches", () => {
  const odd = { ...card("ZQX HOLDINGS 4417", 30), plaidCategory: { detailed: "FOOD_AND_DRINK_RESTAURANT", confidence_level: "HIGH" } };
  assert.deepEqual(classify(odd), { category: "Dining", source: "plaid" });
  assert.equal(classify({ ...odd, plaidCategory: { detailed: "FOOD_AND_DRINK_RESTAURANT", confidence_level: "LOW" } }).category, "Uncategorized");
});

test("learned rules: longest match wins, and people stay separate", () => {
  const rules = [
    { match: "dropbox", category: "Subscriptions" }, { match: "costco", category: "Transportation" },
    { match: "costco travel", category: "Travel" }, { match: "zelle to jordan rivers", category: "Dining" },
    { match: "zelle payment", category: "Housing" }, { match: "patreonmmembership new", category: "Subscriptions" },
  ];
  assert.equal(classify(card("COSTCO TRAVEL 123", 900), rules).category, "Travel");
  assert.equal(classify(card("COSTCO WHSE", 90), rules).category, "Transportation");
  assert.equal(classify(bank("DBX*PLUS PLAN DROPBOX.COM CA 02/14", 12), rules).category, "Subscriptions");
  assert.equal(classify(bank("PatreonM*Membership New York NY 02/14", 8), rules).category, "Subscriptions");
  assert.equal(classify(bank("Zelle payment to Jordan Rivers JPM99ab1", 15), rules).category, "Dining");
  assert.equal(classify(bank("Zelle payment to Alex JPM99ab1", 15), rules).category, "Uncategorized");
  assert.equal(classify(bank("Zelle payment from JORDAN RIVERS 100", -15), rules).category, "Income");
  assert.equal(ruleMatches({ match: "ebay", category: "Shopping" }, bank("REAL TIME TRANSFER RECD FROM X FROM: EBAY.COM REF: 1", -75, "eBay")), false);
});

test("totals: transfers count for nothing, refunds reduce spending", () => {
  const flow = (t: Classifiable, category: string) => flowOf({ ...t, category });
  assert.deepEqual(flow(bank("CHASE CREDIT CRD AUTOPAY", 210), "Transfer"), { flow: "transfer", value: 0 });
  assert.deepEqual(flow(card("Target", -30), "Shopping"), { flow: "spending", value: -30 });
  assert.deepEqual(flow(bank("Kraken", 900), "Investments"), { flow: "investing", value: 900 });
  assert.deepEqual(flow(bank("PAYROLL", -1000), "Income"), { flow: "income", value: 1000 });
  assert.deepEqual(flow(bank("MYSTERY CREDIT", -50), "Uncategorized"), { flow: "income", value: 50 });
  assert.deepEqual(flow(bank("SERVICE FEE REVERSAL", -3), "Uncategorized"), { flow: "spending", value: -3 });
  assert.deepEqual(flow(card("SOMETHING", -50), "Uncategorized"), { flow: "spending", value: -50 });
  assert.deepEqual(flowOf({ ...bank("X", 50), category: "Dining", excluded: true }), { flow: "transfer", value: 0 });
  assert.deepEqual(flowOf({ ...bank("ACME", -900), category: "Salary" }, { Salary: "income" }), { flow: "income", value: 900 });
});
