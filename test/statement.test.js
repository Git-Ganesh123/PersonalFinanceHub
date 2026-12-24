import test from "node:test";
import assert from "node:assert/strict";
import { readBalance } from "../src/statement.js";

test("a file with headings, newest first", () => {
  const csv = 'Date,Description,Debit,Credit,Balance\n24/12/2026,"Interest, monthly",,12.50,"$1,512.50"\n01/12/2026,Deposit,,500.00,"$1,500.00"\n';
  assert.deepEqual(readBalance(csv), { amount: 1512.5, day: "2026-12-24" });
});

test("oldest first, with other date styles", () => {
  assert.deepEqual(readBalance("Date;Amount;Balance\n1 Nov 2026;10;110\n03 Dec 26;-5;105"), { amount: 105, day: "2026-12-03" });
  assert.deepEqual(readBalance("Bank report\nDate,Closing Balance\n2026-11-01,5.00 CR\n2026-12-01,7.25 DR"), { amount: -7.25, day: "2026-12-01" });
});

test("no headings: works out which column is the balance", () => {
  const csv = '24/12/2026,"-20.00","Coffee, twice","+480.00"\n23/12/2026,"+100.00","Pay","+500.00"\n22/12/2026,"+400.00","Pay","+400.00"';
  assert.deepEqual(readBalance(csv), { amount: 480, day: "2026-12-24" });
  const sameDay = "24/12/2026,400,a,400\n24/12/2026,100,b,500\n24/12/2026,-20,c,480";
  assert.equal(readBalance(sameDay).amount, 480);
});

test("OFX files say their balance outright", () => {
  assert.deepEqual(readBalance("<OFX><LEDGERBAL><BALAMT>1234.56<DTASOF>20261224120000</LEDGERBAL></OFX>"), { amount: 1234.56, day: "2026-12-24" });
});

test("files with no balance are turned down", () => {
  assert.throws(() => readBalance("Date,Amount\n24/12/2026,5\n23/12/2026,6"));
  assert.throws(() => readBalance("24/12/2026,5,Coffee\n23/12/2026,6,Tea"));
  assert.throws(() => readBalance(""));
});
