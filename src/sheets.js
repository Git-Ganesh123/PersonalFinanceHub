// The panels that slide up: add, and one for each thing you hold or have sold.

import * as p from "./portfolio.js";
import * as live from "./live.js";
import { CURRENCY, LOCALE } from "./config.js";
import { $, el, icons, segments, calm } from "./dom.js";
import { field, dayField, feeField, selectField, withCurrency, chooseField, companyField, readAll, form, submitRow, actionRow, facts, text, positive, NUMBER } from "./fields.js";
import { BANKS, TYPES, ALSO } from "./banks.js";
import { ruleFor } from "./rules.js";
import { importButton } from "./files.js";
import { dividendsSheet, savingsNote, splitWords } from "./asks.js";
import { readBalance } from "./statement.js";
import { EVERY, topUpDays, topUpQuestion, bonusDone, answerBonus } from "./reminders.js";
import { allowed } from "./settings.js";
import { native, allowNotifications } from "./store.js";
import { chart } from "./chart.js";
import { formatMoney, formatPrice, formatUnits, formatDay, formatTime, formatPercent, formatPriceChange, formatChange } from "./format.js";
import { now, shown, commit, finish, unitWord, tone } from "./app.js";

const sheet = $("sheet");
let opened = 0; // rises with each sheet, so late answers for an old one are dropped

export function showSheet(title, subtitle, content, { instant = false, focus, center = false } = {}) {
  opened++;
  const from = document.activeElement;
  opener = { id: from?.dataset?.focus, group: from?.closest?.(".cell")?.dataset.move };
  sheet.classList.toggle("instant", instant);
  sheet.classList.toggle("center", center);
  sheet.replaceChildren(
    el("div", { class: "sheet-head" },
      el("div", {}, el("h2", { id: "sheet-title", tabindex: -1 }, title), subtitle ? el("p", { class: "note" }, subtitle) : null),
      el("button", { class: "icon", type: "button", "aria-label": "Close", onclick: () => sheet.close() }, icons.close())),
    ...content);
  sheet.scrollTop = 0;
  if (!sheet.open) sheet.showModal();
  (focus ?? $("sheet-title")).focus();
}
let opener = {};
sheet.addEventListener("close", () => {
  opened++;
  // The row that opened the sheet may have been redrawn or sold since, which drops focus.
  const at = document.activeElement;
  if (at && at !== document.body && !sheet.contains(at)) return;
  const find = (id) => id && document.querySelector(`[data-focus="${id}"]`);
  (find(opener.id) || find(opener.group))?.focus({ preventScroll: true });
});

// The backdrop closes the sheet, but only when the press both starts and ends there.
const onBackdrop = ({ target, clientX: x, clientY: y }) => {
  const box = sheet.getBoundingClientRect();
  return target === sheet && (x < box.left || x > box.right || y < box.top || y > box.bottom);
};
let pressed = false;
sheet.addEventListener("pointerdown", (event) => { pressed = onBackdrop(event); });
sheet.addEventListener("click", (event) => { if (pressed && onBackdrop(event)) sheet.close(); });

export function sheetError(message) {
  sheet.querySelector(".sheet-error")?.remove();
  const note = el("p", { class: "error sheet-error", role: "alert" }, message);
  sheet.append(note);
  note.scrollIntoView({ block: "nearest" });
}

/** Swaps part of the sheet, easing between the two heights so its controls don't jump. */
let resizing = null;
export function resize(change) {
  const from = sheet.offsetHeight;
  resizing?.cancel();
  change();
  const to = sheet.offsetHeight;
  // Arrow keys move through the choices quickly, so those switch at once.
  if (from === to || calm() || document.activeElement?.matches(":focus-visible")) return;
  sheet.classList.add("resizing");
  const run = sheet.animate([{ height: `${from}px` }, { height: `${to}px` }],
    { duration: 250, easing: "cubic-bezier(0.77, 0, 0.175, 1)" });
  resizing = run;
  run.onfinish = run.oncancel = () => { if (resizing === run) sheet.classList.remove("resizing"); };
}

/* Add */

export function addSheet(kind = "share", options = {}) {
  const body = el("div");
  const forms = { share: () => holdingForm("share"), etf: () => holdingForm("etf"), crypto: () => holdingForm("crypto"), saving: savingForm, deposit: depositForm, other: otherForm };
  const kinds = el("div", { class: "kinds" });
  segments(kinds, "Type", [["share", "Share"], ["etf", "ETF"], ["crypto", "Crypto"], ["saving", "Savings"], ["deposit", "Deposit"], ["other", "Other"]], kind,
    (id) => resize(() => body.replaceChildren(forms[id]())));
  body.append(forms[kind]());
  showSheet("Add an investment", null, [kinds, body], { ...options, focus: body.querySelector("input") });
}

