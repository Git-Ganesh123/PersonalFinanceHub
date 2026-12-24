// The panels that slide up: add, a share or ETF, and a term deposit.

import * as p from "./portfolio.js";
import * as live from "./live.js";
import { CURRENCY } from "./config.js";
import { $, el, icons, segments, calm } from "./dom.js";
import { chart } from "./chart.js";
import { formatMoney, formatPrice, formatUnits, formatDay, formatTime, formatPercent, formatPriceChange } from "./format.js";
import { now, shown, finish, unitWord, tone } from "./app.js";

const sheet = $("sheet");
let opened = 0; // rises with each sheet, so late answers for an old one are dropped

function showSheet(title, subtitle, content, { instant = false, focus } = {}) {
  opened++;
  const from = document.activeElement;
  opener = { id: from?.dataset?.focus, group: from?.closest?.(".cell")?.dataset.move };
  sheet.classList.toggle("instant", instant);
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
function resize(change) {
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

/* Fields */

let fieldCount = 0;
/** A labelled field. `read` turns its text into a value, or throws the message to show. */
function field(label, read, attrs = {}) {
  const id = `field-${++fieldCount}`;
  const caption = el("label", { for: id }, label);
  const error = el("p", { class: "error", id: `${id}-error`, hidden: true });
  const input = el("input", { id, type: "text", autocomplete: "off", spellcheck: "false", "aria-describedby": error.id, ...attrs });
  const setError = (message) => {
    error.textContent = message ?? "";
    error.hidden = !message;
    input.setAttribute("aria-invalid", String(Boolean(message)));
  };
  input.addEventListener("input", () => setError(null));
  return {
    input, error, caption,
    node: el("div", { class: "field" }, caption, input, error),
    peek() { try { return read(input.value); } catch { return null; } },
    check() {
      try {
        setError(null);
        return { value: read(input.value) };
      } catch (message) {
        setError(message);
        return null;
      }
    },
  };
}

const NUMBER = { inputmode: "decimal" };
const text = (message) => (value) => {
  if (!value.trim()) throw message;
  return value.trim();
};
const positive = (message) => (value) => {
  const n = p.parseNumber(value);
  if (!n) throw message;
  return n;
};

/** Checks every field, focuses the first with a problem, and returns the values or null. */
function readAll(...fields) {
  const checked = fields.map((f) => f.check());
  const bad = checked.indexOf(null);
  if (bad >= 0) {
    fields[bad].input.focus();
    return null;
  }
  return checked.map((c) => c.value);
}

function form(onsubmit, ...content) {
  let busy = false;
  return el("form", {
    novalidate: true,
    onsubmit: async (event) => {
      event.preventDefault();
      if (busy) return;
      busy = true;
      await onsubmit();
      busy = false;
    },
  }, ...content);
}

const submitRow = (caption, output) =>
  el("div", { class: "submit" },
    el("div", { class: "sum" }, el("span", { class: "note" }, caption), output),
    el("button", { class: "primary", type: "submit" }, "Add"));

const facts = (...pairs) =>
  el("dl", { class: "facts" }, pairs.filter(Boolean).map(([term, value, tint]) =>
    el("div", {}, el("dt", {}, term), el("dd", { class: tint ?? "" }, value))));

/* Company search: type a name, pick a match, get live prices. */

function companyField(kind, onpick) {
  const share = kind === "share";
  const list = el("ul", { class: "matches", role: "listbox", id: `matches-${++fieldCount}`, "aria-label": "Matches", hidden: true });
  const status = el("p", { class: "note", role: "status" });
  const name = field(share ? "Company or ticker" : "Fund or ticker", text(share ? "Enter the company name." : "Enter the fund name."),
    { role: "combobox", "aria-expanded": "false", "aria-controls": list.id, "aria-autocomplete": "list" });
  const box = el("div", { class: "with-extra" });
  name.input.replaceWith(box);
  box.append(name.input, list);
  name.node.append(status);

  let matches = [];
  let active = -1;
  let timer;
  let asked = 0;
  let picked = null;

  function close() {
    matches = [];
    active = -1;
    list.hidden = true;
    name.input.setAttribute("aria-expanded", "false");
    name.input.removeAttribute("aria-activedescendant");
  }
  function highlight(index) {
    active = index;
    [...list.children].forEach((li, i) => li.setAttribute("aria-selected", String(i === index)));
    if (index >= 0) name.input.setAttribute("aria-activedescendant", list.children[index].id);
  }
  function pick(match) {
    picked = match;
    asked++;
    name.input.value = match.name;
    name.input.dispatchEvent(new Event("change"));
    close();
    onpick(match, status);
  }
  async function look() {
    const query = name.input.value.trim();
    const mine = ++asked;
    if (query.length < 2) return close();
    try {
      const found = await live.search(query);
      if (mine !== asked) return;
      // Holdings of the chosen type first, and your own exchange before overseas ones.
      const home = (m) => (CURRENCY === "AUD" && m.symbol.endsWith(".AX") ? 0 : 1);
      matches = found.filter((m) => m.kind === kind).sort((a, b) => home(a) - home(b)).slice(0, 4);
      status.textContent = matches.length ? "" : "No live price match. You can still add it.";
    } catch (error) {
      if (mine !== asked) return;
      matches = [];
      status.textContent = `${live.explain(error)} You can still add it.`;
    }
    list.replaceChildren(...matches.map((m, i) =>
      el("li", { role: "option", id: `${list.id}-${i}`, "aria-selected": "false",
        onpointerdown: (event) => event.preventDefault(), onclick: () => pick(m) },
        el("span", { class: "name" }, m.name), el("span", { class: "note" }, m.symbol))));
    active = -1;
    list.hidden = !matches.length;
    name.input.setAttribute("aria-expanded", String(matches.length > 0));
  }

  name.input.addEventListener("input", () => {
    if (picked) {
      picked = null;
      onpick(null, status);
    }
    status.textContent = "";
    clearTimeout(timer);
    timer = setTimeout(look, 250);
  });
  name.input.addEventListener("blur", () => {
    clearTimeout(timer);
    asked++;
    close();
  });
  name.input.addEventListener("keydown", (event) => {
    if (list.hidden) return;
    if (event.key === "ArrowDown" || event.key === "ArrowUp") {
      event.preventDefault();
      const step = event.key === "ArrowDown" ? 1 : -1;
      highlight(active < 0 && step < 0 ? matches.length - 1 : (active + step + matches.length) % matches.length);
    } else if (event.key === "Enter" && active >= 0) {
      event.preventDefault();
      pick(matches[active]);
    } else if (event.key === "Escape") {
      event.preventDefault();
      event.stopPropagation();
      close();
    }
  });
  return name;
}

/* Add */

export function addSheet(kind = "share", options = {}) {
  const body = el("div");
  const forms = { share: () => holdingForm("share"), etf: () => holdingForm("etf"), deposit: depositForm };
  const kinds = el("div", { class: "kinds" });
  segments(kinds, "Type", [["share", "Share"], ["etf", "ETF"], ["deposit", "Term deposit"]], kind,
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
    looking = picked && look();
  });
  const units = field(kind === "share" ? "Number of shares" : "Number of units", positive("Enter a number above 0."), NUMBER);
  const price = field("Price you paid each", positive("Enter a price above 0."), NUMBER);
  const date = field("Date bought (optional)", (value) => {
    if (date.input.validity.badInput) throw "Enter the whole date, or clear it.";
    if (value > p.toDay()) throw "Choose today or an earlier day.";
    return value || null;
  }, { type: "date", max: p.toDay() });
  price.input.addEventListener("input", () => { filled = false; });
  date.input.addEventListener("change", () => {
    past = null;
    if (match) looking = look();
  });
  const cost = el("b", {}, formatMoney(0));

  /** Finds the price now and, for an earlier day, the price and exchange rate then. */
  async function look() {
    const mine = ++asked;
    const { symbol } = match;
    const day = date.peek();
    status.textContent = `${symbol} · finding the price…`;
    let found;
    try {
      found = quote ?? await live.latest(symbol);
    } catch (error) {
      if (mine !== asked) return;
      match = null;
      status.textContent = `${live.explain(error)} Add it anyway and keep its price up to date yourself.`;
      return;
    }
    const then = day && day < p.toDay() ? await live.closing(symbol, day).catch(() => null) : null;
    if (mine !== asked) return;
    quote = found;
    past = then;
    const foreign = found.currency !== CURRENCY;
    if (foreign) price.caption.textContent = `Price each (${found.currency})`;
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
    cost.textContent = formatMoney(p.purchaseCost(units.peek() ?? 0, price.peek() ?? 0, (past ?? quote)?.fx));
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
    const values = readAll(name, units, price, date);
    if (!values) return;
    const [n, u, paid, day] = values;
    const id = crypto.randomUUID();
    const linked = match && quote ? { symbol: match.symbol, ...quote, paidFx: (past ?? quote).fx } : {};
    await finish((s) => {
      const bought = p.buy(s, { id, kind, name: n, units: u, paid, date: day, ...linked });
      return linked.symbol ? p.applyQuotes(bought, new Map([[linked.symbol, quote]])) : bought;
    }, `${n} added`, (s) => p.removeTrade(s, id), kind);
  }, name.node, el("div", { class: "pair" }, units.node, price.node), date.node, submitRow("Total", cost));
  node.addEventListener("input", update);
  return node;
}

