import * as p from "./portfolio.js";
import * as store from "./store.js";
import * as live from "./live.js";
import { $, el, icons, segments, glide, calm } from "./dom.js";
import { seal, rosette } from "./engraving.js";
import { formatMoney, formatPrice, formatUnits, formatDay, formatChange, formatPercent, formatShare, formatTime, formatStamp, moneyParts } from "./format.js";
import { plan, bigMoves, dueTopUp, answerTopUp, answerBonus, topUpQuestion } from "./reminders.js";
import { settingsSheet, updateSheet, lookForUpdate } from "./settings.js";
import { chart, spark } from "./chart.js";
import { nextQuestion } from "./asks.js";
import { openBackup } from "./backup.js";
import { checkInSheet } from "./checkin.js";
import { needSheet } from "./need.js";
import { CURRENCY } from "./config.js";
import { timeline, everything, sinceFirst } from "./timeline.js";
import { yearSheet } from "./files.js";
import { guide, guideOnce } from "./guide.js";
import { addSheet, holdingSheet, savingSheet, depositSheet, saleSheet, otherSheet, watchSheet, addWatchSheet, goalSheet, sheetError } from "./sheets.js";

const REFRESH = 5 * 60_000;
const HIDDEN = "•••••";

let state = p.EMPTY;
let view = "all"; // "all", or the one group that's open
const wide = matchMedia("(min-width: 860px)"); // the same width as the wide layout in style.css
let menu = null;
let menuKinds = "";
let events = new Map(); // dividends and splits for each ticker
const days = new Map(); // today's prices for each ticker, for the small graphs

export const now = () => state;
/** Swaps a number for dots while numbers are hidden. */
export const shown = (text) => (state.hidden ? HIDDEN : text);

/* Saving. The screen changes only once the change is safely on disk. */

let queue = Promise.resolve();
/** Resolves to true, or to false when nothing was saved. */
export function commit(change, message, undo) {
  queue = queue.then(async () => {
    const next = p.keepTotal(change(state));
    try {
      await store.save(next);
    } catch (error) {
      // A toast would sit behind an open sheet, so the sheet says it instead.
      if ($("sheet").open) sheetError(`That didn’t save. ${error}`);
      else toast(`That didn’t save. ${error}`);
      return false;
    }
    state = next;
    render();
    remind();
    if (message) toast(message, undo && (() => commit(undo)));
    return true;
  });
  return queue;
}

let toastTimer;
function toast(text, undo) {
  $("toast-text").textContent = text;
  $("toast-undo").hidden = !undo;
  $("toast-undo").onclick = () => {
    hideToast();
    undo();
  };
  $("toast").classList.add("show");
  clearTimeout(toastTimer);
  toastTimer = setTimeout(hideToast, 7000);
}
// It waits while someone is reaching for Undo.
for (const type of ["pointerenter", "focusin"]) $("toast").addEventListener(type, () => clearTimeout(toastTimer));
for (const type of ["pointerleave", "focusout"]) {
  $("toast").addEventListener(type, () => {
    clearTimeout(toastTimer);
    toastTimer = setTimeout(hideToast, 3000);
  });
}
const hideToast = () => $("toast").classList.remove("show");

/* The hub */

