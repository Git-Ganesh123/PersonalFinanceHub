// Works out which notifications are due and when. No screen code, and nothing
// in a notification says how much you hold.

import { addDays, addMonths, canStillMove, daysBetween, lastMoveDay, renewalChange, toDay } from "./portfolio.js";
import { formatMoney, formatDay } from "./format.js";
import { ruleFor } from "./rules.js";

export const EVERY = { week: "Every week", fortnight: "Every 2 weeks", month: "Every month" };
const HOUR = 9; // in the morning
const AHEAD = 8; // how many top-ups to line up for each account
const MOST = 60; // a Mac keeps only 64

const step = (start, every, n) => (every === "month" ? addMonths(start, n) : addDays(start, n * (every === "week" ? 7 : 14)));

/** The next days a top-up is due, today included. */
export function topUpDays({ every, start }, count = AHEAD, today = toDay()) {
  const days = [];
  // Starts just short of today, so an old start date doesn't mean a long count.
  const length = { week: 7, fortnight: 14, month: 31 }[every];
  let n = Math.max(0, Math.floor(daysBetween(start, today) / length) - 1);
  for (; days.length < count; n++) {
    const day = step(start, every, n);
    if (day >= today) days.push(day);
  }
  return days;
}

export const topUpQuestion = (account, amount, currency) => `Did you put ${amount ? formatMoney(amount, currency) : "money"} into ${account}?`;

/** The account's top-up that's waiting for a yes or no, as the day it was due, or null. */
export function dueTopUp({ topUp }, today = toDay()) {
  if (!topUp || topUp.start > today || topUp.again > today) return null;
  const from = topUp.every === "month" ? addMonths(today, -1) : addDays(today, topUp.every === "week" ? -7 : -14);
  const last = topUpDays(topUp, 3, from < topUp.start ? topUp.start : from).filter((day) => day <= today).at(-1);
  return last > (topUp.answered ?? "") ? last : null;
}

/** Yes adds the amount, if there is one. No asks again tomorrow. Skip waits for the next one. */
export function answerTopUp(state, id, answer, today = toDay()) {
  const change = (s) => {
    if (s.id !== id || !s.topUp) return s;
    if (answer === "no") return { ...s, topUp: { ...s.topUp, again: addDays(today, 1) } };
    const topUp = { ...s.topUp, again: null, answered: today };
    return answer === "yes" && topUp.amount ? { ...s, topUp, amount: s.amount + topUp.amount, day: today } : { ...s, topUp };
  };
  return { ...state, savings: state.savings.map(change) };
}

/* Bonus rates. Most accounts pay theirs only when you've done something in the month. */

export const monthOf = (day) => day.slice(0, 7);
const monthEnd = (day) => addDays(addMonths(`${day.slice(0, 7)}-01`, 1), -1);
export const bonusDone = (a, today = toDay()) => a.bonus?.month === today.slice(0, 7);

/** The last day to earn this month's bonus, once it's within a week and you haven't answered. Otherwise null. */
export function dueBonus(a, today = toDay()) {
  if (!ruleFor(a)?.steps || bonusDone(a, today) || a.bonus?.again > today) return null;
  const end = monthEnd(today);
  return daysBetween(today, end) < 7 ? end : null;
}

/** Yes and skip settle the month. No asks again tomorrow. */
export function answerBonus(state, id, answer, today = toDay()) {
  const bonus = answer === "no" ? { again: addDays(today, 1) } : { month: today.slice(0, 7), got: answer === "yes" };
  return { ...state, savings: state.savings.map((a) => (a.id === id ? { ...a, bonus } : a)) };
}

/** A month's interest in cents, which is the most that missing the bonus could cost. */
export const monthInterest = (a) => (a.rate ? Math.round((a.amount * a.rate) / 1200) : 0);

/* The monthly check-in. It opens in the last week of a month, while a bonus rate can still be earned, and waits until it's done. */

const LAST_DAYS = 7;
const opens = (day) => addDays(monthEnd(day), 1 - LAST_DAYS);
/** The month a check-in would count for today. Until this month's opens, that's the one before. */
export const checkInMonth = (today = toDay()) => monthOf(today >= opens(today) ? today : addMonths(`${monthOf(today)}-01`, -1));

