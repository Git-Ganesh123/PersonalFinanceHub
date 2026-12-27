import test from "node:test";
import assert from "node:assert/strict";
import * as p from "../src/portfolio.js";
import { planCash, leaveEarly, afterSale, risksBonus } from "../src/cash.js";
import { plan, dueCheckIn, finishCheckIn, nextCheckIn } from "../src/reminders.js";

const today = "2027-03-10"; // a Wednesday
const saver = { id: "s", bank: "Example Bank", account: "Saver", amount: 50_000, rate: 4, day: today };
const bonus = { id: "b", bank: "Bank Australia", account: "Bonus Saver", amount: 100_000, rate: 6, day: today };
const deposit = { id: "d", bank: "Example Mutual", amount: 1_000_000, rate: 5, start: "2027-01-01", end: "2028-01-01" };
const share = { id: "h", kind: "share", name: "Example", symbol: "EX", units: 100, price: 10, fx: 1, cost: 60_000, trades: [] };
const all = { ...p.EMPTY, savings: [saver, bonus], deposits: [deposit], holdings: [share] };
const takes = (found) => Object.fromEntries(found.rows.filter((r) => r.take).map((r) => [r.id, r.take]));

test("free money goes first, then the cheapest penalty, then sales", () => {
  assert.deepEqual(takes(planCash(all, 40_000, "2027-03-17", { today })), { s: 40_000 });
  const more = planCash(all, 60_000, "2027-03-17", { today });
  assert.deepEqual([takes(more), more.cost], [{ s: 50_000, b: 10_000 }, 500]);
  assert.deepEqual(takes(planCash(all, 151_500, "2027-03-17", { today })), { s: 50_000, b: 100_000, h: 2_000 });
  assert.deepEqual(takes(planCash(all, 40_000, "2027-03-17", { today, without: new Set(["s", "b"]) })), { h: 40_000 });
});

test("what can't be ready in time says when it would be", () => {
  const short = planCash(all, 400_000, "2027-03-17", { today });
  assert.equal(short.short, 150_000);
  assert.equal(short.from, "2027-04-10");
  assert.equal(planCash(all, 9_000_000, "2027-03-17", { today }).from, null);
  assert.equal(planCash(all, 20_000, today, { today, without: new Set(["s", "b"]) }).got, 0, "a sale isn't paid the same day");
});

test("leaving a deposit early keeps back interest, unless it ends first", () => {
  // 99 days of 365 is in the second fifth of the term, where 80% is kept back.
  const interest = Math.round((1_000_000 * 5 * 99) / 36_500);
  assert.equal(leaveEarly(deposit, "2027-04-10").cost, Math.round(interest * 0.8) + 3_000);
  const soon = { ...all, deposits: [{ ...deposit, end: "2027-03-20" }] };
  const row = planCash(soon, 1, "2027-04-30", { today }).rows.find((r) => r.id === "d");
  assert.deepEqual([row.how, row.day, row.cost], ["ends", "2027-03-20", 0]);
  const later = planCash(all, 1, "2028-02-01", { today }).rows.find((r) => r.id === "d");
  assert.deepEqual([later.how, later.day, later.cost], ["ends", "2028-01-01", 0]);
});

test("the cheapest mix isn't always the cheapest place", () => {
  const account = (id, amount, rate) => ({ ...bonus, id, amount, rate });
  const s = { ...p.EMPTY, savings: [account("x", 60_000, 6), account("y", 60_000, 7), account("z", 100_000, 5)] };
  assert.deepEqual(takes(planCash(s, 100_000, today, { today })), { z: 100_000 });
});

test("sales skip the weekend, and a bonus is only at risk when the rule says so", () => {
  assert.equal(afterSale("2027-03-10"), "2027-03-12");
  assert.equal(afterSale("2027-03-11"), "2027-03-15");
  assert.equal(afterSale("2027-03-13"), "2027-03-17", "a Saturday sale trades on Monday");
  assert.equal(risksBonus(bonus, today), true);
  assert.equal(risksBonus({ ...bonus, bonus: { month: "2027-03", got: false } }, today), false, "already skipped");
  assert.equal(risksBonus(saver, today), false);
});

