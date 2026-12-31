import { api } from '../api.js';
import { state, setTheme } from '../state.js';
import { navigate } from '../router.js';
import { formatINRCompact, formatNum, formatPct, deltaClass, categoryLabel, escapeHtml } from '../format.js';
import { icons, avatarBadge, toast } from './ui.js';

const NAV_ITEMS = [
  { label: 'Explore', path: '/explore' },
  { label: 'Dashboard', path: '/dashboard' },
  { label: 'Orders', path: '/orders' },
  { label: 'Watchlist', path: '/watchlist' },
  { label: 'AI Agents', path: '/agents', icon: true },
];

export function renderNavbar() {
  const el = document.getElementById('navbar');
  if (!el) return;
  const activePath = state.currentRoute.path;
  const cash = state.portfolio?.account?.cashBalance ?? 0;

  el.innerHTML = `
    <div class="navbar-inner">
      <div class="flex items-center gap-4">
        <a href="#/explore" class="brand-mark">
          ${icons.logo}
          <span>Vridhi</span>
          <span class="brand-badge">Paper</span>
        </a>
        <nav class="nav-links" aria-label="Main navigation">
          ${NAV_ITEMS.map((item) => {
            const isActive = activePath === item.path || (item.path === '/explore' && ['/', '/stocks', '/mutual-funds', '/etfs', '/bonds', '/gold-silver', '/ipos', '/fno', '/fixed-deposits', '/us-stocks'].includes(activePath));
            return `<a href="#${item.path}" class="nav-link ${isActive ? 'active' : ''}">${item.icon ? `<span style="display:inline-flex;vertical-align:-2px;margin-right:4px">${icons.bot}</span>` : ''}${item.label}</a>`;
          }).join('')}
        </nav>
      </div>

      <div class="nav-search-wrap">
        <span class="nav-search-icon">${icons.search}</span>
        <input id="global-search-input" class="nav-search-input" type="text" placeholder="Search stocks, mutual funds, ETFs, IPOs..." autocomplete="off" />
        <span class="nav-search-kbd">Ctrl K</span>
        <div id="global-search-results" class="search-dropdown" style="display:none"></div>
      </div>

      <div class="nav-actions">
        <a href="#/settings" class="wallet-pill" title="Virtual Paper Wallet Balance">
          ${icons.wallet}
          <span class="num" id="nav-cash-balance">${formatINRCompact(cash)}</span>
        </a>
        <button class="icon-btn" id="theme-toggle-btn" title="Toggle light/dark theme" aria-label="Toggle theme">
          ${state.theme === 'dark' ? icons.sun : icons.moon}
        </button>
        <a href="#/settings" class="icon-btn" title="Settings & Simulator" aria-label="Settings">
          ${icons.settings}
        </a>
      </div>
    </div>
  `;

  el.querySelector('#theme-toggle-btn').onclick = () => {
    setTheme(state.theme === 'dark' ? 'light' : 'dark');
    renderNavbar();
  };

  bindGlobalSearch(el);
}

function bindGlobalSearch(root) {
  const input = root.querySelector('#global-search-input');
  const dropdown = root.querySelector('#global-search-results');
  if (!input || !dropdown) return;

  let timer = null;
  const hide = () => { dropdown.style.display = 'none'; };

  input.addEventListener('input', () => {
    clearTimeout(timer);
    const q = input.value.trim();
    if (!q) { hide(); return; }
    timer = setTimeout(async () => {
      try {
        const results = await api.get(`/instruments?q=${encodeURIComponent(q)}&limit=10`);
        if (!results.length) {
          dropdown.innerHTML = `<div class="search-item text-muted">No instruments match "${escapeHtml(q)}"</div>`;
        } else {
          dropdown.innerHTML = results.map((i) => `
            <a href="#/instrument/${encodeURIComponent(i.symbol)}" class="search-item" data-search-pick>
              <div class="flex items-center gap-3" style="min-width:0">
                ${avatarBadge(i.symbol, i.color, 'sm')}
                <div style="min-width:0">
                  <div class="fw-600 truncate">${escapeHtml(i.name)}</div>
                  <div class="fs-xs text-muted">${escapeHtml(i.symbol)} · ${categoryLabel(i.category)}</div>
                </div>
              </div>
              <div style="text-align:right;flex-shrink:0">
                <div class="fw-600 num">₹${formatNum(i.price)}</div>
                <div class="fs-xs num ${deltaClass(i.dayChangePct)}">${formatPct(i.dayChangePct)}</div>
              </div>
            </a>
          `).join('');
        }
        dropdown.style.display = 'block';
      } catch (_err) {
        hide();
      }
    }, 120);
  });

  dropdown.addEventListener('click', (e) => {
    if (e.target.closest('[data-search-pick]')) {
      input.value = '';
      hide();
    }
  });

  input.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') { hide(); input.blur(); }
    if (e.key === 'Enter') {
      const first = dropdown.querySelector('[data-search-pick]');
      if (first) {
        const href = first.getAttribute('href');
        input.value = '';
        hide();
        navigate(href);
      }
    }
  });

  document.addEventListener('click', (e) => {
    if (!root.contains(e.target)) hide();
  });
}