/** Whether the check-in is waiting. The first one ever waits for the end of a month. */
export function dueCheckIn({ checkIn }, today = toDay()) {
  const month = checkInMonth(today);
  return checkIn ? checkIn.month < month : month === monthOf(today);
}
export const finishCheckIn = (state, today = toDay()) => ({ ...state, checkIn: { month: checkInMonth(today), day: today } });
/** The day the check-in after this one opens. */
export const nextCheckIn = (today = toDay()) => opens(addMonths(`${checkInMonth(today)}-01`, 1));

/** Every reminder still to come, soonest first. */
export function plan(state, now = new Date()) {
  const today = toDay(now);
  const list = [];
  const add = (kind, id, day, title, body) => {
    if (day < today || (day === today && now.getHours() >= HOUR)) return;
    const [year, month, date] = day.split("-").map(Number);
    list.push({ id: `${kind}:${id}:${day}`, kind, title, body, year, month, day: date, hour: HOUR });
  };
  if (state.alerts.deposits) {
    for (const d of state.deposits) {
      add("deposit", d.id, addDays(d.end, -7), `${d.bank} term deposit ends in a week`, "Decide whether to renew it or take the money out.");
      add("deposit", d.id, d.end, `${d.bank} term deposit ends today`, "Check what your bank does with it if you don’t choose.");
      // Two days before the usual time to change your mind runs out.
      add("deposit", d.id, addDays(lastMoveDay(d.end), -2), `Did your ${d.bank} term deposit renew?`, `Most banks let you move it until ${formatDay(lastMoveDay(d.end))}.`);
      if (canStillMove(d, today) && !d.kept && renewalChange(d) < 0) {
        add("deposit", d.id, addDays(lastMoveDay(d.start), -2), `Your ${d.bank} term deposit renewed at a lower rate`, `Most banks let you move it until ${formatDay(lastMoveDay(d.start))}.`);
      }
    }
  }
  if (state.alerts.savings) {
    for (const a of state.savings.filter((s) => s.topUp)) {
      const { amount, again, answered } = a.topUp;
      const days = topUpDays(a.topUp, AHEAD, today).filter((day) => day > (answered ?? ""));
      const kind = amount ? "topup" : "topup-open";
      for (const day of new Set(again >= today ? [again, ...days] : days)) add(kind, a.id, day, `${a.bank} savings`, topUpQuestion(a.account, amount, a.currency));
    }
  }
  if (state.alerts.checkIn) {
    for (let n = 0; n < 3; n++) {
      const end = monthEnd(addMonths(`${monthOf(today)}-01`, n));
      if (state.checkIn?.month >= monthOf(end)) continue;
      add("checkin", "all", opens(end), "Time for your monthly check-in", "A couple of minutes, then you’re done until next month.");
    }
  }
  if (state.alerts.bonus) {
    for (const a of state.savings.filter((s) => ruleFor(s)?.steps)) {
      for (let n = 0; n < 3; n++) {
        const end = monthEnd(addMonths(`${today.slice(0, 7)}-01`, n));
        if (bonusDone(a, end)) continue;
        add("bonus", a.id, addDays(end, -5), `${a.account}: earn the bonus by ${formatDay(end)}`, `If you haven’t yet: ${ruleFor(a).text}`);
      }
    }
  }
  const when = (r) => r.year * 10_000 + r.month * 100 + r.day;
  return list.sort((a, b) => when(a) - when(b)).slice(0, MOST);
}

/** Holdings whose price has moved by the chosen percent today and that you haven't been told about. */
export function bigMoves(state, today = toDay()) {
  const { moves } = state.alerts;
  if (!moves) return [];
  const seen = new Set();
  return state.holdings.flatMap((h) => {
    if (!h.units || !h.previous || !h.at || toDay(new Date(h.at * 1000)) !== today || state.told[h.symbol] === today || seen.has(h.symbol)) return [];
    const change = h.price / h.previous - 1;
    if (Math.abs(change) * 100 < moves) return [];
    seen.add(h.symbol);
    const size = `${Math.abs(change * 100).toFixed(1)}%`;
    return [{ symbol: h.symbol, id: `move:${h.id}:${today}`, kind: "move", title: `${h.name} is ${change < 0 ? "down" : "up"} ${size} today`, body: "Want to see the graph?" }];
  });
}