function holdingForm(kind) {
  let match = null; // the company picked from the search
  let quote = null; // its price now
  let past = null; // its price and exchange rate on the day it was bought, if that's given
  let status = null;
  let filled = false; // whether the price in the box is ours, not typed
  let looking = null; // the lookup under way
  let asked = 0;

  const name = companyField(kind, (picked, line) => {
    match = picked;
    status = line;
    quote = past = null;
    if (filled) price.input.value = "";
    filled = false;
    price.caption.textContent = "Price you paid each";
    fee.caption.textContent = feeLabel;
    looking = picked && look();
  });
  const units = field(`Number of ${unitWord({ kind }, 2)}`, positive("Enter a number above 0."), NUMBER);
  const price = field("Price you paid each", positive("Enter a price above 0."), NUMBER);
  const date = dayField("Date bought (optional)", { optional: true });
  const feeLabel = kind === "crypto" ? "Fee (optional)" : "Brokerage (optional)";
  const fee = feeField(feeLabel);
  price.input.addEventListener("input", () => { filled = false; });
  date.input.addEventListener("change", () => {
    past = null;
    if (match) looking = look();
  });
  const cost = el("b", {}, formatMoney(0));

  /** Finds the price now and, for an earlier day, the price and exchange rate then. */
  async function look() {
    const mine = ++asked;
    const linked = match;
    const day = date.peek();
    status.textContent = `${linked.symbol} · finding the price…`;
    let found = quote;
    try {
      if (!found) {
        const answer = await live.priced(linked);
        found = answer.quote;
        linked.symbol = answer.symbol;
      }
    } catch (error) {
      if (mine !== asked) return;
      match = null;
      status.textContent = `${live.explain(error)} Add it anyway and keep its price up to date yourself.`;
      return;
    }
    const { symbol } = linked;
    const then = day && day < p.toDay() ? await live.closing(symbol, day).catch(() => null) : null;
    if (mine !== asked) return;
    quote = found;
    past = then;
    const foreign = found.currency !== CURRENCY;
    if (foreign) {
      price.caption.textContent = `Price each (${found.currency})`;
      fee.caption.textContent = `${feeLabel.split(" ")[0]} (${found.currency})`;
    }
    status.textContent = [
      `${symbol} · ${formatPrice(found.price, found.currency)} now`,
      then ? `, ${formatPrice(then.price, then.currency)} on ${formatDay(day)}` : "",
      foreign && day && day < p.toDay() && !then ? ". No exchange rate for that day, so today’s is used." : "",
    ].join("");
    if (!price.input.value || filled) {
      price.input.value = String(Number((then ?? found).price.toFixed(4)));
      price.input.dispatchEvent(new Event("input"));
      filled = true;
    }
    update();
  }
  function update() {
    const fx = (past ?? quote)?.fx;
    cost.textContent = formatMoney(p.purchaseCost(units.peek() ?? 0, price.peek() ?? 0, fx) + p.purchaseCost(1, fee.peek() ?? 0, fx));
  }

  const node = form(async () => {
    const button = node.querySelector("[type=submit]");
    const mine = opened;
    for (let wait = null; wait !== looking;) {
      wait = looking;
      const linked = match;
      button.textContent = "Wait…";
      await wait;
      button.textContent = "Add";
      if (mine !== opened || !node.isConnected) return; // closed or switched away: that's a cancel
      if (linked && !match) return; // the lookup failed, and the note under the name says so
    }
    const values = readAll(name, units, price, date, fee);
    if (!values) return;
    const [n, u, paid, day, charged] = values;
    const id = crypto.randomUUID();
    const linked = match && quote ? { symbol: match.symbol, ...quote, paidFx: (past ?? quote).fx } : {};
    await finish((s) => {
      const bought = p.buy(s, { id, kind, name: n, units: u, paid, date: day, fee: charged, ...linked });
      return linked.symbol ? p.applyQuotes(bought, new Map([[linked.symbol, quote]])) : bought;
    }, `${n} added`, (s) => p.removeTrade(s, id), kind);
  }, name.node, el("div", { class: "pair" }, units.node, price.node), el("div", { class: "pair" }, date.node, fee.node), submitRow("Total", cost));
  node.addEventListener("input", update);
  return kind === "crypto" ? node : el("div", {}, node, importButton());
}

/** Totals from before the app, for a graph that goes back further. */
export function earlierSheet() {
  const days = Object.keys(now().earlier).sort().reverse();
  const first = Object.keys(now().past).sort()[0] ?? p.toDay();
  const date = field("Date", (value) => {
    if (!value) throw "Enter the date.";
    if (value >= first) throw `Choose a day before ${formatDay(first)}. The app has kept your total since then.`;
    return value;
  }, { type: "date", max: p.addDays(first, -1) });
  const amount = field("Total that day", positive("Enter an amount above 0."), NUMBER);
  const back = (earlier) => (s) => ({ ...s, earlier });
  const node = form(async () => {
    const values = readAll(date, amount);
    if (values && await commit((s) => p.setEarlier(s, values[0], Math.round(values[1] * 100)), "Total added", back(now().earlier))) earlierSheet();
  }, el("div", { class: "pair" }, date.node, amount.node), el("button", { class: "primary wide", type: "submit" }, "Add"));
  showSheet("Earlier totals", "What everything came to, from old statements or a spreadsheet.", [node,
    days.length ? el("div", { class: "entries apart" }, days.map((day) => entry(formatDay(day), shown(formatMoney(now().earlier[day])), "Edit", () => {
      const f = field("Total that day", positive("Enter an amount above 0."), NUMBER);
      fill([f, now().earlier[day] / 100]);
      const before = now().earlier;
      showSheet(formatDay(day), null, [form(async () => {
        const values = readAll(f);
        if (values) await finish((s) => p.setEarlier(s, day, Math.round(values[0] * 100)), "Total updated", back(before));
      }, f.node, el("button", { class: "primary wide", type: "submit" }, "Save")),
      el("button", { class: "secondary wide below", type: "button", onclick: () => finish((s) => p.removeEarlier(s, day), "Total deleted", back(before)) }, "Delete")]);
    }))) : null].filter(Boolean));
}

/** Shows what's saved, ready to be corrected. */
const fill = (...pairs) => pairs.forEach(([f, value]) => { f.input.value = value ?? ""; });

const bankField = (onpick) =>
  chooseField("Bank", text("Enter the bank name."), () => Object.keys(BANKS).map((name) => ({ name, also: ALSO[name] })), onpick);

const rateField = (caption, optional) =>
  field(caption, (value) => {
    if (optional && !value.trim()) return null;
    const n = p.parseNumber(value.replace("%", ""));
    if (n === null || n > 100) throw "Enter a rate, such as 4.5.";
    return n;
  }, NUMBER);

function ruleNote(a) {
  const { text, checked, sure, steps } = ruleFor(a);
  const month = new Date().toLocaleDateString(LOCALE, { month: "long" });
  const settled = bonusDone(a);
  return el("div", { class: "rule" },
    el("p", {}, steps ? `For the bonus rate: ${text[0].toLowerCase()}${text.slice(1)}` : text),
    el("p", { class: "note" }, `From the bank’s website, ${formatDay(checked)}.${sure ? "" : " Check it with your bank."}`),
    !steps ? null : settled ? el("p", {}, a.bonus.got ? `Done for ${month}` : `Skipped for ${month}`)
      : el("button", { class: "secondary", type: "button", onclick: () => finish((s) => answerBonus(s, a.id, "yes"), `${a.account} is done for ${month}`,
        (s) => p.restore(s, "savings", a)) }, `Done for ${month}`));
}

/** The currency an amount is in and its rate, or null after saying why there isn't one. */
const moneyOf = (choice) => choice.money().catch((error) => { sheetError(String(error)); });

