// The fine repeated curves printed on banknotes, drawn as paths so they stay sharp and follow the theme.

import { el } from "./dom.js";

/** A ring that swells `petals` times on its way round, drawn `turns` times, each turned a little further. */
function ring({ radius, swell, petals, turns, ripple = 0, ripples = 0 }) {
  const steps = petals * 20;
  return Array.from({ length: turns }, (_, turn) => {
    const shift = (2 * Math.PI * turn) / turns;
    const points = Array.from({ length: steps }, (_, step) => {
      const angle = (2 * Math.PI * step) / steps;
      const r = radius + swell * Math.sin(petals * angle + shift) + ripple * Math.sin(ripples * angle - shift);
      return `${Math.round(500 + r * Math.cos(angle))} ${Math.round(500 + r * Math.sin(angle))}`;
    });
    return el("path", { d: `M${points.join("L")}Z` });
  });
}

const drawing = (name, ...children) => el("svg", { class: name, viewBox: "0 0 1000 1000", "aria-hidden": "true" }, children);

const PETALS = { share: 6, etf: 9, crypto: 7, saving: 5, deposit: 12, other: 4 };
/** The small mark beside a kind's name. Each kind has its own number of petals. */
export const seal = (kind) => {
  const mark = drawing("seal", ...ring({ radius: 330, swell: 130, petals: PETALS[kind], turns: 4 }));
  mark.dataset.kind = kind;
  return mark;
};

/** The large pattern behind the total. */
export const rosette = () =>
  drawing("rosette",
    el("defs", {}, el("linearGradient", { id: "engraving", gradientUnits: "userSpaceOnUse", x1: 60, y1: 120, x2: 940, y2: 880 },
      [0, 1, 2, 3].map((n) => el("stop", { offset: n / 3 })))),
    ...ring({ radius: 400, swell: 72, petals: 12, turns: 12, ripple: 16, ripples: 36 }),
    ...ring({ radius: 262, swell: 62, petals: 12, turns: 10 }),
    ...ring({ radius: 140, swell: 46, petals: 8, turns: 8 }));
