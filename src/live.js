// Live prices, by way of the Rust side, which is the only part that touches the network.

import { CURRENCY } from "./config.js";
import { addDays } from "./portfolio.js";

const invoke = window.__TAURI__?.core.invoke;
const ask = (command, args) => (invoke ? invoke(command, args) : Promise.reject("offline"));

export async function search(query) {
  const found = (await ask("search", { query })).map(atHome);
  return found.filter(({ symbol }, i) => found.findIndex((m) => m.symbol === symbol) === i);
}
/** Yahoo lists coins in US dollars. Most have a price in your currency too, so that's tried first. */
const atHome = (match) => (match.kind !== "crypto" ? match
  : { ...match, name: match.name.replace(/ [A-Z]{3}$/, ""), symbol: match.symbol.replace(/-[A-Z]{3}$/, `-${CURRENCY}`), listed: match.symbol });
export const history = (symbol, range) => ask("quote", { symbol, range });

/** Midnight at the start of a YYYY-MM-DD day, in Unix seconds. */
export const dayStart = (day) => {
  const [y, m, d] = day.split("-").map(Number);
  return Math.floor(new Date(y, m - 1, d) / 1000);
};
/** Prices from a day until now. */
export const since = (symbol, day) => ask("since", { symbol, from: dayStart(day) });

/** Some exchanges quote in hundredths, such as London's pence. */
const HUNDREDTHS = { GBp: "GBP", GBX: "GBP", ZAc: "ZAR", ILA: "ILS" };

/** How much one unit of a currency is worth in yours. */
export async function rate(currency) {
  const whole = HUNDREDTHS[currency] ?? currency;
  const scale = whole === currency ? 1 : 0.01;
  if (whole === CURRENCY) return scale;
  return (await history(`${whole}${CURRENCY}=X`, "day")).price * scale;
}

/** The same for several currencies, leaving out any that don't answer. */
export async function rateAll(currencies) {
  const found = await Promise.allSettled(currencies.map(rate));
  return new Map(currencies.flatMap((c, i) => (found[i].status === "fulfilled" ? [[c, found[i].value]] : [])));
}

/** Every dividend and split of the last 10 years. The span is fixed, so it says nothing about when you bought. */
export async function events(symbol) {
  const { offset, dividends, splits } = await ask("events", { symbol });
  const day = (at) => new Date((at + offset) * 1000).toISOString().slice(0, 10); // where it trades
  return {
    dividends: dividends.map(([at, amount]) => ({ day: day(at), amount })),
    splits: splits.map(([at, into, from]) => ({ day: day(at), at, into, from })),
  };
}

/** The same for every ticker that answers. */
export async function eventsAll(symbols) {
  const results = await Promise.allSettled(symbols.map(events));
  return new Map(symbols.flatMap((s, i) => (results[i].status === "fulfilled" ? [[s, results[i].value]] : [])));
}

/** Past exchange rates as [seconds, rate], or none for your own currency or when they don't load. */
async function rateHistory(currency, range) {
  const whole = HUNDREDTHS[currency] ?? currency;
  if (whole === CURRENCY) return [];
  const scale = whole === currency ? 1 : 0.01;
  const past = await history(`${whole}${CURRENCY}=X`, range).catch(() => null);
  return past?.points.map(([time, price]) => [time, price * scale]) ?? [];
}

/** The latest price of one ticker, with what's needed to value it in your currency. */
export async function latest(symbol, rates = new Map()) {
  const quote = await history(symbol, "day");
  if (!rates.has(quote.currency)) rates.set(quote.currency, rate(quote.currency));
  const fx = await rates.get(quote.currency);
  return { price: quote.price, previous: quote.previous, at: quote.at, currency: quote.currency, fx, points: quote.points };
}

/** The ticker and latest price of something picked from the search. */
export async function priced({ symbol, listed = symbol }) {
  try {
    return { symbol, quote: await latest(symbol) };
  } catch (error) {
    if (error !== "not-found" || listed === symbol) throw error;
    return { symbol: listed, quote: await latest(listed) };
  }
}

/** What a ticker closed at on a day, or on the last trading day before it, and the exchange rate then. */
export async function closing(symbol, day) {
  const until = dayStart(addDays(day, 1));
  const { price, currency } = await ask("close", { symbol, until });
  const whole = HUNDREDTHS[currency] ?? currency;
  const scale = whole === currency ? 1 : 0.01;
  if (whole === CURRENCY) return { price, currency, fx: scale };
  const rate = await ask("close", { symbol: `${whole}${CURRENCY}=X`, until });
  return { price, currency, fx: rate.price * scale };
}

/** Fresh prices for every ticker that answers. The rest keep their last price. */
export async function latestAll(symbols) {
  const rates = new Map();
  const results = await Promise.allSettled(symbols.map((symbol) => latest(symbol, rates)));
  return new Map(symbols.flatMap((s, i) => (results[i].status === "fulfilled" ? [[s, results[i].value]] : [])));
}

/** Price history for every ticker that answers, with what's needed to value it in your currency. */
export async function historyAll(symbols, range) {
  const rates = new Map();
  const load = async (symbol) => {
    const { currency, points, price, at } = await history(symbol, range);
    if (!rates.has(currency)) rates.set(currency, Promise.all([rate(currency), rateHistory(currency, range)]));
    const [fx, fxPoints] = await rates.get(currency);
    return [symbol, { points, price, at, fx, fxPoints }];
  };
  const results = await Promise.allSettled(symbols.map(load));
  return new Map(results.filter((r) => r.status === "fulfilled").map((r) => r.value));
}

/** A sentence for a price that didn't load. */
export function explain(error) {
  if (error === "not-found") return "No prices found for this one.";
  if (error === "offline") return "No connection to live prices right now.";
  return "Live prices aren’t answering right now.";
}
