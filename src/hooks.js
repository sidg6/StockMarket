import { useCallback, useEffect, useState } from 'react';

/** State remembered in this browser only (filter choices). */
export function useStoredState(key, initial) {
  const [value, setValue] = useState(() => {
    try {
      const saved = JSON.parse(localStorage.getItem(key));
      return saved ? { ...initial, ...saved } : initial;
    } catch {
      return initial;
    }
  });
  useEffect(() => {
    try {
      localStorage.setItem(key, JSON.stringify(value));
    } catch {
      // Private windows may refuse storage; filters then last until reload.
    }
  }, [key, value]);
  return [value, setValue];
}

/** Loads again whenever `key` changes or reload() is called. */
export function useLoad(loader, key) {
  const [state, setState] = useState({ data: null, error: null, loading: true, key });
  const [tick, setTick] = useState(0);
  useEffect(() => {
    let live = true;
    setState((s) => ({ data: s.key === key ? s.data : null, error: null, loading: true, key }));
    loader().then(
      (data) => live && setState({ data, error: null, loading: false, key }),
      (err) => live && setState((s) => ({ ...s, error: err.message, loading: false })),
    );
    return () => {
      live = false;
    };
  }, [key, tick]); // eslint-disable-line react-hooks/exhaustive-deps
  const reload = useCallback(() => setTick((t) => t + 1), []);
  return { ...state, data: state.key === key ? state.data : null, reload };
}

export function useElementWidth() {
  const [node, setNode] = useState(null);
  const [width, setWidth] = useState(0);
  useEffect(() => {
    if (!node) return undefined;
    const observer = new ResizeObserver(([entry]) => setWidth(Math.floor(entry.contentRect.width)));
    observer.observe(node);
    return () => observer.disconnect();
  }, [node]);
  return [setNode, width];
}

// The address bar holds the tab and the open stock: #/scanner/TCS
const readRoute = () => {
  const [tab, symbol] = window.location.hash.replace(/^#\/?/, '').split('/');
  let decoded = null;
  try {
    decoded = symbol ? decodeURIComponent(symbol) : null;
  } catch {
    decoded = null;
  }
  return { tab: tab || 'scanner', symbol: decoded };
};

export function useHashRoute() {
  const [route, setRoute] = useState(readRoute);
  useEffect(() => {
    const onChange = () => setRoute(readRoute());
    window.addEventListener('hashchange', onChange);
    return () => window.removeEventListener('hashchange', onChange);
  }, []);
  return route;
}

let openedInApp = false;

export function openStock(tab, symbol) {
  openedInApp = true;
  window.location.hash = `/${tab}/${encodeURIComponent(symbol)}`;
}

/** Closing steps back, so the phone's back button and the close button behave the same. */
export function closeStock(tab) {
  if (openedInApp) {
    openedInApp = false;
    window.history.back();
  } else {
    window.location.hash = `/${tab}`;
  }
}
