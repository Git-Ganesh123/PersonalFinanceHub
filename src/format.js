import { LOCALE, CURRENCY } from "./config.js";

/** Each currency's own format, made the first time it's needed. */
const others = new Map();
function moneyIn(currency) {
  if (!others.has(currency)) others.set(currency, new Intl.NumberFormat(LOCALE, { style: "currency", currency }));
  return others.get(currency);
}
const money = new Intl.NumberFormat(LOCALE, { style: "currency", currency: CURRENCY });
const units = new Intl.NumberFormat(LOCALE, { maximumFractionDigits: 8 });
const percent = new Intl.NumberFormat(LOCALE, { style: "percent", minimumFractionDigits: 1, maximumFractionDigits: 1 });
const day = new Intl.DateTimeFormat(LOCALE, { day: "numeric", month: "short", year: "numeric" });
const moment = {
  day: new Intl.DateTimeFormat(LOCALE, { hour: "numeric", minute: "2-digit" }),
  week: new Intl.DateTimeFormat(LOCALE, { weekday: "short", hour: "numeric", minute: "2-digit" }),
  month: new Intl.DateTimeFormat(LOCALE, { day: "numeric", month: "short" }),
};
const stamp = new Intl.DateTimeFormat(LOCALE, { weekday: "short", day: "numeric", month: "short", hour: "numeric", minute: "2-digit" });
const sign = (n) => (n > 0 ? "+" : n < 0 ? "−" : "");

export const formatMoney = (cents, currency = CURRENCY) => (currency === CURRENCY ? money : moneyIn(currency)).format(cents / 100).replace("-", "−");
export const formatChange = (cents, currency) => sign(cents) + formatMoney(Math.abs(cents), currency);
export const formatUnits = (n) => units.format(n);
export const formatPercent = (ratio) => sign(ratio) + percent.format(Math.abs(ratio));

/** A part of a whole, such as 24%. */
export const formatShare = (ratio) => ratio.toLocaleString(LOCALE, { style: "percent", maximumFractionDigits: ratio < 0.1 ? 1 : 0 });

/** Prices keep the currency they trade in. Those under $1 get up to 4 decimals. */
export function formatPrice(n, currency) {
  // Yahoo's codes for hundredths, such as GBp, aren't real currency codes.
  const real = /^[A-Z]{3}$/.test(currency ?? CURRENCY) ? currency ?? CURRENCY : null;
  const digits = { minimumFractionDigits: 2, maximumFractionDigits: Math.abs(n) < 1 ? 4 : 2 };
  if (!real) return `${n.toLocaleString(LOCALE, digits)} ${currency}`;
  return n.toLocaleString(LOCALE, { style: "currency", currency: real, ...digits });
}
export const formatPriceChange = (n, currency) => sign(n) + formatPrice(Math.abs(n), currency);

export const formatDay = (text) => {
  const [y, m, d] = text.split("-").map(Number);
  return day.format(new Date(y, m - 1, d));
};
/** When something happened: just the time for today, or the day as well. */
export const formatStamp = (seconds, now = new Date()) =>
  (new Date(seconds * 1000).toDateString() === now.toDateString() ? moment.day : stamp).format(new Date(seconds * 1000));
export const formatTime = (seconds, range) => (moment[range] ?? day).format(new Date(seconds * 1000));

/** Splits "$1,234.50" into "$1,234" and ".50", so the cents can be drawn more quietly. */
export function moneyParts(cents) {
  const parts = money.formatToParts(cents / 100);
  const at = parts.findIndex((part) => part.type === "decimal");
  const join = (list) => list.map((part) => part.value).join("").replace("-", "−");
  return at < 0 ? { main: join(parts), cents: "" } : { main: join(parts.slice(0, at)), cents: join(parts.slice(at)) };
}
