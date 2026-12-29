# Breakout Desk: project notes

Reference for future work. Written 28 December 2026.

## The request

A custom platform for finding breakout stocks: React, CSS for styling, several tabs and filters,
responsive, using the APIs at https://www.nseindia.in/nse-mcp, and keeping the data for later.

## Status

- Built: React front end (Scanner, Watchlist, Market, History, Data tabs), Node server, sample mode.
- Code: `breakout-desk.zip`, delivered in the chat on 28 December 2026, and updated the same day to
  make scanning faster, then to add the quick scan. The source is not stored in this project, so
  attach the newest zip when asking for changes.
- The sample-data preview shows the first version's screens. It has no live scanning and no quick
  scan.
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

## Unverified until the first real run

1. Exact argument names and reply fields. `server/nse.js` accepts several spellings.
2. That `cm_get_equity_stocks` returns volume, turnover and 52-week high for each stock, and that
   `symbolFilter` matches prefixes.
3. Turnover units (rupees, lakh or crore). The app picks the unit that fits price times volume.
4. How long a full scan takes, and whether NSE throttles it.
5. That `get_bulk_quote` replies as in the table. If it doesn't, the app downloads stock by stock
   and says so in the terminal.

## Ideas for later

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
