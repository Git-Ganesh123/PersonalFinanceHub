import test from "node:test";
import assert from "node:assert/strict";

globalThis.window = {}; // live.js looks for the app's Rust side here
const p = await import("../src/portfolio.js");
const { readTrades, tickersFor, evenTrade, addTrades, everythingRows, toCsv } = await import("../src/trades.js");
const { parcels, yearOf, yearSummary, years } = await import("../src/year.js");
const { everything } = await import("../src/timeline.js");

const share = { kind: "share", name: "Example Co", symbol: "EX.AX", currency: "AUD" };
const quote = { price: 20, previous: 19, at: 1, currency: "AUD", fx: 1 };
const placed = (date, units, price, more) => ({ date, units, price, fee: 0, symbol: "EX.AX", kind: "share", name: "Example Co", quote, paidFx: 1, ...more });

test("brokerage adds to what you paid and comes off what you got", () => {
  let s = p.buy(p.EMPTY, { ...share, units: 100, paid: 10, fee: 9.5, date: "2026-01-05" });
  const [h] = s.holdings;
  assert.equal(h.cost, 100_950);
  assert.equal(p.saleGain(h, { units: 100, price: 12, fee: 9.5 }), 18_100);
  s = p.sell(s, h.id, { units: 100, price: 12, fee: 9.5, date: "2026-02-05" });
  assert.equal(p.salesOf(s)[0].gain, 18_100);
  const own = p.buy(p.EMPTY, { kind: "share", name: "Mine", units: 10, paid: 5, fee: 10 });
  const fixed = p.changeTrade(own, own.holdings[0].id, own.holdings[0].trades[0].id, { units: 10, cost: 7_000, fee: 1_000 });
  assert.equal(fixed.holdings[0].price, 6, "a price of your own follows what you paid, without the fee");
});

test("loans come off the total, and other currencies are converted", () => {
  let s = p.openOther(p.EMPTY, { type: "property", name: "Flat", amount: 500_000 });
  s = p.openOther(s, { type: "mortgage", name: "", amount: 300_000 });
  s = p.openSaving(s, { bank: "B", account: "A", amount: 1000, currency: "USD", fx: 1.5 });
  s = p.openDeposit(s, { bank: "B", amount: 100, rate: 5, months: 12, start: p.toDay(), currency: "GBP", fx: 2 });
  const t = p.totals(s);
  assert.deepEqual([t.other, t.saving, t.deposit, t.all], [20_000_000, 150_000, 20_000, 20_170_000]);
  assert.deepEqual(p.currenciesOf(s).sort(), ["GBP", "USD"]);
  assert.equal(p.totals(p.applyRates(s, new Map([["USD", 2]]))).saving, 200_000);
  const { id } = s.savings[0];
  const home = p.changeSaving(s, id, { bank: "B", account: "A", amount: 1000, rate: null }).savings[0];
  assert.ok(!("currency" in home) && !("fx" in home), "changing back to your own currency drops the rate");
});

test("a price alert goes off once, in the direction it was set", () => {
  let s = p.applyQuotes(p.buy(p.EMPTY, { ...share, units: 1, paid: 20, price: 20 }), new Map());
  const { id } = s.holdings[0];
  const at = (state, price) => p.setPrice(state, id, price);
  s = p.setTarget(s, id, 25);
  assert.ok(p.awaiting(s));
  assert.equal(p.reached(at(s, 24)).length, 0);
  assert.equal(p.reached(at(s, 25)).length, 1);
  const told = p.markReached(at(s, 25), [id]);
  assert.deepEqual([p.reached(told).length, p.awaiting(told), p.toldTarget(told).id], [0, false, id]);
  assert.equal(p.reached(at(p.setTarget(s, id, 15), 14)).length, 1);
  assert.equal(p.reached(at(p.setTarget(s, id, 15), 16)).length, 0);
});

