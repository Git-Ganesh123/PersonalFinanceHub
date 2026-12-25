// The price graph: one line, its range, and a marker that follows the pointer.

import { el } from "./dom.js";

const W = 1000;
const H = 400;
const PAD = 24; // keeps the line's thickness inside the box at its highest and lowest

/**
 * Draws points of [seconds, price]. `base` is the price the change is measured
 * from, drawn as a dashed line. `onpoint` gets the point under the pointer, or
 * null when there isn't one. Points before `from` are drawn faintly.
 * `marks` are the indexes of points worth a dot.
 */
export function chart({ points, base = null, up, label, onpoint, from = 0, marks = [], id = "fade" }) {
  const prices = points.map(([, price]) => price);
  const low = Math.min(...prices, base ?? Infinity);
  const high = Math.max(...prices, base ?? -Infinity);
  const span = high - low || 1;
  // Points are spaced evenly, so nights and weekends leave no flat gaps.
  const x = (i) => (points.length > 1 ? (i / (points.length - 1)) * W : W);
  const y = (price) => PAD + ((high - price) / span) * (H - 2 * PAD);

  const draw = (start, end) => prices.slice(start, end).map((price, i) =>
    `${i ? "L" : "M"}${x(start + i).toFixed(1)} ${y(price).toFixed(1)}`).join("");
  const line = draw(from);
  const svg = el("svg", { viewBox: `0 0 ${W} ${H}`, preserveAspectRatio: "none", "aria-hidden": "true" },
    el("defs", {},
      el("linearGradient", { id, x1: 0, y1: 0, x2: 0, y2: 1 },
        el("stop", { offset: 0, class: "fade-top" }), el("stop", { offset: 1, class: "fade-end" }))),
    el("path", { class: "area", fill: `url(#${id})`, d: `${line}L${W} ${H}L${x(from).toFixed(1)} ${H}Z` }),
    base === null ? null : el("line", { class: "base", x1: 0, x2: W, y1: y(base), y2: y(base) }),
    from ? el("path", { class: "before", d: draw(0, from + 1) }) : null,
    el("path", { class: "line", d: line }));

  const marker = el("span", { class: "marker", hidden: true }, el("span", { class: "dot" }));
  const box = el("div", {
    class: `chart ${up ? "up" : "down"}`, tabindex: 0, role: "img",
    "aria-label": label, "aria-description": "Use the left and right arrow keys to read each point.",
  }, svg, ...marks.map((i) => {
    const mark = el("span", { class: "mark" });
    mark.style.left = `${(x(i) / W) * 100}%`;
    mark.style.top = `${(y(prices[i]) / H) * 100}%`;
    return mark;
  }), marker);

  let at = null;
  function show(index) {
    at = index;
    marker.hidden = index === null;
    if (index !== null) {
      marker.style.left = `${(x(index) / W) * 100}%`;
      marker.firstChild.style.top = `${(y(prices[index]) / H) * 100}%`;
    }
    onpoint(index === null ? null : points[index]);
  }
  const follow = (event) => {
    const { left, width } = box.getBoundingClientRect();
    const share = Math.min(Math.max((event.clientX - left) / width, 0), 1);
    show(Math.round(share * (points.length - 1)));
  };
  box.addEventListener("pointerdown", follow);
  box.addEventListener("pointermove", follow);
  box.addEventListener("pointerleave", () => show(null));
  box.addEventListener("blur", () => show(null));
  box.addEventListener("keydown", (event) => {
    const step = { ArrowLeft: -1, ArrowRight: 1 }[event.key];
    if (!step) return;
    event.preventDefault();
    const from = at ?? (step < 0 ? points.length : -1);
    show(Math.min(Math.max(from + step, 0), points.length - 1));
  });
  return box;
}

/** A tiny graph for a row: today's prices against the last close. */
export function spark(points, base) {
  const step = Math.ceil(points.length / 40);
  const prices = points.filter((_, i) => i % step === 0 || i === points.length - 1).map(([, price]) => price);
  const [low, high] = [Math.min(...prices, base), Math.max(...prices, base)];
  const y = (price) => (2 + ((high - price) / (high - low || 1)) * 20).toFixed(1);
  const last = prices.at(-1);
  return el("svg", { class: `spark ${last > base ? "up" : last < base ? "down" : ""}`, viewBox: "0 0 64 24", preserveAspectRatio: "none", "aria-hidden": "true" },
    el("line", { x1: 0, x2: 64, y1: y(base), y2: y(base) }),
    el("path", { d: prices.map((price, i) => `${i ? "L" : "M"}${((i / (prices.length - 1 || 1)) * 64).toFixed(1)} ${y(price)}`).join("") }));
}
