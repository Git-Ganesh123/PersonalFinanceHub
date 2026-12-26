// "I need money": type an amount and a day, and see where it could come from,
// how soon, and what that costs. Nothing here is saved or moved.

import * as p from "./portfolio.js";
import { planCash } from "./cash.js";
import { el } from "./dom.js";
import { field, positive, NUMBER } from "./fields.js";
import { formatMoney, formatDay, formatUnits } from "./format.js";
import { now, shown, unitWord } from "./app.js";
import { showSheet } from "./sheets.js";

/** How soon a place pays out, and what that costs. */
function details(s, today) {
  if (s.late) return `Not until ${formatDay(s.day)}${s.how === "early" ? ", if you ask today" : ""}`;
  if (s.how === "cash") return "Ready now";
  if (s.how === "saving") {
    if (!s.risk) return "Usually the same day";
    return s.cost ? `Usually the same day. May lose this month’s bonus, up to ${shown(formatMoney(s.cost))}.` : "Usually the same day. May lose this month’s bonus rate.";
  }
  if (s.how === "ended") return "The term has ended, so there’s usually no penalty";
  if (s.how === "ends") return `Ends ${formatDay(s.day)}, no penalty`;
  if (s.how === "early") return `Ending it early costs about ${shown(formatMoney(s.cost))}. Ready ${formatDay(s.day)} if you ask today.`;
  const when = `Paid about ${formatDay(s.day)}`;
  if (!s.take) return when;
  const sale = `Sell ${shown(formatUnits(s.units))} ${unitWord(s.holding, s.units)}. ${when}.`;
  if (!s.gain) return sale;
  return `${sale} ${s.gain > 0 ? `The ${shown(formatMoney(s.gain))} profit may be taxed.` : `That’s a ${shown(formatMoney(-s.gain))} loss.`}`;
}

export function needSheet() {
  const today = p.toDay();
  const without = new Set(); // places you've said to leave alone
  const amount = field("How much", positive("Enter an amount above 0."), NUMBER);
  const by = field("By when", (value) => {
    if (!value || value < today) throw "Choose today or a later day.";
    return value;
  }, { type: "date", min: today });
  by.input.value = p.addDays(today, 7);
  const answer = el("p", { class: "said apart", role: "status" });
  const list = el("div", { class: "places" });

  let order = []; // kept while you tick, so a row never moves from under the pointer
  function update(sorted = true) {
    const day = by.peek();
    if (!day) return;
    const wanted = Math.round((amount.peek() ?? 0) * 100);
    const { rows, most, cost, risk, short, from } = planCash(now(), wanted, day, { today, without });
    const parts = [];
    if (!wanted) parts.push(`By ${formatDay(day)} you could have up to about ${shown(formatMoney(most))}.`);
    else if (short) {
      parts.push(`By ${formatDay(day)} you could have about ${shown(formatMoney(most))} of it.`);
      parts.push(from ? `All of it would be ready by ${formatDay(from)}.` : without.size ? "The places you’ve ticked don’t add up to that." : "That’s more than you have here.");
    } else {
      parts.push(`Yes, you can have it by ${formatDay(day)}.`);
      parts.push(cost ? `Taken like this, it could cost you about ${shown(formatMoney(cost))}.` : risk ? "Taken like this, you might lose a bonus rate." : "Taken like this, there’s no penalty.");
    }
    answer.textContent = parts.join(" ");
    const focused = document.activeElement?.dataset?.place;
    const rank = (s) => (s.take ? 0 : s.late ? 2 : 1);
    if (sorted) order = [...rows].sort((a, b) => rank(a) - rank(b) || (a.day < b.day ? -1 : a.day > b.day ? 1 : 0)).map((s) => s.id);
    list.replaceChildren(...order.map((id) => rows.find((s) => s.id === id)).map((s) => {
      const input = el("input", { type: "checkbox", "data-place": s.id, disabled: s.late, onchange: () => {
        if (input.checked) without.delete(s.id);
        else without.add(s.id);
        update(false);
      } });
      input.checked = !s.late && !without.has(s.id);
      return el("label", { class: `place ${s.take ? "used" : ""}` }, input,
        el("span", { class: "name" }, s.name),
        el("span", { class: "number" }, s.take ? shown(formatMoney(s.take)) : ""),
        el("span", { class: "note" }, details(s, today)));
    }));
    if (focused) list.querySelector(`[data-place="${focused}"]`)?.focus();
  }

  const inputs = el("div", { class: "pair" }, amount.node, by.node);
  inputs.addEventListener("input", () => update());
  update();
  showSheet("I need money", null, [
    inputs, answer, list,
    el("p", { class: "note" }, "Untick a place to leave it alone. These are estimates and leave out brokerage and tax, so check with your bank before you move anything. Nothing here is saved."
      + (now().others.some((o) => o.type !== "cash" && !p.isOwed(o)) ? " Super, property and valuables aren’t counted." : "")),
  ], { focus: amount.input });
}
