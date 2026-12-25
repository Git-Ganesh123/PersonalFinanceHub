const $ = (s, el = document) => el.querySelector(s);
const $$ = (s, el = document) => [...el.querySelectorAll(s)];
const root = document.documentElement;
const money = new Intl.NumberFormat("en-AU", { style: "currency", currency: "AUD" });

/* Theme: follows the system until someone picks one here. */
const systemDark = matchMedia("(prefers-color-scheme: dark)");
const isDark = () => (root.dataset.theme ? root.dataset.theme === "dark" : systemDark.matches);
function showTheme() {
  root.dataset.shown = isDark() ? "dark" : "light";
  $(".theme").setAttribute("aria-label", `Switch to ${isDark() ? "light" : "dark"} mode`);
}
$(".theme").addEventListener("click", () => {
  root.classList.add("swap");
  root.dataset.theme = isDark() ? "light" : "dark";
  try { localStorage.setItem("theme", root.dataset.theme); } catch {}
  showTheme();
  void root.offsetHeight;
  requestAnimationFrame(() => requestAnimationFrame(() => root.classList.remove("swap")));
});
systemDark.addEventListener("change", showTheme);
showTheme();

/* Banknote engraving, the same drawing as src/engraving.js in the app. */
function ring(radius, swell, petals, turns, ripple = 0, ripples = 0) {
  const steps = petals * 20;
  return Array.from({ length: turns }, (_, turn) => {
    const shift = (2 * Math.PI * turn) / turns;
    const points = Array.from({ length: steps }, (_, step) => {
      const angle = (2 * Math.PI * step) / steps;
      const r = radius + swell * Math.sin(petals * angle + shift) + ripple * Math.sin(ripples * angle - shift);
      return `${Math.round(500 + r * Math.cos(angle))} ${Math.round(500 + r * Math.sin(angle))}`;
    });
    return `<path d="M${points.join("L")}Z"/>`;
  }).join("");
}
const engrave = (node, lines) => { node.innerHTML = `<svg viewBox="0 0 1000 1000">${lines}</svg>`; };
const PETALS = { share: 6, etf: 9, saving: 5, deposit: 12 };
for (const node of $$(".seal")) engrave(node, ring(330, 130, PETALS[node.dataset.kind], 4));
const lessMotion = matchMedia("(prefers-reduced-motion: reduce)");

/* The big engraving behind the example portfolio. Its rings turn slowly against each other
   while a wave travels round them. It rests out of view, and stays still for less motion. */
