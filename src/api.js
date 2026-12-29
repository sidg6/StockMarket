async function request(path, { method = 'GET', body } = {}) {
  const res = await fetch(path, method === 'GET' ? undefined : {
    method,
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body ?? {}),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error ?? `Request failed (${res.status})`);
  return data;
}

const symbolPath = (symbol) => encodeURIComponent(symbol);

export const api = {
  status: () => request('/api/status'),
  latestScan: () => request('/api/scan/latest'),
  latestQuick: () => request('/api/quick/latest'),
  startScan: (mode) => request('/api/scan', { method: 'POST', body: { mode } }),
  stock: (symbol) => request(`/api/stock/${symbolPath(symbol)}`),
  market: () => request('/api/market'),
  search: (q) => request(`/api/search?q=${encodeURIComponent(q)}`),
  watchlist: () => request('/api/watchlist'),
  setWatched: (symbol, on) => request(`/api/watchlist/${symbolPath(symbol)}`, { method: on ? 'PUT' : 'DELETE' }),
  settings: () => request('/api/settings'),
  saveSettings: (settings) => request('/api/settings', { method: 'PUT', body: settings }),
  history: () => request('/api/history'),
  historyDay: (date) => request(`/api/history/${date}`),
};