function depositForm() {
  const bank = field("Bank", text("Enter the bank name."));
  const amount = field("Amount", positive("Enter an amount above 0."), NUMBER);
  const months = field("Term in months", (value) => {
    const n = p.parseNumber(value);
    if (!Number.isInteger(n) || n < 1 || n > 600) throw "Enter whole months, such as 6.";
    return n;
  }, { inputmode: "numeric" });
  const rate = field("Interest, % a year", (value) => {
    const n = p.parseNumber(value.replace("%", ""));
    if (n === null || n > 100) throw "Enter a rate, such as 4.5.";
    return n;
  }, NUMBER);
  const start = field("Start date", (value) => {
    if (!/^\d{4}-\d\d-\d\d$/.test(value)) throw "Enter the start date.";
    return value;
  }, { type: "date" });
  start.input.value = p.toDay();
  const result = el("b", {}, formatMoney(0));

  const node = form(async () => {
    const values = readAll(bank, amount, rate, months, start);
    if (!values) return;
    const [b, a, r, m, s] = values;
    const id = crypto.randomUUID();
    await finish((all) => p.openDeposit(all, { id, bank: b, amount: a, rate: r, months: m, start: s }), `${b} added`,
      (all) => p.closeDeposit(all, id), "deposit");
  }, bank.node, el("div", { class: "pair" }, amount.node, rate.node),
    el("div", { class: "pair" }, months.node, start.node), submitRow("At maturity", result));
  node.addEventListener("input", () => {
    const [a, r, m, s] = [amount, rate, months, start].map((f) => f.peek());
    const draft = { amount: a ?? 0, rate: m && s ? r ?? 0 : 0, months: m ?? 0, start: s ?? p.toDay(), bank: "" };
    result.textContent = formatMoney(p.depositAtMaturity(p.openDeposit(p.EMPTY, draft).deposits[0]));
  });
  return node;
}