test("a deposit that renewed carries on from where it ended", () => {
  let s = { ...p.EMPTY, deposits: [{ ...deposit, end: "2027-07-02" }] };
  assert.equal(p.dueRenewal(s, "2027-07-01"), null);
  assert.equal(p.dueRenewal(s, "2027-07-02").renewed, false);
  assert.equal(p.dueRenewal(p.askRenewalLater(s, "d", "2027-07-03"), "2027-07-02"), null);
  const full = p.depositAtMaturity(s.deposits[0]);
  s = p.renewDeposit(s, "d", { amount: full / 100, rate: 3, months: 6 });
  const [d] = s.deposits;
  assert.deepEqual([d.amount, d.start, d.end, d.terms.length], [full, "2027-07-02", "2028-01-02", 1]);
  assert.equal(p.totals(s, "2027-07-02").all, full, "the total doesn't jump");
  assert.ok(p.renewalChange(d) < 0);
  assert.equal(p.dueRenewal(s, "2027-07-08").renewed, true);
  assert.equal(p.dueRenewal(s, "2027-07-09"), null, "the days to move it are over");
  assert.equal(p.dueRenewal(p.keepRenewal(s, "d"), "2027-07-03"), null);
  assert.equal(p.changeDeposit(s, "d", { bank: "New", amount: 1, rate: 3, months: 6, start: "2027-07-02" }).deposits[0].terms.length, 1, "editing keeps the terms before");
});

test("the check-in opens in the last week and waits until it's done", () => {
  assert.equal(dueCheckIn(p.EMPTY, "2027-01-24"), false, "not on the first day someone uses the app");
  assert.equal(dueCheckIn(p.EMPTY, "2027-01-25"), true);
  const done = finishCheckIn(p.EMPTY, "2027-01-26");
  assert.equal(dueCheckIn(done, "2027-01-31"), false);
  assert.equal(dueCheckIn(done, "2027-02-21"), false);
  assert.equal(dueCheckIn(done, "2027-02-22"), true);
  assert.equal(dueCheckIn(done, "2027-03-10"), true, "a missed one still waits");
  assert.equal(dueCheckIn(finishCheckIn(done, "2027-03-10"), "2027-03-25"), true, "a late one doesn't use up the next");
  assert.equal(nextCheckIn("2027-01-26"), "2027-02-22");
  assert.equal(nextCheckIn("2027-03-10"), "2027-03-25");
  const told = plan({ ...done, alerts: { ...p.EMPTY.alerts, checkIn: true } }, new Date(2027, 0, 27));
  assert.deepEqual(told.map((r) => [r.month, r.day]), [[2, 22], [3, 25]]);
});

test("cash and coins count, super doesn't, and other currencies are converted", () => {
  const s = { ...p.EMPTY,
    others: [{ id: "c", type: "cash", name: "", amount: 10_000, day: today }, { id: "u", type: "super", name: "", amount: 9_000_000, day: today }],
    savings: [{ ...saver, currency: "USD", fx: 1.5 }],
    holdings: [{ ...share, id: "x", kind: "crypto", units: 0.5, price: 100_000, cost: 100 }] };
  const found = planCash(s, 185_000, "2027-03-11", { today });
  assert.deepEqual(takes(found), { c: 10_000, s: 75_000, x: 100_000 });
  assert.equal(found.rows.find((r) => r.id === "x").units, 0.01);
});

test("interest still counts for the year after a deposit renews or is taken out", async () => {
  const { yearSummary } = await import("../src/year.js");
  const day = "2027-07-04";
  const first = { ...deposit, end: "2027-07-02" };
  const interest = p.depositInterest(first);
  const renewed = p.renewDeposit({ ...p.EMPTY, deposits: [first] }, "d", { amount: 10_000, rate: 3, months: 6 });
  assert.equal(yearSummary(renewed, 2028, day).earned, interest);
  assert.deepEqual(p.undoRenewal(renewed, "d").deposits, [first]);
  const gone = p.closeDeposit(renewed, "d", day);
  assert.deepEqual([gone.deposits, gone.closed, p.totals(gone, day).all], [[], [first], 0]);
  assert.equal(yearSummary(gone, 2028, "2029-01-01").earned, interest, "the term it left never pays");
  assert.deepEqual(p.reopenDeposit(gone, renewed.deposits[0]), renewed);
});
