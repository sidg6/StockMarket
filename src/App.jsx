import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { api } from './api.js';
import Header, { TABS } from './components/Header.jsx';
import Notices from './components/Notices.jsx';
import StockDetail from './components/StockDetail.jsx';
import { closeStock, openStock, useHashRoute, useStoredState } from './hooks.js';
import DataTab from './tabs/DataTab.jsx';
import HistoryTab from './tabs/HistoryTab.jsx';
import PatternsTab from './tabs/PatternsTab.jsx';
import MarketTab from './tabs/MarketTab.jsx';
import ScannerTab from './tabs/ScannerTab.jsx';
import WatchlistTab from './tabs/WatchlistTab.jsx';

const SIDES = { bullish: 'bull', bearish: 'bear' };

export default function App() {
  const route = useHashRoute();
  const tab = TABS.some(([id]) => id === route.tab) ? route.tab : 'scanner';
  // A new tab starts at its top. Opening or closing a stock keeps your place.
  useEffect(() => {
    window.scrollTo(0, 0);
  }, [tab]);
  const [status, setStatus] = useState(null);
  const [offline, setOffline] = useState(false);
  const [scan, setScan] = useState(undefined); // the full scan: undefined while loading, null if none saved
  const [quick, setQuick] = useState(undefined); // the quick scan, likewise
  const [prefs, setPrefs] = useStoredState('desk.scanner', { view: 'quick' });
  const view = prefs.view === 'full' ? 'full' : 'quick';
  const side = SIDES[tab] ?? null;
  const [patterns, setPatterns] = useState(undefined);
  const [patternPrefs, setPatternPrefs] = useStoredState('desk.patterns', { count: 100 });
  const [focus, setFocus] = useState(null); // the pattern to draw when a stock is opened from its row
  const [watchlist, setWatchlist] = useState([]);
  const [error, setError] = useState(null);

  const loadScan = useCallback(
    () => api.latestScan().then(
      (r) => setScan(r.scan),
      (e) => {
        setError(e.message);
        setScan((current) => current ?? null);
      },
    ),
    [],
  );

  const loadQuick = useCallback(
    () => api.latestQuick().then(
      (r) => setQuick(r.scan),
      (e) => {
        setError(e.message);
        setQuick((current) => current ?? null);
      },
    ),
    [],
  );

  const loadPatterns = useCallback(
    () => api.patterns().then(
      setPatterns,
      (e) => {
        setError(e.message);
        setPatterns((current) => current ?? null);
      },
    ),
    [],
  );

  useEffect(() => {
    loadScan();
    loadQuick();
    api.watchlist().then((r) => setWatchlist(r.symbols), (e) => setError(e.message));
  }, [loadScan, loadQuick]);

  const running = Boolean(status?.scan.running);
  // On Netlify every look is a function call that counts against the plan, so look less often.
  const hosted = Boolean(status?.hosted);
  useEffect(() => {
    let timer;
    let live = true;
    let busy = false;
    const poll = async () => {
      if (busy) return;
      busy = true;
      clearTimeout(timer);
      if (!(hosted && document.hidden)) {
        try {
          const next = await api.status();
          if (live) {
            setStatus(next);
            setOffline(false);
          }
        } catch {
          if (live) setOffline(true);
        }
      }
      busy = false;
      if (live) timer = setTimeout(poll, running ? (hosted ? 3000 : 1500) : hosted ? 60000 : 15000);
    };
    const back = () => !document.hidden && poll(); // look at once when you return to the tab
    if (hosted) document.addEventListener('visibilitychange', back);
    poll();
    return () => {
      live = false;
      clearTimeout(timer);
      document.removeEventListener('visibilitychange', back);
    };
  }, [running, hosted]);

  // Before the first full scan is saved there is nothing to show, so keep collecting what has been analysed.
  const filling = running && status.scan.mode === 'full' && (scan === null || Boolean(scan?.partial));
  useEffect(() => {
    if (!filling) return undefined;
    const timer = setInterval(() => api.latestScan().then((r) => setScan(r.scan), () => {}), hosted ? 6000 : 3000);
    return () => clearInterval(timer);
  }, [filling, hosted]);

  const finishedAt = status?.scan.finishedAt;
  useEffect(() => {
    if (!finishedAt) return;
    loadScan();
    loadQuick();
  }, [finishedAt, loadScan, loadQuick]);

  // Patterns are worked out from saved prices, so look again on each visit and as prices arrive.
  useEffect(() => {
    if (side) loadPatterns();
  }, [side, finishedAt, loadPatterns]);
  const downloading = running && status.scan.mode === 'patterns';
  useEffect(() => {
    if (!side || !downloading) return undefined;
    const timer = setInterval(loadPatterns, hosted ? 15000 : 3000);
    return () => clearInterval(timer);
  }, [side, downloading, hosted, loadPatterns]);

  const watched = useMemo(() => new Set(watchlist), [watchlist]);

  const toggleWatch = async (symbol) => {
    const on = !watched.has(symbol);
    const apply = (add) => setWatchlist((list) => (add ? [...new Set([...list, symbol])].sort() : list.filter((s) => s !== symbol)));
    apply(on);
    try {
      setWatchlist((await api.setWatched(symbol, on)).symbols);
    } catch (e) {
      apply(!on);
      setError(e.message);
    }
  };

  const starting = useRef(false);
  const startScan = async () => {
    if (starting.current) return; // a double click must not ask twice
    starting.current = true;
    setError(null);
    // The scan button gets whatever the tab in front of you needs.
    const mode = side ? 'patterns' : view;
    try {
      await api.startScan(mode, side ? patternPrefs.count : undefined);
      setStatus((s) => s && { ...s, scan: { running: true, mode, phase: 'Starting', done: 0, total: 0 } });
    } catch (e) {
      setError(e.message);
    } finally {
      starting.current = false;
    }
  };

  const shared = { watched, onToggleWatch: toggleWatch, onOpen: (symbol) => openStock(tab, symbol) };

  return (
    <>
      <div inert={route.symbol ? true : undefined}>
        <Header tab={tab} status={status} offline={offline} watchCount={watchlist.length} onScan={startScan} />
        <main>
          <Notices status={status} offline={offline} error={error} onDismiss={() => setError(null)} />
          {tab === 'scanner' && (
            <ScannerTab view={view} onView={(next) => setPrefs({ view: next })} scan={scan} quick={quick} status={status} onScan={startScan} {...shared} />
          )}
          {side && (
            <PatternsTab
              key={side}
              side={side}
              data={patterns}
              status={status}
              prefs={patternPrefs}
              onPrefs={setPatternPrefs}
              onScan={startScan}
              {...shared}
              onOpen={(symbol, id) => {
                setFocus({ symbol, id });
                openStock(tab, symbol);
              }}
            />
          )}
          {tab === 'watchlist' && <WatchlistTab scan={scan} quick={quick} {...shared} />}
          {tab === 'market' && <MarketTab {...shared} />}
          {tab === 'history' && <HistoryTab scanDate={scan?.generatedAt} {...shared} />}
          {tab === 'data' && <DataTab status={status} scan={scan} />}
        </main>
      </div>
      {route.symbol && (
        <StockDetail
          key={route.symbol}
          symbol={route.symbol}
          demo={status?.demo}
          watched={watched.has(route.symbol)}
          onToggleWatch={toggleWatch}
          onClose={() => closeStock(tab)}
          side={side}
          focus={side && focus?.symbol === route.symbol ? focus.id : null}
        />
      )}
    </>
  );
}
