// The short guide: five steps, each with a small moving picture made of the
// same parts as the app. It opens once by itself, and again from Settings.

import { $, el, icons, calm } from "./dom.js";
import { showSheet, resize } from "./sheets.js";

const SEEN = "guide-seen-2"; // counts up when there's enough new to show it again
const EASE = "cubic-bezier(0.2, 0, 0, 1)";

const line = (name, number, tint = "") =>
  el("div", { class: "mini" }, el("span", {}, name), el("span", { class: `number ${tint}` }, number));

/** Fades and lifts parts in, one after another. */
function arrive(...nodes) {
  nodes.forEach((node, i) => node.animate([{ opacity: 0, transform: calm() ? "none" : "translateY(10px)" }, {}],
    { duration: 400, delay: 200 + i * 220, easing: EASE, fill: "backwards" }));
}

const STEPS = [
  {
    title: "Add what you own",
    text: "Press the plus for a share, ETF, crypto, savings, a term deposit, or anything else you own or owe. Pick a company from the list and its price fills in for you.",
    draw(art) {
      const plus = el("span", { class: "add glass" }, icons.add());
      const cells = [line("Shares", "$2,400"), line("Savings", "$1,150")];
      art.append(...cells, plus);
      arrive(...cells);
      if (!calm()) plus.animate([{ scale: 1 }, { scale: 0.9 }, { scale: 1 }], { duration: 400, delay: 50, easing: "ease-out" });
    },
  },
  {
    title: "Open a group",
    text: "Click Shares to see each one, and again to fold it away. The menu at the bottom does the same.",
    draw(art) {
      const rows = [line("Example Energy", "$1,500"), line("Example Foods", "$900")];
      art.append(el("div", { class: "mini-group" }, line("Shares", "$2,400"), ...rows));
      arrive(...rows);
    },
  },
  {
    title: "Look back in time",
    text: "Your shares and ETFs have a graph under your total. Click any one of them for its own. Choose a day, a year or, with Custom, any length you like.",
    draw(art) {
      const path = el("path", { d: "M0 70 C20 66 30 40 50 46 S80 74 100 58 S130 22 152 34 S190 46 206 24 S230 14 240 8", pathLength: 1 });
      art.append(el("svg", { class: "mini-graph", viewBox: "0 0 240 80", "aria-hidden": "true" }, path));
      if (!calm()) path.animate([{ strokeDasharray: "1 1", strokeDashoffset: 1 }, { strokeDasharray: "1 1", strokeDashoffset: 0 }],
        { duration: 1100, delay: 150, easing: EASE, fill: "backwards" });
    },
  },
  {
    title: "Record a sale",
    text: "Click a holding, then Sell. Profit and loss keeps the result of every sale, apart from your total.",
    draw(art) {
      const rows = [line("Example Foods", "+$120", "up"), line("Example Energy", "−$35", "down")];
      art.append(el("div", { class: "mini-group" }, line("Profit and loss", "+$85", "up"), ...rows));
      arrive(...rows);
    },
  },
  {
    title: "Keep it up to date",
    text: "Prices update every few minutes, or when you press the refresh button at the top. For savings, type the new balance or choose a transaction file from your bank, which never leaves this computer. Once a month, a short check-in asks for anything else it needs. Reminders, backups and a financial year summary are in Settings.",
    draw(art) {
      const cells = [line("Balance", "$1,150"), line("Balance", "$1,250", "up")];
      art.append(...cells);
      arrive(...cells);
    },
  },
];

export function guide({ instant = false } = {}) {
  let at = 0;
  const art = el("div", { class: "art", "aria-hidden": "true" });
  const title = el("h3", { tabindex: -1 });
  const words = el("p", { class: "said" });
  const dots = el("div", { class: "dots", "aria-hidden": "true" }, STEPS.map(() => el("span")));
  const count = el("p", { class: "note" });
  const back = el("button", { class: "secondary", type: "button", onclick: () => go(at - 1) }, "Back");
  const next = el("button", { class: "primary", type: "button", onclick: () => (at === STEPS.length - 1 ? $("sheet").close() : go(at + 1)) });

  function fill(step) {
    at = step;
    const { title: name, text, draw } = STEPS[at];
    title.textContent = name;
    words.textContent = text;
    count.textContent = `Step ${at + 1} of ${STEPS.length}`;
    [...dots.children].forEach((dot, i) => dot.classList.toggle("on", i === at));
    back.hidden = at === 0;
    next.textContent = at === STEPS.length - 1 ? "Done" : "Next";
    art.replaceChildren();
    draw(art);
  }
  function go(step) {
    resize(() => fill(step));
    title.focus();
  }

  showSheet("How to use Finance Hub", null,
    [art, count, title, words, el("div", { class: "steps" }, dots, back, next)], { instant, focus: next, center: true });
  fill(0);
  localStorage.setItem(SEEN, "1");
}

/** Opens the guide the first time the app is used. */
export function guideOnce() {
  if (!localStorage.getItem(SEEN)) guide();
}
