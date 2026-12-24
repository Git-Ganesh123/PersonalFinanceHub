// Live prices, by way of the Rust side, which is the only part that touches the network.

import { CURRENCY } from "./config.js";

const invoke = window.__TAURI__?.core.invoke;
const ask = (command, args) => (invoke ? invoke(command, args) : Promise.reject("offline"));

export const search = (query) => ask("search", { query });
export const history = (symbol, range) => ask("quote", { symbol, range });

/** Some exchanges quote in hundredths, such as London's pence. */
const HUNDREDTHS = { GBp: "GBP", GBX: "GBP", ZAc: "ZAR", ILA: "ILS" };

/** How much one unit of a currency is worth in yours. */
export async function rate(currency) {
  const whole = HUNDREDTHS[currency] ?? currency;
  const scale = whole === currency ? 1 : 0.01;
  if (whole === CURRENCY) return scale;
  return (await history(`${whole}${CURRENCY}=X`, "day")).price * scale;
}

/** The latest price of one ticker, with what's needed to value it in your currency. */
export async function latest(symbol, rates = new Map()) {
  const quote = await history(symbol, "day");
  if (!rates.has(quote.currency)) rates.set(quote.currency, rate(quote.currency));
  const fx = await rates.get(quote.currency);
  return { price: quote.price, previous: quote.previous, at: quote.at, currency: quote.currency, fx };
}

/** Fresh prices for every ticker that answers. The rest keep their last price. */
export async function latestAll(symbols) {
  const rates = new Map();
  const results = await Promise.allSettled(symbols.map((symbol) => latest(symbol, rates)));
  return new Map(symbols.flatMap((s, i) => (results[i].status === "fulfilled" ? [[s, results[i].value]] : [])));
}

/** A sentence for a price that didn't load. */
export function explain(error) {
  if (error === "not-found") return "No prices found for this one.";
  if (error === "offline") return "No connection to live prices right now.";
  return "Live prices aren’t answering right now.";
}
