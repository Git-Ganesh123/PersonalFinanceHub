import test from "node:test";
import assert from "node:assert/strict";

globalThis.window = {}; // live.js looks for the app's Rust side here
const { timeline, everything } = await import("../src/timeline.js");
const { dayStart } = await import("../src/live.js");
const p = await import("../src/portfolio.js");

const at = (day) => dayStart(day) + 12 * 3600;
const quote = (...prices) => {
  const points = prices.map((price, i) => [at(p.addDays("2026-03-01", i)), price]);
  return { points, price: prices.at(-1), at: points.at(-1)[0], fx: 1 };
};
const holding = (symbol, ...trades) => ({ symbol, name: symbol, trades: trades.map((t, i) => ({ id: String(i), made: 0, ...t })) });

test("money put in isn't counted as a gain", () => {
  const a = holding("A", { date: "2026-02-01", units: 10, cost: 9_000 }, { date: "2026-03-02", units: 10, cost: 11_000 });
  const line = timeline([a], new Map([["A", quote(10, 11, 12)]]));
  assert.deepEqual(line.points.map(([, cents]) => cents), [10_000, 22_000, 24_000]);
  assert.equal(line.gain, 3_000); // 10 units went up $2, and 10 went up $1
  assert.equal(line.from, 0);
  assert.deepEqual(line.marks, [{ index: 1, text: "bought A" }]);
});

test("money taken out isn't counted as a loss", () => {
  const a = holding("A", { date: "2026-02-01", units: 10, cost: 9_000 }, { date: "2026-03-02", units: -5, got: 5_500 });
  assert.equal(timeline([a], new Map([["A", quote(10, 11, 12)]])).gain, 1_500);
});

test("the line before the first purchase is marked, and the gain starts there", () => {
  const a = holding("A", { date: "2026-03-02", units: 10, cost: 10_500 });
  const line = timeline([a], new Map([["A", quote(10, 11, 12)]]));
  assert.equal(line.from, 1);
  assert.equal(line.points[0][1], 10_000);
  assert.equal(line.gain, 1_500);
  assert.equal(line.since, dayStart("2026-03-02"));
});

test("a purchase without a date counts from when it was typed in", () => {
  const a = holding("A", { date: null, made: at("2026-03-02") * 1000, units: 10, cost: 1_000 });
  const line = timeline([a], new Map([["A", quote(10, 11, 12)]]));
  assert.equal(line.from, 1);
  assert.equal(line.gain, 1_000);
  assert.deepEqual(line.marks, [{ index: 1, text: "added A" }]);
});

test("nothing to draw without prices", () => {
  assert.equal(timeline([holding("A", { date: null, units: 1, cost: 1 })], new Map()), null);
});

test("a purchase made while the market is shut still counts", () => {
  const a = holding("A", { date: "2026-02-01", units: 10, cost: 9_000 }, { date: null, made: at("2026-03-05") * 1000, units: 10, cost: 12_000 });
  const line = timeline([a], new Map([["A", quote(10, 11, 12)]]));
  assert.equal(line.points.at(-1)[1], 24_000);
  assert.equal(line.gain, 2_000);
});

test("overseas shares use the exchange rate of the time", () => {
  const a = holding("A", { date: "2026-02-01", units: 10, cost: 9_000 });
  const fxPoints = [[at("2026-02-28"), 2], [at("2026-03-02"), 1.5]];
  const line = timeline([a], new Map([["A", { ...quote(10, 10, 10), fx: 1.6, fxPoints }]]));
  assert.deepEqual(line.points.map(([, cents]) => cents), [20_000, 15_000, 16_000]);
});

const noon = new Date(2026, 2, 5, 12);

test("everything uses the totals saved each day, and fills days the app wasn't open", () => {
  const line = everything({ "2026-02-01": 100, "2026-03-02": 200, "2026-03-04": 300, "2026-03-05": 1 }, 400, "week", noon);
  assert.deepEqual(line.points.map(([, cents]) => cents), [100, 100, 100, 100, 200, 200, 300, 400]);
  assert.equal(line.gain, 300);
  assert.equal(line.since, null);
});

test("everything starts on the first day saved", () => {
  const line = everything({ "2026-03-03": 200 }, 400, "month", noon);
  assert.equal(line.points.length, 3);
  assert.equal(line.since, dayStart("2026-03-03"));
  assert.equal(everything({ "2026-03-05": 200 }, 400, "month", noon), null);
});

test("one total is kept for each day, starting once there's something to count", () => {
  assert.equal(p.keepTotal(p.EMPTY, "2026-03-01"), p.EMPTY);
  let s = p.keepTotal(p.openSaving(p.EMPTY, { bank: "Example", account: "Saver", amount: 5 }), "2026-03-01");
  assert.deepEqual(s.past, { "2026-03-01": 500 });
  assert.equal(p.keepTotal(s, "2026-03-01"), s);
  s = p.keepTotal(p.setBalance(s, s.savings[0].id, 7), "2026-03-01");
  assert.deepEqual(p.keepTotal(s, "2026-03-02").past, { "2026-03-01": 700, "2026-03-02": 700 });
});

test("a file saved before the watchlist and goal still opens", () => {
  const { watch, goal, past, graph, ...old } = p.EMPTY;
  const s = p.upgrade({ ...old, holdings: [] });
  assert.deepEqual([s.watch, s.goal, s.past, s.graph], [[], null, {}, "shares"]);
});

test("movers are what changed most today, owned or watched", () => {
  const now = Math.floor(noon / 1000);
  const item = (id, price, extra) => ({ id, symbol: id, name: id, price, previous: 100, at: now, fx: 1, ...extra });
  const s = { ...p.EMPTY, holdings: [item("A", 101, { units: 2 }), item("B", 100, { units: 1 }), item("OLD", 150, { units: 1, at: now - 3 * 86_400 })], watch: [item("C", 95), item("A", 101)] };
  assert.deepEqual(p.movers(s, 3, "2026-03-05").map(({ item, change }) => [item.id, change]), [["C", null], ["A", 200]]);
});
