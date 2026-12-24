import * as p from "./portfolio.js";
import * as store from "./store.js";
import * as live from "./live.js";
import { $, el, icons, segments, glide, calm } from "./dom.js";
import { formatMoney, formatUnits, formatDay, formatChange, moneyParts } from "./format.js";
import { addSheet, holdingSheet, depositSheet, sheetError } from "./sheets.js";

const REFRESH = 5 * 60_000;
const HIDDEN = "•••••";

let state = p.EMPTY;
let view = "all"; // "all", or the one group that's open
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
  if (!kinds.some(({ id }) => id === view)) view = "all";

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

  const first = kinds.length > 0 && document.querySelector(".empty");
  const focused = document.activeElement?.dataset?.focus;
  glide($("cells"), () =>
    $("cells").replaceChildren(...(kinds.length ? kinds.map((k) => cell(k, totals[k.id])) : [empty()])));
  if (focused) document.querySelector(`[data-focus="${focused}"]`)?.focus({ preventScroll: true });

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

/** The menu lists only what you hold, and stays away while there's nothing to switch between. */
function renderMenu(kinds) {
  $("dock").hidden = kinds.length === 0;
  const signature = kinds.map((k) => k.id).join();
  if (signature === menuKinds) return;
  menuKinds = signature;
  menu = segments($("menu"), "Show", [["all", "All"], ...kinds.map((k) => [k.id, k.short])], view, show);
}

/** Opens one group and closes the others, keeping the menu and the cells in step. */
function show(id) {
  view = id;
  menu?.select(id);
  for (const head of document.querySelectorAll(".cell-head")) {
    head.setAttribute("aria-expanded", String(head.dataset.focus === id));
  }
}

function empty() {
  return el("div", { class: "empty" },
    el("p", {}, "Shares, ETFs and term deposits you add will show here."),
    el("button", { class: "primary", type: "button", onclick: () => addSheet() }, "Add an investment"));
}

function cell({ id, label }, total) {
  const rows = p.itemsOf(state, id).map(id === "deposit" ? depositRow : holdingRow);
  return el("section", { class: "cell", "data-move": id },
    el("h2", {},
      el("button", {
        class: "cell-head", type: "button", "data-focus": id,
        "aria-expanded": String(view === id), "aria-controls": `items-${id}`,
        onclick: () => show(view === id ? "all" : id),
      }, el("span", {}, label), icons.chevron(), el("span", { class: "number" }, shown(formatMoney(total))))),
    el("div", { class: "fold", id: `items-${id}` }, el("div", { class: "fold-inner" }, el("div", { class: "items" }, rows))));
}

function row(item, name, value, note, side, sideTone, onclick) {
  return el("button", { class: "item", type: "button", title: name, "data-focus": item.id, "data-move": item.id, onclick },
    el("span", { class: "name" }, name), el("span", { class: "number" }, shown(value)),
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

/** Makes the change, then closes the sheet and opens the group it belongs to. A failed save leaves the sheet as it was. */
export async function finish(change, message, undo, kind) {
  const mine = $("sheet").firstChild;
  if (!(await commit(change, message, undo))) return;
  if ($("sheet").firstChild === mine) $("sheet").close(); // another may have opened during a slow save
  $("cells").getBoundingClientRect(); // settles the new cell first, so it unfolds rather than snaps
  show(kind ?? view);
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

/* Prices */

let refreshed = 0;
async function refresh() {
  const symbols = [...new Set(state.holdings.filter((h) => h.symbol && h.units).map((h) => h.symbol))];
  if (!symbols.length || document.hidden || Date.now() - refreshed < REFRESH - 1000) return;
  refreshed = Date.now();
  const quotes = await live.latestAll(symbols);
  // Redrawing cuts off anything mid-move, so new prices wait for it.
  const moving = $("cells").getAnimations({ subtree: true });
  await Promise.allSettled(moving.map((animation) => animation.finished));
  if (quotes.size) await commit((s) => p.applyQuotes(s, quotes));
  else refreshed = 0;
}

/* Start */

document.documentElement.classList.toggle("see-through", store.seeThrough);
$("add").append(icons.add());
$("add").onclick = () => addSheet(view === "all" ? undefined : view);
$("hide").onclick = () => commit((s) => ({ ...s, hidden: !s.hidden }));
$("theme").onclick = async () => {
  if (await commit((s) => ({ ...s, theme: isDark() ? "light" : "dark" }))) applyTheme();
};
systemDark.addEventListener("change", () => { applyTheme(); render(); });
$("retry").onclick = start;
document.addEventListener("keydown", (event) => {
  if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "n" && !$("sheet").open && !$("hub").hidden) {
    event.preventDefault();
    addSheet(view === "all" ? undefined : view, { instant: true });
  }
});

// Deposits can mature, and prices go stale, while the window sits open.
let day = p.toDay();
function wake() {
  if (day !== p.toDay()) {
    day = p.toDay();
    render();
  }
  refresh();
}
window.addEventListener("focus", wake);
setInterval(wake, 60_000);

async function start() {
  try {
    state = p.upgrade((await store.load()) ?? p.EMPTY);
  } catch (error) {
    $("problem-text").textContent = String(error);
    $("problem").hidden = false;
    $("hide").hidden = $("theme").hidden = $("hub").hidden = $("dock").hidden = true;
    return;
  }
  $("problem").hidden = true;
  $("hide").hidden = $("theme").hidden = $("hub").hidden = false;
  applyTheme();
  render();
  enter();
  refresh();
}

/** Once per launch: the total arrives, then the cells. */
function enter() {
  [document.querySelector(".total"), ...$("cells").children].forEach((node, i) => arrive(node, i * 100));
}
start();
