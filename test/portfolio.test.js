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
  s = p.sell(s, id, { units: 4, price: 30 });
  assert.equal(s.holdings[0].units, 6);
  assert.equal(s.holdings[0].cost, 15_000);
  s = p.sell(s, id, { units: 6, price: 30 });
  assert.deepEqual(p.itemsOf(s, "share"), []);
  assert.equal(p.totals(s).all, 0);
  s = p.buy(s, { kind: "share", name: "Example Co", units: 1, paid: 40 });
  assert.equal(s.holdings.length, 1);
  assert.equal(s.holdings[0].cost, 4_000);
});

test("fractional units don't leave dust behind", () => {
  let s = p.buy(p.EMPTY, { kind: "etf", name: "Fund", units: 0.3, paid: 100 });
  const { id } = s.holdings[0];
  s = p.sell(p.sell(s, id, { units: 0.1, price: 1 }), id, { units: 0.2, price: 1 });
  assert.deepEqual(p.itemsOf(s, "etf"), []);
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
  assert.deepEqual(p.remove(s, "deposits", d.id).deposits, []);
});

test("changes never alter the earlier state, so undo is safe", () => {
  const s = start();
  const copy = structuredClone(s);
  p.sell(s, s.holdings[0].id, { units: 1, price: 30 });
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

test("undo removes one trade and leaves later ones alone", () => {
  let s = p.sell(start(), start().holdings[0].id, { units: 1, price: 30 }); // an id that isn't there changes nothing
  assert.equal(p.itemsOf(s, "share")[0].units, 10);
  s = p.sell(s, s.holdings[0].id, { units: 4, price: 30, tradeId: "sale" });
  s = p.buy(s, { id: "more", kind: "share", name: "Example Co", units: 5, paid: 30 });
  assert.equal(s.holdings[0].units, 11);
  assert.equal(p.removeTrade(s, "sale").holdings[0].units, 15);
  assert.equal(p.removeTrade(s, "sale").holdings[0].cost, 40_000);
  const one = p.buy(p.EMPTY, { id: "only", kind: "etf", name: "Fund", units: 1, paid: 1 });
  assert.deepEqual(p.removeTrade(one, "only").holdings, []);
});

test("totals don't depend on the order trades are listed in", () => {
  const s = p.sell(start(), "none", { units: 1, price: 30 });
  let t = p.sell(s, s.holdings[0].id, { units: 4, price: 30 });
  t = p.buy(t, { kind: "share", name: "Example Co", units: 5, paid: 30 });
  const shuffled = structuredClone(t);
  shuffled.holdings[0].trades.reverse();
  const after = (x) => p.sell(x, x.holdings[0].id, { units: 1, price: 30 }).holdings[0];
  assert.equal(after(shuffled).cost, after(t).cost);
  assert.equal(p.sell(t, t.holdings[0].id, { units: 99, price: 30 }).holdings[0].units, 0);
});

test("an overseas purchase costs what the exchange rate was then", () => {
  const s = p.buy(p.EMPTY, { kind: "share", name: "US Co", symbol: "USCO", currency: "USD", units: 2, paid: 100, price: 150, fx: 1.5, paidFx: 1.25, date: "2020-01-02" });
  assert.equal(s.holdings[0].cost, 25_000);
  assert.equal(p.holdingGain(s.holdings[0]), 20_000);
  assert.equal(p.boughtOn(s.holdings[0]), "2020-01-02");
});

test("an old purchase doesn't reset a price you keep yourself", () => {
  let s = p.setPrice(start(), "none", 1);
  s = p.buy(s, { kind: "share", name: "Example Co", units: 1, paid: 3, date: "2019-05-01" });
  assert.equal(s.holdings[0].price, 25);
});

test("version 1 files open with nothing lost, and newer ones are refused", () => {
  const old = { version: 1, hidden: true, theme: "dark", deposits: [], holdings: [{ id: "a", kind: "share", name: "Co", symbol: null, currency: null, units: 3, cost: 900, price: 4, fx: 1 }] };
  const s = p.upgrade(old);
  assert.deepEqual(p.upgrade(old), s);
  assert.equal(s.version, p.VERSION);
  assert.equal(s.hidden, true);
  assert.equal(p.totals(s).all, 1_200);
  assert.equal(p.sell(s, "a", { units: 1, price: 30 }).holdings[0].cost, 600);
  assert.throws(() => p.upgrade({ ...old, version: p.VERSION + 1 }));
});

test("sales keep their own profit or loss, apart from the portfolio total", () => {
  let s = start();
  const { id } = s.holdings[0];
  s = p.sell(s, id, { units: 4, price: 30, date: "2026-12-01" });
  s = p.sell(s, id, { units: 6, price: 20, date: "2026-12-02" });
  const [second, first] = p.salesOf(s);
  assert.deepEqual([first.units, first.got, first.cost, first.gain], [4, 12_000, 10_000, 2_000]);
  assert.equal(second.gain, -3_000);
  assert.equal(p.totals(s).all, 0);
  const without = p.removeTrade(s, second.id);
  assert.equal(p.salesOf(without).length, 1);
  assert.equal(p.itemsOf(without, "share")[0].units, 6);
  assert.deepEqual(p.putTrade(without, id, second.trade), s);
});

test("a savings balance counts in the total and can be updated", () => {
  let s = p.openSaving(p.EMPTY, { bank: "Example Bank", account: "Saver", amount: 100.5 });
  const [account] = s.savings;
  assert.equal(p.totals(s).all, 10_050);
  s = p.setBalance(s, account.id, 200, "2026-12-01");
  assert.equal(p.totals(s).saving, 20_000);
  assert.equal(s.savings[0].day, "2026-12-01");
  assert.equal(p.remove(s, "savings", account.id).savings.length, 0);
  assert.deepEqual(p.restore(s, "savings", account).savings, [account]);
});

test("a sale saved without its price is left out of profit and loss", () => {
  const s = start();
  const { id } = s.holdings[0];
  const old = p.putTrade(s, id, { id: "old", made: Date.now() + 1_000, date: "2026-12-01", units: -4 });
  assert.equal(p.itemsOf(old, "share")[0].units, 6);
  assert.deepEqual(p.salesOf(p.upgrade(old)), []);
});

test("a buy or sale can be corrected, and its sales follow", () => {
  let s = start();
  const { id, trades: [bought] } = s.holdings[0];
  s = p.sell(s, id, { units: 4, price: 30, tradeId: "sale" });
  s = p.changeTrade(s, id, bought.id, { units: 20, cost: 40_000 });
  assert.equal(s.holdings[0].units, 16);
  assert.equal(s.holdings[0].cost, 32_000);
  assert.equal(p.salesOf(s)[0].gain, 4_000);
  s = p.changeTrade(s, id, "sale", { got: 9_000 });
  assert.equal(p.salesOf(s)[0].gain, 1_000);
});

test("correcting what you paid moves the price you keep yourself, until you've changed it", () => {
  const s = start();
  const { id, trades: [bought] } = s.holdings[0];
  assert.equal(p.changeTrade(s, id, bought.id, { cost: 20_000 }).holdings[0].price, 20);
  assert.equal(p.changeTrade(p.setPrice(s, id, 31), id, bought.id, { cost: 20_000 }).holdings[0].price, 31);
});

test("a correction can't leave you selling what you didn't have", () => {
  let s = p.buy(p.EMPTY, { id: "buy", kind: "etf", name: "Fund", units: 10, paid: 5, date: "2026-03-01" });
  const { id } = s.holdings[0];
  s = p.sell(s, id, { units: 6, price: 6, date: "2026-05-01", tradeId: "sale" });
  const [h] = s.holdings;
  assert.equal(p.tradeProblem(h, "buy", { units: 6 }), null);
  assert.match(p.tradeProblem(h, "buy", { units: 5 }), /more than you had/);
  assert.match(p.tradeProblem(h, "sale", { units: -11 }), /more than you had/);
  assert.match(p.tradeProblem(h, "buy", null), /Delete that sale first/);
  assert.match(p.tradeProblem(h, "buy", { date: "2026-06-01" }), /before you buy/);
  assert.equal(p.tradeProblem(h, "sale", null), null);
});

test("deleting a holding isn't a sale, and comes back whole and in place", () => {
  const s = p.buy(start(), { kind: "etf", name: "Sample", units: 3, paid: 10 });
  const sample = s.holdings[1];
  const gone = p.remove(s, "holdings", sample.id);
  assert.equal(p.totals(gone).etf, 0);
  assert.deepEqual(p.salesOf(gone), []);
  assert.deepEqual(p.restore(gone, "holdings", sample), s);
  const [first] = s.holdings;
  assert.deepEqual(p.restore(p.setPrice(s, first.id, 1), "holdings", first), s);
});

test("savings and deposits can be corrected", () => {
  let s = p.openSaving(p.EMPTY, { id: "a", bank: "Example Bank", account: "Savre", amount: 100, rate: 4, day: "2026-01-01" });
  s = p.changeSaving(s, "a", { bank: "Example Bank", account: "Saver", amount: 100, rate: 5 });
  assert.deepEqual(s.savings[0], { id: "a", bank: "Example Bank", account: "Saver", rate: 5, amount: 10_000, day: "2026-01-01" });
  assert.equal(p.changeSaving(s, "a", { ...s.savings[0], amount: 90, day: "2026-02-02" }).savings[0].day, "2026-02-02");
  for (const [start, months] of [["2026-08-31", 6], ["2027-01-31", 1], ["2026-11-20", 12]]) {
    s = p.openDeposit(p.EMPTY, { id: "d", bank: "Example Bank", amount: 1_000, rate: 4, months, start });
    assert.equal(p.monthsOf(s.deposits[0]), months);
  }
  s = p.changeDeposit(s, "d", { bank: "Other Bank", amount: 2_000, rate: 5, months: 6, start: "2026-11-20" });
  assert.deepEqual(s.deposits, [{ id: "d", bank: "Other Bank", amount: 200_000, rate: 5, start: "2026-11-20", end: "2027-05-20" }]);
});
