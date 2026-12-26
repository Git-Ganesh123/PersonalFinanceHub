//! Prices, and the only code besides `update.rs` that uses the network.
//!
//! It asks Yahoo Finance for prices. A request carries a ticker, a currency
//! pair or the text typed into the company search, and nothing else: never how
//! much you hold. The host is fixed here, so the page can't reach any other.

use serde::{Deserialize, Serialize};
use serde_json::Value;
use std::{
    sync::OnceLock,
    time::{Duration, SystemTime, UNIX_EPOCH},
};
use ureq::{
    tls::{RootCerts, TlsConfig, TlsProvider},
    Agent,
};

const HOST: &str = "https://query1.finance.yahoo.com";
const OFFLINE: &str = "offline";
const NOT_FOUND: &str = "not-found";

#[derive(Clone, Copy, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum Range {
    Day,
    Week,
    Month,
    Year,
    Five,
    Max,
}

impl Range {
    /// Yahoo's name for the span, and how far apart the points are.
    fn query(self) -> (&'static str, &'static str) {
        match self {
            Range::Day => ("1d", "5m"),
            Range::Week => ("5d", "30m"),
            Range::Month => ("1mo", "1d"),
            Range::Year => ("1y", "1d"),
            Range::Five => ("5y", "1wk"),
            Range::Max => ("max", "1wk"),
        }
    }
}

#[derive(Debug, PartialEq, Serialize)]
pub struct Quote {
    currency: String,
    price: f64,
    /// The close before this range began. For a day, that's yesterday's close.
    previous: Option<f64>,
    /// When the price was last set, in Unix seconds.
    at: i64,
    /// Time in Unix seconds, and price.
    points: Vec<(i64, f64)>,
}

#[derive(Debug, PartialEq, Serialize)]
pub struct Close {
    currency: String,
    price: f64,
}

#[derive(Debug, PartialEq, Serialize)]
pub struct Events {
    /// Seconds to add to a time for the clock where it trades.
    offset: i64,
    /// Time in Unix seconds, and the amount for each share.
    dividends: Vec<(i64, f64)>,
    /// Time in Unix seconds, and how many shares came from how many.
    splits: Vec<(i64, f64, f64)>,
}

#[derive(Debug, PartialEq, Serialize)]
pub struct Match {
    symbol: String,
    name: String,
    exchange: String,
    kind: &'static str,
}

pub fn quote(symbol: &str, range: Range) -> Result<Quote, String> {
    if !is_symbol(symbol) {
        return Err(NOT_FOUND.into());
    }
    let (span, interval) = range.query();
    let url = format!("{HOST}/v8/finance/chart/{}", encode(symbol));
    parse_quote(&get(&url, &[("range", span), ("interval", interval)])?)
}

/// Prices from a moment until now, with points further apart the longer that is.
pub fn since(symbol: &str, from: i64) -> Result<Quote, String> {
    if !is_symbol(symbol) {
        return Err(NOT_FOUND.into());
    }
    let now = SystemTime::now().duration_since(UNIX_EPOCH).map_or(0, |d| d.as_secs() as i64);
    let url = format!("{HOST}/v8/finance/chart/{}", encode(symbol));
    let (from, until) = (from.max(0), now.to_string());
    let params = [("period1", &*from.to_string()), ("period2", &*until), ("interval", spacing((now - from) / 86_400))];
    parse_quote(&get(&url, &params)?)
}

fn spacing(days: i64) -> &'static str {
    match days {
        ..=8 => "30m",
        ..=800 => "1d",
        ..=4_000 => "1wk",
        _ => "1mo",
    }
}

/// The last close before a moment, looking back far enough to pass any holiday.
pub fn close(symbol: &str, until: i64) -> Result<Close, String> {
    if !is_symbol(symbol) {
        return Err(NOT_FOUND.into());
    }
    let from = (until - 10 * 86_400).to_string();
    let url = format!("{HOST}/v8/finance/chart/{}", encode(symbol));
    let params = [("period1", from.as_str()), ("period2", &until.to_string()), ("interval", "1d")];
    let found = parse_quote(&get(&url, &params)?)?;
    let (_, price) = found.points.into_iter().rfind(|(at, _)| *at < until).ok_or(NOT_FOUND)?;
    Ok(Close { currency: found.currency, price })
}

/// Every dividend and split in the last 10 years, always the same span.
pub fn events(symbol: &str) -> Result<Events, String> {
    if !is_symbol(symbol) {
        return Err(NOT_FOUND.into());
    }
    let url = format!("{HOST}/v8/finance/chart/{}", encode(symbol));
    parse_events(&get(&url, &[("range", "10y"), ("interval", "3mo"), ("events", "div,splits")])?)
}

