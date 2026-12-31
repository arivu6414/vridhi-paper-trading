const listeners = new Set();

export const state = {
  theme: localStorage.getItem('vridhi_theme') || 'light',
  marketStatus: 'LIVE',
  tickIntervalMs: 3000,
  indices: [],
  overview: null,
  portfolio: null,
  instruments: [],
  watchlists: [],
  priceMap: new Map(), // symbol -> { price, prevPrice, dayChange, dayChangePct, volume }
  lastTickAt: null,
  currentRoute: { path: '/explore', params: {}, query: {} },
};

export function subscribe(fn) {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

export function emit(event, payload) {
  for (const fn of listeners) {
    try { fn(event, payload); } catch (_e) { /* ignore listener error */ }
  }
}

export function setTheme(theme) {
  state.theme = theme === 'dark' ? 'dark' : 'light';
  document.documentElement.setAttribute('data-theme', state.theme);
  localStorage.setItem('vridhi_theme', state.theme);
  emit('theme', state.theme);
}

export function applyTickPayload(tick) {
  state.lastTickAt = tick.ts || Date.now();
  if (Array.isArray(tick.indices)) {
    for (const u of tick.indices) {
      const idx = state.indices.find((i) => i.symbol === u.symbol);
      if (idx) {
        idx._prev = idx.price;
        idx.price = u.price;
        idx.dayChange = u.dayChange;
        idx.dayChangePct = u.dayChangePct;
      }
    }
  }
  if (Array.isArray(tick.prices)) {
    for (const u of tick.prices) {
      const prev = state.priceMap.get(u.symbol);
      state.priceMap.set(u.symbol, {
        price: u.price,
        prevPrice: prev ? prev.price : u.price,
        dayChange: u.dayChange,
        dayChangePct: u.dayChangePct,
        volume: u.volume,
      });
      const inst = state.instruments.find((i) => i.symbol === u.symbol);
      if (inst) {
        inst.price = u.price;
        inst.dayChange = u.dayChange;
        inst.dayChangePct = u.dayChangePct;
        inst.volume = u.volume;
      }
    }
  }
  emit('tick', tick);
}

export function getLiveQuote(symbol, fallback) {
  return state.priceMap.get(symbol) || fallback;
}