function render() {
  const totals = p.totals(state);
  const kinds = p.KINDS.filter(({ id }) => p.itemsOf(state, id).length > 0);
  const sales = p.salesOf(state);
  if (view === "watch" ? !state.watch.length : view === "sales" ? !sales.length : !kinds.some(({ id }) => id === view)) view = "all";

  const { main, cents } = moneyParts(totals.all);
  $("total-number").replaceChildren(...(state.hidden ? [HIDDEN] : [main, el("span", { class: "cents" }, cents)]));
  $("total-number").style.setProperty("--chars", Math.max(8, main.length + cents.length));

  const change = p.changeToday(state);
  // The line keeps its place while empty, so nothing below it moves.
  $("today").hidden = !state.holdings.some((h) => h.symbol && h.units);
  $("today").className = `today ${tone(change)}`;
  $("today").textContent = change === null || state.hidden ? "" : `${formatChange(change)} today`;

  setIcon($("hide"), state.hidden ? icons.eyeOff() : icons.eye(), state.hidden ? "Show numbers" : "Hide numbers");
  const dark = isDark();
  setIcon($("theme"), dark ? icons.sun() : icons.moon(), dark ? "Use light mode" : "Use dark mode");

  $("need").hidden = !kinds.length;
  $("refresh").hidden = !tickers().length && !p.currenciesOf(state).length;
  renderOverTime();
  renderMix(kinds, totals);

  const first = (kinds.length || sales.length) && document.querySelector(".empty");
  const focused = document.activeElement?.dataset?.focus;
  glide($("cells"), () =>
    $("cells").replaceChildren(...questions(), ...moversCell(), ...kinds.map((k) => cell(k, totals[k.id])),
      ...(kinds.length || sales.length ? [] : [empty()]),
      ...(kinds.length || state.watch.length ? [watchCell()] : []),
      ...(sales.length ? [salesCell(sales)] : []),
      ...(kinds.length < p.KINDS.length ? [el("div", { class: `adds ${kinds.length === 1 ? "roomy" : ""}` }, p.KINDS.filter((k) => !kinds.includes(k)).map(addCell))] : [])));
  const groups = $("cells").querySelectorAll(":scope > .group");
  groups.forEach((node, i) => node.classList.toggle("alone", groups.length % 2 === 1 && i === (state.watch.length ? groups.length - 1 : 0)));
  if (focused) document.querySelector(`[data-focus="${focused}"]`)?.focus({ preventScroll: true });

  $("dock").hidden = !kinds.length && !sales.length;
  renderMenu(kinds);
  // The first investment ever added brings the menu with it.
  if (first) [...$("cells").children, $("menu"), $("add")].forEach((node) => arrive(node));
}

function arrive(node, delay = 0) {
  const from = calm() ? { opacity: 0 } : { opacity: 0, transform: "translateY(8px)" };
  node.animate([from, {}], { duration: 300, delay, easing: "cubic-bezier(0.23, 1, 0.32, 1)", fill: "backwards" });
}

export const tone = (n) => (n > 0 ? "up" : n < 0 ? "down" : "");

function setIcon(button, icon, label) {
  button.replaceChildren(icon);
  button.setAttribute("aria-label", label);
  button.title = label;
}

/** The menu lists only what you hold, and the profit and loss cell isn't in it. */
function renderMenu(kinds) {
  $("menu").hidden = !kinds.length;
  const signature = kinds.map((k) => k.id).join();
  if (signature === menuKinds) return;
  menuKinds = signature;
  menu = segments($("menu"), "Show", [["all", "All"], ...kinds.map((k) => [k.id, k.short])], ["sales", "watch"].includes(view) ? "all" : view, show);
}

/** With room to spare, every group is open until you pick one. */
const isOpen = (id) => view === id || (view === "all" && wide.matches);

/** Opens one group and closes the others, keeping the menu and the cells in step. */
function show(id) {
  view = id;
  if (menuKinds) menu.select(["sales", "watch"].includes(id) ? "all" : id);
  for (const head of document.querySelectorAll(".cell-head")) {
    head.setAttribute("aria-expanded", String(isOpen(head.dataset.focus)));
  }
}

function empty() {
  return el("div", { class: "empty" },
    el("p", {}, "Add the first thing you own. You can add as many as you like."));
}

/** A quiet way in for each kind you don't hold yet. */
const addCell = ({ id, add }) =>
  el("button", { class: "cell add-cell", type: "button", "data-move": id, "data-focus": id, onclick: () => addSheet(id) },
    seal(id), icons.add(), el("span", {}, add));

/** What moved most today. With one mover the line under the total already says it. */
function moversCell() {
  const found = p.movers(state);
  if (found.length < 2) return [];
  return [el("section", { class: "cell movers", "data-move": "movers" },
    el("h2", {}, "Today’s movers"),
    el("div", { class: "movers-row" }, found.map(({ item, ratio, change }) =>
      el("button", { class: "mover", type: "button", title: item.name, "data-focus": `mover-${item.id}`, onclick: () => (change === null ? watchSheet : holdingSheet)(item.id) },
        el("span", { class: "name" }, item.name),
        el("span", { class: `number ${tone(ratio)}` }, formatPercent(ratio)),
        el("span", { class: "note number" }, change === null ? el("span", { class: "words" }, "Watching") : state.hidden ? "" : formatChange(change))))))];
}

