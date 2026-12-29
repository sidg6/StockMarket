# Breakout Desk

A breakout stock scanner for NSE, for your own use. React and plain CSS in the browser, a small
Node server behind it, and data from NSE's MCP servers. It saves everything it fetches.

**Not yet run against NSE's real servers.** It was built and tested against a sample server that
copies NSE's published tools. Run the check in step 2 before you rely on it.

## Run it

You need Node.js 18.18 or newer. The front end is already built, so there is nothing to install.

1. Try it with made-up data:

       node server/index.js --demo

   Open http://localhost:8787. Stop it with Ctrl+C.

2. Check that NSE answers the way the app expects:

       node scripts/check-nse.js

   Each line should start with ✓. If one starts with ✗, keep `data/nse-check.json`: it holds what
   NSE actually sent, which is what a fix needs.

3. Run it on real data:

       node server/index.js

   Open http://localhost:8787 and press **Scan market**. This runs a **quick scan**: today's prices
   for the whole market, in seconds. Tap a stock to load its year of prices. For volume surge, 20 and
   50-day breakouts and scores across many stocks, switch to **Full scan** on the Scanner tab.

Scan after about 7 pm India time, when the day's volume is final. A scan during market hours
works, but volume covers only part of the day, and the app says so.

### On your phone

    node server/index.js --host 0.0.0.0

Then open `http://<your computer's IP address>:8787` on a phone on the same Wi-Fi. There is no
sign-in, so anyone on that network can open it too. Don't do this on public Wi-Fi.

### Scan automatically

    node server/index.js --auto-scan

Runs a full scan every weekday after 7 pm India time, as long as the app is running.

## How long a scan takes

| | Quick scan | Full scan |
| --- | --- | --- |
| What it reads | Today's market list | The list, plus a year of prices for up to 150 stocks |
| Requests, first time | about 37 | about 650 |
| At 1 second a request | about 15 seconds | 3 to 4 minutes |
| Shows | New 52-week highs, stocks near their high, strong days | Also volume surge, 20 and 50-day breakouts, RSI, averages, score |
| Recorded in History | no | yes |

A stock opened from the quick scan takes about 4 requests the first time, and is then saved.

The first full scan downloads a year of prices for up to 150 stocks. NSE gives at most three months per
request, so that is about four requests a stock, roughly 650 in all, run three at a time. At one
second a request that is 3 to 4 minutes; if NSE is slower it takes longer in proportion. Stocks
appear on screen as they are analysed, likeliest first, so you don't have to wait for the end.

Later full scans only fetch what is new. For stocks scanned on the previous trading day, the app asks
for 50 at a time.

When any scan ends, the terminal shows how long it took, how many requests it made and how long NSE
took to answer each one. If it feels slow:

- Use the quick scan, and open only the stocks that interest you.
- Lower **Most stocks in a full scan** on the Data tab. 60 stocks is under half the work of 150.
- Leave the app open with `--auto-scan`, so the day's scan is done before you look.

**Updating from an earlier copy:** replace the app's files with the new ones and keep your `data/`
folder, so nothing is downloaded twice.

## Tabs

| Tab | What it shows |
| --- | --- |
| Scanner | **Quick scan:** New 52-week high, Within 2% of high, Up 3% or more, with price and turnover limits. **Full scan:** quick screens (Breakouts, 52-week highs, Volume surge, Tight base, About to break, Everything) and filters. Tap a stock for its chart, ceilings, numbers and corporate actions. |
| Watchlist | Stocks you starred, with figures from whichever scan ran last. They are included in every scan. |
| Market | How many stocks rose and fell, gainers, losers, most traded. |
| History | What happened after each earlier breakout the app recorded. |
| Data | Where the data is, downloads (JSON, CSV), scan settings, NSE connection status. |

## What counts as a breakout

- **Ceiling:** the highest price of the previous 20, 50 or 250 sessions. The 52-week one needs at
  least 200 sessions of history.
- **Breakout:** the latest close is above a ceiling. **Just broke** means the day before had not
  closed above its ceiling.
- **Volume:** today's volume divided by the average of the previous 20 sessions.
- **History signal:** above a ceiling on at least 1.5 times average volume.
- **Score (0 to 100):** ceiling broken (35 for 52-week, 25 for 50-day, 15 for 20-day, 8 if within
  2% below one), volume (up to 25, full at 3 times), trend (10 above the 50-day average and 10 above
  the 200-day), close near the day's high (up to 10), tight base (up to 10), minus 5 if RSI is
  above 80.

The score ranks setups so you know which charts to open first. It has not been back-tested and
does not predict returns.

## Which stocks a scan checks

Both scans read the whole live equity list and keep the likeliest: EQ series, price at least ₹50,
turnover at least ₹5 crore, and either within 10% of the 52-week high or up 3% on the day. Your
watchlist is always added. The quick scan lists all of these. The full scan fetches price history
for the best 150, plus recent signals. Change these numbers on the Data tab.

In the quick scan, **New high today** means today's highest price is also the highest of the last
52 weeks, going by the figure in NSE's list. It doesn't say the price closed above the old high, or
on unusual volume: open the stock to see that.

## Your data

Everything is plain JSON in the `data/` folder. Back up that folder to keep your history.

    data/bars/SYMBOL.json      daily prices and corporate actions
    data/quick.json            the latest quick scan
    data/scans/DATE.json       that day's scan results
    data/market/DATE.json      that day's full market list
    data/breadth.json          rises and falls by day
    data/watchlist.json        your watchlist
    data/settings.json         scan settings

Sample mode uses `data-demo/`, which is wiped each time it starts. It never touches `data/`.

## Options

| Flag | Environment variable | Default |
| --- | --- | --- |
| `--port 9000` | `PORT` | 8787 |
| `--host 0.0.0.0` | `HOST` | 127.0.0.1 |
| `--demo` | `DEMO=1` | off |
| `--auto-scan` | `AUTO_SCAN=1` | off |
| | `DATA_DIR` | `data/` |
| | `HISTORY_MONTHS` | 12 |
| | `NSE_CONCURRENCY` | 3 requests at once |
| | `NSE_GAP_MS` | 200 ms between requests |
| | `NSE_EOD_URL`, `NSE_LIVE_URL` | NSE's two MCP addresses |

NSE's server is free and shared, so please don't raise the request limits much.

## Change the code

    npm install
    npm run dev      # rebuilds the front end as you save
    npm run build
    npm test

    server/    NSE client, scanner, storage, HTTP API (server/nse.js is the only file that knows NSE's formats)
    shared/    breakout rules, indicators, split and bonus adjustment
    src/       React app: components/, tabs/, styles/
    demo/      sample NSE server with made-up stocks
    test/      tests
    docs/      NSE API notes and design decisions

The server is needed because NSE's MCP addresses refuse requests from other websites, so a React
page cannot call them directly.

## Limits

- NSE says its MCP data is for information and learning, not for real-time trading, investment
  advice, commercial products or redistribution. Keep the app to yourself and don't put it on a
  public website. Read NSE's [terms of use](https://www.nseindia.com/static/nse-terms-of-use).
- Live prices are 1 to 3 minutes behind.
- NSE's history is not adjusted for splits or bonus issues. The app adjusts for both using
  corporate actions, and warns about other large price jumps. It does not adjust for dividends,
  rights issues or demergers.
- This is not investment advice.
