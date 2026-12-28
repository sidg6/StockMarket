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

   Open http://localhost:8787 and press **Scan market**. The first scan takes several minutes
   because it downloads a year of prices for up to 150 stocks. Later scans fetch only new days.

Scan after about 7 pm India time, when the day's volume is final. A scan during market hours
works, but volume covers only part of the day, and the app says so.

### On your phone

    node server/index.js --host 0.0.0.0

Then open `http://<your computer's IP address>:8787` on a phone on the same Wi-Fi. There is no
sign-in, so anyone on that network can open it too. Don't do this on public Wi-Fi.

### Scan automatically

    node server/index.js --auto-scan

Scans every weekday after 7 pm India time, as long as the app is running.

## Tabs

| Tab | What it shows |
| --- | --- |
| Scanner | Quick screens (Breakouts, 52-week highs, Volume surge, Tight base, About to break, Everything), filters, sorting and search. Tap a stock for its chart, ceilings, numbers and corporate actions. |
| Watchlist | Stocks you starred. They are included in every scan. |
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

It reads the whole live equity list, then fetches price history only for the likeliest: EQ series,
price at least ₹50, turnover at least ₹5 crore, and either within 10% of the 52-week high or up 3%
on the day. The best 150 are kept, plus your watchlist and recent signals. Change these numbers on
the Data tab.

## Your data

Everything is plain JSON in the `data/` folder. Back up that folder to keep your history.

    data/bars/SYMBOL.json      daily prices and corporate actions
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
