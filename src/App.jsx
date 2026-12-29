import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { api } from './api.js';
import Header, { TABS } from './components/Header.jsx';
import Notices from './components/Notices.jsx';
import StockDetail from './components/StockDetail.jsx';
import { closeStock, openStock, useHashRoute, useStoredState } from './hooks.js';
import DataTab from './tabs/DataTab.jsx';
import HistoryTab from './tabs/HistoryTab.jsx';
import MarketTab from './tabs/MarketTab.jsx';
import ScannerTab from './tabs/ScannerTab.jsx';
import WatchlistTab from './tabs/WatchlistTab.jsx';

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

  useEffect(() => {
    loadScan();
    loadQuick();
    api.watchlist().then((r) => setWatchlist(r.symbols), (e) => setError(e.message));
  }, [loadScan, loadQuick]);

  const running = Boolean(status?.scan.running);
  useEffect(() => {
    let timer;
    let live = true;
    const poll = async () => {
      try {
        const next = await api.status();
        if (live) {
          setStatus(next);
          setOffline(false);
        }
      } catch {
        if (live) setOffline(true);
      }
      if (live) timer = setTimeout(poll, running ? 1500 : 15000);
    };
    poll();
    return () => {
      live = false;
      clearTimeout(timer);
    };
  }, [running]);

  // Before the first full scan is saved there is nothing to show, so keep collecting what has been analysed.
  const filling = running && status.scan.mode !== 'quick' && (scan === null || Boolean(scan?.partial));
  useEffect(() => {
    if (!filling) return undefined;
    const timer = setInterval(() => api.latestScan().then((r) => setScan(r.scan), () => {}), 3000);
    return () => clearInterval(timer);
  }, [filling]);

  const finishedAt = status?.scan.finishedAt;
  useEffect(() => {
    if (!finishedAt) return;
    loadScan();
    loadQuick();
  }, [finishedAt, loadScan, loadQuick]);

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
    try {
      await api.startScan(view);
      setStatus((s) => s && { ...s, scan: { running: true, mode: view, phase: 'Starting', done: 0, total: 0 } });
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
        />
      )}
    </>
  );
}
