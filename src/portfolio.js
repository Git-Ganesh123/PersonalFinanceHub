// All the arithmetic, with no screen code. Money is kept in whole cents, so
// the rows on screen always add up to the totals above them.

export const VERSION = 2;
export const EMPTY = { version: VERSION, hidden: false, theme: null, holdings: [], deposits: [] };

export const KINDS = [
  { id: "share", label: "Shares", short: "Shares" },
  { id: "etf", label: "ETFs", short: "ETFs" },
  { id: "deposit", label: "Term deposits", short: "Deposits" },
];

const cents = (dollars) => Math.round(Number((dollars * 100).toPrecision(15)));
const tidyUnits = (n) => Math.round(n * 1e8) / 1e8;
const sum = (list, fn) => list.reduce((total, item) => total + fn(item), 0);
const newId = () => crypto.randomUUID();
const sameName = (a, b) => a.trim().toLowerCase() === b.trim().toLowerCase();

/** Reads "1,234.50" or "$1,234.50". Returns null for anything that isn't a plain positive number. */
export function parseNumber(text) {
  const clean = String(text).replace(/[\s,$]/g, "");
  if (!/^(\d+\.?\d*|\.\d+)$/.test(clean)) return null;
  const n = Number(clean);
  return Number.isFinite(n) ? n : null;
}

/* Dates are plain YYYY-MM-DD strings in local time. */

