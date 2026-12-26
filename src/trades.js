// Reads buys and sales from a broker's spreadsheet, and writes your own. No
// screen code. Files are read on this computer.

import { CURRENCY } from "./config.js";
import * as p from "./portfolio.js";
import { date, money, table } from "./statement.js";

/* Reading. Every broker names its columns differently, so each is looked for by its usual names. */

const COLUMNS = {
  date: [/^(trade|transaction|execution|order|filled?) ?date/, /^date(?!.*settle)/, /^(?!.*settle).*\bdate\b/],
  code: [/\b(code|symbol|ticker)\b(?<!market code|exchange code)/, /^(security|stock|instrument|share)$/],
  market: [/^(market|exchange)( code)?$/],
  type: [/^(transaction |trade |order )?type$/, /^(side|action|direction|b\/s|buy ?\/ ?sell|buy or sell)$/, /^transaction$/],
  units: [/^(quantity|qty|units|shares|volume)\b/, /\b(quantity|units|shares)\b/],
  price: [/^(average|avg\.?|unit|trade|effective)? ?price\b/, /\bprice\b/],
  fee: [/^(brokerage|commission|fees?)\b(?!.*(currency|gst))/, /\b(brokerage|commission|fees?)\b(?!.*(currency|gst))/],
  currency: [/^(trade |price |instrument )?currency$/],
  name: [/^(company|security|instrument|stock)? ?name$/, /^(company|description)$/],
  details: [/^(details|description|narrative)$/],
  debit: [/^debit/],
  credit: [/^credit/],
};

const tidy = (heading) => heading.trim().toLowerCase().replace(/[_\s]+/g, " ");

function findColumns(headings) {
  const names = headings.map(tidy);
  return Object.fromEntries(Object.entries(COLUMNS).map(([column, patterns]) => {
    for (const pattern of patterns) {
      const at = names.findIndex((name) => pattern.test(name));
      if (at >= 0) return [column, at];
    }
    return [column, -1];
  }));
}

const known = (c) => c.date >= 0 && ((c.code >= 0 && c.units >= 0 && c.price >= 0) || c.details >= 0);

/** CommSec's account list puts the whole trade in one cell, as "B 100 CBA @ 98.45", with brokerage inside the amount. */
function fromDetails(text, debit, credit) {
  const match = /^([BS]) ([\d,.]+) ([A-Z0-9.]+) @ \$?([\d,.]+)/.exec(text.trim());
  if (!match) return null;
  const [units, price] = [money(match[2]), money(match[4])];
  const total = Math.abs(match[1] === "B" ? debit : credit);
  const fee = match[1] === "B" ? total - units * price : units * price - total;
  return { side: match[1], code: match[3], units, price, fee: total && fee > 0.005 ? Math.round(fee * 100) / 100 : 0 };
}

/**
 * The buys and sales in a file, as { trades, skipped, ours }. Each trade has a
 * code, market, name, date, units (below zero for a sale), price, fee and
 * currency. `skipped` counts the rows that are neither, such as dividends.
 * `ours` marks a file this app saved. Throws a sentence to show.
 */
