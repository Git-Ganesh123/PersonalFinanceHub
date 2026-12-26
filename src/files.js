// The panels for bringing trades in, saving spreadsheets, and a financial year.

import * as p from "./portfolio.js";
import * as live from "./live.js";
import * as store from "./store.js";
import { CURRENCY } from "./config.js";
import { el } from "./dom.js";
import { facts, selectField } from "./fields.js";
import { formatMoney, formatDay, formatUnits } from "./format.js";
import { now, shown, finish, commit, unitWord } from "./app.js";
import { showSheet, sheetError } from "./sheets.js";
import { readTrades, tickersFor, evenTrade, addTrades, everythingRows, yearRows, toCsv } from "./trades.js";
import { years, yearName, yearSummary } from "./year.js";

/* Trades from a broker */

export function importButton() {
  const status = el("p", { class: "error", role: "status" });
  const button = el("button", { class: "secondary", type: "button", onclick: () => picker.click() }, "Import from a broker’s file");
  const picker = el("input", { type: "file", hidden: true, accept: ".csv,.txt,.tsv", onchange: async () => {
    const [file] = picker.files;
    picker.value = "";
    if (!file) return;
    status.textContent = "";
    button.disabled = true;
    try {
      if (/\.xlsx?$/i.test(file.name)) throw "That’s an Excel file. Save it as CSV first, then choose that one.";
      if (file.size > 20_000_000) throw "That file is too big to be a list of trades.";
      const read = readTrades(await file.text());
      button.textContent = "Finding prices…";
      const found = await match(read);
      if (button.isConnected) checkSheet(read, found);
    } catch (error) {
      status.textContent = typeof error === "string" ? error : "That file couldn’t be read.";
    }
    button.disabled = false;
    button.textContent = "Import from a broker’s file";
  } });
  return el("div", { class: "file apart" }, picker, button, status);
}

/** Runs `work` on everything in a list, a few at a time, so the price service isn't flooded. */
async function each(list, work) {
  const results = [];
  for (let i = 0; i < list.length; i += 6) results.push(...await Promise.all(list.slice(i, i + 6).map(work)));
  return results;
}

/** Finds the ticker, name and kind behind a broker's code, or null. An unanswered lookup isn't a no, so that throws. */
async function lookUp(trade) {
  for (const symbol of tickersFor(trade)) {
    let quote;
    try {
      quote = await live.latest(symbol);
    } catch (error) {
      if (error === "not-found") continue;
      throw `${live.explain(error)} Try the file again soon.`;
    }
    const listed = (await live.search(symbol).catch(() => [])).find((m) => m.symbol === symbol);
    const splits = (await live.events(symbol).catch(() => null))?.splits;
    if (!splits) throw "Live prices aren’t answering right now. Try the file again soon.";
    const held = now().holdings.find((h) => h.symbol === symbol);
    return { symbol, quote, splits, name: held?.name ?? listed?.name ?? (trade.name || trade.code), kind: held?.kind ?? listed?.kind ?? "share" };
  }
  return null;
}

/** Matches trades to live prices. Gives back { trades, unknown: codes with no price, todayRate: whether an old exchange rate was missing }. */
async function match({ trades, ours }) {
  const idOf = (t) => `${t.code} ${t.market} ${t.currency}`;
  const codes = [...new Map(trades.map((t) => [idOf(t), t])).entries()];
  const found = new Map(await each(codes, async ([id, trade]) => [id, await lookUp(trade)]));
  let todayRate = false;
  const placed = await each(trades.filter((t) => found.get(idOf(t))), async (trade) => {
    const { splits, ...rest } = found.get(idOf(trade));
    const { currency, fx } = rest.quote;
    let paidFx = fx;
    if (trade.currency === CURRENCY) paidFx = 1;
    else if (currency !== CURRENCY) {
      const then = await live.closing(rest.symbol, trade.date).catch(() => null);
      todayRate ||= !then;
      paidFx = then?.fx ?? fx;
    }
    return { ...evenTrade(trade, ours ? [] : splits), ...rest, paidFx };
  });
  return { trades: placed, unknown: [...new Set(trades.filter((t) => !found.get(idOf(t))).map((t) => t.code))], todayRate };
}

const count = (n, word) => `${n} ${word}${n === 1 ? "" : "s"}`;