/** Adds an account, or corrects one when it's given. */
function savingForm(old) {
  const bank = bankField(() => account.input.focus());
  // The bank's own accounts come first, then the general kinds.
  const account = chooseField("Account type", text("Enter the account type."), () => {
    const own = BANKS[Object.keys(BANKS).find((name) => name.toLowerCase() === bank.input.value.trim().toLowerCase())] ?? [];
    return [...own, ...TYPES.filter((type) => !own.includes(type))].map((name) => ({ name }));
  });
  const balance = balanceField("Balance now");
  const rate = rateField("Interest % (optional)", true);
  const kept = withCurrency(balance, old);
  if (old) fill([bank, old.bank], [account, old.account], [balance, old.amount / 100], [rate, old.rate]);
  return form(async () => {
    const values = readAll(bank, account, balance, rate);
    if (!values) return;
    const [b, a, amount, r] = values;
    const money = await moneyOf(kept);
    if (!money) return;
    if (old) {
      return finish((s) => p.changeSaving(s, old.id, { bank: b, account: a, amount, rate: r, day: balance.day(), ...money }), `${a} updated`,
        (s) => p.restore(s, "savings", old), "saving");
    }
    const id = crypto.randomUUID();
    await finish((s) => p.openSaving(s, { id, bank: b, account: a, amount, rate: r, day: balance.day(), ...money }), `${a} added`,
      (s) => p.remove(s, "savings", id), "saving");
  }, bank.node, account.node, el("div", { class: "pair" }, balance.node, rate.node), balance.file,
    el("button", { class: "primary wide", type: "submit" }, old ? "Save" : "Add"));
}

/** A balance you can type, or read from a file the bank gave you. `day` is when it was right. */
function balanceField(caption) {
  let day = null;
  const balance = field(caption, (value) => {
    const n = p.parseNumber(value);
    if (n === null) throw "Enter the balance, such as 1,250.";
    return n;
  }, NUMBER);
  const status = el("p", { class: "note", role: "status" });
  const clear = () => {
    day = null;
    status.className = "note";
    status.textContent = "";
  };
  const picker = el("input", { type: "file", hidden: true, accept: ".csv,.txt,.ofx,.qfx,.qbo", onchange: async () => {
    const [file] = picker.files;
    picker.value = "";
    if (!file) return;
    clear();
    try {
      if (file.size > 20_000_000) throw "That file is too big to be a transaction list.";
      const found = readBalance(await file.text());
      if (found.amount < 0) throw "The balance in that file is below zero, so it can’t be saved here.";
      balance.input.value = found.amount.toFixed(2);
      balance.clear();
      day = found.day && found.day <= p.toDay() ? found.day : null;
      status.textContent = day ? `Balance on ${formatDay(day)}. Check it before you save.` : "Check this balance before you save.";
    } catch (error) {
      status.className = "error";
      status.textContent = typeof error === "string" ? error : "That file couldn’t be read. Type the balance in instead.";
    }
  } });
  balance.input.addEventListener("input", clear);
  const file = el("div", { class: "file" }, picker,
    el("button", { class: "secondary", type: "button", onclick: () => picker.click() }, "Fill from a bank file"),
    status);
  return { ...balance, file, day: () => day ?? p.toDay() };
}

const monthsField = () => field("Term in months", (value) => {
  const n = p.parseNumber(value);
  if (!Number.isInteger(n) || n < 1 || n > 600) throw "Enter whole months, such as 6.";
  return n;
}, { inputmode: "numeric" });

/** Adds a deposit, or corrects one when it's given. */
function depositForm(old) {
  const bank = bankField();
  const amount = field("Amount", positive("Enter an amount above 0."), NUMBER);
  const months = monthsField();
  const rate = rateField("Interest, % a year");
  const start = field("Start date", (value) => {
    if (!/^\d{4}-\d\d-\d\d$/.test(value)) throw "Enter the start date.";
    return value;
  }, { type: "date" });
  start.input.value = p.toDay();
  const kept = withCurrency(amount, old);
  if (old) fill([bank, old.bank], [amount, old.amount / 100], [rate, old.rate], [months, p.monthsOf(old)], [start, old.start]);
  const result = el("b", {}, formatMoney(old ? p.depositAtMaturity(old) : 0, kept.current()));

  const node = form(async () => {
    const values = readAll(bank, amount, rate, months, start);
    if (!values) return;
    const [b, a, r, m, s] = values;
    const money = await moneyOf(kept);
    if (!money) return;
    if (old) {
      return finish((all) => p.changeDeposit(all, old.id, { bank: b, amount: a, rate: r, months: m, start: s, ...money }), `${b} updated`,
        (all) => p.restore(all, "deposits", old), "deposit");
    }
    const id = crypto.randomUUID();
    await finish((all) => p.openDeposit(all, { id, bank: b, amount: a, rate: r, months: m, start: s, ...money }), `${b} added`,
      (all) => p.remove(all, "deposits", id), "deposit");
  }, bank.node, el("div", { class: "pair" }, amount.node, rate.node),
    el("div", { class: "pair" }, months.node, start.node), submitRow("At maturity", result, old ? "Save" : "Add"));
  node.addEventListener("input", () => {
    const [a, r, m, s] = [amount, rate, months, start].map((f) => f.peek());
    const draft = { amount: a ?? 0, rate: m && s ? r ?? 0 : 0, months: m ?? 0, start: s ?? p.toDay(), bank: "" };
    result.textContent = formatMoney(p.depositAtMaturity(p.openDeposit(p.EMPTY, draft).deposits[0]), kept.current());
  });
  return node;
}

/** Adds something else you own or owe, or corrects it when it's given. */
function otherForm(old) {
  const type = selectField("What is it?", p.OTHERS, () => label());
  if (old) type.input.value = old.type;
  const name = field("Name (optional)", (value) => value.trim());
  const amount = field("Worth now", positive("Enter an amount above 0."), NUMBER);
  const label = () => { amount.caption.textContent = p.isOwed({ type: type.input.value }) ? "You owe now" : "Worth now"; };
  label();
  const kept = withCurrency(amount, old);
  if (old) fill([name, old.name], [amount, old.amount / 100]);
  return form(async () => {
    const values = readAll(name, amount);
    if (!values) return;
    const money = await moneyOf(kept);
    if (!money) return;
    const item = { type: type.input.value, name: values[0], amount: values[1], ...money };
    const title = item.name || p.otherName(item);
    if (old) return finish((s) => p.changeOther(s, old.id, item), `${title} updated`, (s) => p.restore(s, "others", old), "other");
    const id = crypto.randomUUID();
    await finish((s) => p.openOther(s, { ...item, id }), `${title} added`, (s) => p.remove(s, "others", id), "other");
  }, type.node, el("div", { class: "pair" }, name.node, amount.node), el("button", { class: "primary wide", type: "submit" }, old ? "Save" : "Add"));
}

/* A share, ETF or coin */

