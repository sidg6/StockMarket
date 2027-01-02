async function request(path, { method = 'GET', body, file } = {}) {
  const res = await fetch(path, method === 'GET' ? undefined : {
    method,
    // A file goes as it is, with its name in a header: the name says which day it is for.
    headers: file
      ? { 'Content-Type': 'application/octet-stream', 'X-File-Name': encodeURIComponent(file.name) }
      : { 'Content-Type': 'application/json' },
    body: file ?? JSON.stringify(body ?? {}),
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
  startScan: async (mode, count) => {
    const started = await request('/api/scan', { method: 'POST', body: { mode, count } });
    // On Netlify the scan itself is done by a background function, started with this second call.
    if (started.run) await request('/api/run', { method: 'POST', body: { run: started.run } });
  },
  patterns: () => request('/api/patterns'),
  stock: (symbol) => request(`/api/stock/${symbolPath(symbol)}`),
  older: (symbol) => request(`/api/stock/${symbolPath(symbol)}/older`),
  market: () => request('/api/market'),
  search: (q) => request(`/api/search?q=${encodeURIComponent(q)}`),
  watchlist: () => request('/api/watchlist'),
  setWatched: (symbol, on) => request(`/api/watchlist/${symbolPath(symbol)}`, { method: on ? 'PUT' : 'DELETE' }),
  settings: () => request('/api/settings'),
  saveSettings: (settings) => request('/api/settings', { method: 'PUT', body: settings }),
  margin: () => request('/api/margin'),
  addMarginFile: (file) => request('/api/margin', { method: 'POST', file }),
  history: () => request('/api/history'),
  historyDay: (date) => request(`/api/history/${date}`),
};