/** Shares you follow but don't own. */
function watchCell() {
  if (!state.watch.length) {
    return el("section", { class: "cell invite", "data-move": "watch" },
      el("h2", {}, "Watchlist"),
      el("p", { class: "note" }, "Follow something before you buy it."),
      el("button", { class: "secondary", type: "button", "data-focus": "watch", onclick: addWatchSheet }, "Watch one"));
  }
  const rows = state.watch.map((w) => {
    const ratio = w.previous ? w.price / w.previous - 1 : 0;
    return row(w, w.name, formatPrice(w.price, w.currency), w.symbol, formatPercent(ratio), tone(ratio), () => watchSheet(w.id), "", true);
  });
  const more = el("button", { class: "item more", type: "button", onclick: addWatchSheet }, "Watch another");
  return group("watch", "Watchlist", null, "", [...rows, more]);
}

/* Shares and ETFs over time */

const SPANS = { day: "today", week: "in the past week", month: "in the past month", year: "in the past year", five: "in the past 5 years", all: "since the start" };
let span = "month";
let spanMenu = null;
let drawn = ""; // what the graph shows now, so it's only redrawn when that changes
const pasts = new Map();

/**
 * What the graph can show, as [id, words, why not]: shares and ETFs together or
 * apart, and everything. What it can't show yet is listed too, with the reason.
 */
function lines() {
  const has = (kind) => state.holdings.some((h) => h.kind === kind && h.symbol && h.units);
  const [share, etf, coins] = [has("share"), has("etf"), has("crypto")];
  const other = state.savings.length || state.deposits.length || state.others.length || (coins && (share || etf)) || state.holdings.some((h) => !h.symbol && h.units);
  const kept = (other || Object.keys(state.earlier).length) && Object.keys(p.pastTotals(state)).some((day) => day < p.toDay());
  return [
    share && etf && ["shares", "your shares and ETFs"],
    ["share", "your shares", !share && "none yet"],
    ["etf", "your ETFs", !etf && "none yet"],
    coins && ["crypto", "your crypto"],
    ["all", "everything you own", !kept && (other ? "from tomorrow" : "add something else")],
  ].filter(Boolean);
}

const which = el("select", { "aria-label": "What the graph shows", onchange: () => commit((s) => ({ ...s, graph: which.value })) });
const whichWords = el("span", { "aria-hidden": "true" }); // a select is as wide as its longest choice, so this sets the width instead
$("over-time-which").append(whichWords, which, icons.chevron());

/** Comes in after the rest of the page, because shares need past prices for everything you hold. */
async function renderOverTime() {
  const all = lines();
  const choices = all.filter(([, , why]) => !why);
  $("over-time").hidden = !choices.length;
  if (!choices.length) return;
  spanMenu ??= segments($("over-time-ranges"), "Graph range",
    [["day", "Day"], ["week", "Week"], ["month", "Month"], ["year", "Year"], ["five", "5Y"], ["all", "All"]], span, (id) => { span = id; renderOverTime(); });
  const [shows, what] = choices.find(([id]) => id === state.graph) ?? choices[0];
  if (which.dataset.has !== all.join()) {
    which.dataset.has = all.join();
    which.replaceChildren(...all.map(([id, words, why]) => el("option", { value: id, disabled: Boolean(why) }, why ? `${words} (${why})` : words)));
  }
  which.value = shows;
  whichWords.textContent = what;

  const range = span;
  const line = shows === "all" ? everything(p.pastTotals(state), p.totals(state).all, range) : await sharesLine(range, shows);
  if (range !== span || shows !== which.value || line === undefined) return;
  const next = JSON.stringify([what, range, state.hidden, line]);
  if (next === drawn) return;
  drawn = next;
  const plot = $("over-time-plot");
  if (!line) {
    $("over-time-name").textContent = "";
    $("over-time-value").textContent = "";
    return plot.replaceChildren(el("p", { class: "note plot-empty" }, live.explain("offline")));
  }
  const { points, from, marks, since } = line;
  // Today counts from yesterday's close, like the line under the total.
  const gain = (shows !== "all" && range === "day" && !since && p.changeToday({ ...state, holdings: ofKind(shows) })) || line.gain;
  const when = since ? `since ${formatTime(since, ["five", "all"].includes(range) ? range : "month")}` : SPANS[range];
  const read = (point) => {
    const early = point && point[0] < points[from][0];
    const traded = point && marks.filter(({ index }) => points[index] === point).map(({ text }) => `, ${text}`).join("");
    const detail = shows === "all" && !["five", "all"].includes(range) ? "month" : range;
    $("over-time-name").textContent = point ? `${formatTime(point[0], detail)}${early ? ", before you bought" : traded}` : `Change ${when}`;
    // A change in everything includes money you put in, so it isn't coloured as a gain.
    $("over-time-value").className = `number ${point || state.hidden || shows === "all" ? "" : tone(gain)}`;
    $("over-time-value").textContent = shown(point ? formatMoney(point[1]) : formatChange(gain));
  };
  read(null);
  const label = `Value of ${what}. Change ${when}: ${$("over-time-value").textContent}`;
  const picture = chart({ points, from, marks: [...new Set(marks.map(({ index }) => index))], up: gain >= 0, id: "over-time-fade", onpoint: read, label });
  picture.classList.toggle("plain", shows === "all");
  plot.replaceChildren(picture);
}