const rosette = $(".rosette");
const ink = rosette.appendChild(document.createElement("canvas")).getContext("2d");
const RINGS = [
  { radius: 400, swell: 72, petals: 12, turns: 12, ripple: 16, ripples: 36, spin: 0.04 },
  { radius: 262, swell: 62, petals: 12, turns: 10, ripple: 0, ripples: 0, spin: -0.055 },
  { radius: 140, swell: 46, petals: 8, turns: 8, ripple: 0, ripples: 0, spin: 0.08 },
];
const INKS = { light: ["#2f62d9", "#7a55d1", "#d0478f", "#d9691c"], dark: ["#7fb0ff", "#b79bff", "#ff9ccb", "#ffb37a"] };
const TAU = 2 * Math.PI;
function drawRosette(seconds, open = 1) {
  const size = ink.canvas.width;
  ink.setTransform(size / 1000, 0, 0, size / 1000, 0, 0);
  ink.clearRect(0, 0, 1000, 1000);
  const colours = ink.createLinearGradient(60, 120, 940, 880);
  INKS[root.dataset.shown].forEach((colour, i) => colours.addColorStop(i / 3, colour));
  ink.strokeStyle = colours;
  ink.lineWidth = 1.5;
  for (const { radius, swell, petals, turns, ripple, ripples, spin } of RINGS) {
    const steps = petals * 20;
    for (let turn = 0; turn < turns; turn++) {
      const shift = (TAU * turn) / turns;
      ink.beginPath();
      for (let step = 0; step < steps; step++) {
        const angle = (TAU * step) / steps;
        const wave = Math.sin(3 * angle - seconds * 0.7);
        const r = radius + 9 * open * wave
          + swell * open * (1 + 0.16 * wave) * Math.sin(petals * angle + shift + seconds * 0.12)
          + ripple * open * Math.sin(ripples * angle - shift - seconds * 0.5);
        const at = angle + seconds * spin;
        ink.lineTo(500 + r * Math.cos(at), 500 + r * Math.sin(at));
      }
      ink.closePath();
      ink.stroke();
    }
  }
}
let turning = 0;
let turned = 0; // seconds of movement so far, so it carries on from where it rested
let lastFrame = 0;
/* It starts as plain circles, and the petals open over the first moments. */
const opened = () => (lessMotion.matches ? 1 : 1 - (1 - Math.min(1, turned / 1.8)) ** 4);
function turnRosette(now) {
  turning = requestAnimationFrame(turnRosette);
  if (now - lastFrame < 30) return; // about 30 frames a second is plenty at this speed
  turned += Math.min(now - lastFrame, 100) / 1000;
  lastFrame = now;
  drawRosette(turned, opened());
}
let rosetteSeen = false;
function runRosette() {
  cancelAnimationFrame(turning);
  if (lessMotion.matches) drawRosette(0);
  else if (rosetteSeen) turning = requestAnimationFrame(turnRosette);
}
new ResizeObserver(() => {
  ink.canvas.width = ink.canvas.height = Math.round(rosette.offsetWidth * Math.min(devicePixelRatio, 2));
  drawRosette(turned, opened());
}).observe(rosette);
new IntersectionObserver(([entry]) => { rosetteSeen = entry.isIntersecting; runRosette(); }).observe(rosette);
lessMotion.addEventListener("change", runRosette);
new MutationObserver(() => { if (lessMotion.matches) drawRosette(0); }).observe(root, { attributeFilter: ["data-shown"] });

/* Magnetic buttons: lean a few pixels toward a nearby mouse, then settle back.
   Only the visible pill moves. The link or button around it stays put, so the click target never does. */
const REACH = 28;
const magnets = $$("[data-magnet]");
function release(magnet) {
  magnet.style.removeProperty("--mx");
  magnet.style.removeProperty("--my");
}
function pull(event) {
  if (event.pointerType !== "mouse" || lessMotion.matches) return;
  for (const magnet of magnets) {
    const box = magnet.getBoundingClientRect();
    const x = event.clientX - box.left - box.width / 2;
    const y = event.clientY - box.top - box.height / 2;
    const reachX = box.width / 2 + REACH;
    const reachY = box.height / 2 + REACH;
    if (Math.abs(x) >= reachX || Math.abs(y) >= reachY) {
      release(magnet);
      continue;
    }
    magnet.style.setProperty("--mx", `${((x / reachX) * 8).toFixed(1)}px`);
    magnet.style.setProperty("--my", `${((y / reachY) * 6).toFixed(1)}px`);
  }
}
document.addEventListener("pointermove", pull, { passive: true });
root.addEventListener("pointerleave", () => magnets.forEach(release));
addEventListener("scroll", () => magnets.forEach(release), { passive: true });

/* Example portfolio */
$$(".cat button").forEach((button) => {
  button.addEventListener("click", () => {
    button.setAttribute("aria-expanded", button.getAttribute("aria-expanded") !== "true");
  });
});

/* Sliding marker, shared by the menu and the graph ranges */
function moveMarker(marker, target) {
  marker.classList.toggle("on", Boolean(target));
  if (!target) return;
  marker.style.setProperty("--x", `${target.offsetLeft}px`);
  marker.style.setProperty("--w", `${target.offsetWidth}px`);
}

const menuLinks = $$(".menu a");
const sections = menuLinks.map((a) => $(a.hash));
let current = null;
function markSection() {
  const line = innerHeight * 0.45;
  const atEnd = scrollY + innerHeight >= root.scrollHeight - 2;
  const index = atEnd ? sections.length - 1 : sections.findLastIndex((s) => s.getBoundingClientRect().top <= line);
  if (current === index) return;
  current = index;
  menuLinks.forEach((a, i) => (i === index ? a.setAttribute("aria-current", "true") : a.removeAttribute("aria-current")));
  moveMarker($(".menu-marker"), menuLinks[index]);
}
let queued = false;
addEventListener("scroll", () => {
  if (queued) return;
  queued = true;
  requestAnimationFrame(() => { queued = false; markSection(); });
}, { passive: true });