test("a return a year needs a full year of dated trades", () => {
  const s = p.buy(p.EMPTY, { ...share, units: 100, paid: 10, price: 12.1, date: "2024-01-01" });
  const near = (a, b) => assert.ok(Math.abs(a - b) < 0.001, `${a} is about ${b}`);
  near(p.yearlyReturn(s.holdings[0], "2025-12-31"), 0.1);
  assert.equal(p.yearlyReturn(s.holdings[0], "2024-06-01"), null);
  const h = p.setPrice(s, s.holdings[0].id, 9).holdings[0];
  near(p.yearlyReturn(h, "2024-12-31"), -0.1);
  assert.equal(p.yearlyReturn(p.buy(p.EMPTY, { ...share, units: 1, paid: 1 }).holdings[0], "2029-01-01"), null);
});

test("reads trades from differently laid out files", () => {
  const plain = readTrades("Trade Date,Instrument Code,Market Code,Quantity,Price in Dollars,Transaction Type,Brokerage\n2024-05-22,TLS,ASX,1000,3.5,BUY,9.95\n2024-06-22,TLS,ASX,400,3.9,SELL,9.95\n2024-07-01,TLS,ASX,10,0.09,DIVIDEND,\n");
  assert.deepEqual(plain.trades.map((t) => [t.code, t.market, t.date, t.units, t.price, t.fee]),
    [["TLS", "ASX", "2024-05-22", 1000, 3.5, 9.95], ["TLS", "ASX", "2024-06-22", -400, 3.9, 9.95]]);
  assert.equal(plain.skipped, 1);
  const packed = readTrades("Date,Reference,Details,Debit($),Credit($),Balance($)\n05/03/2024,C1,B 50 VAS @ 90.000000,4519.95,,-4519.95\n06/04/2024,C2,S 10 VAS @ 95.000000,,940.05,0\n07/04/2024,D1,Direct Transfer,,100.00,0\n");
  assert.deepEqual(packed.trades.map((t) => [t.code, t.date, t.units, t.fee]), [["VAS", "2024-03-05", 50, 19.95], ["VAS", "2024-04-06", -10, 9.95]]);
  const signed = readTrades("Account report\nSettlement Date,Trade Date,Symbol,Quantity,Avg. Price,Commission,Currency\n9/1/2025,7/1/2025,MSFT,5,\"$1,400.50\",-3,USD\n9/2/2025,7/2/2025,MSFT,-2,410,-3,USD\n");
  assert.deepEqual(signed.trades.map((t) => [t.date, t.units, t.price, t.fee, t.currency]), [["2025-01-07", 5, 1400.5, 3, "USD"], ["2025-02-07", -2, 410, 3, "USD"]]);
  assert.throws(() => readTrades("Date,Description,Balance\n1/1/2024,Coffee,20\n"), /buys or sales/);
  assert.throws(() => readTrades("hello"), /There are no trades/);
});

test("turns broker codes into tickers", () => {
  const of = (code, market = "", currency = null) => tickersFor({ code, market, currency })[0];
  assert.deepEqual([of("CBA", "ASX"), of("CBA"), of("CBA.AX"), of("ASX:CBA"), of("AAPL", "NASDAQ"), of("BRK.B", "NYSE"), of("MSFT", "", "USD")],
    ["CBA.AX", "CBA.AX", "CBA.AX", "CBA.AX", "AAPL", "BRK-B", "MSFT"]);
  assert.ok(tickersFor({ code: "BTC-AUD", market: "", currency: null }).includes("BTC-AUD"));
});

test("an old trade is counted in today's shares", () => {
  const t = evenTrade({ date: "2024-01-01", units: 5, price: 1000 }, [{ day: "2024-06-10", into: 10, from: 1 }, { day: "2020-01-01", into: 2, from: 1 }]);
  assert.deepEqual([t.units, t.price], [50, 100]);
});

