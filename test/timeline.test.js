import test from "node:test";
import assert from "node:assert/strict";

globalThis.window = {}; // live.js looks for the app's Rust side here
const { timeline } = await import("../src/timeline.js");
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
});

test("nothing to draw without prices", () => {
  assert.equal(timeline([holding("A", { date: null, units: 1, cost: 1 })], new Map()), null);
});
