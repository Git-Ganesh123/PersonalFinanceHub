// Finds the latest balance in a transaction file downloaded from a bank.
// The file is read here, on this computer, and nothing from it is kept but
// the balance you choose to save.

const MONTHS = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"];

/** Reads "$1,234.50", "-12.00", "(12.00)" or "1,234.50 CR" into dollars, or null. */
export function money(text) {
  const match = /^([+\-−(]?)\s*\$?\s*([+\-−]?)(\d[\d,]*(?:\.\d+)?|\.\d+)\s*\)?\s*(cr|dr)?$/i.exec(text.trim());
  if (!match) return null;
  const minus = /[-−(]/.test(match[1] + match[2]) || /dr/i.test(match[4] ?? "");
  return Number(match[3].replaceAll(",", "")) * (minus ? -1 : 1);
}

/** Reads the ways Australian banks write dates into YYYY-MM-DD, or null. */
export function date(text) {
  const value = text.trim();
  let y, m, d;
  let match;
  if ((match = /^(\d{4})-?(\d\d)-?(\d\d)(?:\D.*|\d{6}.*)?$/.exec(value))) [, y, m, d] = match;
  else if ((match = /^(\d{1,2})[/.\-](\d{1,2})[/.\-](\d{4}|\d\d)\b/.exec(value))) [, d, m, y] = match;
  else if ((match = /^(\d{1,2})[ \-]([a-z]{3})[a-z]*[ \-](\d{4}|\d\d)\b/i.exec(value))) {
    [, d, m, y] = match;
    m = MONTHS.indexOf(m.toLowerCase()) + 1;
  } else return null;
  const [year, month, day] = [Number(y) + (String(y).length === 2 ? 2000 : 0), Number(m), Number(d)];
  if (month < 1 || month > 12 || day < 1 || day > 31) return null;
  return `${year}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
}

/** Splits CSV text into rows of cells, minding quotes. */
export function table(text) {
  const first = text.slice(0, text.indexOf("\n") >>> 0);
  const comma = [",", ";", "\t"].reduce((a, b) => (first.split(b).length > first.split(a).length ? b : a));
  const rows = [[""]];
  let quoted = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    const row = rows.at(-1);
    if (c === '"') {
      if (quoted && text[i + 1] === '"') row[row.length - 1] += text[++i];
      else quoted = !quoted;
    } else if (c === comma && !quoted) row.push("");
    else if (c === "\n" && !quoted) rows.push([""]);
    else if (c !== "\r") row[row.length - 1] += c;
  }
  return rows.filter((row) => row.some((cell) => cell.trim()));
}

const near = (a, b) => Math.abs(a - b) < 0.006;

/**
 * Without headings, the balance is the column whose steps from row to row match
 * another column. Returns [balance, amount] column numbers, or null.
 */
function guess(rows) {
  const columns = rows[0].map((_, i) => i).filter((i) => rows.every((row) => money(row[i] ?? "") !== null));
  const value = (row, i) => money(row[i]);
  for (const b of columns) {
    for (const a of columns) {
      if (a === b || rows.length < 2) continue;
      const steps = (newer) => rows.slice(1).every((row, i) => {
        const [late, early] = newer ? [rows[i], row] : [row, rows[i]];
        return near(value(late, b) - value(early, b), value(late, a));
      });
      if (steps(true) || steps(false)) return [b, a];
    }
  }
  return null;
}

/** The latest balance in a file, as { amount in dollars, day or null }. Throws a sentence to show. */
export function readBalance(text) {
  const ledger = /<LEDGERBAL>([\s\S]*?)(?:<\/LEDGERBAL>|<AVAILBAL>|$)/i.exec(text)?.[1];
  if (ledger) {
    const amount = money(/<BALAMT>\s*([^<\r\n]+)/i.exec(ledger)?.[1] ?? "");
    if (amount !== null) return { amount, day: date(/<DTASOF>\s*(\d{8})/i.exec(ledger)?.[1] ?? "") };
  }

  const none = "There’s no balance in that file. Type it in instead.";
  let rows = table(text.replace(/^\uFEFF/, ""));
  const heading = rows.findIndex((row) => row.some((cell) => /\bbalance\b/i.test(cell)) && !row.some((cell) => money(cell) !== null));
  let balance, amount;
  if (heading >= 0) {
    const names = rows[heading];
    balance = names.findIndex((name) => /\bbalance\b/i.test(name));
    amount = names.findIndex((name) => /\bamount\b/i.test(name));
    rows = rows.slice(heading + 1);
  } else {
    [balance, amount] = guess(rows) ?? [];
  }
  if (balance === undefined) throw none;
  rows = rows.filter((row) => money(row[balance] ?? "") !== null);
  if (!rows.length) throw none;

  const dates = rows.map((row) => row.map(date).find(Boolean) ?? null);
  const [first, last] = [dates[0], dates.at(-1)];
  let newestLast = first && last && first < last;
  if (first === last && rows.length > 1 && amount >= 0) {
    // All on one day: the later row is the one whose balance includes its own amount.
    const [a, b] = [money(rows[0][balance]), money(rows[1][balance])];
    newestLast = near(b - a, money(rows[1][amount] ?? "") ?? NaN);
  }
  const index = newestLast ? rows.length - 1 : 0;
  return { amount: money(rows[index][balance]), day: dates[index] };
}