export function renderTickerStrip() {
  const el = document.getElementById('ticker-strip');
  if (!el) return;
  const isLive = state.marketStatus === 'LIVE';

  el.innerHTML = `
    <div class="ticker-inner">
      <div class="ticker-items">
        <button id="sim-toggle-btn" class="chip-btn flex items-center gap-2" style="padding:3px 10px" title="Toggle live price simulation">
          <span class="live-dot ${isLive ? '' : 'paused'}"></span>
          <span>${isLive ? 'SIM LIVE' : 'PAUSED'}</span>
        </button>
        ${state.indices.map((idx) => `
          <div class="ticker-chip" data-idx="${escapeHtml(idx.symbol)}">
            <span class="fw-700">${escapeHtml(idx.name)}</span>
            <span class="num fw-600" data-idx-price>${formatNum(idx.price)}</span>
            <span class="num ${deltaClass(idx.dayChangePct)}" data-idx-chg>${formatPct(idx.dayChangePct)}</span>
          </div>
        `).join('')}
      </div>
      <div class="flex items-center gap-2" style="flex-shrink:0">
        <span class="badge badge-pos">Virtual Money Only</span>
      </div>
    </div>
  `;

  el.querySelector('#sim-toggle-btn').onclick = async () => {
    const next = state.marketStatus === 'LIVE' ? 'PAUSED' : 'LIVE';
    try {
      const res = await api.post('/market/control', { status: next });
      state.marketStatus = res.marketStatus;
      renderTickerStrip();
      toast(`Market simulator ${res.marketStatus === 'LIVE' ? 'resumed' : 'paused'}.`, 'info');
    } catch (err) {
      toast(err.message, 'error');
    }
  };
}

export function updateTickerLive() {
  const cashEl = document.getElementById('nav-cash-balance');
  if (cashEl && state.portfolio?.account) {
    cashEl.textContent = formatINRCompact(state.portfolio.account.cashBalance);
  }
  for (const idx of state.indices) {
    const chip = document.querySelector(`[data-idx="${idx.symbol}"]`);
    if (!chip) continue;
    const pEl = chip.querySelector('[data-idx-price]');
    const cEl = chip.querySelector('[data-idx-chg]');
    if (pEl) pEl.textContent = formatNum(idx.price);
    if (cEl) {
      cEl.textContent = formatPct(idx.dayChangePct);
      cEl.className = `num ${deltaClass(idx.dayChangePct)}`;
    }
  }
}

export function renderCategoryStrip(activeKey = 'EXPLORE') {
  const cats = [
    { key: 'EXPLORE', label: 'Explore', path: '/explore' },
    { key: 'STOCK', label: 'Stocks', path: '/stocks' },
    { key: 'MUTUAL_FUND', label: 'Mutual Funds', path: '/mutual-funds' },
    { key: 'ETF', label: 'ETFs', path: '/etfs' },
    { key: 'BOND', label: 'Bonds & T-Bills', path: '/bonds' },
    { key: 'GOLD', label: 'Gold & Silver', path: '/gold-silver' },
    { key: 'IPO', label: 'IPOs', path: '/ipos' },
    { key: 'FNO', label: 'F&O', path: '/fno' },
    { key: 'FD', label: 'Fixed Deposits', path: '/fixed-deposits' },
    { key: 'US_STOCK', label: 'US Stocks', path: '/us-stocks' },
  ];
  return `
    <div class="cat-strip">
      ${cats.map((c) => `
        <a href="#${c.path}" class="cat-pill ${activeKey === c.key ? 'active' : ''}">${c.label}</a>
      `).join('')}
    </div>
  `;
}

export function renderFooter() {
  const el = document.getElementById('footer');
  if (!el) return;
  el.innerHTML = `
    <div class="footer-inner">
      <div>
        <strong style="color:var(--text)">Vridhi Paper Investing</strong> — Original Groww-inspired paper-trading simulator built with virtual funds only. No real money or brokerage orders are executed.
      </div>
      <div class="flex gap-4">
        <a href="#/agents" class="text-brand fw-600">AI Agent REST API</a>
        <a href="/api/v1/openapi.json" target="_blank" rel="noopener">OpenAPI 3.1</a>
        <a href="#/settings">Simulator Controls</a>
      </div>
    </div>
  `;
}
