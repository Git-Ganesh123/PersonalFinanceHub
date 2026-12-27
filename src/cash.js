// Works out where an amount of money could come from by a day, how soon each
// place pays out, and what taking it costs. No screen code. Every figure here
// is an estimate, because each bank sets its own penalties.

import * as p from "./portfolio.js";
import { monthInterest, monthOf } from "./reminders.js";
import { ruleFor } from "./rules.js";

/* Ending a term deposit early. Most big banks ask for 31 days' notice, keep a
   share of the interest that shrinks with each fifth of the term, and charge a
   fee of about $30. */
const NOTICE = 31;
const FEE = 3_000;
const KEPT_BACK = [0.9, 0.8, 0.6, 0.4, 0.2];

/** What leaving a deposit early on a day would pay and cost, in cents. */
export function leaveEarly(d, day) {
  const earned = p.depositOn(d, day) - d.amount;
  const fifth = Math.floor((5 * Math.max(p.daysBetween(d.start, day), 0)) / p.daysBetween(d.start, d.end));
  const cost = Math.round(earned * KEPT_BACK[Math.min(fifth, 4)]) + FEE;
  return { cost, most: d.amount + earned - cost };
}

const isWeekday = (day) => new Date(`${day}T12:00`).getDay() % 6 !== 0;

/** Sales on the ASX pay out two trading days later, and one asked for on a weekend trades on Monday. Public holidays aren't counted. */
export function afterSale(today) {
  let day = today;
  while (!isWeekday(day)) day = p.addDays(day, 1);
  for (let left = 2; left;) {
    day = p.addDays(day, 1);
    if (isWeekday(day)) left--;
  }
  return day;
}

/** Whether taking money out could lose the bonus rate. Some accounts only ask for card purchases, or allow a withdrawal. */
export function risksBonus(a, today) {
  const rule = ruleFor(a);
  if (!rule?.steps || (a.bonus?.month === monthOf(today) && !a.bonus.got)) return false;
  if (/grow|end the month/i.test(rule.text)) return true;
  return /withdraw/i.test(rule.text) && !/no more than/i.test(rule.text);
}

/**
 * Every place money could come from, as { id, name, how, day, most, cost }.
 * `how` is "cash", "saving", "ended", "ends", "early" or "sale", and `day` is when the
 * money would arrive.
 */
export function sources(state, today = p.toDay()) {
  const savings = state.savings.filter((a) => a.amount > 0).map((a) => {
    const risk = risksBonus(a, today);
    return { id: a.id, name: a.account, how: "saving", day: today, most: p.homeValue(a, a.amount), risk, cost: risk ? p.homeValue(a, monthInterest(a)) : 0 };
  });
  const deposits = state.deposits.map((d) => {
    const place = { id: d.id, name: d.bank, cost: 0 };
    const full = p.homeValue(d, p.depositAtMaturity(d));
    if (p.isMatured(d, today)) return { ...place, how: "ended", day: today, most: full };
    if (p.canStillMove(d, today)) return { ...place, how: "ended", day: today, most: p.homeValue(d, d.amount) };
    const day = p.addDays(today, NOTICE);
    if (day >= d.end) return { ...place, how: "ends", day: d.end, most: full };
    const { cost, most } = leaveEarly(d, day);
    return { ...place, how: "early", day, cost: p.homeValue(d, cost), most: p.homeValue(d, most), ends: d.end, later: full };
  });
  const sales = state.holdings.filter((h) => h.units && h.price).map((h) =>
    ({ id: h.id, name: h.name, how: "sale", day: h.kind === "crypto" ? p.addDays(today, 1) : afterSale(today), most: p.holdingValue(h), cost: 0, holding: h }));
  // Super, property and the like take months to sell, if they can be, so only cash counts from there.
  const cash = state.others.filter((o) => o.type === "cash").map((o) => ({ id: o.id, name: o.name || p.otherName(o), how: "cash", day: today, most: p.otherValue(o), cost: 0 }));
  return [...cash, ...savings, ...deposits, ...sales].filter((s) => s.most > 0);
}