export function readTrades(text) {
  const rows = table(text.replace(/^\uFEFF/, ""));
  const at = rows.findIndex((row) => known(findColumns(row)));
  if (at < 0) throw "There are no trades in that file. It needs columns for the date, code, quantity and price.";
  const c = findColumns(rows[at]);
  const trades = [];
  let skipped = 0;
  for (const row of rows.slice(at + 1)) {
    const cell = (column) => (row[c[column]] ?? "").trim();
    const number = (column) => money(cell(column).replace(/^[A-Z]{2,3}\s*\$?|\s*[A-Z]{3}$/g, "")) ?? 0;
    const packed = c.details >= 0 ? fromDetails(cell("details"), number("debit"), number("credit")) : null;
    const units = packed?.units ?? number("units");
    const type = packed?.side ?? cell("type");
    const sale = /^(s|sell|sold|sale)\b/i.test(type);
    const purchase = /^(b|buy|bought|purchase)\b/i.test(type);
    const day = date(cell("date"));
    const price = packed?.price ?? number("price");
    // Without a type, brokers write a sale as a quantity below zero.
    if (!day || day > p.toDay() || !units || !(price > 0) || (c.type >= 0 || packed ? !sale && !purchase : false) || !(packed?.code ?? cell("code"))) {
      skipped++;
      continue;
    }
    trades.push({
      code: (packed?.code ?? cell("code")).toUpperCase(), market: cell("market").toUpperCase(), name: cell("name"), date: day,
      units: sale || (!purchase && units < 0) ? -Math.abs(units) : Math.abs(units),
      price, fee: packed?.fee ?? Math.abs(number("fee")), currency: cell("currency").toUpperCase() || null,
    });
  }
  if (!trades.length) throw "There are no buys or sales in that file.";
  return { trades, skipped, ours: rows[at].map(tidy).join() === HEADINGS.map(tidy).join() };
}

const AUSTRALIAN = /^(ASX|AX|XASX|CHIA|CXA)$/;
/** The tickers a broker's code could mean, likeliest first. */
export function tickersFor({ code, market, currency }) {
  const plain = code.replace(/^(ASX|NASDAQ|NYSE)[:.]/, "").replace(/\.(ASX|AU|US)$/, "");
  const abroad = plain.replace(".", "-"); // as in BRK.B
  if (/\.[A-Z]{1,2}$/.test(plain) && /\.AX$/.test(plain)) return [plain];
  if (AUSTRALIAN.test(market) || /^ASX[:.]|\.(ASX|AU)$/.test(code)) return [`${plain}.AX`];
  if (market || currency === "USD" || /\.US$/.test(code)) return [abroad, plain];
  return [...new Set(CURRENCY === "AUD" && /^[A-Z0-9]{3,6}$/.test(plain) ? [`${plain}.AX`, abroad, plain] : [plain, abroad])];
}

/** Brokers list what you traded at the time. Counts it in today's shares, as past prices are. */
export function evenTrade(trade, splits = []) {
  const ratio = splits.filter(({ day }) => trade.date < day).reduce((all, { into, from }) => (all * into) / from, 1);
  return { ...trade, units: Math.round(trade.units * ratio * 1e8) / 1e8, price: trade.price / ratio };
}

const keyOf = (symbol, day, units) => `${symbol} ${day} ${Number(units.toFixed(6))}`;

/**
 * Adds trades that have been matched to a ticker. Each also has a symbol, kind,
 * quote and paidFx. One that's already there is left out, as is a sale of more
 * than the file shows you buying. Gives back { state, added, repeated, short }.
 */
export function addTrades(state, trades) {
  const there = new Map();
  for (const h of state.holdings) {
    for (const t of p.evened(h)) {
      const key = keyOf(h.symbol, t.date, t.units);
      there.set(key, (there.get(key) ?? 0) + 1);
    }
  }
  const [added, repeated, short] = [[], [], []];
  const inOrder = [...trades].sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : b.units - a.units));
  let next = state;
  for (const trade of inOrder) {
    const { symbol, kind, name, date: day, units, price, fee, quote, paidFx } = trade;
    const key = keyOf(symbol, day, units);
    if (there.get(key)) {
      there.set(key, there.get(key) - 1);
      repeated.push(trade);
      continue;
    }
    const held = next.holdings.find((h) => h.symbol === symbol);
    if (units < 0 && !(held?.units >= -units - 1e-6)) {
      short.push(trade);
      continue;
    }
    next = units > 0
      ? p.buy(next, { kind, name, symbol, ...quote, units, paid: price, paidFx, fee, date: day })
      : p.sell(next, held.id, { units: Math.min(-units, held.units), price, fx: paidFx, fee, date: day });
    added.push(trade);
  }
  return { state: p.applyQuotes(next, new Map(added.map(({ symbol, quote }) => [symbol, quote]))), added, repeated, short };
}