const ofKind = (shows) => state.holdings.filter((h) => h.symbol && (shows === "shares" ? h.kind !== "crypto" : h.kind === shows));

/** Resolves to null when no prices answered, and to undefined when another line was chosen meanwhile. */
async function sharesLine(range, shows) {
  const holdings = state.holdings.filter((h) => h.symbol);
  const symbols = [...new Set(holdings.map((h) => h.symbol))].sort();
  const key = `${range} ${symbols}`;
  const plot = $("over-time-plot");
  if (!pasts.has(key)) plot.classList.add("waiting");
  if (!pasts.has(key) || Date.now() - pasts.get(key).asked > REFRESH) pasts.set(key, { asked: Date.now(), quotes: live.historyAll(symbols, range === "all" ? "max" : range) });
  const quotes = await pasts.get(key).quotes;
  if (range !== span || which.value !== shows) return undefined;
  plot.classList.remove("waiting");
  const mine = ofKind(shows);
  const line = timeline(mine, range === "all" ? sinceFirst(mine, quotes) : quotes);
  if (!line) pasts.delete(key); // so the next refresh asks again
  return line;
}

/** How the total is split and how far it is towards your goal, in one bar. */
function renderMix(kinds, totals) {
  const parts = kinds.filter((k) => totals[k.id] > 0);
  $("mix").hidden = !parts.length;
  if ($("mix").hidden) return $("mix").replaceChildren();
  const { goal } = state;
  const reached = goal && totals.all >= goal;
  const ask = el("button", { class: "goal", type: "button", "data-focus": "goal", onclick: goalSheet },
    goal ? ["Goal ", el("span", { class: "number" }, shown(moneyParts(goal).main)),
      el("span", { class: "goal-far" }, state.hidden ? "" : reached ? "Reached" : `${formatShare(Math.max(Math.floor((totals.all / goal) * 100) / 100, 0))} there`)]
      : "Set a goal");
  if (state.hidden || (parts.length < 2 && !goal)) return $("mix").replaceChildren(ask);
  // A loan can leave Other below zero. It's left out of the split, and shrinks how far the bar reaches.
  const whole = parts.reduce((sum, { id }) => sum + totals[id], 0);
  const far = goal && !reached ? Math.max(totals.all / goal, 0) : 1;
  const bar = parts.map(({ id }) => {
    const part = el("span", { "data-kind": id });
    part.style.flexGrow = (totals[id] / whole) * far;
    return part;
  });
  if (goal && !reached) {
    const rest = el("span", { class: "rest" });
    rest.style.flexGrow = 1 - far;
    bar.push(rest);
  }
  $("mix").replaceChildren(...[
    goal ? ask : null,
    el("div", { class: "mix-bar", "aria-hidden": "true" }, bar),
    parts.length < 2 ? null : el("ul", {}, parts.map(({ id, label }) =>
      el("li", {}, el("span", { class: "mix-dot", "data-kind": id }), label, el("span", { class: "number" }, formatShare(totals[id] / whole))))),
    goal ? null : ask,
  ].filter(Boolean));
}

