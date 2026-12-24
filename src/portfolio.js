// All the arithmetic, with no screen code. Money is kept in whole cents, so
// the rows on screen always add up to the totals above them.

export const EMPTY = { version: 1, hidden: false, theme: null, holdings: [], deposits: [] };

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

/** Buying more of something you already hold adds to it, at the newest price. */
export function buy(state, purchase) {
  const { kind, name, symbol = null, currency = null, units, paid, price = paid, fx = 1 } = purchase;
  const cost = purchaseCost(units, paid, fx);
  const held = state.holdings.find((h) => sameHolding(h, { kind, name, symbol }));
  const holdings = held
    ? state.holdings.map((h) =>
        h === held ? { ...h, units: tidyUnits(h.units + units), cost: h.cost + cost, price, fx } : h,
      )
    : [...state.holdings, { id: newId(), kind, name: name.trim(), symbol, currency, units, cost, price, fx }];
  return { ...state, holdings };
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

/** Selling part of a holding keeps its average cost. Selling all of it removes it. */
export function sell(state, id, units) {
  const holdings = state.holdings.flatMap((h) => {
    if (h.id !== id) return [h];
    const left = tidyUnits(h.units - units);
    if (left <= 0) return [];
    return [{ ...h, units: left, cost: Math.round((h.cost * left) / h.units) }];
  });
  return { ...state, holdings };
}

export function setPrice(state, id, price) {
  return { ...state, holdings: state.holdings.map((h) => (h.id === id ? { ...h, price } : h)) };
}

/* Term deposits */

export function openDeposit(state, { bank, amount, rate, months, start }) {
  const deposit = {
    id: newId(),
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
  return kind === "deposit" ? state.deposits : state.holdings.filter((h) => h.kind === kind);
}

export function totals(state, today = toDay()) {
  const result = {
    share: sum(itemsOf(state, "share"), holdingValue),
    etf: sum(itemsOf(state, "etf"), holdingValue),
    deposit: sum(state.deposits, (d) => depositValue(d, today)),
  };
  return { ...result, all: result.share + result.etf + result.deposit };
}
