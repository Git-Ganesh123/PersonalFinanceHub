import test from "node:test";
import assert from "node:assert/strict";

globalThis.window = {}; // live.js looks for the app's Rust side here
const p = await import("../src/portfolio.js");
const { timeline } = await import("../src/timeline.js");
const { dayStart } = await import("../src/live.js");
const { dueBonus, answerBonus, plan, monthInterest } = await import("../src/reminders.js");

const noon = (day) => dayStart(day) + 43_200;
const own = (...trades) => {
  const list = trades.map((t, i) => ({ id: `t${i}`, made: noon("2027-01-01") * 1000 + i, ...t }));
  const units = list.reduce((n, t) => n + t.units, 0);
  return { ...p.EMPTY, holdings: [{ id: "h", kind: "share", name: "Example", symbol: "EX", price: 100, previous: 100, fx: 1, at: noon("2027-03-01"), trades: list, units, cost: 100_000 }] };
};
const bought = (date, units, cost = 100_000) => ({ date, units, cost });
const split = (day, into = 10, from = 1) => new Map([["EX", { dividends: [], splits: [{ day, at: noon(day), into, from }] }]]);
const paid = (...days) => new Map([["EX", { splits: [], dividends: days.map((day) => ({ day, amount: 0.5 })) }]]);

test("a split changes the count, not what was paid", () => {
  let s = p.applySplits(own(bought("2027-01-01", 10)), split("2027-02-01"));
  const [h] = s.holdings;
  assert.deepEqual([h.units, h.cost], [100, 100_000]);
  assert.equal(p.applySplits(s, split("2027-02-01")).holdings[0].units, 100, "it's added once");
  assert.equal(p.newSplit(s).trade.into, 10);
  assert.equal(p.newSplit(p.answerSplit(s, "h", "2027-02-01", true)), null);
  s = p.answerSplit(s, "h", "2027-02-01", false);
  assert.equal(s.holdings[0].units, 10);
  assert.equal(p.applySplits(s, split("2027-02-01")).holdings[0].units, 10, "a wrong one stays out");
  assert.equal(p.applySplits(own(bought("2027-01-01", 100)), split("2027-02-01", 1, 10)).holdings[0].units, 10);
});

test("a split waits for its price, and leaves out what was typed in after it", () => {
  const early = own(bought("2027-01-01", 10));
  assert.equal(p.applySplits(early, split("2027-03-02")).holdings[0].units, 10);
  const later = own(bought("2027-01-01", 10), { ...bought("2020-01-01", 5), made: noon("2027-02-10") * 1000 });
  assert.equal(p.applySplits(later, split("2027-02-01")).holdings[0].units, 105);
  assert.equal(p.applySplits(own(bought("2020-01-01", 10)), split("2024-06-10")).holdings[0].units, 10, "older than the entry");
});

test("selling after a split, and undoing everything, still adds up", () => {
  let s = p.applySplits(own(bought("2027-01-01", 10)), split("2027-02-01"));
  s = p.putTrade(s, "h", { id: "sale", made: noon("2027-03-01") * 1000, date: "2027-03-01", units: -50, got: 60_000 });
  assert.deepEqual([s.holdings[0].units, s.holdings[0].cost, p.salesOf(s)[0].gain], [50, 50_000, 10_000]);
  assert.deepEqual(p.removeTrade(p.removeTrade(s, "sale"), "t0").holdings, [], "a split alone isn't a holding");
});

test("the graph doesn't jump at a split", () => {
  const [h] = p.applySplits(own(bought("2027-01-01", 10)), split("2027-02-01")).holdings;
  const points = ["2027-01-31", "2027-02-01", "2027-02-02"].map((day) => [noon(day), 10]);
  const line = timeline([h], new Map([["EX", { points, price: 10, at: noon("2027-02-02"), fx: 1 }]]));
  assert.deepEqual(line.points.map(([, cents]) => cents), [100_000, 100_000, 100_000]);
});

test("yesterday's price is evened out on the day of a split only", () => {
  const { splits } = split("2027-02-01").get("EX");
  const at = noon("2027-02-01") + 60;
  assert.equal(p.evenQuote({ price: 10.1, previous: 100, at }, splits).previous, 10);
  assert.equal(p.evenQuote({ price: 10.1, previous: 10, at }, splits).previous, 10);
  assert.equal(p.evenQuote({ price: 10.1, previous: 100, at: at + 3 * 86_400 }, splits).previous, 100);
});