const RANGES = [["day", "Day"], ["week", "Week"], ["month", "Month"], ["year", "Year"], ["five", "5Y"], ["custom", "Custom"]];
const SPAN = { day: "today", week: "in the past week", month: "in the past month", year: "in the past year", five: "in the past 5 years" };
const UNITS = { days: 1, weeks: 7, months: 30.44, years: 365.25 };
let custom = { count: 7, unit: "years" };
let range = "day"; // the last one chosen, kept while the app is open

export function holdingSheet(id) {
  const h = now().holdings.find((item) => item.id === id);
  if (!h) return;
  const gain = p.holdingGain(h);
  const percent = h.cost ? ` (${formatPercent(gain / h.cost)})` : "";
  const word = unitWord(h, 2);
  const paid = p.dividendsOf(h);
  const taxPrice = p.taxPriceOf(h);
  const yearly = p.yearlyReturn(h);

  const since = p.boughtOn(h);
  const subtitle = [h.symbol, since && `since ${formatDay(since)}`].filter(Boolean).join(" · ");

  showSheet(h.name, subtitle, [
    h.symbol ? priceGraph(h) : ownPrice(h),
    facts(
      ["Worth", shown(formatMoney(p.holdingValue(h)))],
      [word[0].toUpperCase() + word.slice(1), shown(formatUnits(h.units))],
      ["You paid", shown(formatMoney(h.cost))],
      [gain < 0 ? "Loss" : "Gain", shown(formatMoney(Math.abs(gain)) + percent), now().hidden ? "" : tone(gain)],
      yearly !== null && ["Return a year", shown(formatPercent(yearly)), now().hidden ? "" : tone(yearly)],
      paid && ["Including dividends", shown(formatMoney(paid))],
      taxPrice !== null && ["Price on 30 June 2027", formatPrice(taxPrice)],
    ),
    savingsNote(h),
    h.symbol ? el("div", { class: "pair" }, sellButton(h), targetButton(h)) : sellButton(h),
    editRow(() => (h.trades.length > 1 || h.dividends ? entriesSheet(id) : tradeSheet(id, h.trades[0].id)),
      () => (h.trades.some((t) => t.units < 0) ? entriesSheet(id) : deleteHolding(h))),
  ].filter(Boolean));
}

const sellButton = (h) => el("button", { class: "secondary wide", type: "button", onclick: () => sellSheet(h.id) }, "Sell");

const targetButton = (item) => el("button", { class: "secondary wide", type: "button", onclick: () => targetSheet(item) },
  item.target ? `Alert at ${formatPrice(item.target.price, item.currency)}` : "Price alert");

/** Says when a price gets to where you're waiting for it. */
function targetSheet(item) {
  const { target } = item;
  const price = field(`Tell me when it reaches${item.currency === CURRENCY ? "" : ` (${item.currency})`}`, positive("Enter a price above 0."), NUMBER);
  if (target) price.input.value = String(Number(target.price.toFixed(4)));
  const undo = (s) => (target ? p.restore(s, s.watch.some((w) => w.id === item.id) ? "watch" : "holdings", item) : p.setTarget(s, item.id, null));
  const node = form(async () => {
    const values = readAll(price);
    if (!values) return;
    if (values[0] === item.price) return sheetError("That’s its price now. Choose a higher or lower one.");
    if (native) await allowNotifications().catch(() => false); // without them, the hub still says so
    await finish((s) => p.setTarget(s, item.id, values[0]), `Alert set for ${formatPrice(values[0], item.currency)}`, undo);
  }, price.node, el("button", { class: "primary wide", type: "submit" }, target ? "Save" : "Set alert"));
  showSheet("Price alert", `${item.name}, ${formatPrice(item.price, item.currency)} now`, [node,
    target ? el("button", { class: "secondary wide below", type: "button", onclick: () => finish((s) => p.setTarget(s, item.id, null), "Alert removed", undo) }, "Remove alert") : null,
  ].filter(Boolean), { focus: price.input });
}

/** Correcting or removing something isn't a sale, so neither touches profit and loss. */
const editRow = (edit, remove, label = "Delete") =>
  el("div", { class: "pair below" },
    el("button", { class: "secondary", type: "button", onclick: edit }, "Edit"),
    el("button", { class: "secondary", type: "button", onclick: remove }, label));

const deleteHolding = (h) => finish((s) => p.remove(s, "holdings", h.id), `${h.name} deleted`, (s) => p.restore(s, "holdings", h));

/** Every buy, sale and split of one holding, and its dividends, each open to correction. */
function entriesSheet(id) {
  const h = now().holdings.find((item) => item.id === id);
  const sold = h.trades.some((t) => t.units < 0);
  showSheet(h.name, "Choose what to correct", [
    el("div", { class: "entries" }, h.trades.map((t) => {
      if (t.split) return entry(`Turned ${splitWords(h, t)}`, "", formatDay(t.date), () => splitSheet(h, t));
      const amount = t.units > 0 ? t.cost : t.got;
      return entry(`${t.units > 0 ? "Bought" : "Sold"} ${shown(formatUnits(Math.abs(t.units)))}`, amount === undefined ? "" : shown(formatMoney(amount)),
        t.date ? formatDay(t.date) : "No date", () => tradeSheet(id, t.id));
    }), h.dividends ? entry("Dividends", shown(formatMoney(p.dividendsOf(h))), "The ones you’ve answered", () => dividendsSheet(id)) : null),
    el("button", { class: "secondary wide", type: "button", onclick: () => deleteHolding(h) }, sold ? "Delete all of it, sales too" : "Delete all of it"),
    sold ? el("p", { class: "note apart" }, "Its sales also leave Profit and loss.") : null,
  ].filter(Boolean));
}

const entry = (name, number, note, onclick) =>
  el("button", { class: "item", type: "button", onclick },
    el("span", { class: "name" }, name), el("span", { class: "number" }, number), el("span", { class: "note" }, note));

/** A split comes with the prices, so it can be taken out but not changed. */
function splitSheet(h, trade) {
  const day = formatDay(trade.date);
  showSheet("Share split", h.name, [
    el("p", { class: "said" }, `On ${day}, it turned ${splitWords(h, trade)}. If that’s wrong, delete it and your count goes back.`),
    el("button", { class: "secondary wide", type: "button", onclick: () => finish((s) => p.answerSplit(s, h.id, trade.date, false), "Split deleted",
      (s) => p.restore(s, "holdings", h)) }, "Delete this split"),
  ]);
}

