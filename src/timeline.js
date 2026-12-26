// The lines in the portfolio graph. No screen code.
//
// Shares and ETFs are worked out from past prices and your trades. Older savings
// balances aren't kept, so the line for everything comes from the totals saved each day.

import { dayStart } from "./live.js";
import { addDays, daysBetween, evened, toDay } from "./portfolio.js";

/**
 * When a trade began to count. One without a purchase date counts from when it
 * was typed in, because nothing says you had it any earlier.
 */
export const startOf = (trade) => (trade.date ? dayStart(trade.date) : trade.made / 1000);

/** The last price at or before a moment, or the first one there is. */
function priceAt(points, time) {
  let low = 0;
  let high = points.length - 1;
  while (low < high) {
    const middle = Math.ceil((low + high) / 2);
    if (points[middle][0] <= time) low = middle;
    else high = middle - 1;
  }
  return points[low][1];
}

/**
 * `quotes` maps each ticker to { points, price, at, fx, fxPoints }. Without past
 * exchange rates, today's is used throughout. Gives back:
 *   points  [seconds, cents], the last one being what they're worth now
 *   from    the first point at which you owned anything. Before it, the points
 *           show what your first purchase would have been worth.
 *   gain    what was made or lost while you owned them, leaving out money you put in or took out
 *   marks   the buys and sales inside the range, as { index, text }
 *   since   when you first bought, if that's inside the range
 */
export function timeline(holdings, quotes) {
  const held = holdings.filter((h) => quotes.get(h.symbol)?.points.length && h.trades.length)
    .map((h) => ({ ...h, ...quotes.get(h.symbol) }));
  const trades = held.flatMap((h) => evened(h).map((trade) => ({ h, trade, start: startOf(trade) })));
  if (!trades.length) return null;

  const first = Math.min(...trades.filter(({ trade }) => trade.units > 0).map(({ start }) => start));
  // Something bought while the market is shut starts after the last price.
  const now = Math.max(...held.map((h) => h.at), ...trades.map(({ start }) => start));
  let times = [...new Set(held.flatMap((h) => h.points.map(([time]) => time)))].filter((time) => time < now).sort((a, b) => a - b);
  // Exchanges open at different hours, so over longer ranges each day is one point.
  if (now - times[0] > 14 * 86_400) {
    const day = times.map((time) => toDay(new Date(time * 1000)));
    times = times.filter((_, i) => day[i] !== day[i + 1]);
  }
  times.push(now);

  const each = (h, time) => (time >= now ? h.price * h.fx : priceAt(h.points, time) * (h.fxPoints?.length ? priceAt(h.fxPoints, time) : h.fx));
  const worth = (time) => {
    const counted = Math.max(time, first);
    return Math.round(trades.reduce((total, { h, trade, start }) =>
      (start <= counted ? total + trade.units * each(h, time) * 100 : total), 0));
  };
  const points = times.map((time) => [time, worth(time)]);
  const from = Math.max(points.findIndex(([time]) => time >= first), 0);

  const opening = first < times[0];
  const added = trades.filter(({ start }) => !opening || start > times[0]).reduce((total, { h, trade, start }) =>
    total + (trade.units > 0 && trade.date ? trade.cost : trade.got !== undefined ? -trade.got
      : trade.units * each(h, start) * 100), 0);
  const gain = Math.round(points.at(-1)[1] - (opening ? points[0][1] : 0) - added);
  const marks = trades.filter(({ start }) => start > times[0])
    .map(({ h, trade, start }) => ({ index: Math.max(times.findIndex((time) => time >= start), 0), text: `${trade.units < 0 ? "sold" : trade.date ? "bought" : "added"} ${h.name}` }));
  return { points, from, gain, marks, since: opening ? null : first };
}

/** Past prices from a month before you first bought, since "all" would start when the company did. */
export function sinceFirst(holdings, quotes) {
  const first = Math.min(...holdings.flatMap((h) => h.trades.filter((t) => t.units > 0).map(startOf))) - 30 * 86_400;
  return new Map([...quotes].map(([symbol, quote]) => {
    const points = quote.points.filter(([time]) => time >= first);
    return [symbol, points.length > 1 ? { ...quote, points } : quote];
  }));
}

const BACK = { day: 1, week: 7, month: 30, year: 365, five: 1826 };

/**
 * Your whole total, one point a day, ending at what it is now. Days the app
 * wasn't open keep the total from before them. `gain` includes money you added.
 */
export function everything(past, total, range, now = new Date()) {
  const today = toDay(now);
  const saved = Object.keys(past).filter((day) => day < today).sort();
  if (!saved.length) return null;
  const start = range === "all" ? saved[0] : addDays(today, -BACK[range]);
  const late = range === "all" || saved[0] > start;
  let day = late ? saved[0] : start;
  let value = past[saved.findLast((earlier) => earlier <= day)];
  const points = [];
  const step = daysBetween(day, today) > 3 * 366 ? 7 : 1;
  for (; day < today; day = addDays(day, step)) {
    for (let n = step - 1; n >= 0; n--) value = past[addDays(day, -n)] ?? value;
    points.push([dayStart(day), value]);
  }
  points.push([Math.floor(now / 1000), total]);
  return { points, from: 0, gain: total - points[0][1], marks: [], since: late ? points[0][0] : null };
}