export function toDay(date = new Date()) {
  const pad = (n) => String(n).padStart(2, "0");
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

/** Adds months, staying in the target month: 31 Jan plus one month is 28 or 29 Feb. */
export function addMonths(day, months) {
  const [y, m, d] = day.split("-").map(Number);
  const lastDay = new Date(y, m + months, 0).getDate();
  return toDay(new Date(y, m - 1 + months, Math.min(d, lastDay)));
}

export function addDays(day, days) {
  const [y, m, d] = day.split("-").map(Number);
  return toDay(new Date(y, m - 1, d + days));
}

export function daysBetween(start, end) {
  return Math.round((Date.parse(end) - Date.parse(start)) / 86_400_000);
}

/* Shares and ETFs

   `price` is in the currency the holding trades in, and `fx` turns that into
   yours. `cost` is already in yours. Holdings without a `symbol` have no live
   price, so theirs is whatever you last typed. */

export const holdingValue = (h) => cents(h.units * h.price * h.fx);
export const holdingGain = (h) => holdingValue(h) - h.cost;
export const purchaseCost = (units, price, fx = 1) => cents(units * price * fx);

const sameHolding = (h, { kind, name, symbol }) =>
  h.symbol || symbol ? h.symbol === symbol : h.kind === kind && sameName(h.name, name);

/**
 * Works out units and cost from a holding's trades. Trades replay by when they
 * were entered, with the id settling ties, so the result never depends on the
 * order of the list. A sale takes its share of the average cost.
 */
function tally(h) {
  const trades = [...h.trades].sort((a, b) => a.made - b.made || (a.id < b.id ? -1 : 1));
  let units = 0;
  let cost = 0;
  for (const trade of trades) {
    const next = Math.max(tidyUnits(units + trade.units), 0);
    if (trade.units > 0) cost += trade.cost;
    else cost = next && units ? Math.round((cost * next) / units) : 0;
    units = next;
  }
  return { ...h, trades, units, cost };
}

const changeHolding = (state, id, change) => ({
  ...state, holdings: state.holdings.map((h) => (h.id === id ? change(h) : h)),
});

let last = 0;
/** The time in milliseconds, nudged so that no two trades share one. */
const stamp = () => (last = Math.max(Date.now(), last + 1));

/**
 * Buying more of something you already hold adds to it. `paid` is per unit in
 * the currency it trades in, and `paidFx` is the exchange rate when you bought.
 */
export function buy(state, purchase) {
  const { kind, name, symbol = null, currency = null, units, paid, date = null, price = paid, fx = 1, paidFx = fx, id = newId() } = purchase;
  const trade = { id, made: stamp(), date, units, cost: purchaseCost(units, paid, paidFx) };
  const held = state.holdings.find((h) => sameHolding(h, { kind, name, symbol }));
  // An older purchase says nothing about what a holding you price yourself is worth now.
  const now = held?.units && date && !symbol ? {} : { price, fx };
  if (held) return changeHolding(state, held.id, (h) => tally({ ...h, ...now, trades: [...h.trades, trade] }));
  const holding = tally({ id: newId(), kind, name: name.trim(), symbol, currency, price, fx, trades: [trade] });
  return { ...state, holdings: [...state.holdings, holding] };
}

/** A holding stays in the file once it's all sold, but `itemsOf` and the totals leave it out. */
export function sell(state, id, units, tradeId = newId()) {
  const trade = { id: tradeId, made: stamp(), date: toDay(), units: -units };
  return changeHolding(state, id, (h) => tally({ ...h, trades: [...h.trades, trade] }));
}

/** Undoes one buy or sale, wherever it is. */
export function removeTrade(state, tradeId) {
  const holdings = state.holdings
    .map((h) => (h.trades.some((t) => t.id === tradeId) ? tally({ ...h, trades: h.trades.filter((t) => t.id !== tradeId) }) : h))
    .filter((h) => h.trades.length);
  return { ...state, holdings };
}

/** The earliest day you said you bought it, or null. */
export const boughtOn = (h) =>
  h.trades.filter((t) => t.units > 0 && t.date).map((t) => t.date).sort()[0] ?? null;

/** Brings a saved file up to the current shape. Throws for one from a newer app. */
export function upgrade(saved) {
  if (saved.version > VERSION) throw "These numbers were saved by a newer Finance Hub. Update the app to open them.";
  const holdings = saved.holdings.map((h) =>
    h.trades ? h : { ...h, trades: [{ id: `${h.id}-0`, made: 0, date: null, units: h.units, cost: h.cost }] });
  return { ...EMPTY, ...saved, version: VERSION, holdings };
}

/** Applies fresh prices: a Map from symbol to { price, previous, at, fx }. */
export function applyQuotes(state, quotes) {
  const holdings = state.holdings.map((h) => (quotes.has(h.symbol) ? { ...h, ...quotes.get(h.symbol) } : h));
  return { ...state, holdings };
}

/** What live-priced holdings gained or lost today, or null if none has traded today. */
export function changeToday(state, today = toDay()) {
  const traded = state.holdings.filter((h) => h.previous && h.at && toDay(new Date(h.at * 1000)) === today);
  if (!traded.length) return null;
  return sum(traded, (h) => holdingValue(h) - cents(h.units * h.previous * h.fx));
}

export const setPrice = (state, id, price) => changeHolding(state, id, (h) => ({ ...h, price }));

/* Term deposits */

export function openDeposit(state, { bank, amount, rate, months, start, id = newId() }) {
  const deposit = {
    id,
    bank: bank.trim(),
    amount: cents(amount),
    rate,
    start,
    end: addMonths(start, months),
  };
  return { ...state, deposits: [...state.deposits, deposit] };
}

export function closeDeposit(state, id) {
  return { ...state, deposits: state.deposits.filter((d) => d.id !== id) };
}

/** Puts back a deposit that was closed by mistake. */
export function reopenDeposit(state, deposit) {
  return { ...closeDeposit(state, deposit.id), deposits: [...closeDeposit(state, deposit.id).deposits, deposit] };
}

export const isMatured = (d, today = toDay()) => d.end <= today;

/** Simple interest over the actual days, on a 365-day year, paid at maturity. */
export const depositInterest = (d) =>
  Math.round((d.amount * d.rate * daysBetween(d.start, d.end)) / 36_500);

export const depositAtMaturity = (d) => d.amount + depositInterest(d);

/** What the deposit has grown to by a day, if interest builds up evenly over the term. */
export function depositOn(d, day) {
  const term = daysBetween(d.start, d.end);
  const held = Math.min(Math.max(daysBetween(d.start, day), 0), term);
  return d.amount + Math.round((d.amount * d.rate * held) / 36_500);
}

/** Interest counts only once it's earned: the day the term ends. */
export const depositValue = (d, today = toDay()) =>
  isMatured(d, today) ? depositAtMaturity(d) : d.amount;

/* Totals */

export function itemsOf(state, kind) {
  return kind === "deposit" ? state.deposits : state.holdings.filter((h) => h.kind === kind && h.units > 0);
}

export function totals(state, today = toDay()) {
  const result = {
    share: sum(itemsOf(state, "share"), holdingValue),
    etf: sum(itemsOf(state, "etf"), holdingValue),
    deposit: sum(state.deposits, (d) => depositValue(d, today)),
  };
  return { ...result, all: result.share + result.etf + result.deposit };
}
