import { test } from "node:test";
import assert from "node:assert/strict";
import { cents, parseMoney, usd, usdDelta, usdc } from "../src/lib/money";

test("amounts are read the way people type them", () => {
  assert.equal(parseMoney("1,200"), 1200);
  assert.equal(parseMoney("$1,200.50"), 1200.5);
  assert.equal(parseMoney(" 45 "), 45);
  assert.equal(parseMoney(".5"), 0.5);
  assert.equal(parseMoney("(45.10)"), -45.1);
  assert.equal(parseMoney("-$45"), -45);
  assert.equal(parseMoney("$-45"), -45);
  assert.equal(parseMoney(12.345), 12.35);
});

test("unreadable amounts are refused, not guessed", () => {
  for (const bad of ["", " ", "abc", "1,5", "1,20,0", "12.3.4", "$", ".", "1e5", null, undefined, NaN, Infinity, {}, "99999999999"])
    assert.equal(parseMoney(bad), null, `accepted ${String(bad)}`);
});

test("formatting", () => {
  assert.equal(usd(1234.5), "$1,235");
  assert.equal(usd(-0.2), "$0");
  assert.equal(usdc(-3.5), "\u2212$3.50");
  assert.equal(usdDelta(12), "+$12");
  assert.equal(usdDelta(0.3), "$0");
  assert.equal(cents(0.1 + 0.2), 0.3);
});