pub fn search(query: &str) -> Result<Vec<Match>, String> {
    let query: String = query.trim().chars().take(60).collect();
    let params = [("q", query.as_str()), ("quotesCount", "10"), ("newsCount", "0")];
    Ok(parse_matches(&get(&format!("{HOST}/v1/finance/search"), &params)?))
}

fn agent() -> &'static Agent {
    static AGENT: OnceLock<Agent> = OnceLock::new();
    AGENT.get_or_init(|| {
        Agent::config_builder()
            .https_only(true)
            .max_redirects(0)
            .timeout_global(Some(Duration::from_secs(12)))
            .user_agent("Mozilla/5.0")
            .tls_config(
                TlsConfig::builder()
                    .provider(TlsProvider::NativeTls)
                    .root_certs(RootCerts::PlatformVerifier)
                    .build(),
            )
            .build()
            .into()
    })
}

fn get(url: &str, params: &[(&str, &str)]) -> Result<Value, String> {
    let mut response = agent()
        .get(url)
        .query_pairs(params.iter().copied())
        .call()
        .map_err(|e| match e {
            ureq::Error::StatusCode(404 | 422) => NOT_FOUND.to_string(),
            ureq::Error::StatusCode(code) => format!("status-{code}"),
            _ => OFFLINE.to_string(),
        })?;
    let text = response
        .body_mut()
        .with_config()
        .limit(4 * 1024 * 1024)
        .read_to_string()
        .map_err(|_| OFFLINE.to_string())?;
    serde_json::from_str(&text).map_err(|_| "unreadable".into())
}

fn is_symbol(s: &str) -> bool {
    (1..=24).contains(&s.len())
        && s.bytes().all(|b| b.is_ascii_alphanumeric() || b".-=^&".contains(&b))
        && !s.starts_with('.')
}

fn encode(symbol: &str) -> String {
    symbol.replace('^', "%5E").replace('&', "%26").replace('=', "%3D")
}

fn parse_quote(body: &Value) -> Result<Quote, String> {
    let result = &body["chart"]["result"][0];
    let meta = &result["meta"];
    let price = meta["regularMarketPrice"].as_f64().ok_or(NOT_FOUND)?;
    let times = result["timestamp"].as_array().map(Vec::as_slice).unwrap_or(&[]);
    let closes = result["indicators"]["quote"][0]["close"].as_array().map(Vec::as_slice).unwrap_or(&[]);
    // Minutes with no trades come through as null.
    let points = times.iter().zip(closes).filter_map(|(t, c)| Some((t.as_i64()?, c.as_f64()?))).collect();
    Ok(Quote {
        currency: meta["currency"].as_str().unwrap_or_default().to_string(),
        price,
        previous: meta["chartPreviousClose"].as_f64(),
        at: meta["regularMarketTime"].as_i64().unwrap_or(0),
        points,
    })
}

fn parse_events(body: &Value) -> Result<Events, String> {
    let result = &body["chart"]["result"][0];
    let offset = result["meta"]["gmtoffset"].as_i64().ok_or(NOT_FOUND)?;
    let list = |name: &str| result["events"][name].as_object().into_iter().flat_map(|found| found.values());
    let positive = |value: &Value| value.as_f64().filter(|n| *n > 0.0);
    let mut dividends: Vec<_> = list("dividends").filter_map(|d| Some((d["date"].as_i64()?, positive(&d["amount"])?))).collect();
    let mut splits: Vec<_> = list("splits")
        .filter_map(|s| Some((s["date"].as_i64()?, positive(&s["numerator"])?, positive(&s["denominator"])?)))
        .collect();
    dividends.sort_by_key(|d| d.0);
    splits.sort_by_key(|s| s.0);
    Ok(Events { offset, dividends, splits })
}

