# Breakout Desk: project notes

Reference for future work. Written 28 December 2026, updated 30 December 2026.

## The request

A custom platform for finding breakout stocks: React, CSS for styling, several tabs and filters,
responsive, using the APIs at https://www.nseindia.in/nse-mcp, and keeping the data for later.

Added 28 December: bullish and bearish tabs with technical patterns such as double bottom and double
top. Added 29 December: deploy it on Netlify, with step-by-step instructions.

## Status

- Built: React front end (Scanner, Bullish, Bearish, Watchlist, Market, History, Data tabs), Node
  server, sample mode.
- Code: `breakout-desk.zip`, delivered in the chat on 28 December 2026, and updated the same day to
  make scanning faster, then to add the quick scan. Updated 29 December with the Bullish and Bearish
  tabs, and 30 December to run on Netlify. The source is not stored in this project, so attach the
  newest zip when asking for changes.
- The sample-data preview was updated on 29 December with the quick scan and the pattern tabs. It
  shows made-up stocks and cannot scan.
- Sample-data preview (private, made-up stocks): https://claude.ai/artifact/5uNVBteJx7t7HGgF2KJKNu
- Tested against a sample server only. **Never run against NSE's real servers**, because the
  build environment could not reach them. First job on any machine: `node scripts/check-nse.js`.
- The check saves NSE's real tool input schemas and shortened replies to `data/nse-check.json`.
  Where that file disagrees with these notes, the file is right.

## NSE MCP servers

| Server | Address | Data |
| --- | --- | --- |
| nse-bhavcopy | `https://mcp.nseindia.in/bhavcopy/cm/mcp` | End of day, about 5 years, 21 tools |
| cm-market | `https://mcp.nseindia.in/cmmkt/mcp` | Intraday, 1 to 3 minutes delayed, 15 tools |

No account or API key.

### Protocol

- MCP over Streamable HTTP (JSON-RPC POST). Send `Accept: application/json, text/event-stream`.
- Sessions are stateful: keep the `Mcp-Session-Id` header from `initialize`.
- The server rejects HTTP DELETE, so sessions can't be closed.
- Cross-origin requests are allowed only from NSE domains, so a browser page needs its own server.
- An error can arrive inside a successful reply as an `error` field.

### Tools the app uses

| Tool | Arguments | Reply fields read |
| --- | --- | --- |
| `get_market_breadth` | `date` | `date, total_stocks, advances, declines, unchanged, ad_ratio` |
| `get_stock_history` | `symbol, months (max 3), endDate` | `data[] {date, open, high, low, close, prevClose, volume, totalTradedValue}`, `next_end_date` |
| `get_corporate_actions` | `symbol, fromDate, toDate` | `actions[] {exDate, actionType, purpose, adjustmentFactor}`. First call per symbol takes about 2 s (reported) |
| `get_bulk_quote` | `symbols[] (max 50)` | `quotes[] {symbol, open, high, low, close, prev_close, volume, date}`. Latest end-of-day candle |
| `get_top_by_volume` | `date, n (max 50), sortBy (volume or value)` | stock rows |
| `get_top_movers` | `date, n, direction (gain or loss)` | stock rows. Used only if the live list fails |
| `search_symbols` | `query` | `results[] {symbol, last_close, pct_change, last_date}` |
| `cm_get_equity_stocks` | `limit (max 500), symbolFilter (prefix)` | `updatedAt, stocks[]` with price, volume, turnover, 52-week high |
| `nse_get_market_movers` | `indexName (blank for all), limit` | `gainers[], losers[]`, `gainersUpdatedAt` |

### All other tools

Not used yet. Names come from third-party write-ups.

End of day: `get_index_history`, `get_index_snapshot`, `get_index_performance`,
`get_index_valuation`, `get_index_movers`, `compare_indices`, `get_stock_vs_index`,
`compare_stocks`, `get_52_week_high_low`, `moving_average`, `get_volume_analysis`,
`get_market_mood`, `get_ltp_by_date`, `nse_lookup_symbol`.