/* Writing */

/** A cell that starts like a formula gets a quote mark, so a spreadsheet shows it and doesn't run it. */
function cell(value) {
  const text = value === null || value === undefined ? "" : String(value);
  const safe = typeof value === "string" && /^[=+\-@\t]/.test(text) ? `'${text}` : text;
  return /[",\n]/.test(safe) ? `"${safe.replaceAll('"', '""')}"` : safe;
}
/** The mark at the start tells Excel how the letters are stored. */
export const toCsv = (rows) => `\uFEFF${rows.map((row) => row.map(cell).join(",")).join("\r\n")}\r\n`;

const dollars = (cents) => (cents === undefined ? "" : cents / 100);
const HEADINGS = ["Category", "Type", "Name", "Code", "Date", "Quantity", "Price", "Brokerage", "Amount", "Currency"];

/** Everything in the app as rows, with a heading row that `readTrades` knows. Shares are counted as they are today. */
export function everythingRows(state) {
  const label = Object.fromEntries(p.KINDS.map((k) => [k.id, k.label]));
  const trades = state.holdings.flatMap((h) => p.evened(h).map((t) => {
    const [bought, fee] = [t.units > 0, t.fee ?? 0];
    const amount = bought ? t.cost : t.got;
    const price = amount === undefined ? "" : Number(((amount + (bought ? -fee : fee)) / Math.abs(t.units) / 100).toFixed(6));
    return [label[h.kind], bought ? "Buy" : "Sell", h.name, h.symbol, t.date, Math.abs(t.units), price, dollars(fee), dollars(amount), CURRENCY];
  }));
  const dividends = state.holdings.flatMap((h) => Object.entries(h.dividends ?? {}).filter(([, amount]) => amount)
    .map(([day, amount]) => [label[h.kind], "Dividend", h.name, h.symbol, day, "", "", "", dollars(amount), CURRENCY]));
  return [HEADINGS, ...trades, ...dividends,
    ...state.savings.map((a) => [label.saving, "Balance", `${a.bank}, ${a.account}`, "", a.day, "", "", "", dollars(a.amount), a.currency ?? CURRENCY]),
    ...state.deposits.map((d) => [label.deposit, "Deposit", `${d.bank}, ${d.rate}% until ${d.end}`, "", d.start, "", "", "", dollars(d.amount), d.currency ?? CURRENCY]),
    ...p.endedTerms({ ...state, deposits: state.deposits.filter((d) => d.terms) }).filter((d) => !state.deposits.includes(d))
      .map((d) => [label.deposit, "Ended deposit", `${d.bank}, ${d.rate}% until ${d.end}`, "", d.start, "", "", "", dollars(d.amount), d.currency ?? CURRENCY]),
    ...state.others.map((o) => [label.other, p.isOwed(o) ? "Owed" : "Worth", o.name || p.otherName(o), "", o.day, "", "", "", dollars(p.isOwed(o) ? -o.amount : o.amount), o.currency ?? CURRENCY])];
}

/** One financial year as rows. */
export const yearRows = ({ sales, dividends, interest }) => [
  ["Type", "Name", "Code", "Bought", "Sold or paid", "Quantity", "Cost", "Received", "Profit or loss", "Held over 12 months"],
  ...sales.map((s) => ["Sale", s.holding.name, s.holding.symbol, s.bought ?? "Unknown", s.sold, Number(s.units.toFixed(8)), dollars(s.cost), dollars(s.got), dollars(s.gain), s.long === null ? "Unknown" : s.long ? "Yes" : "No"]),
  ...dividends.map((d) => ["Dividend (estimate)", d.holding.name, d.holding.symbol, "", d.day, "", "", dollars(d.amount), "", ""]),
  ...interest.map((i) => ["Interest", i.deposit.bank, "", i.deposit.start, i.day, "", dollars(p.homeValue(i.deposit, i.deposit.amount)), dollars(i.amount), "", ""]),
];
