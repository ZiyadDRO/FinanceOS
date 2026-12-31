import { test } from "node:test";
import assert from "node:assert/strict";
import { accountName, displayName, merchantKey, parsePersonPayment } from "../src/lib/merchant";

// Every person, shop, town and number here is made up. Only the bank's own wording is real.

test("payments to people keep the person and the direction", () => {
  assert.deepEqual(parsePersonPayment("Zelle payment to Jordan Rivers JPM99ab12cd3"),
    { service: "Zelle", direction: "to", person: "Jordan Rivers" });
  assert.equal(merchantKey("Zelle payment to Jordan Rivers JPM99ab12cd3"), "zelle to jordan rivers");
  assert.equal(merchantKey("Zelle payment to Jordan Rivers 10000000001"), "zelle to jordan rivers");
  assert.equal(merchantKey("Zelle payment from JORDAN RIVERS 10000000001"), "zelle from jordan rivers");
  assert.equal(merchantKey("ZELLE PAYMENT TO ALEX JPM99XY12ZW3"), "zelle to alex");
  assert.equal(displayName("ZELLE PAYMENT TO ALEX JPM99XY12ZW3"), "Zelle to Alex");
  assert.equal(displayName("Zelle payment from PAT LEE Conf# 1x2y3z"), "Zelle from Pat Lee");
  assert.equal(parsePersonPayment("Zelle payment to 10000000002"), null);
});

test("two people never share a key", () => {
  assert.notEqual(merchantKey("Zelle payment to Jo 10000000003"), merchantKey("Zelle payment to Joan JPM99ef34gh5"));
});

test("card processors don't hide the merchant", () => {
  assert.equal(merchantKey("TST* MILL BAKERY & GROCE SPRINGFIELD IL 03/09"), "mill bakery");
  assert.equal(merchantKey("SQ *BLUE BOTTLE 123"), "blue bottle");
  assert.notEqual(merchantKey("SQ *BLUE BOTTLE"), merchantKey("SQ *CORNER BARBER"));
  assert.equal(merchantKey("DROPBOX* PLUS SUB DROPBOX.COM CA 02/14"), "dropbox");
  assert.equal(merchantKey("PAYPAL PURCHASE OAK DESK WEB ID: PAYPALAB12"), "oak desk");
  assert.equal(merchantKey("PAYPAL PURCHASE SHOPIFY.COM PLAN WEB ID: PAYPALAB12"), "shopify com");
  assert.equal(displayName("TST* MILL BAKERY & GROCE SPRINGFIELD IL 03/09"), "Mill Bakery & Groce Springfield IL");
});

test("store numbers, dates and references are ignored", () => {
  assert.equal(merchantKey("LIDL 12345 DAYTON OH 678901 03/09"), "lidl");
  assert.equal(merchantKey("Lidl"), "lidl");
  assert.equal(displayName("LIDL 12345 DAYTON OH 678901 03/09"), "Lidl");
  assert.equal(displayName("NORTHWIND INC PAYROLL PPD ID: 1234567890"), "Northwind Inc Payroll");
  assert.equal(merchantKey("7-ELEVEN 12345"), "eleven");
});

test("instant transfers and reversals name the real sender", () => {
  assert.equal(displayName("REAL TIME TRANSFER RECD FROM ABA/CONTR BNK-000000000 FROM: EBAY.COM REF: 123ABC INFO"), "Ebay.com");
  // …and money *from* a company is never grouped with purchases there
  assert.equal(merchantKey("REAL TIME TRANSFER RECD FROM ABA/CONTR BNK-000000000 FROM: EBAY.COM REF: 123ABC INFO", "eBay"), "from ebay com");
  assert.equal(merchantKey("EBAY O*12-34567-89012", "eBay"), "ebay");
  assert.equal(merchantKey("Reversal: DROPBOX DROPBOX.COM CA 02/14 ClaimId: 12345678"), "dropbox com");
  assert.equal(displayName("Reversal: DROPBOX DROPBOX.COM CA 02/14", "Dropbox"), "Dropbox (refund)");
});

test("bank shorthand is spelled out", () => {
  assert.equal(displayName("WELLS FARGO CARD CCPYMT 12345678901234 WEB ID: 1234567890"), "Wells Fargo Card Payment");
  assert.equal(displayName("Gemini GEMINI TX GEMINI TX WEB ID: 1234567890"), "Gemini TX");
  assert.equal(displayName("CORNER DELI 1200 DAYTON OH 03/09"), "Corner Deli");
  assert.equal(displayName("CORNER DELI DAYTON OH 03/09"), "Corner Deli Dayton OH");
});

test("a squashed copy of the name is dropped", () => {
  assert.equal(displayName("BLUEBIRD FITNESS BLUEBIRDFITNE OH"), "Bluebird Fitness");
  assert.equal(displayName("DROPBOX DROPBOX.COM CA"), "Dropbox");
  assert.equal(displayName("WELLS FARGO WELLS FARGO LOAN"), "Wells Fargo Loan");
  assert.equal(displayName("HYATT HYATT HOUSE"), "Hyatt House");
});

test("account names are readable", () => {
  assert.equal(accountName({ name: "CREDIT CARD", institution: "Chase", type: "credit" }), "Credit Card");
  assert.equal(accountName({ name: "CHASE TOTAL CHECKING", institution: "Chase", type: "depository" }), "Total Checking");
  assert.equal(accountName({ name: "credit Account 1234", institution: "Citi", type: "credit" }), "Credit Card");
  assert.equal(accountName({ name: "WELLS FARGO REFLECT VISA\uFFFD\uFFFD CARD ...1234", institution: "Wells Fargo", type: "credit" }), "Reflect Visa Card");
  assert.equal(accountName({ name: "Discover it Miles", institution: "Discover", type: "credit" }), "Discover it Miles");
  assert.equal(accountName({ name: "Coinbase", institution: "Coinbase", type: "investment" }), "Coinbase");
});