Live: `cm_get_stock_quote`, `cm_get_index_quote`, `cm_get_live_indices`, `cm_get_sme_stocks`,
`cm_get_bond_stocks`, `cm_get_call_auction_stocks`, `nse_get_gainers`, `nse_get_losers`,
`cm_get_live_gainers`, `cm_get_live_losers`, `cm_get_live_market_data`, `cm_get_data_status`,
`cm_get_allstocks_status`.

### Quirks

- History is raw bhavcopy: **no split or bonus adjustment**.
- History comes at most 3 months per call; page back with `next_end_date`.
- `deliveryQty` is always 0 (reported). There are no intraday candles.
- The live equity list returns at most 500 rows, so it is read by first letter, then by longer
  prefixes where a letter has more.
- Every parameter is declared required: send `0` or `""` to get the default.
- Invalid or holiday dates can silently fall back to another trading day. Check the returned date.
- `nse_get_gainers` and `nse_get_losers` were reported broken; use `nse_get_market_movers`.
- `get_ltp_by_date` and `moving_average` return a bare number, not JSON (reported).

### Terms

NSE's page says the data is for information and learning: "It is not meant for real-time trading,
investment advice or commercial products." It also rules out redistribution and commercial use, and
says access grants no licence to commercially exploit the data. It adds "Developers can build apps
and dashboards on NSE data without writing scrapers" and asks builders to read the Terms of Use
first. So: personal use, not hosted for others. A commercial product would need licensed data.

## Design decisions

- **Server plus React app.** Required by the cross-origin rule, and it gives one place to store data.
- **No server dependencies.** Node built-ins only; React and esbuild are needed to build the front end.
- **Plain JSON files** rather than a database: easy to read, back up and export.
- **Two-stage scan.** A cheap filter on the live list, then history for up to 150 candidates, to stay
  gentle on a free shared service (3 requests at once, 200 ms apart). The request limit was kept
  when speeding up; the time was saved by asking for less.
- **Ceilings** are the highest high of the previous 20, 50 and 250 sessions, excluding today.
- **Split and bonus adjustment** is applied only when the raw prices show the matching gap, so data
  is never adjusted twice.
- **Today's candle** from the live list is added only if it is clearly a later session than the
  stored history.
- **Score** is a transparent heuristic (see README). It has not been back-tested.
- **Gold** in the interface means one thing: a ceiling, or breaking it.

## Scan speed

The user asked why scanning took so long (28 December 2026).

- Cause: about 6 requests a stock (5 pages of history, the last for a few days only, plus corporate
  actions for every stock), 3 at a time, and nothing shown until the end. About 940 requests for
  150 stocks.
- Now: a first download stops within two weeks of the 12-month target (4 pages); corporate actions
  are asked only when a price jumps (open below 95% or above 130% of the previous close) or a
  stock's detail is opened; stocks appear as they are analysed; on later scans, histories one day
  behind are topped up with `get_bulk_quote`, after checking it against one ordinary download.
- Measured against the sample server with 1 s per request, 32 stocks: first scan 229 requests and
  80 s before, 169 and 59 s after, first stocks at 18 s; next day 69 requests and 25 s before, 39
  and 15 s after. The scores came out the same.
- The terminal prints each scan's duration, request count and average time per request. Ask for
  that line if scanning is still slow.
- NSE's history has no multi-stock or whole-market call, so the first download stays one stock at a
  time.

## Quick scan

The user then asked for the scan to read the market list only, and to load a stock's year when it is
opened (28 December 2026). Built as the default on the Scanner tab, with the full scan kept beside it.

- NSE has no single call for the whole market (500 rows at most), so it is 1 breadth call plus 36
  list calls. Measured against the sample server at 1 s per request: 37 requests, 13.5 s.
- It can show new 52-week highs, distance from the high, day change, volume and turnover. It cannot
  show volume surge, 20 or 50-day ceilings or a score, which need history.
- Saved in `data/quick.json`, apart from full scans, so History only records full scans.

## Chart and candle patterns

The user asked for bullish and bearish tabs with patterns such as double bottom and double top
(28 December 2026). Built 29 December.

- 11 bullish and 11 bearish: 8 chart patterns and 3 candle patterns each. Catalog and rules in
  `shared/patterns.js`; README describes them for the user.
- Prices are handled as logarithms and each bearish rule is its bullish rule on flipped prices, so a
  rule is written once.