test("adding a file twice changes nothing the second time", () => {
  const trades = [placed("2025-03-01", -4, 15), placed("2025-01-01", 10, 10, { fee: 10 }), placed("2025-01-01", 10, 10, { fee: 10 })];
  const first = addTrades(p.EMPTY, trades);
  assert.deepEqual([first.added.length, first.repeated.length, first.state.holdings[0].units, first.state.holdings[0].price], [3, 0, 16, 20]);
  const second = addTrades(first.state, trades);
  assert.deepEqual([second.added.length, second.repeated.length], [0, 3]);
  const orphan = addTrades(p.EMPTY, [placed("2025-03-01", -4, 15)]);
  assert.deepEqual([orphan.short.length, orphan.state.holdings.length], [1, 0]);
});

test("what the app saves as a spreadsheet, it can read back", () => {
  const { state } = addTrades(p.EMPTY, [placed("2025-01-01", 10, 10, { fee: 9.5 }), placed("2025-03-01", -4, 15, { fee: 9.5 })]);
  const file = toCsv(everythingRows(p.openOther(state, { type: "loan", name: "=cmd()", amount: 5 })));
  assert.ok(file.includes("'=cmd()"), "a name can't run as a formula");
  const { trades, ours, skipped } = readTrades(file);
  assert.equal(ours, true);
  assert.equal(skipped, 1);
  assert.deepEqual(trades.map((t) => [t.code, t.date, t.units, t.price, t.fee, t.currency]), [["EX.AX", "2025-01-01", 10, 10, 9.5, "AUD"], ["EX.AX", "2025-03-01", -4, 15, 9.5, "AUD"]]);
});

test("a year's sales use the oldest purchase first", () => {
  const { state } = addTrades(p.EMPTY, [placed("2024-01-01", 10, 10), placed("2025-01-10", 10, 20), placed("2025-02-01", -15, 30)]);
  const pieces = parcels(state.holdings[0]);
  assert.deepEqual(pieces.map((x) => [x.bought, x.units, x.gain, x.long]), [["2024-01-01", 10, 20_000, true], ["2025-01-10", 5, 5_000, false]]);
  const year = yearSummary(state, 2025);
  assert.deepEqual([year.profits, year.long, year.losses], [25_000, 20_000, 0]);
  assert.equal(yearSummary(state, 2026).sales.length, 0);
  assert.deepEqual([yearOf("2025-06-30"), yearOf("2025-07-01")], [2025, 2026]);
  assert.deepEqual(years(state, "2026-12-01"), [2027, 2025]);
});

test("12 months doesn't count the days it was bought and sold", () => {
  const on = (day) => parcels(addTrades(p.EMPTY, [placed("2024-03-01", 1, 10), placed(day, -1, 20)]).state.holdings[0])[0].long;
  assert.deepEqual([on("2025-03-01"), on("2025-03-02")], [false, true]);
});

test("a year counts dividends and interest", () => {
  let s = addTrades(p.EMPTY, [placed("2024-01-01", 10, 10)]).state;
  s = p.setDividends(s, s.holdings[0].id, { "2025-06-20": 500, "2025-03-01": 700 });
  s = p.openDeposit(s, { bank: "B", amount: 1000, rate: 5, months: 12, start: "2024-02-01", currency: "USD", fx: 2 });
  const y = yearSummary(s, 2025, "2025-12-01");
  assert.deepEqual([y.paid, y.earned], [700, 2 * p.depositInterest(s.deposits[0])], "one that goes ex in June is paid in July");
});

test("earlier totals take the graph back, and the app's own win", () => {
  const s = { ...p.EMPTY, past: { "2026-12-01": 300 }, earlier: { "2020-01-01": 100, "2023-01-01": 200, "2026-12-01": 5 } };
  const line = everything(p.pastTotals(s), 400, "all", new Date(2026, 11, 20));
  assert.equal(line.gain, 300);
  assert.deepEqual([...new Set(line.points.map(([, v]) => v))], [100, 200, 300, 400]);
});
