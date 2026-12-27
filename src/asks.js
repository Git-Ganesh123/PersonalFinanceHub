// Questions the hub asks when something needs an answer: a price that got to
// where you were waiting for it, a savings bonus about to be missed, a share split, or a dividend that should have arrived. Only one
// shows at a time, and nothing shows when there's nothing to ask.

import * as p from "./portfolio.js";
import { el } from "./dom.js";
import { field, readAll, form, NUMBER } from "./fields.js";
import { formatMoney, formatPrice, formatDay, formatUnits } from "./format.js";
import { dueBonus, answerBonus, monthInterest } from "./reminders.js";
import { ruleFor } from "./rules.js";
import { now, shown, commit, finish, unitWord } from "./app.js";
import { showSheet, holdingSheet, watchSheet } from "./sheets.js";

const card = (key, title, note, ...answers) =>
  el("section", { class: "cell ask", "data-move": `ask-${key}` },
    el("div", {}, el("p", {}, title), note ? el("p", { class: "note" }, note) : null),
    el("div", { class: "answers" }, answers.map(([label, onclick], i) =>
      el("button", { class: i ? `secondary ${i > 1 ? "skip" : ""}` : "primary", type: "button", onclick }, label))));

/** The next question, or null. `events` has the dividends and splits for each ticker. */
export function nextQuestion(events) {
  return targetCard() ?? bonusCard() ?? splitCard() ?? dividendCard(events);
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

function dividendCard(events) {
  const [due] = p.dueDividends(now(), events);
  if (!due) return null;
  const { holding: h, list, total } = due;
  const many = list.length > 1;
  const answer = (choice, message) => () => commit((s) => (choice === "later" ? p.askDividendsLater(s, h.id, p.addDays(p.toDay(), 7))
    : p.setDividends(s, h.id, Object.fromEntries(list.map(([day, cents]) => [day, choice === "yes" ? cents : 0])))),
  message, (s) => p.restore(s, "holdings", h));
  const about = now().hidden ? "" : ` of about ${formatMoney(total)}`;
  return card(`dividend-${h.id}`,
    many ? `Did you get ${list.length} dividends${about} from ${h.name}?` : `Did you get a dividend${about} from ${h.name}?`,
    many ? `They go back to ${formatDay(list[0][0])}.` : null,
    ["Yes", answer("yes", many ? "Dividends added" : "Dividend added")], ["Not yet", answer("later", "I’ll ask again in a week")], ["No", answer("no", many ? "Dividends left out" : "Dividend left out")]);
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