- Patterns need a year of history, so the tabs read only what is saved and never call NSE by
  themselves. **Find patterns** downloads history for the 100, 200 or 500 most traded stocks
  (turnover), which is about 4 requests for each new stock. Most traded, not the breakout filter,
  so that falling stocks are covered for the bearish side.
- A pattern is listed as broken out or down (within 15 sessions, 10 for flags), forming, or, for
  candles, seen in the last 2 sessions. Old and failed shapes are dropped. Stocks with out-of-date
  history are left out and counted.
- **Chance matches are common.** On 600 random-walk charts, 38% showed at least one chart pattern
  (54% before the rules were tightened). The app says so on both tabs. Not back-tested.
- Tested on made-up shapes (`demo/shapes.js`), one for each pattern, not on real NSE prices. The
  tolerances may need tuning once real charts are looked at.

## Netlify

Asked on 29 December 2026. Steps are in the README under "Put it on Netlify".

- The local server can't run there (no long-lived process, no lasting disk). `netlify/lib/hosted.js`
  reuses the same routes and scan code: `functions/api.mjs` answers `/api/*`, `functions/run.mjs` is
  a background function (15 minute limit) that does one scan and records progress, and storage is
  Netlify Blobs with strong consistency (`lib/blobStore.js`).
- Starting a scan takes two calls: `POST /api/scan` books it, `POST /api/run` runs it. This avoids
  one function calling another, which a private site would refuse.
- **Keep the site private** (Netlify project visibility; new accounts default to it). NSE's terms
  rule out redistribution. `edge-functions/password.js` is a fallback: it locks the site when
  `SITE_PASSWORD` is set. Netlify's own password protection is not on the free plan.
- **Biggest open risk:** NSE may refuse Netlify's US servers. Its website shows some foreign
  visitors "not accessible in your region"; whether the MCP servers do the same is unknown. If so:
  run locally, or change it so a computer in India scans and Netlify only shows the results.
- Storage is a round trip per record there, so reads of many records run 24 at a time (patterns,
  top-up, history, download). History, read one by one, could have passed the 60-second limit after
  some weeks of scans.
- Tested with a stand-in for Netlify (its own routing, bundled functions, in-memory Blobs, sample
  NSE server). Never deployed to Netlify itself, and the real `@netlify/blobs` library was not run.

## Unverified until the first real run

1. Exact argument names and reply fields. `server/nse.js` accepts several spellings.
2. That `cm_get_equity_stocks` returns volume, turnover and 52-week high for each stock, and that
   `symbolFilter` matches prefixes.
3. Turnover units (rupees, lakh or crore). The app picks the unit that fits price times volume.
4. How long a full scan takes, and whether NSE throttles it.
5. That `get_bulk_quote` replies as in the table. If it doesn't, the app downloads stock by stock
   and says so in the terminal.
6. On Netlify: that NSE accepts its servers, that a private project lets the app call its own
   functions, and how many credits a day of use costs.

## Ideas for later

- Tune the pattern rules against real charts the user disagrees with, and back-test them.
- Weekly-chart patterns, from the same saved history.
- Volume surge in the quick scan at no extra cost, from the market lists saved on earlier days
  (needs about 20 trading days of scans).
- Sector and index filters, and strength against the Nifty (`get_stock_vs_index`).
- Back-test the score on the saved history, or on five years of NSE history.
- Alerts when a watched stock breaks its ceiling.

## Sources

- https://www.nseindia.in/nse-mcp
- https://unofficed.com/nse-python/nse-mcp-server-wrapper/
- https://imagine154.github.io/nse-mcp-explorer/docs/NSE_MCP_CAPABILITIES.html
- https://dev.to/bunmaska/nse-mcp-server-setup-urls-and-the-catches-before-you-build-1i1m
- https://www.marketcalls.in/python/nse-mcp-python-tutorial-build-a-simple-stock-market-ai-agent-with-agno.html
- https://github.com/shivendra-agarwal/nse-mcp-agents
- https://docs.netlify.com/build/functions/background-functions/
- https://docs.netlify.com/build/data-and-storage/netlify-blobs/
- https://docs.netlify.com/manage/security/secure-access-to-sites/project-visibility/
- https://docs.netlify.com/manage/billing/billing-for-credit-based-plans/how-credits-work/