/** Corrects or removes one buy or sale. Amounts are in your own currency, which is how they're kept. */
function tradeSheet(id, tradeId) {
  const h = now().holdings.find((item) => item.id === id);
  const trade = h.trades.find((t) => t.id === tradeId);
  const bought = trade.units > 0;
  const count = Math.abs(trade.units);
  const amount = bought ? trade.cost : trade.got; // sales from the first version have none
  const foreign = h.symbol && h.currency !== CURRENCY ? ` (${CURRENCY})` : "";
  const word = unitWord(h, 2);
  const name = field("Name", text("Enter a name."));
  const units = field(`${word[0].toUpperCase()}${word.slice(1)} ${bought ? "bought" : "sold"}`, positive("Enter a number above 0."), NUMBER);
  const price = field(`${bought ? "Price you paid" : "Price sold"} each${foreign}`,
    (value) => (amount === undefined && !value.trim() ? null : positive("Enter a price above 0.")(value)), NUMBER);
  const date = dayField(bought ? "Date bought (optional)" : "Date sold", { optional: bought || !trade.date });
  const charged = trade.fee ?? 0;
  const side = bought ? 1 : -1; // brokerage adds to what you paid, and comes off what you got
  const each = amount === undefined ? "" : String(Number(((amount - side * charged) / count / 100).toFixed(4)));
  const fee = feeField(`Brokerage${foreign || " (optional)"}`);
  fill([name, h.name], [units, count], [price, each], [date, trade.date], [fee, charged ? charged / 100 : ""]);
  const total = el("b", {}, "");
  /** The saved total stays exact unless its price or number changes, because the price shown is rounded. */
  const worth = (n, paid, cut) =>
    (n === count && price.input.value === each && amount !== undefined ? amount - side * charged : p.purchaseCost(n, paid)) + side * cut;
  const cutNow = () => Math.round((fee.peek() ?? 0) * 100);
  const update = () => { total.textContent = formatMoney(price.peek() ? worth(units.peek() ?? 0, price.peek(), cutNow()) : 0); };
  update();

  const undo = (s) => p.restore(s, "holdings", h);
  const group = bought ? h.kind : "sales";
  const node = form(async () => {
    const values = readAll(...(h.symbol ? [] : [name]), units, price, date, fee);
    if (!values) return;
    const [n, paid, day] = values.slice(-4);
    const change = { units: bought ? n : -n, date: day, fee: cutNow() };
    if (paid !== null) change[bought ? "cost" : "got"] = worth(n, paid, cutNow());
    const problem = p.tradeProblem(h, tradeId, change);
    if (problem) return sheetError(problem);
    const title = h.symbol ? h.name : values[0];
    await finish((s) => {
      const next = p.changeTrade(s, id, tradeId, change);
      return { ...next, holdings: next.holdings.map((item) => (item.id === id ? { ...item, name: title } : item)) };
    }, `${title} updated`, undo, group);
  }, h.symbol ? null : name.node, el("div", { class: "pair" }, units.node, price.node), el("div", { class: "pair" }, date.node, fee.node), submitRow(bought ? "Total paid" : "Sold for", total, "Save"));
  node.addEventListener("input", update);
  const remove = () => {
    const problem = p.tradeProblem(h, tradeId, null);
    if (problem) return sheetError(problem);
    return finish((s) => p.removeTrade(s, tradeId), `${bought ? "Purchase" : "Sale"} deleted`, undo);
  };
  showSheet(`Edit ${bought ? "purchase" : "sale"}`, h.symbol ? h.name : null, [node,
    el("button", { class: "secondary wide apart", type: "button", onclick: remove }, `Delete this ${bought ? "purchase" : "sale"}`)]);
}

/** Something you follow but don't own. */
export function watchSheet(id) {
  const w = now().watch.find((item) => item.id === id);
  if (!w) return;
  showSheet(w.name, `${w.symbol} · watching`, [
    priceGraph(w),
    el("div", { class: "pair apart" }, targetButton(w), el("button", { class: "secondary wide", type: "button",
      onclick: () => finish((s) => p.remove(s, "watch", id), `${w.name} is off your watchlist`, (s) => p.restore(s, "watch", w), "watch") }, "Stop watching")),
  ]);
}

export function addWatchSheet() {
  let match = null;
  const name = companyField(null, (picked) => { match = picked; });
  const node = form(async () => {
    if (!readAll(name)) return;
    if (!match) return sheetError("Pick one of the matches, so its price can be followed.");
    const { name: title } = match;
    const { symbol, quote } = await live.priced(match).catch(() => ({}));
    if (!quote) return sheetError("Its price isn’t answering right now. Try again soon.");
    const id = crypto.randomUUID();
    await finish((s) => p.applyQuotes({ ...s, watch: [...s.watch.filter((w) => w.symbol !== symbol), { id, symbol, name: title }] }, new Map([[symbol, quote]])),
      `Watching ${title}`, (s) => p.remove(s, "watch", id), "watch");
  }, name.node, el("button", { class: "primary wide", type: "submit" }, "Watch"));
  showSheet("Add to your watchlist", "It isn’t counted in your total.", [node], { focus: name.input });
}

export function goalSheet() {
  const { goal } = now();
  const amount = field("Portfolio total to reach", positive("Enter an amount above 0."), NUMBER);
  if (goal) amount.input.value = String(goal / 100);
  const save = (next, message) => finish((s) => ({ ...s, goal: next }), message, (s) => ({ ...s, goal }));
  const node = form(async () => {
    const values = readAll(amount);
    if (values) await save(Math.round(values[0] * 100), "Goal set");
  }, amount.node, el("button", { class: "primary wide", type: "submit" }, "Set goal"));
  showSheet("Your goal", null, [node, goal ? el("button", { class: "secondary wide below", type: "button", onclick: () => save(null, "Goal removed") }, "Remove goal") : null].filter(Boolean),
    { focus: amount.input });
}