const ROWS = { share: holdingRow, etf: holdingRow, crypto: holdingRow, saving: savingRow, deposit: depositRow, other: otherRow };
const cell = ({ id, label }, total) =>
  group(id, label, seal(id), el("span", { class: "number" }, shown(formatMoney(total))), p.itemsOf(state, id).map(ROWS[id]));

/** What you've sold. It sits apart because it isn't part of the total. */
function salesCell(sales) {
  const sum = (list) => list.reduce((total, s) => total + s.gain, 0);
  const [up, down, paid] = [sum(sales.filter((s) => s.gain > 0)), sum(sales.filter((s) => s.gain < 0)), p.pastDividends(state)];
  const net = up + down + paid;
  const parts = [up && `Profits ${formatMoney(up)}`, down && `Losses ${formatMoney(-down)}`, paid && `Dividends ${formatMoney(paid)}`].filter(Boolean);
  const both = parts.length > 1 && !state.hidden
    ? [el("p", { class: "split note number" }, parts.map((part) => el("span", {}, part)))] : [];
  return group("sales", "Profit and loss", null, el("span", { class: `number ${state.hidden ? "" : tone(net)}` }, shown(formatChange(net))),
    [...both, ...sales.map(saleRow),
      el("button", { class: "item more", type: "button", "data-focus": "year", onclick: () => yearSheet() }, "See it by financial year")]);
}

function group(id, label, mark, number, rows) {
  return el("section", { class: "cell group", "data-move": id },
    el("h2", {},
      el("button", {
        class: "cell-head", type: "button", "data-focus": id,
        "aria-expanded": String(isOpen(id)), "aria-controls": `items-${id}`,
        onclick: () => show(view === id ? "all" : id),
      }, mark, el("span", {}, label), icons.chevron(), number)),
    el("div", { class: "fold", id: `items-${id}` }, el("div", { class: "fold-inner" }, el("div", { class: "items" }, rows))));
}

function row(item, name, value, note, side, sideTone, onclick, valueTone = "", open = false) {
  const today = days.get(item.symbol);
  return el("button", { class: `item ${today ? "drawn" : ""}`, type: "button", title: name, "data-focus": item.id, "data-move": item.id, onclick },
    el("span", { class: "name" }, name), today ? spark(today, item.previous ?? today[0][1]) : null,
    el("span", { class: `number ${valueTone}` }, open ? value : shown(value)),
    el("span", { class: "note" }, note), el("span", { class: `note number ${sideTone}` }, side));
}

export const unitWord = (h, n = h.units) => ({ share: "share", crypto: "coin" }[h.kind] ?? "unit") + (n === 1 ? "" : "s");

function holdingRow(h) {
  const gain = state.hidden ? 0 : p.holdingGain(h);
  const units = state.hidden ? "" : `${formatUnits(h.units)} ${unitWord(h)}`;
  return row(h, h.name, formatMoney(p.holdingValue(h)), units, gain ? formatChange(gain) : "", tone(gain), () => holdingSheet(h.id));
}

function depositRow(d) {
  const when = `${p.isMatured(d) ? "Matured" : "Matures"} ${formatDay(d.end)}`;
  return row(d, d.bank, formatMoney(p.homeValue(d, p.depositValue(d))), when, d.rate ? `${d.rate}%` : "", "", () => depositSheet(d.id));
}

function savingRow(a) {
  return row(a, a.bank, formatMoney(p.homeValue(a, a.amount)), a.account, a.rate ? `${a.rate}%` : "", "", () => savingSheet(a.id));
}

function otherRow(item) {
  const type = p.otherName(item);
  return row(item, item.name || type, formatMoney(p.otherValue(item)), item.name ? type : `Updated ${formatDay(item.day)}`, "", "", () => otherSheet(item.id));
}

function saleRow(s) {
  const mood = state.hidden ? "" : tone(s.gain);
  const percent = s.cost && !state.hidden ? formatPercent(s.gain / s.cost) : "";
  return row(s, s.holding.name, formatChange(s.gain), `Sold ${formatDay(s.date)}`, percent, mood, () => saleSheet(s.id), mood);
}

