import * as p from "./portfolio.js";
import * as store from "./store.js";
import * as live from "./live.js";
import { $, el, icons, segments, glide, calm } from "./dom.js";
import { seal, rosette } from "./engraving.js";
import { formatMoney, formatUnits, formatDay, formatChange, formatPercent, formatShare, moneyParts } from "./format.js";
import { plan, bigMoves, dueTopUp, answerTopUp, topUpQuestion } from "./reminders.js";
import { settingsSheet, updateSheet, lookForUpdate } from "./settings.js";
import { guide, guideOnce } from "./guide.js";
import { followKeyboard } from "./keyboard.js";
import { addSheet, holdingSheet, savingSheet, depositSheet, saleSheet, sheetError } from "./sheets.js";

const REFRESH = 5 * 60_000;
const HIDDEN = "•••••";

let state = p.EMPTY;
let view = "all"; // "all", or the one group that's open
const wide = matchMedia("(min-width: 860px)"); // the same width as the wide layout in style.css
let menu = null;
let menuKinds = "";

export const now = () => state;
/** Swaps a number for dots while numbers are hidden. */
export const shown = (text) => (state.hidden ? HIDDEN : text);

/* Saving. The screen changes only once the change is safely on disk. */

let queue = Promise.resolve();
/** Resolves to true, or to false when nothing was saved. */
export function commit(change, message, undo) {
  queue = queue.then(async () => {
    const next = change(state);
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
  if (view === "sales" ? !sales.length : !kinds.some(({ id }) => id === view)) view = "all";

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

  renderMix(kinds, totals);

  const first = (kinds.length || sales.length) && document.querySelector(".empty");
  const focused = document.activeElement?.dataset?.focus;
  glide($("cells"), () =>
    $("cells").replaceChildren(...questions(), ...kinds.map((k) => cell(k, totals[k.id])),
      ...(kinds.length || sales.length ? [] : [empty()]),
      ...p.KINDS.filter((k) => !kinds.includes(k)).map(addCell),
      ...(sales.length ? [salesCell(sales)] : [])));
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
  menu = segments($("menu"), "Show", [["all", "All"], ...kinds.map((k) => [k.id, k.short])], view === "sales" ? "all" : view, show);
}

/** With room to spare, every group is open until you pick one. */
const isOpen = (id) => view === id || (view === "all" && wide.matches);

/** Opens one group and closes the others, keeping the menu and the cells in step. */
function show(id) {
  view = id;
  if (menuKinds) menu.select(id === "sales" ? "all" : id);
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
    icons.add(), el("span", {}, add));

/** How the total is split, shown where there's room for it. */
function renderMix(kinds, totals) {
  const parts = kinds.filter((k) => totals[k.id] > 0);
  $("mix").hidden = state.hidden || parts.length < 2;
  if ($("mix").hidden) return $("mix").replaceChildren();
  const bar = parts.map(({ id }) => {
    const part = el("span", { "data-kind": id });
    part.style.flexGrow = totals[id] / totals.all;
    return part;
  });
  $("mix").replaceChildren(
    el("div", { class: "mix-bar", "aria-hidden": "true" }, bar),
    el("ul", {}, parts.map(({ id, label }) =>
      el("li", {}, el("span", { class: "mix-dot", "data-kind": id }), label, el("span", { class: "number" }, formatShare(totals[id] / totals.all))))));
}

const ROWS = { share: holdingRow, etf: holdingRow, saving: savingRow, deposit: depositRow };
const cell = ({ id, label }, total) =>
  group(id, label, seal(id), el("span", { class: "number" }, shown(formatMoney(total))), p.itemsOf(state, id).map(ROWS[id]));

/** What you've sold. It sits apart because it isn't part of the total. */
function salesCell(sales) {
  const sum = (list) => list.reduce((total, s) => total + s.gain, 0);
  const [net, up, down] = [sum(sales), sum(sales.filter((s) => s.gain > 0)), sum(sales.filter((s) => s.gain < 0))];
  const both = up && down && !state.hidden
    ? [el("p", { class: "split note number" }, el("span", {}, `Profits ${formatMoney(up)}`), el("span", {}, `Losses ${formatMoney(-down)}`))] : [];
  return group("sales", "Profit and loss", null, el("span", { class: `number ${state.hidden ? "" : tone(net)}` }, shown(formatChange(net))),
    [...both, ...sales.map(saleRow)]);
}

function group(id, label, mark, number, rows) {
  return el("section", { class: "cell", "data-move": id },
    el("h2", {},
      el("button", {
        class: "cell-head", type: "button", "data-focus": id,
        "aria-expanded": String(isOpen(id)), "aria-controls": `items-${id}`,
        onclick: () => show(view === id ? "all" : id),
      }, mark, el("span", {}, label), icons.chevron(), number)),
    el("div", { class: "fold", id: `items-${id}` }, el("div", { class: "fold-inner" }, el("div", { class: "items" }, rows))));
}

function row(item, name, value, note, side, sideTone, onclick, valueTone = "") {
  return el("button", { class: "item", type: "button", title: name, "data-focus": item.id, "data-move": item.id, onclick },
    el("span", { class: "name" }, name), el("span", { class: `number ${valueTone}` }, shown(value)),
    el("span", { class: "note" }, note), el("span", { class: `note number ${sideTone}` }, side));
}

export const unitWord = (h, n = h.units) => (h.kind === "share" ? "share" : "unit") + (n === 1 ? "" : "s");

function holdingRow(h) {
  const gain = state.hidden ? 0 : p.holdingGain(h);
  const units = state.hidden ? "" : `${formatUnits(h.units)} ${unitWord(h)}`;
  return row(h, h.name, formatMoney(p.holdingValue(h)), units, gain ? formatChange(gain) : "", tone(gain), () => holdingSheet(h.id));
}

function depositRow(d) {
  const when = `${p.isMatured(d) ? "Matured" : "Matures"} ${formatDay(d.end)}`;
  return row(d, d.bank, formatMoney(p.depositValue(d)), when, d.rate ? `${d.rate}%` : "", "", () => depositSheet(d.id));
}

function savingRow(a) {
  return row(a, a.bank, formatMoney(a.amount), a.account, a.rate ? `${a.rate}%` : "", "", () => savingSheet(a.id));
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

/* Theme: follows the device until you pick one. */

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

let planned = "[]";
/** Hands the device the reminders to come, whenever they've changed. */
async function remind() {
  if (!store.canRemind) return;
  if (store.onMac) store.stayOpen(Boolean(state.alerts.moves)).catch(() => {});
  const reminders = plan(state);
  const text = JSON.stringify(reminders);
  if (text === planned) return;
  planned = text;
  await store.planReminders(reminders).catch(() => { planned = ""; }); // tried again on the next change
}

async function tellMoves() {
  const moves = store.onMac ? bigMoves(state) : [];
  if (!moves.length) return;
  const today = p.toDay();
  const told = {};
  for (const { symbol, ...notice } of moves) {
    if (await store.notify(notice).then(() => true, () => false)) told[symbol] = today;
  }
  await commit((s) => ({ ...s, told: { ...Object.fromEntries(Object.entries(s.told).filter(([, d]) => d === today)), ...told } }));
}

/** One click settles a top-up, from a notification or from the hub. */
async function settle(id, answer) {
  const before = state.savings.find((a) => a.id === id);
  if (!before?.topUp) return;
  const added = answer === "yes" && before.topUp.amount;
  const said = added ? `${formatMoney(added)} added to ${before.account}`
    : { yes: "Done. Now type the new balance", no: "I’ll ask again tomorrow", skip: "Skipped until the next one" }[answer];
  await commit((s) => answerTopUp(s, id, answer), state.hidden && added ? `${before.account} updated` : said, (s) => p.restore(s, "savings", before));
  if (answer === "yes" && !added) savingSheet(id);
}

/** Acts on whatever was chosen on notifications, including the one that started the app. */
async function takeAnswers() {
  if (!store.canRemind) return;
  for (const { id, action } of await store.takeAnswers().catch(() => [])) {
    const [kind, item, day] = id.split(":");
    const account = kind.startsWith("topup") && state.savings.find((a) => a.id === item);
    // The hub may have been answered first, and a yes must never count twice.
    if (account && action !== "open" && day > (account.topUp?.answered ?? "")) await settle(item, action);
    else if (action === "open" && kind === "deposit") depositSheet(item);
    else if (action === "open" && kind === "move") holdingSheet(item);
  }
}
window.addEventListener("answer", takeAnswers);

/** The same question as the notification, for when that was missed. */
function questions() {
  return state.savings.filter((a) => dueTopUp(a)).map((a) =>
    el("section", { class: "cell ask", "data-move": `ask-${a.id}` },
      el("p", {}, topUpQuestion(a.account, state.hidden ? null : a.topUp.amount)),
      el("div", { class: "answers" },
        el("button", { class: "primary", type: "button", onclick: () => settle(a.id, "yes") }, "Yes"),
        el("button", { class: "secondary", type: "button", onclick: () => settle(a.id, "no") }, "No"),
        el("button", { class: "secondary skip", type: "button", onclick: () => settle(a.id, "skip") }, "Skip this one"))));
}

/* Prices */

let refreshed = 0;
async function refresh() {
  const symbols = [...new Set(state.holdings.filter((h) => h.symbol && h.units).map((h) => h.symbol))];
  if (!symbols.length || (document.hidden && !state.alerts.moves) || Date.now() - refreshed < REFRESH - 1000) return;
  refreshed = Date.now();
  const quotes = await live.latestAll(symbols);
  // Redrawing cuts off anything mid-move, so new prices wait for it.
  const moving = $("cells").getAnimations({ subtree: true });
  await Promise.allSettled(moving.map((animation) => animation.finished));
  if (quotes.size) {
    await commit((s) => p.applyQuotes(s, quotes));
    await tellMoves();
  } else refreshed = 0;
}

/* Start */

document.documentElement.classList.toggle("see-through", store.seeThrough);
if (store.onPhone) {
  // The clock and the home bar take a phone's top and bottom, so its buttons go down the side.
  document.documentElement.classList.add("phone");
  document.querySelector(".bar").append($("add"));
  followKeyboard();
}
$("add").append(icons.add());
$("hub").before(rosette());
setIcon($("settings"), icons.settings(), "Settings");
setIcon($("help"), icons.help(), "How to use Finance Hub");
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
document.addEventListener("keydown", (event) => {
  if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "n" && !$("sheet").open && !$("hub").hidden) {
    event.preventDefault();
    addSheet(p.KINDS.some((k) => k.id === view) ? view : undefined, { instant: true });
  }
});

// Deposits can mature, and prices go stale, while the window sits open.
let day = p.toDay();
function wake() {
  if (day !== p.toDay()) {
    day = p.toDay();
    render();
    remind();
  }
  refresh();
}
window.addEventListener("focus", wake);
// A phone app that comes back to the front may only say this.
document.addEventListener("visibilitychange", () => document.hidden || wake());
setInterval(wake, 60_000);
setInterval(() => store.onMac && lookForUpdate(), 6 * 3_600_000);

async function start() {
  try {
    state = p.upgrade((await store.load()) ?? p.EMPTY);
  } catch (error) {
    $("problem-text").textContent = String(error);
    $("problem").hidden = false;
    for (const id of ["help", "settings", "hide", "theme", "add", "hub", "dock"]) $(id).hidden = true;
    return;
  }
  $("problem").hidden = true;
  for (const id of ["help", "settings", "hide", "theme", "add", "hub"]) $(id).hidden = false;
  applyTheme();
  render();
  enter();
  refresh();
  remind();
  if (store.onMac) lookForUpdate();
  takeAnswers();
  guideOnce();
}

/** Once per launch: the total arrives, then the cells. */
function enter() {
  [document.querySelector(".total"), ...$("cells").children].forEach((node, i) => arrive(node, i * 100));
}
start();
