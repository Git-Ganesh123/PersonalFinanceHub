// The parts forms are made of: labelled fields, lists to pick from, and rows of facts.

import * as p from "./portfolio.js";
import * as live from "./live.js";
import { CURRENCY } from "./config.js";
import { el, icons } from "./dom.js";

let fieldCount = 0;
/** A labelled field. `read` turns its text into a value, or throws the message to show. */
export function field(label, read, attrs = {}) {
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
    input, error, caption, clear: () => setError(null),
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

export const NUMBER = { inputmode: "decimal" };
export const text = (message) => (value) => {
  if (!value.trim()) throw message;
  return value.trim();
};
export const positive = (message) => (value) => {
  const n = p.parseNumber(value);
  if (!n) throw message;
  return n;
};

/** Checks every field, focuses the first with a problem, and returns the values or null. */
export function readAll(...fields) {
  const checked = fields.map((f) => f.check());
  const bad = checked.indexOf(null);
  if (bad >= 0) {
    fields[bad].input.focus();
    return null;
  }
  return checked.map((c) => c.value);
}

export function form(onsubmit, ...content) {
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

export const submitRow = (caption, output, label = "Add") =>
  el("div", { class: "submit" },
    el("div", { class: "sum" }, el("span", { class: "note" }, caption), output),
    el("button", { class: "primary", type: "submit" }, label));

/** Amounts and counts get the digits face. Words and dates keep the text one. */
const isFigure = (value) => /\d/.test(value) && !/[a-z]/.test(value);

export const facts = (...pairs) =>
  el("dl", { class: "facts" }, pairs.filter(Boolean).map(([term, value, tint]) =>
    el("div", {}, el("dt", {}, term), el("dd", { class: `${isFigure(value) ? "number" : ""} ${tint ?? ""}`.trim() }, value))));

export function actionRow({ node, input, error }, label, extra) {
  const box = el("div", { class: "with-extra" });
  input.replaceWith(box);
  box.append(...[input, extra].filter(Boolean));
  return el("div", { class: "action" }, node, el("button", { class: "secondary", type: "submit" }, label), error);
}

/** A day in the past, or today. `optional` lets it stay empty. */
export function dayField(label, { optional = false, from = null, early } = {}) {
  const f = field(label, (value) => {
    if (f.input.validity.badInput) throw optional ? "Enter the whole date, or clear it." : "Enter the whole date.";
    if (!value && !optional) throw "Enter the date.";
    if (value > p.toDay()) throw "Choose today or an earlier day.";
    if (value && from && value < from) throw early;
    return value || null;
  }, { type: "date", max: p.toDay() });
  return f;
}

/* Fields with a list to pick from */

let listCount = 0;
/**
 * Adds a list of matches under a field. `find` returns the matches for some
 * text, as { name, note }, now or later. Anything can still be typed instead.
 */
function combobox(f, { label, find, delay = 0, onpick = () => {}, ontype = () => {} }) {
  const { input } = f;
  const list = el("ul", { class: "matches", role: "listbox", id: `matches-${++listCount}`, "aria-label": label, hidden: true });
  const box = el("div", { class: "with-extra" });
  input.replaceWith(box);
  box.append(input, list);
  for (const [key, value] of Object.entries({ role: "combobox", "aria-expanded": "false", "aria-controls": list.id, "aria-autocomplete": "list" })) {
    input.setAttribute(key, value);
  }

  let matches = [];
  let active = -1;
  let timer;
  let asked = 0;

  function close() {
    clearTimeout(timer);
    asked++;
    matches = [];
    active = -1;
    list.hidden = true;
    input.setAttribute("aria-expanded", "false");
    input.removeAttribute("aria-activedescendant");
  }
  function highlight(index) {
    active = index;
    [...list.children].forEach((li, i) => li.setAttribute("aria-selected", String(i === index)));
    if (index < 0) return;
    input.setAttribute("aria-activedescendant", list.children[index].id);
    list.children[index].scrollIntoView({ block: "nearest" });
  }
  function pick(match) {
    input.value = match.name;
    close();
    f.clear();
    onpick(match);
  }
  async function look(query = input.value.trim()) {
    const mine = ++asked;
    const found = find(query);
    const results = found instanceof Promise ? await found : found;
    if (mine !== asked) return;
    matches = results;
    list.replaceChildren(...matches.map((m, i) =>
      el("li", { role: "option", id: `${list.id}-${i}`, "aria-selected": "false",
        onpointerdown: (event) => event.preventDefault(), onclick: () => pick(m) },
        el("span", { class: "name" }, m.name), el("span", { class: "note" }, m.note))));
    active = -1;
    input.removeAttribute("aria-activedescendant");
    list.hidden = !matches.length;
    list.scrollTop = 0;
    input.setAttribute("aria-expanded", String(matches.length > 0));
    if (matches.length) list.scrollIntoView({ block: "nearest" });
  }

  input.addEventListener("input", () => {
    ontype();
    clearTimeout(timer);
    asked++;
    if (delay) timer = setTimeout(look, delay);
    else look();
  });
  input.addEventListener("blur", close);
  input.addEventListener("keydown", (event) => {
    const step = { ArrowDown: 1, ArrowUp: -1 }[event.key];
    if (list.hidden) {
      if (step && !delay) {
        event.preventDefault();
        look("");
      }
    } else if (step) {
      event.preventDefault();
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
  return { box, list, look };
}

/** A short list to choose from, which opens on a click. `options` returns its { name, note, also } items. */
export function chooseField(caption, read, options, onpick) {
  const f = field(caption, read);
  const words = (text) => text.toLowerCase().normalize("NFD").replace(/[^a-z0-9 ]/g, "");
  /** Names that start with what's typed, then those with a word that does. */
  const find = (query) => {
    const q = words(query);
    const rank = ({ name, also = "" }) => {
      if (!q || words(name).startsWith(q)) return 0;
      return ` ${words(`${name} ${also}`)}`.includes(` ${q}`) ? 1 : 2;
    };
    return options().map((option) => [rank(option), option]).filter(([r]) => r < 2).sort((a, b) => a[0] - b[0]).map(([, option]) => option);
  };
  const { box, list, look } = combobox(f, { label: caption, find, onpick });
  box.classList.add("choice");
  box.append(icons.chevron());
  f.input.addEventListener("click", () => list.hidden && look(""));
  return f;
}

/** Company search: type a name, pick a match, get live prices. */
export function companyField(kind, onpick) {
  const share = kind === "share";
  const status = el("p", { class: "note", role: "status" });
  const f = field(!kind ? "Company, fund or ticker" : share ? "Company or ticker" : "Fund or ticker", text(share ? "Enter the company name." : "Enter the fund name."));
  f.node.append(status);
  let picked = false;

  combobox(f, {
    label: "Matches",
    delay: 250,
    async find(query) {
      if (query.length < 2) return [];
      try {
        const found = await live.search(query);
        // Holdings of the chosen type first, and your own exchange before overseas ones.
        const home = (m) => (CURRENCY === "AUD" && m.symbol.endsWith(".AX") ? 0 : 1);
        const matches = found.filter((m) => !kind || m.kind === kind).sort((a, b) => home(a) - home(b)).slice(0, 4);
        if (query === f.input.value.trim() && !picked) status.textContent = matches.length ? "" : "No live price match. You can still add it.";
        return matches.map((m) => ({ ...m, note: m.symbol }));
      } catch (error) {
        if (query === f.input.value.trim() && !picked) status.textContent = `${live.explain(error)} You can still add it.`;
        return [];
      }
    },
    onpick(match) {
      picked = true;
      onpick(match, status);
    },
    ontype() {
      if (picked) onpick(null, status);
      picked = false;
      status.textContent = "";
    },
  });
  return f;
}