function priceGraph(h) {
  const number = el("p", { class: "price number" });
  const change = el("p", { class: "note number" });
  const plot = el("div", { class: "plot" });
  const picker = el("div", { class: "ranges" });
  const cache = new Map();
  let asked = 0;

  const count = el("input", { type: "text", inputmode: "numeric", "aria-label": "How many", maxlength: 4, autocomplete: "off" });
  count.value = String(custom.count);
  const unit = el("select", { "aria-label": "Days, weeks, months or years" },
    Object.keys(UNITS).map((name) => el("option", { value: name }, name)));
  unit.value = custom.unit;
  const length = el("div", { class: "length", hidden: range !== "custom" }, el("span", { class: "note" }, "Go back"), count,
    el("span", { class: "choice" }, unit, icons.chevron()));
  let timer;
  length.addEventListener("input", () => {
    const n = p.parseNumber(count.value);
    const valid = Number.isInteger(n) && n > 0 && n * UNITS[unit.value] < 36_600;
    count.setAttribute("aria-invalid", String(!valid));
    clearTimeout(timer);
    if (!valid) return;
    custom = { count: n, unit: unit.value };
    timer = setTimeout(() => draw("custom"), 350);
  });

  async function draw(choice) {
    range = choice;
    if (length.hidden === (choice === "custom")) resize(() => { length.hidden = choice !== "custom"; });
    const next = choice === "custom" ? `${custom.count} ${custom.unit}` : choice;
    const from = p.addDays(p.toDay(), -Math.round(custom.count * UNITS[custom.unit]));
    const mine = ++asked;
    const sheetNumber = opened;
    try {
      if (!cache.has(next)) {
        plot.classList.add("waiting");
        change.classList.add("waiting");
        cache.set(next, await (choice === "custom" ? live.since(h.symbol, from) : live.history(h.symbol, next)));
      }
    } catch (error) {
      if (mine !== asked) return;
      plot.classList.remove("waiting");
      number.textContent = formatPrice(h.price, h.currency);
      change.className = "note number";
      change.textContent = "";
      plot.replaceChildren(el("div", { class: "plot-empty" }, el("p", { class: "note" }, live.explain(error)),
        el("button", { class: "secondary", type: "button", onclick: () => draw(range) }, "Try again")));
      return;
    }
    if (mine !== asked || (sheetNumber !== opened && !plot.isConnected)) return;
    const { points: raw, price, previous, currency, at } = cache.get(next);
    const points = raw.length > 1 ? raw : [[at - 1, previous ?? price], [at, price]];
    const base = choice === "day" ? previous ?? points[0][1] : points[0][1];
    // Something listed later than you asked for says where its graph begins.
    const late = choice === "custom" && points[0][0] - live.dayStart(from) > 40 * 86_400;
    const past = `in ${custom.count === 1 ? `1 ${custom.unit.slice(0, -1)}` : next}`;
    const span = late ? `since ${formatTime(points[0][0], "custom")}` : SPAN[choice] ?? past;
    const detail = choice === "custom" && custom.count * UNITS[custom.unit] <= 7 ? "week" : choice;
    const read = (point) => {
      const value = point ? point[1] : price;
      const diff = value - base;
      number.textContent = formatPrice(value, currency);
      change.className = `note number ${tone(diff)}`;
      const when = point ? formatTime(point[0], detail) : span;
      change.replaceChildren(`${formatPriceChange(diff, currency)} (${formatPercent(diff / base)}) `, el("span", { class: "words" }, when));
    };
    read(null);
    const label = `${h.name} price ${span}: ${change.textContent}, now ${number.textContent}`;
    plot.classList.remove("waiting");
    plot.replaceChildren(chart({ points, base, up: price >= base, label, onpoint: read }));
  }

  segments(picker, "Graph range", RANGES, range, draw);
  number.textContent = formatPrice(h.price, h.currency);
  change.textContent = "Loading…";
  draw(range);
  return el("div", { class: "graph" }, number, change, plot, picker, length);
}

/** For something with no ticker: you keep its price up to date yourself. */
function ownPrice(h) {
  const price = field("Price now", positive("Enter a price above 0."), NUMBER);
  price.input.value = now().hidden ? "" : String(h.price);
  return form(async () => {
    const values = readAll(price);
    if (values) await finish((s) => p.setPrice(s, h.id, values[0]), `${h.name} price updated`,
      (s) => p.setPrice(s, h.id, h.price));
  }, actionRow(price, "Update"));
}

/* Selling */

function sellSheet(id) {
  const h = now().holdings.find((item) => item.id === id);
  const word = unitWord(h, 2);
  const since = p.boughtOn(h);
  const foreign = h.symbol && h.currency !== CURRENCY;
  let past = null; // the price and exchange rate on the day it sold, if that's not today
  let filled = !now().hidden || Boolean(h.symbol);
  let looking = null;
  let asked = 0;

  const units = field(`${word[0].toUpperCase()}${word.slice(1)} to sell`, (value) => {
    const n = p.parseNumber(value);
    if (!n) throw "Enter a number above 0.";
    if (n > h.units) throw now().hidden ? "That’s more than you hold." : `You hold ${formatUnits(h.units)}.`;
    return n;
  }, NUMBER);
  const all = el("button", {
    class: "link", type: "button",
    onclick: () => {
      units.input.value = String(h.units);
      units.input.dispatchEvent(new Event("input", { bubbles: true }));
      units.input.focus();
    },
  }, "All");
  const box = el("div", { class: "with-extra" });
  units.input.replaceWith(box);
  box.append(units.input, all);

  const price = field(foreign ? `Price each (${h.currency})` : "Price sold each", positive("Enter a price above 0."), NUMBER);
  if (filled) price.input.value = String(Number(h.price.toFixed(4)));
  price.input.addEventListener("input", () => { filled = false; });
  const date = dayField("Date sold", { from: since, early: since && `You bought it on ${formatDay(since)}.` });
  date.input.value = p.toDay();
  const fee = feeField(foreign ? `Brokerage (${h.currency})` : h.kind === "crypto" ? "Fee (optional)" : undefined);
  const status = el("p", { class: "note", role: "status" });
  date.node.append(status);
  date.input.addEventListener("change", () => { looking = look(); });

  /** For an earlier day, finds the price and the exchange rate then. */
  async function look() {
    const mine = ++asked;
    const day = date.peek();
    const earlier = h.symbol && day && day < p.toDay();
    past = null;
    status.textContent = earlier ? "Finding that day’s price…" : "";
    const then = earlier ? await live.closing(h.symbol, day).catch(() => null) : null;
    if (mine !== asked) return;
    past = then;
    status.textContent = !earlier ? "" : then ? `${formatPrice(then.price, then.currency)} on that day`
      : foreign ? "No price or exchange rate for that day, so today’s is used." : "No price for that day.";
    if (filled) price.input.value = String(Number((then ?? h).price.toFixed(4)));
    update();
  }

  const caption = el("span", {}, "Profit");
  const result = el("b", {}, "");
  const sale = () => ({ units: units.peek() ?? 0, price: price.peek() ?? 0, fx: (past ?? h).fx, fee: fee.peek() ?? 0, date: date.peek() ?? p.toDay() });
  function update() {
    const draft = sale();
    const known = draft.units && draft.price;
    const gain = known ? p.saleGain(h, draft) : 0;
    caption.textContent = gain < 0 ? "Loss" : "Profit";
    result.className = now().hidden ? "" : tone(gain);
    result.textContent = known ? shown(formatMoney(Math.abs(gain))) : formatMoney(0);
  }

  const node = form(async () => {
    const mine = opened;
    if (looking) await looking;
    if (mine !== opened) return;
    if (!readAll(units, price, date, fee)) return;
    const draft = sale();
    const tradeId = crypto.randomUUID();
    const gain = p.saleGain(h, draft);
    const outcome = now().hidden || !gain ? "" : `, ${formatMoney(Math.abs(gain))} ${gain < 0 ? "loss" : "profit"}`;
    await finish((s) => p.sell(s, h.id, { ...draft, tradeId }), `${h.name} sold${outcome}`, (s) => p.removeTrade(s, tradeId), "sales");
  }, el("div", { class: "pair" }, units.node, price.node), el("div", { class: "pair" }, date.node, fee.node), submitRow(caption, result, "Sell"));
  node.addEventListener("input", update);
  update();
  showSheet(`Sell ${h.name}`, now().hidden ? null : `You hold ${formatUnits(h.units)} ${unitWord(h)}`, [node], { focus: units.input });
}