/** Shows what a file holds before anything is added. */
function checkSheet({ skipped }, { trades, unknown, todayRate }) {
  const before = now();
  const { state, added, repeated, short } = addTrades(before, trades);
  const symbols = [...new Set(added.map((t) => t.symbol))];
  const rows = symbols.map((symbol) => {
    const mine = added.filter((t) => t.symbol === symbol);
    const [buys, sales] = [mine.filter((t) => t.units > 0).length, mine.filter((t) => t.units < 0).length];
    const h = state.holdings.find((one) => one.symbol === symbol);
    return el("div", { class: "item" },
      el("span", { class: "name", title: h.name }, h.name),
      el("span", { class: "number" }, shown(formatUnits(h.units))),
      el("span", { class: "note" }, [symbol, buys && count(buys, "purchase"), sales && count(sales, "sale")].filter(Boolean).join(" · ")),
      el("span", { class: "note" }, `${unitWord(h)} now`));
  });
  const undated = before.holdings.filter((h) => symbols.includes(h.symbol) && h.trades.some((t) => t.units > 0 && !t.date));
  const notes = [
    unknown.length && `No price found for ${unknown.join(", ")}, so ${unknown.length === 1 ? "it’s" : "they’re"} left out.`,
    repeated.length && `${count(repeated.length, "trade")} already here ${repeated.length === 1 ? "is" : "are"} left out.`,
    short.length && `${count(short.length, "sale")} left out, because the file doesn’t show buying that many: ${[...new Set(short.map((t) => t.symbol))].join(", ")}.`,
    skipped && `${count(skipped, "row")} left out for not being a purchase or sale.`,
    todayRate && "An old exchange rate was missing, so today’s is used for it.",
    undated.length && `You’ve already added ${undated.map((h) => h.name).join(", ")} without a date. If those purchases are in this file too, delete the ones you typed.`,
  ].filter(Boolean);
  showSheet(added.length ? "Check your trades" : "Nothing to add", added.length ? "Nothing is added until you say so." : null, [
    el("div", { class: "entries" }, rows),
    ...notes.map((note) => el("p", { class: "note compare" }, note)),
    added.length ? el("button", { class: "primary wide", type: "button", onclick: ({ currentTarget: button }) => {
      button.disabled = true;
      finish((s) => addTrades(s, trades).state, `${count(added.length, "trade")} added`, (s) => ({ ...s, holdings: before.holdings }))
        .finally(() => { button.disabled = false; });
    } }, `Add ${count(added.length, "trade")}`) : null,
  ].filter(Boolean));
}

/* Spreadsheets */

async function save(rows, name) {
  try {
    if (await store.saveSheet(toCsv(rows), name)) await commit((s) => s, "Spreadsheet saved");
  } catch (error) {
    sheetError(`The spreadsheet didn’t save. ${error}`);
  }
}

export const saveEverything = () => save(everythingRows(now()), `Finance Hub ${p.toDay()}.csv`);

/* A financial year */

export function yearSheet() {
  const body = el("div");
  const all = years(now());
  const year = selectField("Financial year", all.map((y) => [y, yearName(y)]), () => draw());
  function draw() {
    const chosen = Number(year.input.value);
    const found = yearSummary(now(), chosen);
    const none = !found.sales.length && !found.dividends.length && !found.interest.length;
    const amount = (cents) => shown(formatMoney(cents));
    body.replaceChildren(...(none ? [el("p", { class: "said apart" }, "No sales, dividends or term deposit interest in this year.")] : [
      facts(
        ["Profits on sales", amount(found.profits)],
        ["Losses on sales", amount(found.losses)],
        ["Profits held over 12 months", amount(found.long)],
        ["Dividends, estimated", amount(found.paid)],
        ["Term deposit interest", amount(found.earned)],
      ),
      ...now().closed.filter((d) => found.interest.some(({ deposit }) => deposit.id === d.id)).map((d) =>
        el("button", { class: "secondary wide", type: "button", onclick: () => finish((s) => p.reopenDeposit(s, d), `${d.bank} is back in your term deposits`, null, "deposit") }, `Put back ${d.bank}, ended ${formatDay(d.end)}`)),
      el("p", { class: "said apart" }, "Each sale is matched to what you bought first, so it can differ from Profit and loss. Savings interest and franking credits aren’t here: use your bank’s and share registry’s statements."
        + (found.undated ? " Some purchases have no date, so how long you held them isn’t known." : "")
        + (chosen >= 2028 && CURRENCY === "AUD" ? " The capital gains tax rules changed on 1 July 2027, so check these with a tax agent." : "")),
      store.canSave ? el("button", { class: "secondary wide", type: "button",
        onclick: () => save(yearRows(found), `Finance Hub ${yearName(chosen).replace("–", "-")}.csv`) }, "Save spreadsheet") : null,
    ].filter(Boolean)));
  }
  draw();
  showSheet("Financial year", "A starting point for your tax return, not advice.", [year.node, body]);
}
