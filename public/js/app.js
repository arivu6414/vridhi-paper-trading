import { api } from './api.js';
import { state, setTheme, subscribe, applyTickPayload } from './state.js';
import { route, startRouter } from './router.js';
import { formatINR, formatNum, formatPct, deltaClass } from './format.js';
import { renderNavbar, renderTickerStrip, updateTickerLive, renderFooter } from './components/navbar.js';
import { toast } from './components/ui.js';

import { renderExplore } from './views/explore.js';
import { renderMarket } from './views/market.js';
import { renderInstrument } from './views/instrument.js';
import { renderDashboard } from './views/dashboard.js';
import { renderGoldSilver } from './views/goldSilver.js';
import { renderIpos } from './views/ipos.js';
import { renderFno } from './views/fno.js';
import { renderFixedDeposits } from './views/fixedDeposits.js';
import { renderOrders } from './views/orders.js';
import { renderWatchlist } from './views/watchlist.js';
import { renderAgents } from './views/agents.js';
import { renderSettings } from './views/settings.js';

function mountRoute(fn) {
  return (ctx) => {
    state.currentRoute = ctx;
    renderNavbar();
    const main = document.getElementById('main-content');
    if (main) {
      window.scrollTo({ top: 0, behavior: 'instant' });
      fn(main, ctx);
    }
  };
}

// Register all SPA routes
route('/', mountRoute((el) => renderExplore(el)));
route('/explore', mountRoute((el) => renderExplore(el)));
route('/stocks', mountRoute((el) => renderMarket(el, 'STOCK')));
route('/mutual-funds', mountRoute((el) => renderMarket(el, 'MUTUAL_FUND')));
route('/etfs', mountRoute((el) => renderMarket(el, 'ETF')));
route('/bonds', mountRoute((el) => renderMarket(el, 'BOND')));
route('/us-stocks', mountRoute((el) => renderMarket(el, 'US_STOCK')));
route('/gold-silver', mountRoute((el) => renderGoldSilver(el)));
route('/ipos', mountRoute((el) => renderIpos(el)));
route('/fno', mountRoute((el) => renderFno(el)));
route('/fixed-deposits', mountRoute((el) => renderFixedDeposits(el)));
route('/instrument/:symbol', mountRoute((el, ctx) => renderInstrument(el, ctx.params.symbol)));
route('/dashboard', mountRoute((el) => renderDashboard(el)));
route('/orders', mountRoute((el) => renderOrders(el)));
route('/watchlist', mountRoute((el) => renderWatchlist(el)));
route('/agents', mountRoute((el) => renderAgents(el)));
route('/settings', mountRoute((el) => renderSettings(el)));

/** Patches visible price cells in-place on live tick without jarring re-renders */
function patchVisiblePrices(tick) {
  updateTickerLive();

  if (Array.isArray(tick.indices)) {
    for (const idx of tick.indices) {
      document.querySelectorAll(`[data-live-idx="${idx.symbol}"]`).forEach((card) => {
        const p = card.querySelector('[data-p]');
        const c = card.querySelector('[data-c]');
        if (p) p.textContent = formatNum(idx.price);
        if (c) {
          c.textContent = `${idx.dayChange >= 0 ? '+' : ''}${formatNum(idx.dayChange)} (${formatPct(idx.dayChangePct)})`;
          c.className = `fs-xs num fw-600 ${deltaClass(idx.dayChangePct)}`;
        }
      });
    }
  }

  if (Array.isArray(tick.prices)) {
    for (const u of tick.prices) {
      const prev = state.priceMap.get(u.symbol)?.prevPrice ?? u.price;
      const flashCls = u.price > prev ? 'flash-up' : u.price < prev ? 'flash-down' : '';
      document.querySelectorAll(`[data-live-sym="${u.symbol}"]`).forEach((el) => {
        const pEl = el.querySelector('[data-price]');
        const cEl = el.querySelector('[data-chg]');
        if (pEl) {
          pEl.textContent = formatINR(u.price);
          if (flashCls) {
            pEl.classList.remove('flash-up', 'flash-down');
            void pEl.offsetWidth;
            pEl.classList.add(flashCls);
          }
        }
        if (cEl) {
          cEl.textContent = cEl.id === 'inst-live-chg'
            ? `${u.dayChange >= 0 ? '+' : ''}${formatNum(u.dayChange)} (${formatPct(u.dayChangePct)}) today`
            : formatPct(u.dayChangePct);
          cEl.classList.remove('text-pos', 'text-neg', 'text-muted');
          cEl.classList.add(deltaClass(u.dayChangePct));
        }
      });
    }
  }

  if (Array.isArray(tick.filledOrders)) {
    for (const o of tick.filledOrders) {
      toast(`${o.side} ${o.quantity} ${o.symbol} executed @ ${formatINR(o.avgFillPrice)}`, 'success', 'Limit/SL Order Filled');
    }
  }
  if (Array.isArray(tick.triggeredAlerts)) {
    for (const a of tick.triggeredAlerts) {
      toast(`${a.symbol} hit ${formatINR(a.triggeredPrice)} (${a.condition} ${formatINR(a.targetPrice)})`, 'warn', 'Price Alert Triggered');
    }
  }
}

function connectSse() {
  if (typeof EventSource === 'undefined') return;
  const es = new EventSource('/api/v1/stream/prices');
  es.addEventListener('tick', (evt) => {
    try {
      const payload = JSON.parse(evt.data);
      applyTickPayload(payload);
    } catch (_e) { /* ignore malformed tick */ }
  });
  es.addEventListener('status', (evt) => {
    try {
      const payload = JSON.parse(evt.data);
      state.marketStatus = payload.marketStatus;
      state.tickIntervalMs = payload.tickIntervalMs;
      renderTickerStrip();
    } catch (_e) { /* ignore */ }
  });
  es.addEventListener('order', (evt) => {
    try {
      const { order } = JSON.parse(evt.data);
      if (order?.source === 'AI_AGENT') {
        toast(`${order.agentName || 'AI Agent'} executed ${order.side} ${order.quantity} ${order.symbol}`, 'info', 'AI Agent Trade');
      }
    } catch (_e) { /* ignore */ }
  });
}

async function boot() {
  setTheme(state.theme);
  renderNavbar();
  renderFooter();

  // Keyboard shortcut: Ctrl+K or Cmd+K focuses global search
  window.addEventListener('keydown', (e) => {
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
      e.preventDefault();
      const input = document.getElementById('global-search-input');
      if (input) input.focus();
    }
  });

  subscribe((event, payload) => {
    if (event === 'tick') patchVisiblePrices(payload);
    if (event === 'portfolio-updated') updateTickerLive();
  });

  try {
    const [overview, portfolio] = await Promise.all([
      api.get('/market/overview'),
      api.get('/portfolio'),
    ]);
    state.overview = overview;
    state.portfolio = portfolio;
    state.indices = overview.indices;
    state.marketStatus = overview.marketStatus;
    state.tickIntervalMs = overview.tickIntervalMs;
  } catch (err) {
    toast(`Could not reach backend API: ${err.message}`, 'error');
  }

  renderNavbar();
  renderTickerStrip();
  startRouter();
  connectSse();
}

boot();
