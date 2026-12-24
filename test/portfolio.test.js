import test from "node:test";
import assert from "node:assert/strict";
import * as p from "../src/portfolio.js";

const start = () => p.buy(p.EMPTY, { kind: "share", name: "Example Co", units: 10, paid: 25 });

test("reads the ways people type numbers", () => {
  assert.equal(p.parseNumber("$1,234.50"), 1234.5);
  assert.equal(p.parseNumber(".045"), 0.045);
  for (const bad of ["", "abc", "-5", "1e9", "1.2.3", "."]) assert.equal(p.parseNumber(bad), null);
});

test("a new share is worth what you paid, until its price changes", () => {
  let s = start();
  assert.equal(p.totals(s).share, 25_000);
  assert.equal(p.holdingGain(s.holdings[0]), 0);
  s = p.setPrice(s, s.holdings[0].id, 27.5);
  assert.equal(p.totals(s).all, 27_500);
  assert.equal(p.holdingGain(s.holdings[0]), 2_500);
});

test("buying more merges by name and kind", () => {
  let s = p.buy(start(), { kind: "share", name: " example co ", units: 5, paid: 30 });
  assert.equal(s.holdings.length, 1);
  assert.equal(s.holdings[0].units, 15);
  assert.equal(s.holdings[0].cost, 40_000);
  assert.equal(p.totals(s).share, 45_000);
  s = p.buy(s, { kind: "etf", name: "Example Co", units: 1, paid: 1 });
  assert.equal(s.holdings.length, 2);
});

test("selling part keeps the average cost, selling all removes it", () => {
  let s = start();
  const { id } = s.holdings[0];
  s = p.sell(s, id, 4);
  assert.equal(s.holdings[0].units, 6);
  assert.equal(s.holdings[0].cost, 15_000);
  s = p.sell(s, id, 6);
  assert.deepEqual(s.holdings, []);
  assert.equal(p.totals(s).all, 0);
});

test("fractional units don't leave dust behind", () => {
  let s = p.buy(p.EMPTY, { kind: "etf", name: "Fund", units: 0.3, paid: 100 });
  const { id } = s.holdings[0];
  s = p.sell(p.sell(s, id, 0.1), id, 0.2);
  assert.deepEqual(s.holdings, []);
});

test("cents round the way a person would", () => {
  assert.equal(p.purchaseCost(1, 1.005), 101);
  assert.equal(p.purchaseCost(1000, 0.045), 4_500);
});

test("months end inside the month", () => {
  assert.equal(p.addMonths("2027-01-31", 1), "2027-02-28");
  assert.equal(p.addMonths("2028-01-31", 1), "2028-02-29");
  assert.equal(p.addMonths("2026-12-24", 6), "2027-06-24");
  assert.equal(p.addMonths("2026-11-30", 12), "2027-11-30");
});

test("a deposit counts its interest only at maturity", () => {
  const s = p.openDeposit(p.EMPTY, {
    bank: "Example Bank", amount: 10_000, rate: 4.5, months: 12, start: "2026-01-01",
  });
  const [d] = s.deposits;
  assert.equal(d.end, "2027-01-01");
  assert.equal(p.depositInterest(d), 45_000);
  assert.equal(p.totals(s, "2026-12-31").deposit, 1_000_000);
  assert.equal(p.totals(s, "2027-01-01").deposit, 1_045_000);
  assert.deepEqual(p.closeDeposit(s, d.id).deposits, []);
});

test("changes never alter the earlier state, so undo is safe", () => {
  const s = start();
  const copy = structuredClone(s);
  p.sell(s, s.holdings[0].id, 1);
  p.setPrice(s, s.holdings[0].id, 1);
  p.buy(s, { kind: "share", name: "Example Co", units: 1, paid: 1 });
  assert.deepEqual(s, copy);
});

test("live prices move the value, the gain and today's change", () => {
  let s = p.buy(p.EMPTY, { kind: "share", name: "US Co", symbol: "USCO", currency: "USD", units: 2, paid: 100, price: 110, fx: 1.5 });
  assert.equal(s.holdings[0].cost, 30_000);
  assert.equal(p.totals(s).share, 33_000);
  assert.equal(p.changeToday(s), null);
  const at = new Date(2026, 11, 24, 12).getTime() / 1000;
  s = p.applyQuotes(s, new Map([["USCO", { price: 120, previous: 115, at, fx: 1.6 }]]));
  assert.equal(p.totals(s).share, 38_400);
  assert.equal(p.changeToday(s, "2026-12-24"), 1_600);
  assert.equal(p.changeToday(s, "2026-12-25"), null);
});

test("the same ticker merges even under another name", () => {
  let s = p.buy(p.EMPTY, { kind: "share", name: "One", symbol: "AAA.AX", units: 1, paid: 5 });
  s = p.buy(s, { kind: "share", name: "One Limited", symbol: "AAA.AX", units: 1, paid: 7 });
  s = p.buy(s, { kind: "share", name: "One", units: 1, paid: 7 });
  assert.deepEqual(s.holdings.map((h) => h.units), [2, 1]);
});

test("a deposit's prediction grows evenly and stops at maturity", () => {
  const [d] = p.openDeposit(p.EMPTY, { bank: "B", amount: 10_000, rate: 4.5, months: 12, start: "2026-01-01" }).deposits;
  assert.equal(p.depositOn(d, "2025-12-01"), 1_000_000);
  assert.equal(p.depositOn(d, p.addDays("2026-01-01", 28)), 1_003_452);
  assert.equal(p.depositOn(d, "2027-01-01"), p.depositAtMaturity(d));
  assert.equal(p.depositOn(d, "2030-01-01"), p.depositAtMaturity(d));
});
