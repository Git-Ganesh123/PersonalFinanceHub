// All the arithmetic, with no screen code. Money is kept in whole cents, so
// the rows on screen always add up to the totals above them.

import { formatDay } from "./format.js";

export const VERSION = 2;
export const EMPTY = {
  version: VERSION, hidden: false, theme: null, holdings: [], savings: [], deposits: [],
  watch: [], goal: null, // shares you follow but don't own, and a total to aim for in cents
  // The total at the end of each day the app was open, as { "YYYY-MM-DD": cents }, and which line the graph shows.
  past: {}, graph: "shares",
  // `moves` is the percent that counts as a big one, or false. `told` is the day of each ticker's last alert.
  alerts: { moves: false, deposits: false, savings: false }, told: {},
};

export const KINDS = [
  { id: "share", label: "Shares", short: "Shares", add: "Add a share" },
  { id: "etf", label: "ETFs", short: "ETFs", add: "Add an ETF" },
  { id: "saving", label: "Savings", short: "Savings", add: "Add a savings account" },
  { id: "deposit", label: "Term deposits", short: "Deposits", add: "Add a term deposit" },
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
 * Works out units, cost and sales from a holding's trades. Trades replay by when
 * they were entered, with the id settling ties, so the result never depends on
 * the order of the list. A sale takes its share of the average cost.
 */
function replay(list) {
  const trades = [...list].sort((a, b) => a.made - b.made || (a.id < b.id ? -1 : 1));
  const sales = [];
  let units = 0;
  let cost = 0;
  let short = false; // whether a sale was of more than there was
  for (const trade of trades) {
    const after = tidyUnits(units + trade.units);
    const next = Math.max(after, 0);
    short ||= after < 0;
    if (trade.units > 0) {
      cost += trade.cost;
    } else {
      const left = next && units ? Math.round((cost * next) / units) : 0;
      sales.push({ trade, units: tidyUnits(units - next), cost: cost - left });
      cost = left;
    }
    units = next;
  }
  return { trades, units, cost, sales, short };
}

function tally(h) {
  const { trades, units, cost } = replay(h.trades);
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

/**
 * `price` is what each unit sold for, in the currency it trades in. A holding
 * stays in the file once it's all sold, but `itemsOf` and the totals leave it out.
 */
export function sell(state, id, { units, price, fx = 1, date = toDay(), tradeId = newId() }) {
  const trade = { id: tradeId, made: stamp(), date, units: -units, got: purchaseCost(units, price, fx) };
  return putTrade(state, id, trade);
}

/** What a sale would make or lose, before it's saved. */
export const saleGain = (h, { units, price, fx = 1 }) =>
  purchaseCost(units, price, fx) - (h.cost - (units < h.units ? Math.round((h.cost * tidyUnits(h.units - units)) / h.units) : 0));

export const putTrade = (state, id, trade) =>
  changeHolding(state, id, (h) => tally({ ...h, trades: [...h.trades, trade] }));

/** Every sale and what it made or lost, latest first. Those saved before prices were kept are left out. */
export function salesOf(state) {
  return state.holdings
    .flatMap((h) => replay(h.trades).sales.filter(({ trade }) => trade.got !== undefined).map(({ trade, units, cost }) =>
      ({ id: trade.id, made: trade.made, date: trade.date, holding: h, trade, units, cost, got: trade.got, gain: trade.got - cost })))
    .sort((a, b) => (a.date < b.date ? 1 : a.date > b.date ? -1 : b.made - a.made));
}

/** Undoes one buy or sale, wherever it is. */
export function removeTrade(state, tradeId) {
  const holdings = state.holdings
    .map((h) => (h.trades.some((t) => t.id === tradeId) ? tally({ ...h, trades: h.trades.filter((t) => t.id !== tradeId) }) : h))
    .filter((h) => h.trades.length);
  return { ...state, holdings };
}

/** Corrects one buy or sale. `change` holds what's different: units, cost, got or date. */
export const changeTrade = (state, id, tradeId, change) => changeHolding(state, id, (h) => {
  const old = h.trades.find((t) => t.id === tradeId);
  // With no ticker, what you paid also stood for the price now, unless you've changed that since.
  const mirrored = !h.symbol && change.cost && purchaseCost(old.units, h.price) === old.cost;
  const price = mirrored ? change.cost / (change.units ?? old.units) / 100 : h.price;
  return tally({ ...h, price, trades: h.trades.map((t) => (t.id === tradeId ? { ...t, ...change } : t)) });
});

/** Why a buy or sale can't be corrected like this, or removed when `change` is null. Null when it can. */
export function tradeProblem(h, tradeId, change) {
  const { trades, short } = replay(h.trades.flatMap((t) => (t.id !== tradeId ? [t] : change ? [{ ...t, ...change }] : [])));
  if (short) return change ? "That would mean you sold more than you had." : "You sold some of these later. Delete that sale first.";
  const since = boughtOn({ trades });
  const early = since && trades.find((t) => t.units < 0 && t.date && t.date < since);
  return early ? `You can’t sell before you buy, and there’s a sale on ${formatDay(early.date)}.` : null;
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
  const fresh = (item) => {
    if (!quotes.has(item.symbol)) return item;
    const { points, ...quote } = quotes.get(item.symbol); // today's points are for the small graphs, not the file
    return { ...item, ...quote };
  };
  return { ...state, holdings: state.holdings.map(fresh), watch: state.watch.map(fresh) };
}

/** What live-priced holdings gained or lost today, or null if none has traded today. */
export function changeToday(state, today = toDay()) {
  const traded = state.holdings.filter((h) => h.previous && h.at && toDay(new Date(h.at * 1000)) === today);
  if (!traded.length) return null;
  return sum(traded, (h) => holdingValue(h) - cents(h.units * h.previous * h.fx));
}

const tradedToday = (item, today) => item.previous && item.at && toDay(new Date(item.at * 1000)) === today;

/** What moved most today by percent, among what you own and what you watch. */
export function movers(state, count = 3, today = toDay()) {
  const owned = new Set(state.holdings.filter((h) => h.units).map((h) => h.symbol));
  return [...state.holdings.filter((h) => h.units), ...state.watch.filter((w) => !owned.has(w.symbol))]
    .filter((item) => tradedToday(item, today) && item.price !== item.previous)
    .map((item) => ({ item, ratio: item.price / item.previous - 1, change: item.units ? holdingValue(item) - cents(item.units * item.previous * item.fx) : null }))
    .sort((a, b) => Math.abs(b.ratio) - Math.abs(a.ratio)).slice(0, count);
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

/** Corrects a deposit, given the same things as opening one. */
export const changeDeposit = (state, id, deposit) =>
  restore(state, "deposits", openDeposit(EMPTY, { ...deposit, id }).deposits[0]);

/** Terms are whole months, but only their last day is kept. */
export function monthsOf(d) {
  const [[y1, m1], [y2, m2]] = [d.start, d.end].map((day) => day.split("-").map(Number));
  return (y2 - y1) * 12 + m2 - m1;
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

/* Savings accounts */

export function openSaving(state, { bank, account, amount, rate = null, day = toDay(), id = newId() }) {
  const saving = { id, bank: bank.trim(), account: account.trim(), rate, amount: cents(amount), day };
  return { ...state, savings: [...state.savings, saving] };
}

/** Corrects an account. The day of its balance changes only when the balance does. */
export function changeSaving(state, id, { bank, account, amount, rate, day = toDay() }) {
  return { ...state, savings: state.savings.map((s) => (s.id !== id ? s
    : { ...s, bank: bank.trim(), account: account.trim(), rate, amount: cents(amount), day: cents(amount) === s.amount ? s.day : day })) };
}

/** `amount` is in dollars and `day` is when the balance was right. */
export function setBalance(state, id, amount, day = toDay()) {
  return { ...state, savings: state.savings.map((s) => (s.id === id ? { ...s, amount: cents(amount), day } : s)) };
}

/** When to be reminded to put money in: { every, start, amount in cents or null }, or null for never. */
export const setTopUp = (state, id, topUp) =>
  ({ ...state, savings: state.savings.map((s) => (s.id === id ? { ...s, topUp } : s)) });

/* Everything you add leaves and comes back the same way. `list` is "holdings", "savings", "deposits" or "watch". */

export const remove = (state, list, id) => ({ ...state, [list]: state[list].filter((item) => item.id !== id) });
/** Puts an item back as it was: in its place if it's still there, or else at the end. */
export const restore = (state, list, item) => ({
  ...state, [list]: state[list].some(({ id }) => id === item.id) ? state[list].map((i) => (i.id === item.id ? item : i)) : [...state[list], item],
});

/* Totals */

/** Keeps today's total, replacing the one from earlier today. Nothing is kept until there's something to count. */
export function keepTotal(state, today = toDay()) {
  const { all } = totals(state, today);
  if (state.past[today] === all || (!all && !Object.keys(state.past).length)) return state;
  return { ...state, past: { ...state.past, [today]: all } };
}

export function itemsOf(state, kind) {
  if (kind === "deposit") return state.deposits;
  if (kind === "saving") return state.savings;
  return state.holdings.filter((h) => h.kind === kind && h.units > 0);
}

export function totals(state, today = toDay()) {
  const result = {
    share: sum(itemsOf(state, "share"), holdingValue),
    etf: sum(itemsOf(state, "etf"), holdingValue),
    saving: sum(state.savings, (s) => s.amount),
    deposit: sum(state.deposits, (d) => depositValue(d, today)),
  };
  return { ...result, all: result.share + result.etf + result.saving + result.deposit };
}
