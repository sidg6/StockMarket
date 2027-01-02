# Breakout Desk

A breakout and chart pattern scanner for NSE, for your own use. React and plain CSS in the browser,
a small Node server behind it, and data from NSE's MCP servers. It saves everything it fetches.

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
   For chart patterns, open the **Bullish** or **Bearish** tab and press **Find patterns**.

Scan after about 7 pm India time, when the day's volume is final. A scan during market hours
works, but volume covers only part of the day, and the app says so.

### On your phone

    node server/index.js --host 0.0.0.0

Then open `http://<your computer's IP address>:8787` on a phone on the same Wi-Fi. There is no
sign-in, so anyone on that network can open it too. Don't do this on public Wi-Fi.

### Scan automatically

    node server/index.js --auto-scan

Runs a full scan every weekday after 7 pm India time, as long as the app is running.

## Put it on Netlify

Netlify can't run the local server, so this copy of the app works differently there: the screen is
served as plain files, two functions in `netlify/` do the server's work, and data is kept in Netlify
Blobs. A site starts empty; your local `data/` folder is not uploaded.

**Not yet tried on Netlify itself.** It was tested against an imitation of it, with sample data.

You need a free [Netlify](https://www.netlify.com) account and Node.js 22.13 or newer.

1. Unzip, and open a terminal in the `breakout-desk` folder. (Windows: open the folder, type `cmd`
   in the address bar and press Enter. Mac: in Terminal type `cd ` and drag the folder onto it.)
2. `npm install`
3. `npx netlify-cli login` and approve it in the browser. (Answer `y` if asked to install. The first
   time, the download can take a few minutes.)
4. `npx netlify-cli deploy --prod`. Choose to create a new project, pick your team and type a name.
   At the end it prints the site's address.
5. **Keep it private.** In Netlify: the project → **Project configuration → General → Visitor access
   → Project visibility** → **Private**. Then open the address in a private (incognito) window. You
   should be asked to log in, not see the app.
6. Open the address in your normal window. The top bar should say **NSE connected**.
7. Press **Scan market**.

To update later, replace the files and run steps 2 and 4 again, choosing the same project. Stored
data stays.

**If it says NSE unreachable:** NSE may be refusing Netlify's servers. On the free plan they run in
the US and you can't move them. The Data tab shows the exact message. If it doesn't clear after a
while, run the app on your own computer instead.

**If your account has no Private option**, lock the site with a password, then deploy again:

    npx netlify-cli env:set SITE_PASSWORD "choose-a-long-one"
    npx netlify-cli deploy --prod

The browser then asks for a name (anything) and that password.

**Free plan:** 300 credits a month. Each `deploy --prod` costs 15; one scan costs about 2 at most.
If the credits run out, Netlify pauses the site until the next month.

**Differences from the local app:** no automatic daily scan; a scan stops after 12 minutes and
says so (press it again to finish: what was downloaded is kept); the screen checks for news once a
minute when nothing is running.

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
| Scanner | **Quick scan:** New 52-week high, Within 2% of high, Up 3% or more, with price and turnover limits. **Full scan:** quick screens (Breakouts, 52-week highs, Volume surge, Tight base, About to break, Everything) and filters. Tap a stock for its [chart](#the-stock-chart), [margin funding](#margin-funding), ceilings, numbers and corporate actions. |
| Bullish | Double and triple bottom, inverse head and shoulders, cup and handle, triangles, falling wedge, bull flag, and three candle patterns. |
| Bearish | Double and triple top, head and shoulders, inverted cup and handle, triangles, rising wedge, bear flag, and three candle patterns. |
| Watchlist | Stocks you starred, with figures from whichever scan ran last. They are included in every scan. |
| Market | How many stocks rose and fell, gainers, losers, most traded. |
| History | What happened after each earlier breakout the app recorded. |
| Data | Where the data is, downloads (JSON, CSV), adding NSE's [margin files](#margin-funding), scan settings, NSE connection status. |

## The stock chart

Tap any stock to open its chart.

- **Candle size:** Day, Week or Month, with a period switch beside it. Everything on the chart is
  worked out from the candles you pick. NSE's MCP servers have daily prices only, so there are no
  minute or hour charts.
- **Indicators:** click or tap the chart (or press **Indicators**). A column opens beside it; on a
  phone it is a sheet at the bottom. Add or remove support and resistance, moving average, exponential
  average, Bollinger Bands, Supertrend, volume, RSI and MACD, and change their lengths. Up to four
  average and band lines fit at once. Your choices are remembered in that browser.
- **Older prices:** the first week or month chart of a stock downloads up to 5 years from NSE, about
  20 requests, and saves them. A day chart with a long average (such as SMA 200) gets one year more.
- **Newly listed shares:** the chart starts on the listing day. The score, ceilings and patterns need
  21 trading days (about a month), support and resistance lines need 10 candles, and an average needs
  as many candles as its length. A full scan leaves such a share out until it has 21 days. The quick
  scan treats it like any other share.

### Support and resistance

The lines are drawn automatically from where price turned before:

1. A **swing high** is a candle whose high is above the highs of the candles on each side of it:
   price took resistance there. A **swing low** is the mirror: price took support there. By default
   2 to 5 candles on each side, more on a longer period. You can set the number yourself.
2. Turns at nearly the same price make one level. "Nearly" is a little over half the height of a
   typical candle (at least 0.6%, at most 8%), so each candle size gets a width that suits it.
3. A level needs two turns. If there is none on one side, the nearest single turn is drawn dashed.
4. Above the last close a level is **resistance**, below it **support**, whatever it was before.
5. Up to 3 on each side (1 to 5 in the settings), preferring levels with more and newer turns that
   are near the price.

The dots are the turns, and the table under the chart says how often price turned down or bounced up
at each line. This is the common swing-point method. It describes the past and does not predict what
price will do. The rules are in `shared/levels.js`.

## Margin funding

Under a stock's chart: **what percent of the company's shares are margin funded**, which means
bought with money lent by brokers. NSE's data service (MCP) doesn't have this. NSE publishes it as
files on its website, and its [terms of use](https://www.nseindia.com/static/nse-terms-of-use)
don't let a program download from there, so you add the files by hand:

1. Open [All Reports](https://www.nseindia.com/all-reports) on nseindia.com.
2. Download **CM - Margin Trading Disclosure**. A new one comes every trading day, a day late.
3. Download **CM - Bhavcopy (PR.zip)**. It has each company's number of shares. Needed the first
   time, then now and then, and after a split or bonus.
4. In the app, open the **Data** tab and press **Add files**. Keep the names NSE gave them: they say
   which day the file is for. Zipped or unzipped CSV files both work.

The percent is *shares funded ÷ all shares of the company*. Also shown: the number of shares, the
money lent on them and the date of the report. A stock the report doesn't list shows 0%. The figure
covers NSE only; BSE reports its own.

**Not yet tried with a real NSE file.** The reader (`server/margin.js`) was written from descriptions
of the files and tested with made-up ones. If it refuses a file, the message shows how the file
starts: send that, or the file itself, to have the reader fixed.

## Bullish and Bearish patterns

Press **Find patterns** on either tab. It downloads a year of prices for the most traded stocks
(100, 200 or 500, by turnover, at or above the minimum price on the Data tab), plus your watchlist.
Both tabs then fill from the saved prices. Stocks whose prices you already have, from a full scan or
from opening them, are included too.

| Stocks to check | Requests, first time | At 1 second a request |
| --- | --- | --- |
| 100 | about 440 | 2 to 3 minutes |
| 200 | about 840 | about 5 minutes |
| 500 | about 2,040 | about 11 minutes |

Later runs are much shorter: under 50 requests on the next trading day, or about one per stock after
a longer gap. Stocks whose saved prices are behind the latest trading day are
left out of the tabs until you press Find patterns again, and the tab says how many.

**Filters:** choose one or more patterns; **Broke out / Broke down** or **Forming**; volume surge
(1.5 times the 20-day average or more, on the day of the break or of the candle); price and turnover
limits. Tap a row to see the pattern drawn on the chart, with its turning points.

- **Broke out / Broke down:** a close beyond the pattern's level in the last 15 sessions (10 for
  flags), not since fallen back more than 3% past it.
- **Forming:** the shape is there but the price has not closed beyond the level. Apart from flags,
  it has to be at least halfway back to it. Triangles that point both ways are listed only once they
  break.
- **Candles:** the pattern finished on one of the last two days. The level shown is the pattern's
  high (bullish) or low (bearish).

The rules are in `shared/patterns.js`. Each is one reading of a textbook shape, with fixed
tolerances (for a double bottom: two lows within 3% of each other, at least 12 sessions apart, with
a rise of 6% or more between them), so expect to disagree with some of the matches. **Shapes also
turn up by chance:** in a test on 600 made-up random price charts, about 4 in 10 showed at least one
chart pattern. Check the chart and the volume. These patterns have not been back-tested and do not
predict returns.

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
    data/older/SYMBOL.json     older daily prices, for week and month charts
    data/quick.json            the latest quick scan
    data/patterns.json         when Find patterns last ran
    data/scans/DATE.json       that day's scan results
    data/market/DATE.json      that day's full market list
    data/margin/DATE.json      margin funding by stock, from the files you added
    data/shares/DATE.json      each company's number of shares, from the same place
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
    netlify/   the same server as Netlify functions, with Netlify Blobs for storage
    shared/    breakout rules, pattern rules, indicators, support and resistance, week and month
               candles, split and bonus adjustment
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
- Charts are Day, Week and Month only, and go back about 5 years at most.
- NSE's history is not adjusted for splits or bonus issues. The app adjusts for both using
  corporate actions, and warns about other large price jumps. It does not adjust for dividends,
  rights issues or demergers.
- This is not investment advice.
