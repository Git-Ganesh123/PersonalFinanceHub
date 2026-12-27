// The monthly check-in: every question that can wait, asked in one sitting in
// the last week of the month. Each answer is saved as you give it, so closing
// it half way loses nothing.

import * as p from "./portfolio.js";
import * as store from "./store.js";
import { $, el } from "./dom.js";
import { field, readAll, form, NUMBER } from "./fields.js";
import { formatMoney, formatChange, formatDay } from "./format.js";
import { dueBonus, answerBonus, monthInterest, finishCheckIn, nextCheckIn } from "./reminders.js";
import { ruleFor } from "./rules.js";
import { now, shown, commit } from "./app.js";
import { showSheet, resize } from "./sheets.js";
import { backupSheet } from "./backup.js";

const STALE = 7; // days before a balance is worth asking about
const BACKUP = 30;

/** Each question as { title, note, answers } or { title, note, body }. `next` moves on. */
function questions(events, next) {
  const save = (change) => async () => { if (await commit(change)) next(); };
  return [
    ...now().savings.filter((a) => dueBonus(a)).map((a) => bonus(a, save)),
    ...p.dueDividends(now(), events).map((due) => dividend(due, save)),
    ...numbers(next),
  ];
}
export const checkInCount = (events) => questions(events, () => {}).length;

function bonus(a, save) {
  const atStake = monthInterest(a);
  const answer = (choice) => save((s) => answerBonus(s, a.id, choice));
  return {
    title: `Have you earned ${a.account}’s bonus rate?`,
    note: `${ruleFor(a).text} You have until ${formatDay(dueBonus(a))}.${atStake && !now().hidden ? ` Up to ${formatMoney(atStake, a.currency)} of interest depends on it.` : ""}`,
    answers: [["Yes", answer("yes")], ["Not yet, ask tomorrow", answer("no")], ["Skip this month", answer("skip")]],
  };
}

function dividend({ holding: h, list, total }, save) {
  const many = list.length > 1;
  const about = now().hidden ? "" : ` of about ${formatMoney(total)}`;
  const answer = (got) => save((s) => p.setDividends(s, h.id, Object.fromEntries(list.map(([day, cents]) => [day, got ? cents : 0]))));
  return {
    title: many ? `Did you get ${list.length} dividends${about} from ${h.name}?` : `Did you get a dividend${about} from ${h.name}?`,
    note: many ? `They go back to ${formatDay(list[0][0])}.` : "Yes adds it to your gain.",
    answers: [["Yes", answer(true)], ["Not yet, ask next month", save((s) => p.askDividendsLater(s, h.id, p.addDays(p.toDay(), STALE)))], ["No", answer(false)]],
  };
}

/** What only you can keep up to date, all on one screen. */
function numbers(next) {
  const accounts = now().savings.filter((a) => a.day <= p.addDays(p.toDay(), -STALE));
  const others = now().others.filter((o) => o.day <= p.addDays(p.toDay(), -STALE));
  const priced = now().holdings.filter((h) => !h.symbol && h.units);
  if (!accounts.length && !others.length && !priced.length) return [];
  const amount = (label, value) => {
    const f = field(label, (text) => {
      if (!text.trim()) return null; // left as it was
      const n = p.parseNumber(text);
      if (n === null) throw "Enter an amount, such as 1,250.";
      return n;
    }, { ...NUMBER, placeholder: now().hidden ? shown("") : null });
    if (!now().hidden) f.input.value = value;
    return f;
  };
  const dollars = (item) => (item.amount / 100).toFixed(2);
  const unit = (item) => (item.currency ? ` (${item.currency})` : "");
  const balances = accounts.map((a) => [a, amount(`${a.bank}, ${a.account}${unit(a)}`, dollars(a))]);
  const worths = others.map((o) => [o, amount(`${o.name || p.otherName(o)}${p.isOwed(o) ? ", owed" : ""}${unit(o)}`, dollars(o))]);
  const prices = priced.map((h) => [h, amount(`${h.name}, price each`, String(Number(h.price.toFixed(4))))]);
  const all = [...balances, ...worths, ...prices].map(([, f]) => f);
  const body = form(async () => {
    const values = readAll(...all);
    if (!values) return;
    const change = (s) => {
      balances.forEach(([a], i) => { s = p.setBalance(s, a.id, values[i] ?? a.amount / 100); });
      const rest = values.slice(balances.length);
      worths.forEach(([o], i) => { s = p.setOther(s, o.id, rest[i] ?? o.amount / 100); });
      prices.forEach(([h], i) => { s = rest[worths.length + i] ? p.setPrice(s, h.id, rest[worths.length + i]) : s; });
      return s;
    };
    if (await commit(change)) next();
  }, all.map((f) => f.node), el("button", { class: "primary wide", type: "submit" }, "These are right"));
  return [{ title: "Are these still right?", note: "Change any that aren’t.", body }];
}

export function checkInSheet(events) {
  // Asked once and kept, so the count doesn't change as you answer.
  const list = questions(events, () => go());
  const before = now();
  let at = -1;
  const title = el("h3", { tabindex: -1 });
  const words = el("p", { class: "said" });
  const body = el("div");
  const dots = el("div", { class: "dots", "aria-hidden": "true" }, list.map(() => el("span")));
  const count = el("p", { class: "note" });

  function show(step) {
    title.textContent = step.title;
    words.textContent = step.note;
    body.replaceChildren(step.body ?? el("div", { class: "rows" }, step.answers.map(([label, onclick], i) =>
      el("button", { class: `${i ? "secondary" : "primary"} wide`, type: "button", onclick }, label))));
    count.textContent = at < list.length ? `Question ${at + 1} of ${list.length}` : "Done";
    [...dots.children].forEach((dot, i) => dot.classList.toggle("on", i === Math.min(at, list.length - 1)));
  }
  async function go() {
    at++;
    if (at === list.length && !await commit((s) => finishCheckIn(s))) return at--;
    if (!$("sheet").open) return;
    resize(() => show(list[at] ?? ending(before)));
    title.focus();
  }

  showSheet("Monthly check-in", null, [count, title, words, body, el("div", { class: "steps apart" }, dots)], { center: true });
  go();
}

/** The last screen: when it's next, and how the total moved since the last one. */
function ending(before) {
  const from = before.checkIn && Object.keys(before.past).filter((day) => day <= before.checkIn.day).sort().at(-1);
  const change = from && p.totals(now()).all - before.past[from];
  const moved = from ? ` Your total has changed by ${shown(formatChange(change))} since ${formatDay(from)}, counting money you put in or took out.` : "";
  // A bonus you haven't earned yet can't wait a month.
  const waiting = now().savings.find((a) => a.bonus?.again > p.toDay());
  const old = store.canSave && !(now().backedUp > p.addDays(p.toDay(), -BACKUP));
  return {
    title: `You’re done until ${formatDay(nextCheckIn())}`,
    note: `${waiting ? `I’ll only ask about ${waiting.account}’s bonus rate again tomorrow.` : "There’s nothing else to keep up with."}${moved}`,
    answers: [["Close", () => $("sheet").close()], ...(old ? [["Save a backup too", backupSheet]] : [])],
  };
}
