// All the arithmetic, with no screen code. Money is kept in whole cents, so
// the rows on screen always add up to the totals above them.

import { formatDay } from "./format.js";

export const VERSION = 4;
export const EMPTY = {
  version: VERSION, hidden: false, theme: null, holdings: [], savings: [], deposits: [],
  closed: [], // term deposits you took out, kept because their interest still counts for tax
  others: [], // anything else you own or owe, as { id, type, name, amount in cents, day }
  watch: [], goal: null, // shares you follow but don't own, and a total to aim for in cents
  // The total at the end of each day the app was open, as { "YYYY-MM-DD": cents }, and what the graph shows:
  // "shares" for shares and ETFs together, "share", "etf", "crypto" or "all".
  // `earlier` holds totals you typed in, from before there was an app to keep them.
  past: {}, earlier: {}, graph: "shares",
  // `moves` is the percent that counts as a big one, or false. `told` is the day of each ticker's last alert.
  alerts: { moves: false, deposits: false, savings: false, bonus: false, checkIn: false }, told: {},
  backedUp: null, // the day of the last backup file
  checkIn: null, // the last monthly check-in, as { month: "YYYY-MM", day }
};

export const KINDS = [
  { id: "share", label: "Shares", short: "Shares", add: "Add a share" },
  { id: "etf", label: "ETFs", short: "ETFs", add: "Add an ETF" },
  { id: "crypto", label: "Crypto", short: "Crypto", add: "Add crypto" },
  { id: "saving", label: "Savings", short: "Savings", add: "Add a savings account" },
  { id: "deposit", label: "Term deposits", short: "Deposits", add: "Add a term deposit" },
  { id: "other", label: "Other", short: "Other", add: "Add super, property or a loan" },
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

/* Shares, ETFs and crypto

   `price` is in the currency the holding trades in, and `fx` turns that into
   yours. `cost` is already in yours. Holdings without a `symbol` have no live
   price, so theirs is whatever you last typed. */

export const holdingValue = (h) => cents(h.units * h.price * h.fx);
/** Dividends you said you got, in cents. They're kept as { the day the share went ex-dividend: cents }, with 0 for a no. */
export const dividendsOf = (h) => sum(Object.values(h.dividends ?? {}), (n) => n);
export const holdingGain = (h) => holdingValue(h) - h.cost + dividendsOf(h);
export const purchaseCost = (units, price, fx = 1) => cents(units * price * fx);

const sameHolding = (h, { kind, name, symbol }) =>
  h.symbol || symbol ? h.symbol === symbol : h.kind === kind && sameName(h.name, name);

/**
 * Works out units, cost and sales from a holding's trades. Trades replay by when
 * they were entered, with the id settling ties, so the result never depends on
 * the order of the list. A sale takes its share of the average cost, and a
 * split multiplies what was entered before it.
 */
function replay(list) {
  const trades = [...list].sort((a, b) => a.made - b.made || (a.id < b.id ? -1 : 1));
  const sales = [];
  let units = 0;
  let cost = 0;
  let short = false; // whether a sale was of more than there was
  for (const trade of trades) {
    if (trade.split) {
      units = tidyUnits(units * trade.split);
      continue;
    }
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

/** Kept only when there is one: brokerage in cents, already counted in `cost` or taken off `got`. */
const feeOf = (fee) => (fee ? { fee } : {});

let last = 0;
/** The time in milliseconds, nudged so that no two trades share one. */
const stamp = () => (last = Math.max(Date.now(), last + 1));

/**
 * Buying more of something you already hold adds to it. `paid` is per unit in
 * the currency it trades in, as is `fee`, and `paidFx` is the exchange rate when
 * you bought. Brokerage is part of what a purchase cost you.
 */
export function buy(state, purchase) {
  const { kind, name, symbol = null, currency = null, units, paid, date = null, price = paid, fx = 1, paidFx = fx, fee = 0, id = newId() } = purchase;
  const trade = { id, made: stamp(), date, units, cost: purchaseCost(units, paid, paidFx) + cents(fee * paidFx), ...feeOf(cents(fee * paidFx)) };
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
export function sell(state, id, { units, price, fx = 1, fee = 0, date = toDay(), tradeId = newId() }) {
  const trade = { id: tradeId, made: stamp(), date, units: -units, got: purchaseCost(units, price, fx) - cents(fee * fx), ...feeOf(cents(fee * fx)) };
  return putTrade(state, id, trade);
}

/** What a sale would make or lose, before it's saved. */
export const saleGain = (h, { units, price, fx = 1, fee = 0 }) =>
  purchaseCost(units, price, fx) - cents(fee * fx) - (h.cost - (units < h.units ? Math.round((h.cost * tidyUnits(h.units - units)) / h.units) : 0));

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
    .filter((h) => h.trades.some((t) => !t.split));
  return { ...state, holdings };
}

/** Corrects one buy or sale. `change` holds what's different: units, cost, got, fee or date. */
export const changeTrade = (state, id, tradeId, change) => changeHolding(state, id, (h) => {
  const old = h.trades.find((t) => t.id === tradeId);
  // With no ticker, what you paid also stood for the price now, unless you've changed that since.
  const mirrored = !h.symbol && change.cost && purchaseCost(old.units, h.price) === old.cost - (old.fee ?? 0);
  const price = mirrored ? (change.cost - (change.fee ?? old.fee ?? 0)) / (change.units ?? old.units) / 100 : h.price;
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

/* Splits and dividends

   `events` maps each ticker to { dividends: [{ day, amount }], splits: [{ day,
   at, into, from }] }, where every `from` shares became `into`. Past prices and
   dividends already count in today's shares, so trades have to as well. */

const FIRST = Date.UTC(2026, 11, 23); // the app's first day, for trades saved before the time was
const madeAt = (trade) => Math.max(trade.made, FIRST);
export const dayOf = (trade) => trade.date ?? toDay(new Date(madeAt(trade)));

/** How many of today's shares one from a moment has become. */
const splitSince = (h, time) => h.trades.reduce((ratio, t) => (t.split && t.made > time ? ratio * t.split : ratio), 1);

/** The buys and sales, counted in today's shares. */
export const evened = (h) =>
  h.trades.filter((t) => !t.split).map((t) => ({ ...t, units: tidyUnits(t.units * splitSince(h, t.made)) }));

/** What you held as a day began, counted in today's shares. */
export const unitsBefore = (h, day) => tidyUnits(sum(evened(h).filter((t) => dayOf(t) < day), (t) => t.units));

/** Adds each split the prices already show. What was typed in after a split already counts it. */
export function applySplits(state, events) {
  return { ...state, holdings: state.holdings.map((h) => {
    const fresh = (events.get(h.symbol)?.splits ?? []).filter(({ day, at }) =>
      at <= (h.at ?? 0) && !h.trades.some((t) => t.split && t.date === day) && !h.notSplit?.includes(day)
      && h.trades.some((t) => !t.split && madeAt(t) < at * 1000));
    if (!fresh.length) return h;
    const splits = fresh.map(({ day, at, into, from }) => ({ id: `${h.id}:split:${day}`, made: at * 1000, date: day, units: 0, split: into / from, into, from, seen: !h.units }));
    // A price to watch for shrinks along with the price.
    const ratio = splits.reduce((all, { split }) => all * split, 1);
    return tally({ ...h, ...(h.target && { target: { ...h.target, price: h.target.price / ratio } }), trades: [...h.trades, ...splits] });
  }) };
}

/** The first split you haven't been told about, as { holding, trade }, or null. */
export function newSplit(state) {
  for (const holding of state.holdings) {
    const trade = holding.trades.find((t) => t.split && !t.seen);
    if (trade) return { holding, trade };
  }
  return null;
}

/** Your answer to a split: right keeps it, and wrong takes it back out for good. */
export const answerSplit = (state, id, day, right) => changeHolding(state, id, (h) => (right
  ? { ...h, trades: h.trades.map((t) => (t.split && t.date === day ? { ...t, seen: true } : t)) }
  : tally({ ...h, trades: h.trades.filter((t) => !t.split || t.date !== day), notSplit: [...(h.notSplit ?? []), day] })));

/** On the day of a split, yesterday's price can still be from before it, which would look like a crash. */
export function evenQuote(quote, splits = []) {
  const today = splits.find(({ at }) => at <= quote.at && quote.at - at < 86_400);
  if (!today || !quote.previous) return quote;
  const ratio = today.into / today.from;
  const off = (previous) => Math.abs(Math.log(previous / quote.price));
  return off(quote.previous / ratio) < off(quote.previous) ? { ...quote, previous: quote.previous / ratio } : quote;
}

/** Dividends arrive some weeks after the day that decides who gets them. */
const WAIT = { share: 30, etf: 14 };

/** Holdings with dividends that should have arrived by now, as { holding, list: [[day, cents]], total }. */
export function dueDividends(state, events, today = toDay()) {
  return state.holdings.flatMap((holding) => {
    if (holding.askAgain > today) return [];
    const list = (events.get(holding.symbol)?.dividends ?? [])
      .filter(({ day }) => !(day in (holding.dividends ?? {})) && addDays(day, WAIT[holding.kind]) <= today)
      .map(({ day, amount }) => [day, cents(Math.max(unitsBefore(holding, day), 0) * amount * holding.fx)])
      .filter(([, amount]) => amount > 0);
    return list.length ? [{ holding, list, total: sum(list, ([, amount]) => amount) }] : [];
  });
}

export const setDividends = (state, id, days) =>
  changeHolding(state, id, (h) => ({ ...h, askAgain: null, dividends: { ...h.dividends, ...days } }));
export const askDividendsLater = (state, id, day) => changeHolding(state, id, (h) => ({ ...h, askAgain: day }));

/** Dividends from what you no longer hold, which profit and loss counts because no holding shows them. */
export const pastDividends = (state) => sum(state.holdings.filter((h) => !h.units), dividendsOf);

/* A price to be told about, kept on a holding or on something you watch as
   { price, above, hit }. `above` says which way it has to go, and `hit` is the
   day it got there, until you've seen it. */

const listOf = (state, id) => (state.watch.some((w) => w.id === id) ? "watch" : "holdings");
const changeTracked = (state, id, change) => ({ ...state, [listOf(state, id)]: state[listOf(state, id)].map((item) => (item.id === id ? change(item) : item)) });

/** `price` is in the currency it trades in, or null to stop. */
export const setTarget = (state, id, price) =>
  changeTracked(state, id, (item) => ({ ...item, target: price === null ? null : { price, above: price >= item.price, hit: null } }));

const tracked = (state) => [...state.holdings.filter((h) => h.symbol && h.units), ...state.watch].filter((item) => item.target);
/** Whether any price is still being waited for. */
export const awaiting = (state) => tracked(state).some(({ target }) => !target.hit);
/** What has just reached its price. */
export const reached = (state) =>
  tracked(state).filter(({ price, target }) => !target.hit && (target.above ? price >= target.price : price <= target.price));
export const markReached = (state, ids, today = toDay()) =>
  ids.reduce((s, id) => changeTracked(s, id, (item) => ({ ...item, target: { ...item.target, hit: today } })), state);
/** The first one you haven't seen yet, or null. */
export const toldTarget = (state) => tracked(state).find(({ target }) => target.hit) ?? null;

/* Return a year */

/**
 * The yearly rate that turns what you put in, when you did, into what came back
 * and what's left. Null without a full year of dated trades to go on.
 */
export function yearlyReturn(h, today = toDay()) {
  const trades = h.trades.filter((t) => !t.split);
  if (!h.units || trades.some((t) => !t.date || (t.units < 0 && t.got === undefined))) return null;
  const since = boughtOn(h);
  if (!since || daysBetween(since, today) < 365) return null;
  const flows = [
    ...trades.map((t) => [t.date, t.units > 0 ? -t.cost : t.got]),
    ...Object.entries(h.dividends ?? {}),
    [today, holdingValue(h)],
  ].map(([day, amount]) => [daysBetween(day, today) / 365, amount]);
  // What it would all have grown to by today falls as the rate rises, once the money going in outweighs the rest.
  const left = (rate) => sum(flows, ([years, amount]) => amount * (1 + rate) ** years);
  let [low, high] = [-0.99, 10];
  if (left(low) < 0 || left(high) > 0) return null;
  for (let i = 0; i < 60; i++) {
    const middle = (low + high) / 2;
    if (left(middle) > 0) low = middle;
    else high = middle;
  }
  return low;
}

/* The same money in savings */

/** What your best paying savings account would have made, or null when there's no fair comparison. */
export function inSavings(state, h, today = toDay()) {
  const account = state.savings.filter((a) => a.rate && !a.currency).sort((a, b) => b.rate - a.rate)[0];
  const buys = h.trades.filter((t) => !t.split);
  if (!account || buys.some((t) => t.units < 0) || buys.every((t) => daysBetween(dayOf(t), today) < 30)) return null;
  const grown = (t) => t.cost * ((1 + account.rate / 1200) ** (daysBetween(dayOf(t), today) / 30.4375) - 1);
  return { account, interest: Math.round(sum(buys, grown)) };
}

/* Australia's capital gains tax changes on 1 July 2027. Shares held then are
   treated as sold and bought back at what they were worth just before. */

export const TAX_DAY = "2027-06-30";
/** Holdings whose price that day still needs saving. A day's grace lets overseas markets close. */
export const needTaxPrice = (state, today = toDay()) =>
  (today < addDays(TAX_DAY, 2) ? [] : state.holdings.filter((h) => h.symbol && !h.taxPrice && unitsBefore(h, addDays(TAX_DAY, 1)) > 0));
export const setTaxPrice = (state, id, { price, fx }) => changeHolding(state, id, (h) => ({ ...h, taxPrice: { value: price * fx, made: Date.now() } }));
/** In your currency, for one of today's shares. */
export const taxPriceOf = (h) => (h.taxPrice ? h.taxPrice.value / splitSince(h, h.taxPrice.made) : null);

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

/* Money in other currencies

   Savings, deposits and anything else can carry a `currency`, and the `fx` that
   turns it into yours. Their amounts stay in their own. */

/** Some of an item's money, in your currency. */
export const homeValue = (item, amount) => (item.currency ? Math.round(amount * item.fx) : amount);
/** What to keep for a chosen currency: nothing for your own. */
const inCurrency = ({ currency = null, fx = null }) => (currency ? { currency, fx } : {});
const MONEY = ["savings", "deposits", "others"];
export const currenciesOf = (state) => [...new Set(MONEY.flatMap((list) => state[list].map((item) => item.currency)).filter(Boolean))];
/** Applies fresh rates: a Map from currency to what one of it is worth in yours. */
export const applyRates = (state, rates) => ({
  ...state, ...Object.fromEntries(MONEY.map((list) => [list, state[list].map((item) => (rates.has(item.currency) ? { ...item, fx: rates.get(item.currency) } : item))])),
});

/* Term deposits */

export function openDeposit(state, { bank, amount, rate, months, start, id = newId(), ...money }) {
  const deposit = {
    id,
    bank: bank.trim(),
    amount: cents(amount),
    rate,
    start,
    end: addMonths(start, months),
    ...inCurrency(money),
  };
  return { ...state, deposits: [...state.deposits, deposit] };
}

/** Corrects a deposit, given the same things as opening one. */
export const changeDeposit = (state, id, deposit) =>
  ({ ...state, deposits: state.deposits.map((d) => (d.id === id ? { ...openDeposit(EMPTY, { ...deposit, id }).deposits[0], ...(d.terms ? { terms: d.terms } : {}) } : d)) });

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

/* When a term ends, most banks start another by themselves at that day's rate,
   and give you 7 days to change your mind, counting the day it ended. */

const GRACE = 7;
/** The last day to move a deposit that renewed on `day`, at most banks. */
export const lastMoveDay = (day) => addDays(day, GRACE - 1);

/** A renewed deposit, still inside the days when moving it is usually free. */
export const canStillMove = (d, today = toDay()) => Boolean(d.terms?.length) && d.start <= today && today <= lastMoveDay(d.start);

/** Starts the next term on the day the last one ended. `terms` keeps the ones before. */
export function renewDeposit(state, id, { amount, rate, months }) {
  return { ...state, deposits: state.deposits.map((d) => {
    if (d.id !== id) return d;
    const { terms = [], askAgain, kept, ...old } = d;
    const { amount: put, start, end, rate: paid } = old;
    return { ...old, amount: cents(amount), rate, start: end, end: addMonths(end, months), terms: [...terms, { amount: put, rate: paid, start, end }] };
  }) };
}

const lastTerm = ({ terms, askAgain, kept, ...d }) => ({ ...d, ...terms.at(-1), ...(terms.length > 1 ? { terms: terms.slice(0, -1) } : {}) });
/** Goes back to the term before, for a renewal that was recorded by mistake. */
export const undoRenewal = (state, id) => ({ ...state, deposits: state.deposits.map((d) => (d.id === id && d.terms?.length ? lastTerm(d) : d)) });

/** Takes a deposit out of the total but keeps its interest. One moved just after it renewed never earned that new term's. */
export function closeDeposit(state, id, today = toDay()) {
  const d = state.deposits.find((item) => item.id === id);
  const closed = !isMatured(d, today) && d.terms?.length ? lastTerm(d) : d;
  return { ...state, deposits: state.deposits.filter((item) => item !== d), closed: [...state.closed, closed] };
}
/** Puts back one you took out, so it can be corrected or deleted like any other. */
export function reopenDeposit(state, deposit) {
  return { ...restore(state, "deposits", deposit), closed: state.closed.filter(({ id }) => id !== deposit.id) };
}
/** Every term that has run to its end, whether the deposit went on or was taken out. */
export const endedTerms = (state, today = toDay()) => [...state.deposits, ...state.closed].flatMap((d) =>
  [...(d.terms ?? []).map((term) => ({ ...d, ...term })), ...(isMatured(d, today) ? [d] : [])]);

/** What the new rate changes over the term, in cents, against the rate before. Below zero is a loss. */
export function renewalChange(d) {
  const before = d.terms?.at(-1);
  return before ? depositInterest(d) - depositInterest({ ...d, rate: before.rate }) : 0;
}

const changeDepositBy = (state, id, change) => ({ ...state, deposits: state.deposits.map((d) => (d.id === id ? { ...d, ...change } : d)) });
export const askRenewalLater = (state, id, day) => changeDepositBy(state, id, { askAgain: day });
export const keepRenewal = (state, id) => changeDepositBy(state, id, { kept: true });

/** The next deposit to ask about: one that has ended, or one that renewed at a lower rate and can still be moved. */
export function dueRenewal(state, today = toDay()) {
  const ended = state.deposits.find((d) => isMatured(d, today) && !(d.askAgain > today));
  if (ended) return { deposit: ended, renewed: false };
  const worse = state.deposits.find((d) => canStillMove(d, today) && !d.kept && renewalChange(d) < 0);
  return worse ? { deposit: worse, renewed: true } : null;
}

/* Savings accounts */

export function openSaving(state, { bank, account, amount, rate = null, day = toDay(), id = newId(), ...money }) {
  const saving = { id, bank: bank.trim(), account: account.trim(), rate, amount: cents(amount), day, ...inCurrency(money) };
  return { ...state, savings: [...state.savings, saving] };
}

const withoutCurrency = ({ currency, fx, ...item }) => item;

/** Corrects an account. The day of its balance changes only when the balance does. */
export function changeSaving(state, id, { bank, account, amount, rate, day = toDay(), ...money }) {
  return { ...state, savings: state.savings.map((s) => (s.id !== id ? s
    : { ...withoutCurrency(s), ...inCurrency(money), bank: bank.trim(), account: account.trim(), rate, amount: cents(amount), day: cents(amount) === s.amount ? s.day : day })) };
}

/** `amount` is in dollars and `day` is when the balance was right. */
export function setBalance(state, id, amount, day = toDay()) {
  return { ...state, savings: state.savings.map((s) => (s.id === id ? { ...s, amount: cents(amount), day } : s)) };
}

/** When to be reminded to put money in: { every, start, amount in cents or null }, or null for never. */
export const setTopUp = (state, id, topUp) =>
  ({ ...state, savings: state.savings.map((s) => (s.id === id ? { ...s, topUp } : s)) });

/* Anything else you own, and what you owe */

/** Each type as [id, name, whether it's owed]. */
export const OTHERS = [
  ["super", "Super"], ["property", "Property"], ["cash", "Cash"], ["vehicle", "Car or vehicle"], ["valuable", "Gold or valuables"], ["else", "Something else"],
  ["mortgage", "Home loan", true], ["student", "Student loan", true], ["card", "Credit card", true], ["loan", "Another loan", true],
];
const otherType = (type) => OTHERS.find(([id]) => id === type) ?? ["else", "Something else"];
export const otherName = ({ type }) => otherType(type)[1];
export const isOwed = ({ type }) => Boolean(otherType(type)[2]);
/** What it adds to your total in your currency, which is below zero for something you owe. */
export const otherValue = (item) => homeValue(item, isOwed(item) ? -item.amount : item.amount);

/** `amount` is in dollars, and above zero for loans too. */
export function openOther(state, { type, name, amount, day = toDay(), id = newId(), ...money }) {
  return { ...state, others: [...state.others, { id, type, name: name.trim(), amount: cents(amount), day, ...inCurrency(money) }] };
}

/** `amount` is in dollars, and right today even if it hasn't changed. */
export const setOther = (state, id, amount, day = toDay()) =>
  ({ ...state, others: state.others.map((item) => (item.id === id ? { ...item, amount: cents(amount), day } : item)) });

/** Corrects one. The day of its amount changes only when the amount does. */
export const changeOther = (state, id, { type, name, amount, day = toDay(), ...money }) => ({
  ...state, others: state.others.map((item) => {
    if (item.id !== id) return item;
    const next = cents(amount);
    return { ...withoutCurrency(item), ...inCurrency(money), type, name: name.trim(), amount: next, day: next === item.amount ? item.day : day };
  }),
});

/* Everything you add leaves and comes back the same way. `list` is "holdings", "savings", "deposits", "others" or "watch". */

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

/** Totals typed in by hand, for days before the app kept its own. */
export const setEarlier = (state, day, amount) => ({ ...state, earlier: { ...state.earlier, [day]: amount } });
export function removeEarlier(state, day) {
  const { [day]: gone, ...earlier } = state.earlier;
  return { ...state, earlier };
}
/** Every day's total there is, with the app's own winning over one you typed. */
export const pastTotals = (state) => ({ ...state.earlier, ...state.past });

export function itemsOf(state, kind) {
  if (kind === "deposit") return state.deposits;
  if (kind === "saving") return state.savings;
  if (kind === "other") return state.others;
  return state.holdings.filter((h) => h.kind === kind && h.units > 0);
}

export function totals(state, today = toDay()) {
  const result = {
    share: sum(itemsOf(state, "share"), holdingValue),
    etf: sum(itemsOf(state, "etf"), holdingValue),
    crypto: sum(itemsOf(state, "crypto"), holdingValue),
    saving: sum(state.savings, (s) => homeValue(s, s.amount)),
    deposit: sum(state.deposits, (d) => homeValue(d, depositValue(d, today))),
    other: sum(state.others, otherValue),
  };
  return { ...result, all: sum(Object.values(result), (n) => n) };
}