/** Makes the change, then closes the sheet and opens the group it belongs to. A failed save leaves the sheet as it was. */
export async function finish(change, message, undo, kind) {
  const mine = $("sheet").firstChild;
  if (!(await commit(change, message, undo))) return;
  if ($("sheet").firstChild === mine) $("sheet").close(); // another may have opened during a slow save
  $("cells").getBoundingClientRect(); // settles the new cell first, so it unfolds rather than snaps
  show(wide.matches ? "all" : kind ?? view);
  const cell = kind && document.querySelector(`[data-move="${kind}"]`);
  setTimeout(() => cell?.scrollIntoView({ block: "nearest", behavior: calm() ? "auto" : "smooth" }), 360); // once it has unfolded
}

/* Theme: follows the computer until you pick one. */

const systemDark = matchMedia("(prefers-color-scheme: dark)");
const isDark = () => (state.theme ? state.theme === "dark" : systemDark.matches);

function applyTheme() {
  const root = document.documentElement;
  // Every color would fade at its own speed, so transitions sit this one out.
  root.classList.add("still");
  root.dataset.theme = state.theme ?? "";
  store.setWindowTheme(state.theme);
  root.getBoundingClientRect();
  requestAnimationFrame(() => requestAnimationFrame(() => root.classList.remove("still")));
}

/* Notifications */

/** Whether prices are worth asking for while the window is closed. */
const watching = () => Boolean(state.alerts.moves) || p.awaiting(state);

let planned = "[]";
/** Hands the computer the reminders to come, whenever they've changed. */
async function remind() {
  if (!store.native) return;
  store.stayOpen(watching()).catch(() => {});
  const reminders = plan(state);
  const text = JSON.stringify(reminders);
  if (text === planned) return;
  planned = text;
  await store.planReminders(reminders).catch(() => { planned = ""; }); // tried again on the next change
}

async function tellMoves() {
  const moves = store.native ? bigMoves(state) : [];
  if (!moves.length) return;
  const today = p.toDay();
  const told = {};
  for (const { symbol, ...notice } of moves) {
    if (await store.notify(notice).then(() => true, () => false)) told[symbol] = today;
  }
  await commit((s) => ({ ...s, told: { ...Object.fromEntries(Object.entries(s.told).filter(([, d]) => d === today)), ...told } }));
}

/** Says once that a price got to where you were waiting for it. The hub asks nothing, but keeps it in view until you've seen it. */
async function tellTargets() {
  const found = p.reached(state);
  if (!found.length || !(await commit((s) => p.markReached(s, found.map(({ id }) => id))))) return;
  if (!store.native) return;
  for (const { id, name, currency, target } of found) {
    await store.notify({ id: `target:${id}:${p.toDay()}`, kind: "move", title: `${name} reached ${formatPrice(target.price, currency)}`, body: "Want to see the graph?" }).catch(() => {});
  }
}

/** One click settles a top-up, from a notification or from the hub. */
async function settle(id, answer) {
  const before = state.savings.find((a) => a.id === id);
  if (!before?.topUp) return;
  const added = answer === "yes" && before.topUp.amount;
  const said = added ? `${formatMoney(added, before.currency)} added to ${before.account}`
    : { yes: "Done. Now type the new balance", no: "I’ll ask again tomorrow", skip: "Skipped until the next one" }[answer];
  await commit((s) => answerTopUp(s, id, answer), state.hidden && added ? `${before.account} updated` : said, (s) => p.restore(s, "savings", before));
  if (answer === "yes" && !added) savingSheet(id);
}

/** Acts on whatever was chosen on notifications, including the one that started the app. */
async function takeAnswers() {
  if (!store.native) return;
  for (const { id, action } of await store.takeAnswers().catch(() => [])) {
    const [kind, item, day] = id.split(":");
    const account = kind.startsWith("topup") && state.savings.find((a) => a.id === item);
    // The hub may have been answered first, and a yes must never count twice.
    if (account && action !== "open" && day > (account.topUp?.answered ?? "")) await settle(item, action);
    else if (action === "open" && kind === "deposit") depositSheet(item);
    else if (action === "open" && kind === "checkin") checkInSheet(events);
    else if (action === "open" && kind === "bonus") savingSheet(item);
    else if (action === "yes" && kind === "bonus") await commit((s) => answerBonus(s, item, "yes", day), "Bonus done for the month");
    else if (action === "open" && kind === "move") holdingSheet(item);
    else if (kind === "target" && [...state.holdings, ...state.watch].some((one) => one.id === item)) {
      await commit((s) => p.setTarget(s, item, null));
      if (action === "open") (state.watch.some((w) => w.id === item) ? watchSheet : holdingSheet)(item);
    }
  }
}
window.addEventListener("answer", takeAnswers);