/* Example share price. Simulated: a seeded walk that always ends at the current price. */
const NOW = 42.1;
const DAY = 864e5;
const date = (options) => new Intl.DateTimeFormat("en-AU", options);
const RANGES = {
  day:   { from: 41.62, points: 73,  swing: 0.10, seed: 11, said: "today" },
  week:  { from: 42.88, points: 85,  swing: 0.22, seed: 5,  said: "past week",  axis: date({ weekday: "short" }), tip: date({ weekday: "long" }) },
  month: { from: 40.35, points: 90,  swing: 0.36, seed: 23, span: 30,   said: "past month", axis: date({ day: "numeric", month: "short" }), tip: date({ day: "numeric", month: "short" }) },
  year:  { from: 34.7,  points: 180, swing: 0.62, seed: 8,  span: 365,  said: "past year",  axis: date({ month: "short", year: "numeric" }), tip: date({ day: "numeric", month: "short", year: "numeric" }) },
  five:  { from: 19.2,  points: 240, swing: 0.95, seed: 31, span: 1826, said: "past 5 years", axis: date({ year: "numeric" }), tip: date({ month: "short", year: "numeric" }) },
};
function random(seed) {
  return () => {
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
function makePrices({ from, points, swing, seed }) {
  const next = random(seed);
  const walk = [0];
  for (let i = 1; i < points; i++) walk.push(walk[i - 1] + (next() - 0.5) * 2 * swing);
  const drift = walk.at(-1);
  return walk.map((w, i) => {
    const t = i / (points - 1);
    return from + (NOW - from) * t + w - drift * t;
  });
}
function clock(t) {
  const minutes = 600 + Math.round(t * 360);
  const hour = Math.floor(minutes / 60);
  return `${hour > 12 ? hour - 12 : hour}:${String(minutes % 60).padStart(2, "0")} ${hour < 12 ? "am" : "pm"}`;
}
/* The week graph covers the last five weekdays, because markets close at weekends. */
const weekdays = [];
for (let d = Date.now(); weekdays.length < 5; d -= DAY) {
  if (![0, 6].includes(new Date(d).getDay())) weekdays.unshift(d);
}
function stamp(range, t, kind) {
  if (range === RANGES.day) return clock(t);
  if (range === RANGES.week) return range[kind].format(weekdays[Math.min(4, Math.floor(t * 5))]);
  return range[kind].format(Date.now() - (1 - t) * range.span * DAY);
}

const plot = $("[data-plot]");
const svg = $("svg", plot);
const cross = $(".cross", plot);
let chart;

/* The line is kept as evenly spaced heights, so one range can bend into the next. */
const SHAPE = 240;
let shape = null;
let bending = 0;
function toShape(prices, y) {
  return Array.from({ length: SHAPE }, (_, k) => {
    const at = (k / (SHAPE - 1)) * (prices.length - 1);
    const i = Math.min(prices.length - 2, Math.floor(at));
    return y(prices[i] + (prices[i + 1] - prices[i]) * (at - i));
  });
}
function paint(heights) {
  shape = heights;
  const { w, h } = chart;
  const line = heights.map((y, k) => `${k ? "L" : "M"}${((k / (SHAPE - 1)) * w).toFixed(1)} ${y.toFixed(1)}`).join("");
  $(".price-line", svg).setAttribute("d", line);
  $(".price-area", svg).setAttribute("d", `${line}L${w} ${h}L0 ${h}Z`);
  $(".price-end", svg).setAttribute("cy", heights.at(-1));
}
function bend(from, to) {
  const start = performance.now();
  const frame = (now) => {
    const t = Math.min(1, Math.max(0, (now - start) / 450));
    const eased = 1 - (1 - t) ** 4;
    paint(to.map((y, k) => from[k] + (y - from[k]) * eased));
    if (t < 1) bending = requestAnimationFrame(frame);
  };
  bending = requestAnimationFrame(frame);
}

function changeText(from, to, said) {
  const diff = to - from;
  const sign = diff < 0 ? "−" : "+";
  return `${sign}${money.format(Math.abs(diff))} (${sign}${Math.abs((diff / from) * 100).toFixed(1)}%) ${said}`;
}
function showNow() {
  cross.hidden = true;
  $("[data-price]").textContent = money.format(NOW);
  $("[data-change]").textContent = changeText(chart.prices[0], NOW, chart.range.said);
}
function niceStep(size) {
  const power = 10 ** Math.floor(Math.log10(size));
  return [1, 2, 5, 10].find((n) => n * power >= size) * power;
}
function drawChart(animate = false) {
  const range = RANGES[$('input[name="range"]:checked').value];
  const prices = makePrices(range);
  const { width, height } = plot.getBoundingClientRect();
  const right = 52;
  const bottom = 28;
  const w = width - right;
  const h = height - bottom;
  const low = Math.min(...prices);
  const high = Math.max(...prices);
  const step = niceStep((high - low) / 3);
  const min = Math.floor(low / step) * step;
  const max = Math.ceil(high / step) * step;
  const x = (i) => (i / (prices.length - 1)) * w;
  const y = (p) => h - ((p - min) / (max - min)) * (h - 8);

  let out = `<defs><linearGradient id="under" x1="0" y1="0" x2="0" y2="1"><stop stop-color="var(--series)" stop-opacity=".26"/><stop offset="1" stop-color="var(--series)" stop-opacity="0"/></linearGradient></defs>`;
  for (let p = min; p <= max + step / 2; p += step) {
    out += `<line class="grid-line" x1="0" x2="${w}" y1="${y(p)}" y2="${y(p)}"/><text x="${width}" y="${y(p) + 4}" text-anchor="end">$${p.toFixed(step < 1 ? 2 : 0)}</text>`;
  }
  out += `<path class="price-area" fill="url(#under)"/><path class="price-line"/><circle class="price-end" cx="${w}" r="5"/>`;
  const ticks = width < 500 ? 3 : 5;
  for (let i = 0; i < ticks; i++) {
    const t = i / (ticks - 1);
    out += `<text x="${t * w}" y="${height - 4}" text-anchor="${i === 0 ? "start" : i === ticks - 1 ? "end" : "middle"}">${stamp(range, t, "axis")}</text>`;
  }
  svg.setAttribute("viewBox", `0 0 ${width} ${height}`);
  svg.innerHTML = out;
  svg.setAttribute("aria-label", `Example share price: ${changeText(prices[0], NOW, range.said)}. Low ${money.format(low)}, high ${money.format(high)}.`);
  chart = { range, prices, x, y, w, h };
  plot.dataset.trend = NOW < prices[0] ? "down" : "up";
  const next = toShape(prices, y);
  cancelAnimationFrame(bending);
  if (animate && !lessMotion.matches) {
    plot.classList.remove("waiting", "drawing");
    paint(shape);
    bend(shape, next);
  } else {
    paint(next);
  }
  showNow();
}
plot.addEventListener("pointermove", (event) => {
  const { prices, range, x, y, w } = chart;
  // Reading a price beats watching the line move, so finish any bend at once.
  if (bending) {
    cancelAnimationFrame(bending);
    bending = 0;
    paint(toShape(prices, y));
  }
  const at = Math.max(0, Math.min(1, (event.clientX - plot.getBoundingClientRect().left) / w));
  const i = Math.round(at * (prices.length - 1));
  cross.hidden = false;
  cross.style.translate = `${x(i)}px 0`;
  cross.style.setProperty("--y", `${y(prices[i])}px`);
  $("[data-price]").textContent = money.format(prices[i]);
  $("[data-change]").textContent = stamp(range, i / (prices.length - 1), "tip");
});
plot.addEventListener("pointerleave", showNow);
plot.addEventListener("pointercancel", showNow);

const markRange = () => moveMarker($(".range-marker"), $('input[name="range"]:checked').closest("label"));
$(".ranges").addEventListener("change", () => { markRange(); drawChart(true); });

/* The first time the graph comes into view, the line draws itself once. */
if (!lessMotion.matches) {
  plot.classList.add("waiting");
  const seen = new IntersectionObserver(([entry]) => {
    if (!entry.isIntersecting) return;
    seen.disconnect();
    if (plot.classList.contains("waiting")) plot.classList.replace("waiting", "drawing");
  }, { threshold: 0.35 });
  seen.observe(plot);
  plot.addEventListener("animationend", (event) => {
    if (event.animationName === "appear") plot.classList.remove("drawing");
  });
}

/* Product animation: plays once when it comes into view, and pauses out of view. */
const film = $(".film video");
const filmButton = $(".film-button");
let filmStopped = lessMotion.matches; // true once someone pauses it, or if they prefer less motion
if (matchMedia("(max-width: 47rem)").matches) film.poster = film.dataset.tallPoster;
function showFilm() {
  const state = film.ended ? "replay" : film.paused ? "play" : "pause";
  filmButton.dataset.state = state;
  filmButton.setAttribute("aria-label", { play: "Play animation", pause: "Pause animation", replay: "Replay animation" }[state]);
}
const playFilm = () => film.play().catch(showFilm); // some browsers block autoplay to save power
["play", "pause", "ended"].forEach((name) => film.addEventListener(name, showFilm));
filmButton.addEventListener("click", () => {
  filmStopped = !film.paused;
  if (film.paused) playFilm();
  else film.pause();
});
new IntersectionObserver(([entry]) => {
  if (!entry.isIntersecting) film.pause();
  else if (!filmStopped && !film.ended) playFilm();
}, { threshold: 0.5 }).observe(film);
showFilm();

/* Browsers only allow silent autoplay, so the voice waits for a press. The first press starts from the beginning. */
const soundButton = $(".sound-button");
let heard = false;
function showSound() {
  soundButton.dataset.sound = film.muted ? "off" : "on";
  $("span", soundButton).textContent = !film.muted ? "Mute" : heard ? "Unmute" : "Play with sound";
}
soundButton.addEventListener("click", () => {
  film.muted = !film.muted;
  if (film.muted) return;
  if (!heard) film.currentTime = 0;
  heard = true;
  filmStopped = false;
  playFilm();
});
film.addEventListener("volumechange", showSound);
showSound();

/* Captions sit under the film, where they never cover it. Each one stays until the next. */
const captions = film.textTracks[0];
captions.mode = "hidden";
captions.addEventListener("cuechange", () => {
  if (captions.activeCues.length) $(".caption").textContent = captions.activeCues[0].text;
});

/* Term deposit: $10,000 at 4.50% a year for 365 days, 183 of them already gone */
const weeks = $("#weeks");
function showWorth() {
  const n = Number(weeks.value);
  const worth = 10000 * (1 + (0.045 * (183 + n * 7)) / 365);
  const when = n === 0 ? "today" : n === 26 ? "at maturity" : `in ${n} ${n === 1 ? "week" : "weeks"}`;
  $("[data-worth]").textContent = money.format(worth);
  $("[data-when]").textContent = when;
  weeks.setAttribute("aria-valuetext", `${money.format(worth)} ${when}`);
  weeks.style.setProperty("--done", `${(n / 26) * 100}%`);
  $(".deposits .sun-disc").style.setProperty("--risen", n / 26);
}
weeks.addEventListener("input", showWorth);
showWorth();

/* Copy the clone command */
const copy = $("[data-copy]");
let copyTimer;
copy.addEventListener("click", async () => {
  let done = true;
  try {
    await navigator.clipboard.writeText($(".clone code").textContent);
  } catch {
    done = false;
    getSelection().selectAllChildren($(".clone code"));
  }
  $("span", copy).textContent = done ? "Copied" : "Selected";
  $("[data-copied]").textContent = done ? "Command copied" : "Couldn’t copy. The command is selected, so you can copy it yourself.";
  clearTimeout(copyTimer);
  copyTimer = setTimeout(() => { $("span", copy).textContent = "Copy command"; }, 2000);
});

let drawnWidth = 0;
new ResizeObserver(() => {
  // Opening a holding changes the page height. Only a new width needs a new graph.
  if (root.clientWidth !== drawnWidth) {
    drawnWidth = root.clientWidth;
    drawChart();
  }
  markRange();
  current = null;
  markSection();
}).observe(root);