/* A share or ETF */

const RANGES = [["day", "Day"], ["week", "Week"], ["month", "Month"], ["year", "Year"], ["five", "5 years"]];
const SPAN = { day: "today", week: "this week", month: "this month", year: "this year", five: "in 5 years" };
let range = "day"; // the last one chosen, kept while the app is open

export function holdingSheet(id) {
  const h = now().holdings.find((item) => item.id === id);
  if (!h) return;
  const gain = p.holdingGain(h);
  const percent = h.cost ? ` (${formatPercent(gain / h.cost)})` : "";
  const word = unitWord(h, 2);

  const since = p.boughtOn(h);
  const subtitle = [h.symbol, since && `since ${formatDay(since)}`].filter(Boolean).join(" · ");

  showSheet(h.name, subtitle, [
    h.symbol ? priceGraph(h) : ownPrice(h),
    facts(
      ["Worth", shown(formatMoney(p.holdingValue(h)))],
      [word[0].toUpperCase() + word.slice(1), shown(formatUnits(h.units))],
      ["You paid", shown(formatMoney(h.cost))],
      [gain < 0 ? "Loss" : "Gain", shown(formatMoney(Math.abs(gain)) + percent), now().hidden ? "" : tone(gain)],
    ),
    sellForm(h, word),
  ]);
}