/** The same question as the notification, for when that was missed, and at most one of the others. */
function questions() {
  const other = nextQuestion(events);
  return [...topUpQuestions(), ...(other ? [other] : [])];
}

function topUpQuestions() {
  return state.savings.filter((a) => dueTopUp(a)).map((a) =>
    el("section", { class: "cell ask", "data-move": `ask-${a.id}` },
      el("p", {}, topUpQuestion(a.account, state.hidden ? null : a.topUp.amount, a.currency)),
      el("div", { class: "answers" },
        el("button", { class: "primary", type: "button", onclick: () => settle(a.id, "yes") }, "Yes"),
        el("button", { class: "secondary", type: "button", onclick: () => settle(a.id, "no") }, "No"),
        el("button", { class: "secondary skip", type: "button", onclick: () => settle(a.id, "skip") }, "Skip this one"))));
}

/* Prices */

const tickers = () => [...new Set([...state.holdings.filter((h) => h.symbol && h.units), ...state.watch].map((h) => h.symbol))];

let refreshed = 0;
let refreshing = null;
/** Every few minutes by itself, or right away when asked. Resolves to the prices that arrived. */
function refresh(asked = false) {
  if (refreshing) return refreshing;
  const symbols = tickers();
  if ((!symbols.length && !p.currenciesOf(state).length) || (!asked && ((document.hidden && !watching()) || Date.now() - refreshed < REFRESH - 1000))) return null;
  refreshing = getPrices(symbols).finally(() => { refreshing = null; });
  return refreshing;
}

async function getPrices(symbols) {
  refreshed = Date.now();
  const [quotes, rates] = await Promise.all([live.latestAll(symbols), live.rateAll(p.currenciesOf(state))]);
  await refreshEvents(quotes);
  for (const [symbol, quote] of quotes) quotes.set(symbol, p.evenQuote(quote, events.get(symbol)?.splits));
  // Redrawing cuts off anything mid-move, so new prices wait for it.
  const moving = $("cells").getAnimations({ subtree: true });
  await Promise.allSettled(moving.map((animation) => animation.finished));
  for (const [symbol, { points }] of quotes) if (points.length > 1) days.set(symbol, points);
  if (!quotes.size) {
    if (rates.size) await commit((s) => p.applyRates(s, rates));
    if (symbols.length || !rates.size) refreshed = 0;
    return quotes;
  }
  pasts.clear(); // so the graph asks again too
  if (!await commit((s) => p.applyRates(p.applySplits(p.applyQuotes(s, quotes), events), rates))) return null;
  await tellMoves();
  await tellTargets();
  await keepTaxPrices();
  return quotes;
}

/** The refresh button. It says how recent the prices are, since a closed market has nothing newer to give. */
async function refreshNow() {
  const button = $("refresh");
  if (button.classList.contains("busy")) return;
  button.classList.add("busy");
  const wanted = tickers().length;
  const [quotes] = await Promise.all([refresh(true), new Promise((done) => setTimeout(done, 700))]); // long enough to see
  button.classList.remove("busy");
  if (!quotes) return; // the save failed, and said so
  if (!quotes.size) return toast(!wanted && refreshed ? "Exchange rates updated." : live.explain("offline"));
  const latest = formatStamp(Math.max(...[...quotes.values()].map(({ at }) => at)));
  toast(quotes.size < wanted ? `${quotes.size} of ${wanted} prices updated. The rest didn’t answer.` : `Prices updated. The latest is from ${latest}.`);
}

