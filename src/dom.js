// Small helpers for building the page. Text only ever goes in as text, never as HTML.

const SVG = "http://www.w3.org/2000/svg";
const SVG_TAGS = new Set(["svg", "path", "line", "circle", "g", "defs", "linearGradient", "stop"]);

export const $ = (id) => document.getElementById(id);

export function el(tag, props = {}, ...children) {
  const node = SVG_TAGS.has(tag) ? document.createElementNS(SVG, tag) : document.createElement(tag);
  for (const [key, value] of Object.entries(props)) {
    if (value === undefined || value === null || value === false) continue;
    if (key.startsWith("on")) node.addEventListener(key.slice(2), value);
    else node.setAttribute(key, value === true ? "" : value);
  }
  node.append(...children.flat().filter((child) => child !== null && child !== undefined));
  return node;
}

const icon = (...paths) =>
  el("svg", { viewBox: "0 0 20 20", "aria-hidden": "true" }, paths.map((d) => el("path", { d })));

export const icons = {
  add: () => icon("M10 4v12M4 10h12"),
  close: () => icon("M5 5l10 10M15 5L5 15"),
  chevron: () => icon("M7 4l6 6-6 6"),
  eye: () => icon("M2 10s3-5.5 8-5.5S18 10 18 10s-3 5.5-8 5.5S2 10 2 10Z", "M10 7.6a2.4 2.4 0 1 0 0 4.8 2.4 2.4 0 0 0 0-4.8Z"),
  eyeOff: () => icon("M2 10s3-5.5 8-5.5S18 10 18 10s-3 5.5-8 5.5S2 10 2 10Z", "M3.5 3.5l13 13"),
  refresh: () => icon("M16.2 8A6.5 6.5 0 1 0 16.5 10.6", "M16.6 4v4.1h-4.1"),
  help: () => icon("M10 2.5a7.5 7.5 0 1 0 0 15 7.5 7.5 0 0 0 0-15Z", "M7.9 7.9a2.1 2.1 0 1 1 3.2 1.8c-.7.4-1.1.9-1.1 1.6", "M10 13.9v.1"),
  settings: () => icon("M3 6.5h7M14.5 6.5H17M3 13.5h2.5M10 13.5h7", "M12.25 4.25a2.25 2.25 0 1 0 0 4.5 2.25 2.25 0 0 0 0-4.5Z", "M7.75 11.25a2.25 2.25 0 1 0 0 4.5 2.25 2.25 0 0 0 0-4.5Z"),
  sun: () => icon("M10 6.8a3.2 3.2 0 1 0 0 6.4 3.2 3.2 0 0 0 0-6.4Z", "M10 2v1.6M10 16.4V18M2 10h1.6M16.4 10H18M4.3 4.3l1.2 1.2M14.5 14.5l1.2 1.2M15.7 4.3l-1.2 1.2M5.5 14.5l-1.2 1.2"),
  moon: () => icon("M16.5 11.8A6.8 6.8 0 0 1 8.2 3.5a6.8 6.8 0 1 0 8.3 8.3Z"),
};

export const calm = () => matchMedia("(prefers-reduced-motion: reduce)").matches;

/**
 * A row of choices with one highlight that slides between them. Real radio
 * buttons, so the arrow keys and screen readers work without extra code.
 */
let groups = 0;
export function segments(container, label, options, selected, onselect) {
  const name = `segments-${++groups}`;
  const thumb = el("span", { class: "thumb", "aria-hidden": "true" });
  const inputs = new Map();
  const items = options.map(([id, text]) => {
    const input = el("input", { type: "radio", name, value: id, onchange: () => { move(); onselect(id); } });
    input.checked = id === selected;
    inputs.set(id, input);
    return el("label", {}, input, el("span", {}, text));
  });
  container.classList.add("segments");
  container.setAttribute("role", "radiogroup");
  container.setAttribute("aria-label", label);
  container.replaceChildren(thumb, ...items);

  function move() {
    const item = [...inputs.values()].find((input) => input.checked)?.parentElement;
    if (!item?.offsetWidth) return;
    thumb.style.width = `${item.offsetWidth}px`;
    thumb.style.transform = `translateX(${item.offsetLeft}px)`;
    // A menu too wide for the window slides to keep the choice in view.
    if (container.scrollWidth > container.clientWidth) container.scrollLeft = item.offsetLeft - (container.clientWidth - item.offsetWidth) / 2;
  }
  // Placed once without sliding in from the edge, then again whenever its size changes.
  const place = () => {
    thumb.style.transition = "none";
    move();
    thumb.getBoundingClientRect();
    thumb.style.transition = "";
  };
  const observer = new ResizeObserver(place);
  observer.observe(container);
  return {
    select(id) {
      inputs.get(id).checked = true;
      move();
    },
  };
}

/**
 * Runs a change, then slides every [data-move] element from where it was to
 * where it is. New ones fade in. Interrupted moves carry on from mid-flight.
 */
export function glide(root, change) {
  const find = () => new Map([...root.querySelectorAll("[data-move]")].map((n) => [n.dataset.move, n]));
  const before = new Map([...find()].map(([key, node]) => [key, node.getBoundingClientRect().top]));
  change();
  if (!before.size) return;
  for (const [key, node] of find()) {
    if (!before.has(key)) {
      node.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 300, easing: "ease-out" });
    } else if (!calm()) {
      const parent = node.parentElement.closest("[data-move]");
      const shift = (n) => (before.get(n.dataset.move) ?? n.getBoundingClientRect().top) - n.getBoundingClientRect().top;
      const delta = shift(node) - (parent ? shift(parent) : 0);
      if (Math.abs(delta) > 0.5) node.dataset.delta = delta;
    }
  }
  for (const node of root.querySelectorAll("[data-delta]")) {
    node.animate([{ transform: `translateY(${node.dataset.delta}px)` }, { transform: "none" }],
      { duration: 350, easing: "cubic-bezier(0.2, 0, 0, 1)" });
    delete node.dataset.delta;
  }
}
