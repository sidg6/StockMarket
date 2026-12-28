// Gives demo mode a little past: breadth for 20 sessions and a few earlier scans.
import { DEFAULT_SETTINGS } from '../server/scanner.js';
import { adjustBars } from '../shared/adjust.js';
import { analyze } from '../shared/breakout.js';

export async function seedDemo(store, { dates, stocks }) {
  for (let back = 20; back >= 1; back--) {
    const i = dates.length - 1 - back;
    const advances = stocks.filter((s) => s.bars[i].close > s.bars[i].prevClose).length;
    const declines = stocks.filter((s) => s.bars[i].close < s.bars[i].prevClose).length;
    await store.putBreadth({ date: dates[i], advances, declines, unchanged: stocks.length - advances - declines, total: stocks.length, adRatio: advances / Math.max(1, declines) });
  }

  for (const back of [12, 8, 5, 3]) {
    const date = dates.at(-1 - back);
    const scanned = stocks.map((s) => {
      const actions = s.actions.map((a) => ({ exDate: a.exDate, type: a.actionType, purpose: a.purpose, factor: a.adjustmentFactor }));
      const { bars } = adjustBars(s.bars.slice(0, -back), actions);
      return { symbol: s.symbol, series: 'EQ', live: false, adjusted: false, warnings: [], ...analyze(bars) };
    });
    await store.putScan({ date, tradingDate: date, generatedAt: `${date}T13:30:00.000Z`, intraday: false, universeSize: stocks.length, settings: DEFAULT_SETTINGS, warnings: [], errors: [], failed: 0, stocks: scanned });
  }
}