/** By a day, a deposit may simply have ended, which costs nothing. */
const at = (source, by) =>
  (source.how === "early" && source.ends <= by ? { ...source, how: "ends", day: source.ends, most: source.later, cost: 0 } : source);

/** The least costly of these that together reach `need`, or all of them when they can't. */
function cheapest(list, need) {
  const some = [...list].sort((a, b) => a.cost - b.cost).slice(0, 12);
  let best = null;
  for (let pick = 1; pick < 1 << some.length; pick++) {
    const chosen = some.filter((_, i) => pick & (1 << i));
    const total = (key) => chosen.reduce((sum, s) => sum + s[key], 0);
    if (total("most") < need) continue;
    const [cost, count] = [total("cost"), chosen.length];
    if (!best || cost < best.cost || (cost === best.cost && count < best.count)) best = { chosen, cost, count };
  }
  return best?.chosen ?? list;
}

const gainShare = ({ holding: h }) => p.saleGain(h, { units: h.units, price: h.price, fx: h.fx }) / p.holdingValue(h);

/**
 * How to have `amount` cents by a day. It takes money that costs nothing first,
 * then the cheapest mix of penalties, then sales, starting with the least
 * profit to be taxed. `without` holds the ids to leave alone.
 * Each row's `take` is how much comes out of it, or 0.
 */
export function planCash(state, amount, by, { today = p.toDay(), without = new Set() } = {}) {
  const all = sources(state, today).map((s) => at(s, by));
  const ready = all.filter((s) => s.day <= by && !without.has(s.id));
  const costly = (s) => s.cost > 0 || s.risk;
  const takes = new Map();
  let left = amount;
  const take = (list) => {
    for (const s of list) {
      if (left <= 0) return;
      let out = { take: Math.min(s.most, left) };
      if (s.how === "early") out = { take: s.most }; // it all comes out at once
      if (s.how === "sale") {
        const h = s.holding;
        const parts = h.kind === "crypto" ? 1e6 : 1; // coins sell in small pieces
        const units = Math.min(h.units, Math.ceil((left / (h.price * h.fx * 100)) * parts - 1e-9) / parts);
        const sale = { units, price: h.price, fx: h.fx };
        out = { units, take: p.purchaseCost(units, h.price, h.fx), gain: p.saleGain(h, sale) };
      }
      takes.set(s.id, out);
      left -= out.take;
    }
  };
  const cash = ready.filter((s) => s.how !== "sale");
  take(cash.filter((s) => !costly(s)).sort((a, b) => (a.day < b.day ? -1 : a.day > b.day ? 1 : b.most - a.most)));
  take(cheapest(cash.filter(costly), left));
  take(ready.filter((s) => s.how === "sale").sort((a, b) => gainShare(a) - gainShare(b)));

  const rows = all.map((s) => ({ take: 0, ...s, ...takes.get(s.id), late: s.day > by }));
  const used = rows.filter((s) => s.take);
  const most = ready.reduce((sum, s) => sum + s.most, 0);
  return {
    rows, most,
    got: used.reduce((sum, s) => sum + s.take, 0),
    cost: used.reduce((sum, s) => sum + s.cost, 0),
    risk: used.some((s) => s.risk),
    short: Math.max(left, 0),
    from: left > 0 ? soonest(sources(state, today).filter((s) => !without.has(s.id)), amount) : null,
  };
}

/** The first day that everything together reaches the amount, or null when it never does. */
function soonest(list, amount) {
  const days = [...new Set(list.flatMap((s) => (s.ends ? [s.day, s.ends] : [s.day])))].sort();
  const reach = (day) => list.map((s) => at(s, day)).filter((s) => s.day <= day).reduce((sum, s) => sum + s.most, 0);
  return days.find((day) => reach(day) >= amount) ?? null;
}
