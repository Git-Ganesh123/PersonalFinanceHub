import test from "node:test";
import assert from "node:assert/strict";
import { EMPTY } from "../src/portfolio.js";
import { plan, bigMoves, topUpDays, dueTopUp, answerTopUp } from "../src/reminders.js";

const morning = new Date(2026, 11, 24, 8);

test("top-ups keep their rhythm from the first day", () => {
  assert.deepEqual(topUpDays({ every: "fortnight", start: "2026-12-10" }, 3, "2026-12-24"), ["2026-12-24", "2027-01-07", "2027-01-21"]);
  assert.deepEqual(topUpDays({ every: "week", start: "2027-01-01" }, 2, "2026-12-24"), ["2027-01-01", "2027-01-08"]);
  assert.deepEqual(topUpDays({ every: "month", start: "2025-01-31" }, 3, "2026-12-24"), ["2026-12-31", "2027-01-31", "2027-02-28"]);
});

test("each kind of reminder has its own switch", () => {
  const state = {
    ...EMPTY,
    deposits: [{ id: "d", bank: "Example Bank", amount: 100, rate: 4, start: "2026-01-01", end: "2026-12-31" }],
    savings: [{ id: "s", bank: "Example Bank", account: "Saver", amount: 987_654, day: "2026-12-01", topUp: { every: "week", start: "2026-12-24", amount: 1_000 } }],
  };
  assert.deepEqual(plan(state, morning), []);
  const deposits = plan({ ...state, alerts: { ...EMPTY.alerts, deposits: true } }, morning);
  assert.deepEqual(deposits.map((r) => [r.month, r.day]), [[12, 24], [12, 31], [1, 4]]);
  const both = plan({ ...state, alerts: { ...EMPTY.alerts, deposits: true, savings: true } }, morning);
  assert.equal(both.length, 11);
  assert.match(both.find((r) => r.id.includes(":s:")).body, /Did you put \$10\.00 into Saver\?/);
  assert.ok(!JSON.stringify(both).includes("9,876"), "a balance never shows");
  assert.equal(new Set(both.map((r) => r.id)).size, both.length);
  assert.equal(plan({ ...state, alerts: { ...EMPTY.alerts, deposits: true } }, new Date(2026, 11, 24, 10)).length, 2);
});

test("a big move is told once a day", () => {
  const at = morning / 1000;
  const h = { id: "a", kind: "share", name: "Example Energy", symbol: "EXMPL", units: 1, price: 90, previous: 100, at, fx: 1, trades: [] };
  const state = { ...EMPTY, holdings: [h, { ...h, id: "b", symbol: "CALM", price: 98 }], alerts: { ...EMPTY.alerts, moves: 5 } };
  assert.deepEqual(bigMoves(state, "2026-12-24").map((m) => m.title), ["Example Energy is down 10.0% today"]);
  assert.deepEqual(bigMoves({ ...state, told: { EXMPL: "2026-12-24" } }, "2026-12-24"), []);
  assert.deepEqual(bigMoves(state, "2026-12-25"), []);
  assert.deepEqual(bigMoves({ ...state, alerts: EMPTY.alerts }, "2026-12-24"), []);
});

test("a top-up asks once, and the answer settles it", () => {
  const today = "2026-12-24";
  const saver = (topUp) => ({ id: "s", bank: "Example Bank", account: "Saver", amount: 10_000, day: "2026-12-01", topUp });
  const topUp = { every: "fortnight", start: "2026-12-10", amount: 2_000 };
  assert.equal(dueTopUp(saver({ ...topUp, start: "2026-12-25" }), today), null);
  assert.equal(dueTopUp(saver({ ...topUp, start: "2026-12-20" }), today), "2026-12-20");
  assert.equal(dueTopUp(saver({ ...topUp, every: "month", start: "2026-01-31" }), today), "2026-11-30");
  const state = { ...EMPTY, savings: [saver(topUp)], alerts: { ...EMPTY.alerts, savings: true } };
  assert.equal(dueTopUp(state.savings[0], today), today);

  const [yes] = answerTopUp(state, "s", "yes", today).savings;
  assert.deepEqual([yes.amount, yes.day, dueTopUp(yes, today)], [12_000, today, null]);
  assert.equal(dueTopUp(yes, "2027-01-07"), "2027-01-07");

  const no = answerTopUp(state, "s", "no", today);
  assert.deepEqual([no.savings[0].amount, dueTopUp(no.savings[0], today), dueTopUp(no.savings[0], "2026-12-25")], [10_000, null, today]);
  assert.equal(plan(no, new Date(2026, 11, 24, 12))[0].day, 25);

  const [skip] = answerTopUp(state, "s", "skip", today).savings;
  assert.deepEqual([skip.amount, dueTopUp(skip, today)], [10_000, null]);
});
