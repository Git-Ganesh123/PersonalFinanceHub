// Questions the hub asks when something can't wait for the monthly check-in: a
// price that got to where you were waiting for it, a share split, a term deposit that ended or renewed at a lower rate, or a bonus
// rate you said you hadn't earned yet. The check-in's own card is here too. Only
// one shows at a time, and nothing shows when there's nothing to ask.

import * as p from "./portfolio.js";
import { el } from "./dom.js";
import { field, readAll, form, NUMBER } from "./fields.js";
import { formatMoney, formatPrice, formatDay, formatUnits } from "./format.js";
import { dueBonus, dueCheckIn, answerBonus, monthInterest } from "./reminders.js";
import { ruleFor } from "./rules.js";
import { now, shown, commit, finish, unitWord } from "./app.js";
import { showSheet, renewSheet, holdingSheet, watchSheet } from "./sheets.js";
import { checkInCount, checkInSheet } from "./checkin.js";

export const card = (key, title, note, ...answers) =>
  el("section", { class: "cell ask", "data-move": `ask-${key}` },
    el("div", {}, el("p", {}, title), note ? el("p", { class: "note" }, note) : null),
    el("div", { class: "answers" }, answers.map(([label, onclick], i) =>
      el("button", { class: i ? `secondary ${i > 1 ? "skip" : ""}` : "primary", type: "button", onclick }, label))));

/** The next question, or null. `events` has the dividends and splits for each ticker. */
export function nextQuestion(events) {
  return targetCard() ?? splitCard() ?? renewalCard() ?? checkInCard(events) ?? bonusCard();
}

function checkInCard(events) {
  const count = dueCheckIn(now()) && checkInCount(events);
  if (!count) return null;
  return card("checkin", "Your monthly check-in is ready.",
    `${count === 1 ? "One quick question" : `${count} quick questions`}, then you’re done until next month.`, ["Start", () => checkInSheet(events)]);
}

function renewalCard() {
  const due = p.dueRenewal(now());
  if (!due) return null;
  const { deposit: d, renewed } = due;
  const gone = ["I took it out", () => commit((s) => p.closeDeposit(s, d.id), `${d.bank} taken out. Update the account it went to.`, (s) => p.reopenDeposit(s, d))];
  if (renewed) {
    const less = now().hidden ? "" : ` That’s about ${formatMoney(-p.renewalChange(d), d.currency)} less by ${formatDay(d.end)}.`;
    return card(`renewal-${d.id}`, `Your ${d.bank} term deposit now pays ${d.rate}%, down from ${d.terms.at(-1).rate}%.${less}`,
      `Most banks let you move it for free until ${formatDay(p.lastMoveDay(d.start))}.`,
      ["Keep it", () => commit((s) => p.keepRenewal(s, d.id), "Kept", (s) => p.restore(s, "deposits", d))], gone);
  }
  const until = p.lastMoveDay(d.end);
  return card(`renewal-${d.id}`, `Did your ${d.bank} term deposit renew by itself?`,
    `It ended on ${formatDay(d.end)}.${p.toDay() <= until ? ` If it renewed, most banks let you move it for free until ${formatDay(until)}.` : ""}`,
    ["It renewed", () => renewSheet(d.id)], gone,
    ["Ask tomorrow", () => commit((s) => p.askRenewalLater(s, d.id, p.addDays(p.toDay(), 1)), "I’ll ask again tomorrow", (s) => p.restore(s, "deposits", d))]);
}

function targetCard() {
  const item = p.toldTarget(now());
  if (!item) return null;
  const { id, name, price, currency, target } = item;
  const seen = () => commit((s) => p.setTarget(s, id, null));
  return card(`target-${id}`, `${name} reached ${formatPrice(target.price, currency)}.`, `That was on ${formatDay(target.hit)}. It’s ${formatPrice(price, currency)} now.`,
    ["Show graph", async () => {
      await seen();
      (now().watch.some((w) => w.id === id) ? watchSheet : holdingSheet)(id);
    }], ["OK", seen]);
}

function bonusCard() {
  const a = now().savings.find((one) => dueBonus(one));
  if (!a) return null;
  const by = dueBonus(a);
  const atStake = monthInterest(a);
  const answer = (choice, message) => () =>
    commit((s) => answerBonus(s, a.id, choice), message, (s) => p.restore(s, "savings", a));
  return card(`bonus-${a.id}`, `Have you earned ${a.account}’s bonus rate? You have until ${formatDay(by)}.`,
    `${ruleFor(a).text}${atStake && !now().hidden ? ` Up to ${formatMoney(atStake, a.currency)} of interest depends on it.` : ""}`,
    ["Yes", answer("yes", "Done until next month")], ["Not yet", answer("no", "I’ll ask again tomorrow")], ["Skip this month", answer("skip", "Skipped until next month")]);
}

/** "every share into 10", or "every 10 shares into 1" when shares were combined. */
export const splitWords = (h, { from, into }) =>
  `every ${from === 1 ? unitWord(h, 1) : `${formatUnits(from)} ${unitWord(h, from)}`} into ${formatUnits(into)}`;

function splitCard() {
  const found = p.newSplit(now());
  if (!found) return null;
  const { holding: h, trade } = found;
  const answer = (right, message) => () =>
    commit((s) => p.answerSplit(s, h.id, trade.date, right), message, message && ((s) => p.restore(s, "holdings", h)));
  return card(`split-${h.id}`, `${h.name} turned ${splitWords(h, trade)}.`,
    now().hidden ? "Your count was updated to match." : `So you now have ${formatUnits(h.units)} ${unitWord(h)}.`,
    ["That’s right", answer(true)], ["That’s wrong", answer(false, `${h.name} is back to how it was`)]);
}

/** Every dividend you said you got, to correct against a statement. */
export function dividendsSheet(id) {
  const h = now().holdings.find((item) => item.id === id);
  const days = Object.keys(h?.dividends ?? {}).sort().reverse();
  if (!days.length) return;
  const fields = days.map((day) => {
    const f = field(formatDay(day), (value) => {
      const n = value.trim() ? p.parseNumber(value) : 0;
      if (n === null) throw "Enter an amount, or 0 if you didn’t get it.";
      return Math.round(n * 100);
    }, NUMBER);
    f.input.value = (h.dividends[day] / 100).toFixed(2);
    return f;
  });
  const node = form(async () => {
    const values = readAll(...fields);
    if (values) await finish((s) => p.setDividends(s, id, Object.fromEntries(days.map((day, i) => [day, values[i]]))), "Dividends updated",
      (s) => p.restore(s, "holdings", h), h.kind);
  }, el("div", { class: "pair" }, fields.map((f) => f.node)), el("button", { class: "primary wide", type: "submit" }, "Save"));
  showSheet("Dividends", h.name, [
    el("p", { class: "said" }, "These are estimates. Change any that your statement shows differently."),
    node,
  ]);
}

/** A sentence comparing a holding with your best savings account, or null. */
export function savingsNote(h) {
  const found = p.inSavings(now(), h);
  if (!found || now().hidden) return null;
  const { account, interest } = found;
  return el("p", { class: "note compare" }, `In ${account.account} at ${account.rate}%, the same money would have made about ${shown(formatMoney(interest))} so far.`);
}