export function saleSheet(id) {
  const sale = p.salesOf(now()).find((item) => item.id === id);
  if (!sale) return;
  const { holding: h, gain, trade } = sale;
  showSheet(h.name, `Sold ${formatDay(sale.date)}`, [
    el("p", { class: `price number ${now().hidden ? "" : tone(gain)}` }, shown(formatChange(gain))),
    el("p", { class: "note" }, gain < 0 ? "Loss on this sale" : "Profit on this sale"),
    facts(
      ["Sold for", shown(formatMoney(sale.got))],
      ["You paid", shown(formatMoney(sale.cost))],
      [`${unitWord(h, 2)[0].toUpperCase()}${unitWord(h, 2).slice(1)} sold`, shown(formatUnits(sale.units))],
      ["Change", now().hidden || !sale.cost ? shown("–") : formatPercent(gain / sale.cost), now().hidden ? "" : tone(gain)],
    ),
    editRow(() => tradeSheet(h.id, id),
      () => finish((s) => p.removeTrade(s, id), "Sale undone", (s) => p.putTrade(s, h.id, trade), h.kind), "Undo this sale"),
  ]);
}

/** For money in another currency: what it comes to in yours. */
const atHome = (item, amount) => item.currency && [`In ${CURRENCY}, about`, shown(formatMoney(p.homeValue(item, amount)))];

/* Something else you own or owe */

export function otherSheet(id) {
  const item = now().others.find((one) => one.id === id);
  if (!item) return;
  const owed = p.isOwed(item);
  const title = item.name || p.otherName(item);
  const amount = field(owed ? "You owe now" : "Worth now", (value) => {
    const n = p.parseNumber(value);
    if (n === null) throw "Enter an amount, or 0.";
    return n;
  }, NUMBER);
  const back = (s) => p.restore(s, "others", item);
  showSheet(title, item.name ? p.otherName(item) : null, [
    el("p", { class: "price number" }, shown(formatMoney(item.amount, item.currency))),
    el("p", { class: "note" }, `${owed ? "Owed" : "Worth"} on ${formatDay(item.day)}`),
    item.currency ? facts(atHome(item, item.amount)) : el("div", { class: "gap" }),
    form(async () => {
      const values = readAll(amount);
      if (values) await finish((s) => p.changeOther(s, id, { ...item, day: undefined, amount: values[0] }), `${title} updated`, back);
    }, actionRow(amount, "Update")),
    editRow(() => showSheet("Edit", null, [otherForm(item)]), () => finish((s) => p.remove(s, "others", id), `${title} deleted`, back)),
  ]);
}

/* A savings account */

export function savingSheet(id) {
  const a = now().savings.find((item) => item.id === id);
  if (!a) return;
  const balance = balanceField("New balance");
  showSheet(a.bank, a.account, [
    el("p", { class: "price number" }, shown(formatMoney(a.amount, a.currency))),
    el("p", { class: "note" }, `Balance on ${formatDay(a.day)}`),
    a.rate || a.currency ? facts(a.rate && ["Interest", `${a.rate}% a year`], a.rate && ["In a year, about", shown(`+${formatMoney(Math.round((a.amount * a.rate) / 100), a.currency)}`)], atHome(a, a.amount)) : el("div", { class: "gap" }),
    ruleFor(a) && ruleNote(a),
    form(async () => {
      const values = readAll(balance);
      if (values) await finish((s) => p.setBalance(s, id, values[0], balance.day()), `${a.account} updated`,
        (s) => p.restore(s, "savings", a));
    }, actionRow(balance, "Update"), balance.file),
    native ? el("button", { class: "secondary wide apart", type: "button", onclick: () => topUpSheet(id) },
      a.topUp ? `Next top-up ${formatDay(topUpDays(a.topUp, 1)[0])}` : "Remind me to top up") : null,
    editRow(() => showSheet("Edit account", null, [savingForm(a)]),
      () => finish((s) => p.remove(s, "savings", id), `${a.account} deleted`, (s) => p.restore(s, "savings", a))),
  ].filter(Boolean));
}

/** When to be reminded to put money into an account. */
function topUpSheet(id) {
  const a = now().savings.find((item) => item.id === id);
  const every = el("select", { id: "top-up-every" }, Object.entries(EVERY).map(([value, name]) => el("option", { value }, name)));
  every.value = a.topUp?.every ?? "month";
  const start = field("Next one", (value) => {
    if (!value) throw "Enter the date.";
    if (value < p.toDay()) throw "Choose today or a later day.";
    return value;
  }, { type: "date", min: p.toDay() });
  // Money can take days to arrive, and most bonus rates need it there by the end of the month.
  const [today, late] = [p.toDay(), `${p.toDay().slice(0, 8)}24`];
  const early = ruleFor(a)?.steps ? (late > today ? late : p.addMonths(late, 1)) : p.addDays(today, 1);
  start.input.value = a.topUp ? topUpDays(a.topUp, 1)[0] : early;
  const amount = field("Amount (optional)", (value) => {
    if (!value.trim()) return null;
    const n = p.parseNumber(value);
    if (!n) throw "Enter an amount above 0.";
    return Math.round(n * 100);
  }, NUMBER);
  if (a.topUp?.amount) amount.input.value = String(a.topUp.amount / 100);
  const preview = el("p", { class: "note" });
  const update = () => { preview.textContent = `At 9 am it asks “${topUpQuestion(a.account, amount.peek(), a.currency)}” Yes ${amount.peek() ? "adds it to your balance" : "lets you type the new balance"}.`; };
  update();
  const node = form(async () => {
    const values = readAll(start, amount);
    if (!values || !(await allowed())) return;
    const topUp = { every: every.value, start: values[0], amount: values[1], answered: null, again: null };
    await finish((s) => ({ ...p.setTopUp(s, id, topUp), alerts: { ...s.alerts, savings: true } }),
      `Reminder set for ${formatDay(topUp.start)}`, (s) => p.setTopUp(s, id, a.topUp ?? null));
  }, el("div", { class: "field" }, el("label", { for: "top-up-every" }, "How often"), el("span", { class: "choice" }, every, icons.chevron())),
    el("div", { class: "pair" }, start.node, amount.node), preview,
    el("button", { class: "primary wide", type: "submit" }, a.topUp ? "Save" : "Set reminder"),
    a.topUp ? el("button", { class: "secondary wide", type: "button",
      onclick: () => finish((s) => p.setTopUp(s, id, null), "Reminder removed", (s) => p.setTopUp(s, id, a.topUp)) }, "Stop reminding me") : null);
  node.addEventListener("input", update);
  showSheet("Top-up reminder", `${a.bank}, ${a.account}`, [node]);
}