function priceGraph(h) {
  const number = el("p", { class: "price number" });
  const change = el("p", { class: "note number" });
  const plot = el("div", { class: "plot" });
  const picker = el("div", { class: "ranges" });
  const cache = new Map();
  let asked = 0;

  async function draw(next) {
    range = next;
    const mine = ++asked;
    const sheetNumber = opened;
    try {
      if (!cache.has(next)) {
        plot.classList.add("waiting");
        change.classList.add("waiting");
        cache.set(next, await live.history(h.symbol, next));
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
    const base = next === "day" ? previous ?? points[0][1] : points[0][1];
    const read = (point) => {
      const value = point ? point[1] : price;
      const diff = value - base;
      number.textContent = formatPrice(value, currency);
      change.className = `note number ${tone(diff)}`;
      const when = point ? formatTime(point[0], next) : SPAN[next];
      change.textContent = `${formatPriceChange(diff, currency)} (${formatPercent(diff / base)}) ${when}`;
    };
    read(null);
    const label = `${h.name} price ${SPAN[next]}: ${change.textContent}, now ${number.textContent}`;
    plot.classList.remove("waiting");
    plot.replaceChildren(chart({ points, base, up: price >= base, label, onpoint: read }));
  }

  segments(picker, "Graph range", RANGES, range, draw);
  number.textContent = formatPrice(h.price, h.currency);
  change.textContent = "Loading…";
  draw(range);
  return el("div", { class: "graph" }, number, change, plot, picker);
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

function sellForm(h, word) {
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
      units.input.dispatchEvent(new Event("input"));
      units.input.focus();
    },
  }, "All");
  return form(async () => {
    const values = readAll(units);
    if (!values) return;
    const [n] = values;
    const message = n === h.units ? `${h.name} sold` : `Sold ${shown(formatUnits(n))} ${h.name}`;
    const id = crypto.randomUUID();
    await finish((s) => p.sell(s, h.id, n, id), message, (s) => p.removeTrade(s, id));
  }, actionRow(units, "Sell", all));
}

function actionRow({ node, input, error }, label, extra) {
  const box = el("div", { class: "with-extra" });
  input.replaceWith(box);
  box.append(...[input, extra].filter(Boolean));
  return el("div", { class: "action" }, node, el("button", { class: "secondary", type: "submit" }, label), error);
}

/* A term deposit */

export function depositSheet(id) {
  const d = now().deposits.find((item) => item.id === id);
  if (!d) return;
  const matured = p.isMatured(d);
  showSheet(d.bank, d.rate ? `${d.rate}% a year` : "No interest rate set", [
    matured || !d.rate ? null : prediction(d),
    facts(
      ["You put in", shown(formatMoney(d.amount))],
      ["Total interest", shown(formatMoney(p.depositInterest(d)))],
      ["At maturity", shown(formatMoney(p.depositAtMaturity(d)))],
      [matured ? "Matured" : "Matures", formatDay(d.end)],
    ),
    el("button", { class: "secondary wide", type: "button",
      onclick: () => finish((s) => p.closeDeposit(s, d.id), `${d.bank} removed`, (s) => p.reopenDeposit(s, d)) },
      matured ? "Money withdrawn, remove it" : "Remove deposit"),
  ].filter(Boolean));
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
    number.textContent = shown(formatMoney(amount));
    const earned = shown(`+${formatMoney(amount - d.amount)}`);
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