fn parse_matches(body: &Value) -> Vec<Match> {
    let quotes = body["quotes"].as_array().map(Vec::as_slice).unwrap_or(&[]);
    quotes
        .iter()
        .filter_map(|q| {
            let kind = match q["quoteType"].as_str()? {
                "EQUITY" => "share",
                "ETF" => "etf",
                "CRYPTOCURRENCY" => "crypto",
                _ => return None,
            };
            let symbol = q["symbol"].as_str().filter(|s| is_symbol(s))?;
            let name = q["longname"].as_str().or(q["shortname"].as_str()).unwrap_or(symbol);
            let exchange = q["exchDisp"].as_str().or(q["exchange"].as_str()).unwrap_or_default();
            Some(Match {
                symbol: symbol.into(),
                name: name.trim().into(),
                exchange: exchange.into(),
                kind,
            })
        })
        .collect()
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    #[test]
    fn reads_a_chart_and_skips_gaps() {
        let body = json!({"chart": {"result": [{
            "meta": {"currency": "AUD", "regularMarketPrice": 12.5, "chartPreviousClose": 12.0, "regularMarketTime": 300},
            "timestamp": [100, 200, 300],
            "indicators": {"quote": [{"close": [12.1, null, 12.5]}]}
        }]}});
        let q = parse_quote(&body).unwrap();
        assert_eq!(q.points, vec![(100, 12.1), (300, 12.5)]);
        assert_eq!((q.price, q.previous, q.at), (12.5, Some(12.0), 300));
        assert!(parse_quote(&json!({"chart": {"result": null}})).is_err());
    }

    #[test]
    fn reads_dividends_and_splits_in_order() {
        let body = json!({"chart": {"result": [{
            "meta": {"gmtoffset": 36000},
            "events": {
                "dividends": {"20": {"amount": 0.5, "date": 20}, "10": {"amount": 0.4, "date": 10}, "30": {"date": 30}},
                "splits": {"15": {"date": 15, "numerator": 10.0, "denominator": 1.0}, "16": {"date": 16, "numerator": 0.0, "denominator": 1.0}}
            }
        }]}});
        let found = parse_events(&body).unwrap();
        assert_eq!(found, Events { offset: 36000, dividends: vec![(10, 0.4), (20, 0.5)], splits: vec![(15, 10.0, 1.0)] });
        let none = parse_events(&json!({"chart": {"result": [{"meta": {"gmtoffset": 0}}]}})).unwrap();
        assert!(none.dividends.is_empty() && none.splits.is_empty());
    }

    #[test]
    fn keeps_only_what_can_be_held() {
        let body = json!({"quotes": [
            {"symbol": "AAA.AX", "quoteType": "EQUITY", "longname": "Triple A ", "exchDisp": "Australian"},
            {"symbol": "BBB.AX", "quoteType": "ETF", "shortname": "B Fund", "exchange": "ASX"},
            {"symbol": "CCC-USD", "quoteType": "CRYPTOCURRENCY"},
            {"symbol": "DDD=F", "quoteType": "FUTURE"},
            {"symbol": "../etc", "quoteType": "EQUITY"}
        ]});
        let found = parse_matches(&body);
        assert_eq!(found.len(), 3);
        assert_eq!((found[0].name.as_str(), found[1].kind, found[2].kind), ("Triple A", "etf", "crypto"));
    }

    #[test]
    fn odd_symbols_never_reach_the_url() {
        for ok in ["CBA.AX", "BRK-B", "AUDUSD=X", "^AXJO"] {
            assert!(is_symbol(ok));
        }
        for bad in ["", "a/b", "a?b", "..", "a b", "a#b", "%2e"] {
            assert!(!is_symbol(bad));
        }
    }

    /// Needs the internet: cargo test -- --ignored
    #[test]
    #[ignore]
    fn live_prices_answer() {
        for range in [Range::Day, Range::Week, Range::Month, Range::Year, Range::Five, Range::Max] {
            let q = quote("CBA.AX", range).unwrap();
            assert_eq!(q.currency, "AUD");
            println!("{} points, {} now, {:?} before", q.points.len(), q.price, q.previous);
        }
        let now = SystemTime::now().duration_since(UNIX_EPOCH).unwrap().as_secs() as i64;
        for days in [5, 90, 7 * 365, 20 * 365] {
            let q = since("CBA.AX", now - days * 86_400).unwrap();
            println!("{days} days: {} points from {:?}", q.points.len(), q.points.first());
            assert!(q.points.len() > 3);
            assert!((q.points[0].0 - (now - days * 86_400)).abs() < 35 * 86_400);
        }
        println!("{:?}", quote("USDAUD=X", Range::Day).map(|q| q.price));
        let old = close("CBA.AX", 1_578_009_600).unwrap(); // the end of 2 January 2020
        assert!((old.price - 79.88).abs() < 1.0 || (old.price - 80.31).abs() < 1.0);
        println!("{old:?} {:?}", close("USDAUD=X", 1_578_009_600));
        assert!(events("CBA.AX").unwrap().dividends.len() > 10);
        assert!(events("NVDA").unwrap().splits.iter().any(|s| (s.1, s.2) == (10.0, 1.0)));
        println!("{:?}", search("vanguard australian shares").unwrap());
        assert_eq!(quote("NOPE123.AX", Range::Day), Err(NOT_FOUND.into()));
    }
}
