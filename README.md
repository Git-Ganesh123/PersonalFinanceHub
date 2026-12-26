<div align="center">

<img src="docs/icon.svg" width="112" alt="">

# Finance Hub

Everything you own and owe as one quiet number.<br>
A private app for Mac and Windows, with no account and no login.

[Build it](#build-your-own) · [How it stays private](#how-it-stays-private) · [Make it yours](#make-it-yours)

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/hub-dark.png">
  <img src="docs/hub-light.png" width="820" alt="The hub filling the window: the portfolio total and how it's split on the left, with shares, ETFs, savings and term deposits open on the right">
</picture>
<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/graph-dark.png">
  <img src="docs/graph-light.png" width="405" alt="A share's price over a year in a side panel, with what it's worth and the gain">
</picture>
<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/savings-dark.png">
  <img src="docs/savings-light.png" width="405" alt="A savings account in a side panel, with its balance, rate and prediction">
</picture>

<sub>The holdings shown are made up.</sub>

</div>

## What it does

- **One total.** Open the app and there it is. Click Shares, ETFs, Crypto, Savings, Term deposits or Other to see what's inside.
- **Your portfolio over time.** A graph under the total shows your shares and ETFs, together or apart. It marks each purchase and leaves money you put in out of the gain. The app also keeps one total a day, so you can switch to a graph of everything, and you can type in totals from before you had it.
- **Today's movers, a watchlist and a goal.** See what moved most, follow shares before you buy them, and watch the total fill up towards the amount you're aiming for.
- **Live prices and graphs.** Pick a company by name and its price keeps itself up to date, or press refresh to check right now. Graphs cover a day, a week, a month, a year, 5 years or any length you choose.
- **Everything else you own or owe.** Add super, property, cash, a car or a loan. Loans come off the total.
- **Money in other currencies.** Savings, term deposits, cash and loans can each be in their own currency, converted at the current rate.
- **Price alerts.** Pick a price for a share, ETF or coin, and the app tells you when it gets there.
- **Trades from your broker.** Import the CSV file your broker lets you download. You check what it found before anything is added, and trades already there are left out.
- **A financial year on one page.** Sales, dividends and term deposit interest, ready to save as a spreadsheet. You can save everything else as one too.
- **Term deposit predictions.** Slide to any day before maturity to see what the deposit will have grown to.
- **“I need money.”** Type an amount and a day. The app shows where it could come from, how soon each place pays out, and what that could cost you, such as a lost bonus rate or a penalty for ending a term deposit early.
- **A check on renewed term deposits.** Banks often renew one by themselves, sometimes at a lower rate. The app asks when a term ends, shows what the new rate changes, and counts the days you have left to move it.
- **One check-in a month.** In the last week of the month, the app asks what it needs to know in one short sitting. Then you're done until next month.
- **Dividends and share splits.** The check-in asks “Did you get this dividend?” and adds it to your gain when you say yes. When a company splits its shares, your count follows.
- **A comparison with your own savings.** Once you’ve held something for 30 days, see what the same money would have made in your best savings account.
- **Profit and loss.** Record a sale and see what it made or lost, for each one and overall, with brokerage counted. After a year, each holding shows its return a year.
- **Savings from about 100 Australian banks.** Pick the bank and the account. Update the balance by typing it, or from the transaction file your bank lets you download. Some accounts show what they ask for each month to earn the bonus rate, and the monthly check-in asks whether you've done it.
- **Reminders you answer with one click** (Mac and Windows). “Did you put $20 into your saver?” Yes adds it, No asks again tomorrow. Others warn you when a term deposit is about to end or a price moves sharply. All are off until you turn them on.
- **A backup only you can open.** Save everything to one file, locked with a password, and open it on another computer.
- **Hide the numbers.** The eye button swaps every amount for dots when someone's nearby.
- **Light and dark.** It follows your computer until you choose.

## How it stays private

| | |
|---|---|
| **Where your numbers live** | In one file on your computer, encrypted with XChaCha20-Poly1305. The key is random and sits in your system keychain (Keychain on a Mac, Credential Manager on Windows). |
| **What goes online** | Price lookups to Yahoo Finance, and a check with GitHub for a newer version. Price lookups carry a ticker, a currency pair, or what you type in the company search. How much you own is never sent. |
| **Backups** | Made only when you ask, and saved where you choose. The file is encrypted with a key made from your password by Argon2id. |
| **Files from your bank or broker** | Read on your computer, and you check what was found before saving. The file isn’t kept or sent. Importing trades looks up the price of each ticker in it. |
| **Spreadsheets** | Made only when you ask. They aren’t locked, so anyone with the file can read it. |
| **What it asks for** | No name, email, bank login or account. There are no analytics. |

Yahoo can still see which tickers your internet address looks up. Anyone using your computer while you're signed in can open the app, so lock your screen when you walk away.

The network code is all in [`market.rs`](src-tauri/src/market.rs) and [`update.rs`](src-tauri/src/update.rs), and the encryption is all in [`vault.rs`](src-tauri/src/vault.rs). They are short enough to read.

## Build your own

You need [Node.js](https://nodejs.org) 20 or later, [Rust](https://rustup.rs), and the [system tools Tauri lists](https://v2.tauri.app/start/prerequisites/) for your computer.

```sh
git clone https://github.com/Git-Ganesh123/PersonalFinanceHub.git
cd PersonalFinanceHub
npm install
npm run build
```

The app lands in `src-tauri/target/release/bundle`. On a Mac, drag **Finance Hub** from the `macos` folder to Applications. On Windows, run the installer in the `nsis` folder.

While you're changing things, use `npm run dev` to run it and `npm test` to check the sums. Run `cargo test` inside `src-tauri` to check the encryption and price reading.

## Make it yours

| To change | Edit |
|---|---|
| Currency, number format and financial year | [`src/config.js`](src/config.js) |
| Colours, light and dark | The top of [`src/style.css`](src/style.css) |
| How anything is worked out | [`src/portfolio.js`](src/portfolio.js) |
| Where prices come from | [`src-tauri/src/market.rs`](src-tauri/src/market.rs) |
| Banks and account names | [`src/banks.js`](src/banks.js), using [`bank-products.mjs`](scripts/bank-products.mjs) to collect them |
| Bonus rate rules | [`src/rules.js`](src/rules.js) |
| The icon | [`icon.svg`](src-tauri/icons/icon.svg), then make a PNG of it and run `npx tauri icon` |

The interface is plain HTML, CSS and JavaScript, with no framework and no build step. The window and everything behind it is [Tauri](https://tauri.app).

## Releases and updates

Run the **Release** workflow under Actions. It builds the Mac and Windows apps, publishes them, and installed copies offer the update the next time they check. The Windows app joins the release after the Mac one, so a problem with it never holds the Mac app back. For a copy of your own:

1. Run `npx tauri signer generate -w ~/.tauri/finance-hub.key`. Keep that file safe: without it, installed copies can't be updated.
2. Save its contents as the repository secret `TAURI_SIGNING_PRIVATE_KEY`, and its password as `TAURI_SIGNING_PRIVATE_KEY_PASSWORD`.
3. In [`tauri.conf.json`](src-tauri/tauri.conf.json), put the contents of `finance-hub.key.pub` in `pubkey`, and your repository in `endpoints`.

The Apple secrets for signing and notarising are listed in [`release.yml`](.github/workflows/release.yml). The Windows installer isn't signed, which needs a separate paid certificate.

## Good to know

- Yahoo's price service is free but unofficial. Prices can run late, often by 20 minutes on the ASX, and the service could change. If it stops answering, the app keeps the last prices it had.
- Overseas shares are converted at the current exchange rate. Give the date you bought and what you paid is converted at that day’s rate.
- Sales stay in the file so profit and loss can add up. It uses your average cost, which may not match the method you use for tax.
- Price alerts need the app running. While you’re waiting for one, closing the window leaves it running. The other reminders are handed to your computer and arrive anyway, though Windows drops one if the computer is off when it's due.
- On Windows, the first time you open the installer it may say "Windows protected your PC", because it isn't signed. Press **More info**, then **Run anyway**.
- The desktop shows softly through the window on a Mac and on Windows 11. On Windows 10 the window is solid.
- Bank names, account names and bonus rules were collected in December 2026 and will drift. Check the rules with your bank.
- “I need money” takes money that costs nothing first, then the cheapest mix of penalties, then sales, starting with the least profit. It leaves out brokerage and tax, and nothing it shows is saved. Shares are counted as paid two weekdays after a sale, as on the ASX, without allowing for public holidays.
- Ending a term deposit early is an estimate from what several big banks do: 31 days' notice, a $30 fee, and 90%, 80%, 60%, 40% or 20% of the interest kept back, depending on which fifth of the term you're in. Your bank's terms may differ.
- After a term deposit renews, banks such as CommBank and NAB give you 7 days to change your mind. The app counts those from the day the term ended. Check yours.
- Some things don't wait for the check-in: share splits, term deposits that have ended, top-ups you scheduled, and a bonus rate you said you hadn't earned yet.
- Dividends come from Yahoo as an amount for each share, so what the app adds is an estimate, before tax and franking credits. A check-in asks about one once 30 days have passed since a share's ex-dividend date, or 14 days for an ETF. To correct one, press Edit on the holding, then Dividends.
- Dividends and splits need live prices, so something you price yourself doesn't have them.
- The savings comparison uses today's rate for the whole time, before tax, and leaves out anything you've sold part of.
- Australia's capital gains tax [changes on 1 July 2027](https://www.legislation.gov.au/C2026A00049), when what your shares were worth just before that day starts to matter. Opened after that, the app saves the 30 June 2027 price of each live-priced holding. Check it with a tax agent before you rely on it.
- Typed something wrong? Open it and press Edit or Delete. That isn't a sale, so profit and loss stays as it was, and Undo brings it back.
- Buying more of something merges it with what you hold. Selling part of it keeps your average cost.
- The financial year page matches each sale to what you bought first, which can differ from Profit and loss. Dividend dates are estimated from the ex-dividend date. It leaves out savings interest and franking credits, and term deposits you’ve deleted.
- Trades from before a share split are counted in today’s shares when you import them. A sale is left out if the file doesn’t show you buying that many.
- The graph of everything keeps each total until the next one, and uses the total as it was that day, not today’s exchange rates.
- Term deposits use simple interest over the actual days, on a 365-day year, paid at maturity. A deposit counts as the amount you put in until the day it matures. Your bank's figure may differ slightly.
- The key never leaves your keychain, so copying the file to another computer won't open it there. Use a backup for that. A forgotten backup password can't be reset.
- Nothing here is financial or tax advice.

## Licence

[MIT](LICENSE). The bundled typefaces have their own open licences: [Instrument Sans](https://github.com/Instrument/instrument-sans) ([licence](src/fonts/OFL.txt)), [Unbounded](https://github.com/w3f/unbounded) ([licence](src/fonts/OFL-unbounded.txt)) and [Martian Mono](https://github.com/evilmartians/mono) ([licence](src/fonts/OFL-martianmono.txt)).