/* A term deposit */

export function depositSheet(id) {
  const d = now().deposits.find((item) => item.id === id);
  if (!d) return;
  const matured = p.isMatured(d);
  showSheet(d.bank, d.rate ? `${d.rate}% a year` : "No interest rate set", [
    matured || !d.rate ? null : prediction(d),
    facts(
      ["You put in", shown(formatMoney(d.amount, d.currency))],
      ["Total interest", shown(formatMoney(p.depositInterest(d), d.currency))],
      ["At maturity", shown(formatMoney(p.depositAtMaturity(d), d.currency))],
      atHome(d, p.depositAtMaturity(d)),
      [matured ? "Matured" : "Matures", formatDay(d.end)],
    ),
    p.canStillMove(d) ? el("p", { class: "note" }, `It renewed on ${formatDay(d.start)}. Most banks let you move it for free until ${formatDay(p.lastMoveDay(d.start))}.`) : null,
    matured ? el("div", { class: "pair" },
      el("button", { class: "secondary", type: "button", onclick: () => renewSheet(id) }, "It renewed"),
      el("button", { class: "secondary", type: "button", onclick: () => finish((s) => p.closeDeposit(s, id), `${d.bank} taken out`, (s) => p.reopenDeposit(s, d)) }, "I took it out"))
      : d.terms ? el("button", { class: "secondary wide apart", type: "button", onclick: () => finish((s) => p.undoRenewal(s, id), "Back to the term before", (s) => p.restore(s, "deposits", d)) }, "Undo the renewal") : null,
    editRow(() => showSheet("Edit term deposit", null, [depositForm(d)]),
      () => finish((s) => p.remove(s, "deposits", d.id), `${d.bank} deleted`, (s) => p.restore(s, "deposits", d))),
  ].filter(Boolean));
}

/** Records that a deposit renewed, and shows what the new rate changes while it can still be moved. */
export function renewSheet(id) {
  const old = now().deposits.find((item) => item.id === id);
  if (!old) return;
  const full = p.depositAtMaturity(old);
  const rate = rateField("New rate, % a year");
  const months = monthsField();
  months.input.value = p.monthsOf(old);
  const { input: added, node: interest } = selectField("The interest was", [["in", "Added to the deposit"], ["out", "Paid to another account"]]);
  const verdict = el("p", { class: "said", role: "status" });
  const renewed = ([r, m]) => p.renewDeposit(now(), id, { amount: (added.value === "in" ? full : old.amount) / 100, rate: r, months: m });
  const update = () => {
    const values = [rate.peek(), months.peek()];
    if (values.includes(null)) return verdict.replaceChildren();
    const next = renewed(values).deposits.find((d) => d.id === id);
    const change = p.renewalChange(next);
    verdict.textContent = !change ? `That’s the same as before. It ends on ${formatDay(next.end)}.`
      : `By ${formatDay(next.end)} that earns about ${shown(formatMoney(Math.abs(change), old.currency))} ${change < 0 ? "less" : "more"} than your old ${old.rate}% would.`;
  };
  const until = p.lastMoveDay(old.end);
  const node = form(async () => {
    const values = readAll(rate, months);
    if (values) await finish(() => renewed(values), `${old.bank} renewed`, (s) => p.restore(s, "deposits", old), "deposit");
  }, el("div", { class: "pair" }, rate.node, months.node),
    interest,
    verdict, el("button", { class: "primary wide", type: "submit" }, "Save the new term"));
  node.addEventListener("input", update);
  showSheet("It renewed", old.bank, [
    el("p", { class: "said" }, p.toDay() <= until
      ? `The new rate is in your bank’s app or letter. Most banks let you move the money for free until ${formatDay(until)}, so check that day with yours.`
      : `The new rate is in your bank’s app or letter. The 7 days most banks give you to move the money ended on ${formatDay(until)}.`),
    node,
  ], { focus: rate.input });
}

/** Slide from today to the last day to see what the deposit will have grown to. */
function prediction(d) {
  const today = p.toDay();
  const first = d.start > today ? d.start : today;
  const days = p.daysBetween(first, d.end);
  const number = el("p", { class: "price number" });
  const when = el("p", { class: "note" });
  const slider = el("input", { type: "range", min: 0, max: days, step: 1, "aria-label": "Days from now" });
  slider.value = Math.min(28, days);

  function update() {
    const ahead = Number(slider.value);
    const day = p.addDays(first, ahead);
    const amount = p.depositOn(d, day);
    number.textContent = shown(formatMoney(amount, d.currency));
    const earned = shown(`+${formatMoney(amount - d.amount, d.currency)}`);
    when.textContent = `${span(ahead)}, ${formatDay(day)} · ${earned} interest`;
    slider.style.setProperty("--at", `${(ahead / days) * 100}%`);
    slider.setAttribute("aria-valuetext", `${number.textContent} ${when.textContent}`);
  }
  function span(n) {
    if (n === 0) return first === today ? "Today" : "First day";
    if (n === days) return "At maturity";
    if (n < 14) return `In ${n} ${n === 1 ? "day" : "days"}`;
    if (n < 90) return `In ${Math.round(n / 7)} weeks`;
    return `In ${Math.round(n / 30.4)} months`;
  }
  slider.addEventListener("input", update);
  update();
  return el("div", { class: "graph" }, number, when, slider,
    el("div", { class: "ends note" }, el("span", {}, first === today ? "Today" : formatDay(first)), el("span", {}, "Maturity")));
}