test("dividends count what you held before the day, and wait to arrive", () => {
  const s = own(bought("2027-01-10", 10), bought("2027-02-01", 10), { date: "2027-02-20", units: -5, got: 1 });
  const events = paid("2027-01-10", "2027-02-01", "2027-02-20");
  assert.deepEqual(p.dueDividends(s, events, "2027-03-02"), []);
  const [due] = p.dueDividends(s, events, "2027-04-01");
  assert.deepEqual(due.list, [["2027-02-01", 500], ["2027-02-20", 1_000]]);
  assert.equal(due.total, 1_500);
});

test("an answered dividend isn't asked for again, and counts as gain", () => {
  let s = own(bought("2027-01-01", 10));
  const events = paid("2027-02-01");
  const gain = p.holdingGain(s.holdings[0]);
  const late = p.askDividendsLater(s, "h", "2027-04-08");
  assert.equal(p.dueDividends(late, events, "2027-04-07").length, 0);
  assert.equal(p.dueDividends(late, events, "2027-04-08").length, 1);
  assert.deepEqual(p.dueDividends(p.setDividends(s, "h", { "2027-02-01": 0 }), events, "2027-04-01"), []);
  s = p.setDividends(s, "h", { "2027-02-01": 500 });
  assert.deepEqual(p.dueDividends(s, events, "2027-04-01"), []);
  assert.equal(p.holdingGain(s.holdings[0]), gain + 500);
  assert.equal(p.pastDividends(s), 0);
  const sold = p.putTrade(s, "h", { id: "sale", made: noon("2027-04-01") * 1000, date: "2027-04-01", units: -10, got: 100_000 });
  assert.equal(p.pastDividends(sold), 500);
});

test("dividends after a split use today's shares", () => {
  const s = p.applySplits(own(bought("2027-01-01", 10)), split("2027-02-10"));
  assert.equal(p.dueDividends(s, paid("2027-02-01"), "2027-04-01")[0].total, 5_000);
});

test("savings comparison grows each purchase from its own day", () => {
  const savings = [{ id: "a", account: "Low", rate: 1, amount: 0 }, { id: "b", account: "Saver", rate: 5, amount: 0 }];
  const s = { ...own(bought("2026-01-01", 10)), savings };
  const found = p.inSavings(s, s.holdings[0], "2027-01-01");
  assert.equal(found.account.account, "Saver");
  assert.ok(Math.abs(found.interest - 5_112) < 10, String(found.interest));
  assert.equal(p.inSavings(s, s.holdings[0], "2026-01-20"), null, "too soon");
  assert.equal(p.inSavings({ ...s, savings: [] }, s.holdings[0], "2027-01-01"), null);
  const [sold] = p.sell(s, "h", { units: 1, price: 1 }).holdings;
  assert.equal(p.inSavings(s, sold, "2027-01-01"), null);
});

test("the price on 30 June 2027 is saved for what was held then", () => {
  const s = own(bought("2027-01-01", 10));
  assert.deepEqual(p.needTaxPrice(s, "2027-07-01"), []);
  assert.equal(p.needTaxPrice(s, "2027-07-02").length, 1);
  assert.deepEqual(p.needTaxPrice(own(bought("2027-07-01", 10)), "2027-07-05"), []);
  const kept = p.setTaxPrice(s, "h", { price: 20, fx: 1.5 });
  assert.equal(p.taxPriceOf(kept.holdings[0]), 30);
  assert.deepEqual(p.needTaxPrice(kept, "2027-07-05"), []);
});

test("the bonus question comes in the last week and once a month", () => {
  const a = { id: "s", bank: "Commonwealth Bank", account: "GoalSaver", amount: 120_000, rate: 5 };
  assert.equal(dueBonus(a, "2027-02-21"), null);
  assert.equal(dueBonus(a, "2027-02-22"), "2027-02-28");
  assert.equal(dueBonus({ ...a, account: "Unknown" }, "2027-02-28"), null);
  assert.equal(monthInterest(a), 500);
  const after = (answer) => answerBonus({ ...p.EMPTY, savings: [a] }, "s", answer, "2027-02-24").savings[0];
  assert.equal(dueBonus(after("no"), "2027-02-24"), null);
  assert.equal(dueBonus(after("no"), "2027-02-25"), "2027-02-28");
  assert.equal(dueBonus(after("yes"), "2027-02-28"), null);
  assert.equal(dueBonus(after("skip"), "2027-02-28"), null);
  assert.equal(dueBonus(after("yes"), "2027-03-31"), "2027-03-31");
  const at = new Date(2027, 1, 10, 8);
  const days = (saving) => plan({ ...p.EMPTY, savings: [saving], alerts: { ...p.EMPTY.alerts, bonus: true } }, at).map((r) => [r.month, r.day]);
  assert.deepEqual(days(a), [[2, 23], [3, 26], [4, 25]]);
  assert.deepEqual(days(after("yes")), [[3, 26], [4, 25]]);
});
