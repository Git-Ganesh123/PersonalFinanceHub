// One financial year at a time: what was sold, and the dividends and interest
// that came in. No screen code.

import { YEAR_START } from "./config.js";
import { addDays, addMonths, dayOf, depositInterest, evened, homeValue, isMatured, toDay } from "./portfolio.js";

const sum = (list, fn) => list.reduce((total, item) => total + fn(item), 0);

/** The year a day falls in, named by when it ends: 1 July 2026 is in 2027. */
export function yearOf(day) {
  const [year, month] = day.split("-").map(Number);
  return YEAR_START > 1 && month >= YEAR_START ? year + 1 : year;
}
/** Such as "2026–27". */
export const yearName = (year) => (YEAR_START === 1 ? String(year) : `${year - 1}–${String(year).slice(2)}`);

/**
 * Splits every sale of a holding into the purchases it came from, using up what
 * was bought first. The tax office wants each sale matched to a purchase, so
 * this can differ from Profit and loss, which goes by your average cost.
 * `bought` is null when that purchase has no date, and then so is `long`:
 * whether it was held for over 12 months, not counting the first and last day.
 */
export function parcels(h) {
  const trades = evened(h);
  const order = (key) => (a, b) => (key(a) < key(b) ? -1 : key(a) > key(b) ? 1 : a.made - b.made);
  const lots = trades.filter((t) => t.units > 0).sort(order((t) => t.date ?? "")).map((t) => ({ ...t }));
  const sales = trades.filter((t) => t.units < 0).sort(order(dayOf));
  return sales.flatMap((sale) => {
    const pieces = [];
    let left = -sale.units;
    let got = sale.got;
    while (left > 1e-9 && lots.length) {
      const [lot] = lots;
      const units = Math.min(left, lot.units);
      const cost = units === lot.units ? lot.cost : Math.round((lot.cost * units) / lot.units);
      const part = units === left ? got : Math.round((got * units) / left);
      const sold = dayOf(sale);
      pieces.push({ holding: h, bought: lot.date, sold, units, cost, got: part, gain: part - cost, long: lot.date && sold > addMonths(lot.date, 12) });
      left -= units;
      got -= part;
      lot.units -= units;
      lot.cost -= cost;
      if (lot.units < 1e-9) lots.shift();
    }
    return sale.got === undefined ? [] : pieces; // the first version didn't keep what a sale made
  });
}

/**
 * About when a dividend counts. Only the day that decides who gets it is known.
 * Companies pay weeks after that. An ETF's belongs to the quarter that has just
 * ended, and often that day is the first or second of the next one.
 */
const countsOn = (h, day) => (h.kind === "etf" ? addDays(day, -5) : addDays(day, 30));

const everything = (state, today) => ({
  sales: state.holdings.flatMap(parcels),
  dividends: state.holdings.flatMap((holding) => Object.entries(holding.dividends ?? {}).filter(([, amount]) => amount)
    .map(([day, amount]) => ({ holding, day: countsOn(holding, day), amount }))),
  interest: state.deposits.filter((d) => isMatured(d, today) && d.rate).map((deposit) => ({ deposit, day: deposit.end, amount: homeValue(deposit, depositInterest(deposit)) })),
});

/** The years with something in them, and always this one, latest first. */
export function years(state, today = toDay()) {
  const { sales, dividends, interest } = everything(state, today);
  const days = [today, ...sales.map((s) => s.sold), ...[...dividends, ...interest].map((d) => d.day)];
  return [...new Set(days.map(yearOf))].sort((a, b) => b - a);
}

/** Totals are in cents. `long` is the part of `profits` that was held for over 12 months. */
export function yearSummary(state, year, today = toDay()) {
  const all = everything(state, today);
  const inYear = (list) => list.filter((item) => yearOf(item.sold ?? item.day) === year);
  const [sales, dividends, interest] = [inYear(all.sales), inYear(all.dividends), inYear(all.interest)];
  const won = sales.filter((s) => s.gain > 0);
  return {
    sales, dividends, interest,
    profits: sum(won, (s) => s.gain),
    long: sum(won.filter((s) => s.long), (s) => s.gain),
    losses: 0 - sum(sales.filter((s) => s.gain < 0), (s) => s.gain),
    paid: sum(dividends, (d) => d.amount),
    earned: sum(interest, (i) => i.amount),
    undated: sales.some((s) => !s.bought),
  };
}
