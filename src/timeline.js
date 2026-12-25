// What shares and ETFs were worth over time, worked out from past prices and your trades. No screen code.

import { dayStart } from "./live.js";

/**
 * When a trade began to count. One without a purchase date counts from when it
 * was typed in, because nothing says you had it any earlier.
 */
const startOf = (trade) => (trade.date ? dayStart(trade.date) : trade.made / 1000);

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
 * `quotes` maps each ticker to { points, price, at, fx }. Gives back:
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
  const trades = held.flatMap((h) => h.trades.map((trade) => ({ h, trade, start: startOf(trade) })));
  if (!trades.length) return null;

  const first = Math.min(...trades.filter(({ trade }) => trade.units > 0).map(({ start }) => start));
  const now = Math.max(...held.map((h) => h.at));
  const times = [...new Set(held.flatMap((h) => h.points.map(([time]) => time)))].filter((time) => time < now).sort((a, b) => a - b);
  times.push(now);

  const worth = (time) => {
    const counted = Math.max(time, first);
    return Math.round(trades.reduce((total, { h, trade, start }) =>
      (start <= counted ? total + trade.units * (time === now ? h.price : priceAt(h.points, time)) * h.fx * 100 : total), 0));
  };
  const points = times.map((time) => [time, worth(time)]);
  const from = Math.max(points.findIndex(([time]) => time >= first), 0);

  const opening = first < times[0];
  const added = trades.filter(({ start }) => !opening || start > times[0]).reduce((total, { h, trade, start }) =>
    total + (trade.units > 0 && trade.date ? trade.cost : trade.got !== undefined ? -trade.got
      : trade.units * priceAt(h.points, start) * h.fx * 100), 0);
  const gain = Math.round(points.at(-1)[1] - (opening ? points[0][1] : 0) - added);
  const marks = trades.filter(({ trade, start }) => start > times[0] && (trade.date || trade.units < 0))
    .map(({ h, trade, start }) => ({ index: Math.max(times.findIndex((time) => time >= start), 0), text: `${trade.units > 0 ? "bought" : "sold"} ${h.name}` }));
  return { points, from, gain, marks, since: opening ? null : first };
}