let eventsDay = "";
/** Dividends and splits are asked for once a day, and again when a price jumps enough to be a split. */
async function refreshEvents(quotes) {
  const jumped = (h) => {
    const price = quotes.get(h.symbol)?.price;
    return price && Math.abs(Math.log(price / h.price)) > 0.35;
  };
  const fresh = eventsDay === p.toDay();
  const recent = p.addDays(p.toDay(), -120); // something just sold may still pay a dividend
  const wanted = state.holdings.filter((h) => h.symbol && h.kind !== "crypto" && (h.units || h.trades.some((t) => t.units < 0 && t.date > recent))
    && (!fresh || !events.has(h.symbol) || jumped(h)));
  if (!wanted.length) return;
  events = new Map([...events, ...await live.eventsAll([...new Set(wanted.map((h) => h.symbol))])]);
  eventsDay = p.toDay();
}

/** Once, just after 30 June 2027: saves what each holding was worth when the tax rules changed. */
async function keepTaxPrices() {
  if (CURRENCY !== "AUD") return;
  for (const h of p.needTaxPrice(state)) {
    const found = await live.closing(h.symbol, p.TAX_DAY).catch(() => null);
    if (found) await commit((s) => p.setTaxPrice(s, h.id, found));
  }
}

/* Start */

store.seeThrough.then((on) => document.documentElement.classList.toggle("see-through", on));
document.documentElement.classList.toggle("windows", store.onWindows);
$("add").append(icons.add());
$("hub").before(rosette());
setIcon($("settings"), icons.settings(), "Settings");
setIcon($("refresh"), icons.refresh(), "Refresh prices");
setIcon($("help"), icons.help(), "How to use Finance Hub");
$("refresh").onclick = refreshNow;
$("need").onclick = needSheet;
$("help").onclick = () => guide();
$("settings").onclick = () => settingsSheet();
$("update").onclick = () => updateSheet();
$("add").onclick = () => addSheet(p.KINDS.some((k) => k.id === view) ? view : undefined);
$("hide").onclick = () => commit((s) => ({ ...s, hidden: !s.hidden }));
$("theme").onclick = async () => {
  if (await commit((s) => ({ ...s, theme: isDark() ? "light" : "dark" }))) applyTheme();
};
systemDark.addEventListener("change", () => { applyTheme(); render(); });
wide.addEventListener("change", () => show(view));
$("retry").onclick = start;
$("use-backup").onclick = () => openBackup({ stuck: true, done: start });
document.addEventListener("keydown", (event) => {
  if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "n" && !$("sheet").open && !$("hub").hidden) {
    event.preventDefault();
    addSheet(p.KINDS.some((k) => k.id === view) ? view : undefined, { instant: true });
  }
});

document.addEventListener("keydown", (event) => {
  if (!(event.metaKey || event.ctrlKey) || event.key.toLowerCase() !== "r") return;
  event.preventDefault(); // or the page itself would reload
  if (!$("sheet").open && !$("refresh").hidden) refreshNow();
});

// Deposits can mature, and prices go stale, while the window sits open.
let day = p.toDay();
function wake() {
  if (day !== p.toDay()) {
    day = p.toDay();
    render();
    remind();
  }
  keepToday();
  refresh();
}
/** Prices save the total as they arrive. This covers days when nothing else changes. */
const keepToday = () => { if (p.keepTotal(state) !== state) commit((s) => s); };
window.addEventListener("focus", wake);
setInterval(wake, 60_000);
setInterval(() => store.native && lookForUpdate(), 6 * 3_600_000);

async function start() {
  try {
    state = p.upgrade((await store.load()) ?? p.EMPTY);
  } catch (error) {
    $("problem-text").textContent = String(error);
    $("problem").hidden = false;
    for (const id of ["refresh", "help", "settings", "hide", "theme", "hub", "dock"]) $(id).hidden = true;
    return;
  }
  $("problem").hidden = true;
  for (const id of ["help", "settings", "hide", "theme", "hub"]) $(id).hidden = false;
  applyTheme();
  render();
  enter();
  keepToday();
  refresh();
  remind();
  if (store.native) lookForUpdate();
  takeAnswers();
  guideOnce();
}

/** Once per launch: the total arrives, then the cells. */
function enter() {
  [document.querySelector(".total"), ...$("cells").children].forEach((node, i) => arrive(node, i * 100));
}
start();
