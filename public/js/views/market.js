import { api } from '../api.js';
import { formatINR, formatNum, formatPct, formatCr, deltaClass, escapeHtml } from '../format.js';
import { renderSparkline } from '../charts.js';
import { avatarBadge } from '../components/ui.js';
import { renderCategoryStrip } from '../components/navbar.js';

const CATEGORY_META = {
  STOCK: { title: 'Indian Stocks', desc: 'Trade NSE/BSE large-cap & mid-cap equities with Delivery (CNC) or Intraday (MIS) virtual margin.', sortDefault: 'dayChangePct_desc' },
  MUTUAL_FUND: { title: 'Mutual Funds', desc: 'Direct Growth plans across Flexi Cap, Index, Small Cap, ELSS Tax Saver, Debt & Hybrid funds with SIP support.', sortDefault: 'ret3y_desc' },
  ETF: { title: 'Exchange Traded Funds (ETFs)', desc: 'Low-cost index, gold, silver, liquid, gilt, sector & Nasdaq-100 ETFs traded on live simulated ticks.', sortDefault: 'ret1y_desc' },
  BOND: { title: 'Bonds & Treasury Bills', desc: 'Government Securities (G-Secs), RBI T-Bills, AAA PSU Corporate Bonds, and State Development Loans.', sortDefault: 'ytm_desc' },
  US_STOCK: { title: 'US Stocks (in INR)', desc: 'Fractional investing in global tech leaders priced dynamically in INR at simulated FX rates.', sortDefault: 'dayChangePct_desc' },
};

export async function renderMarket(root, category) {
  const meta = CATEGORY_META[category] || CATEGORY_META.STOCK;
  let search = '';
  let subFilter = 'ALL';
  let sort = meta.sortDefault;
  let items = [];

  root.innerHTML = `${renderCategoryStrip(category)}<div class="card empty-state">Loading ${meta.title}...</div>`;

  try {
    items = await api.get(`/instruments?category=${category}&sparkline=true&limit=100`);
  } catch (err) {
    root.innerHTML = `${renderCategoryStrip(category)}<div class="card text-neg">${escapeHtml(err.message)}</div>`;
    return;
  }

  const subCats = ['ALL', ...new Set(items.map((i) => i.subCategory || i.sector).filter(Boolean))];

  function getFiltered() {
    let list = [...items];
    if (subFilter !== 'ALL') {
      list = list.filter((i) => (i.subCategory || i.sector) === subFilter);
    }
    if (search.trim()) {
      const q = search.trim().toLowerCase();
      list = list.filter((i) =>
        i.name.toLowerCase().includes(q) ||
        i.symbol.toLowerCase().includes(q) ||
        (i.sector || '').toLowerCase().includes(q)
      );
    }
    list.sort((a, b) => {
      if (sort === 'dayChangePct_desc') return b.dayChangePct - a.dayChangePct;
      if (sort === 'dayChangePct_asc') return a.dayChangePct - b.dayChangePct;
      if (sort === 'price_desc') return b.price - a.price;
      if (sort === 'price_asc') return a.price - b.price;
      if (sort === 'ret1y_desc') return (b.fundamentals?.ret1y || 0) - (a.fundamentals?.ret1y || 0);
      if (sort === 'ret3y_desc') return (b.fundamentals?.ret3y || 0) - (a.fundamentals?.ret3y || 0);
      if (sort === 'ytm_desc') return (b.fundamentals?.ytmPct || 0) - (a.fundamentals?.ytmPct || 0);
      return a.name.localeCompare(b.name);
    });
    return list;
  }

  function renderTable() {
    const filtered = getFiltered();
    const wrap = root.querySelector('#market-table-body');
    if (!wrap) return;
    if (!filtered.length) {
      wrap.innerHTML = `<tr><td colspan="7" class="empty-state">No instruments match your filter.</td></tr>`;
      return;
    }

    wrap.innerHTML = filtered.map((i) => {
      const f = i.fundamentals || {};
      const spark = renderSparkline(i.sparkline || [], i.dayChangePct >= 0);
      let col3 = '';
      let col4 = '';
      let col5 = '';
      if (category === 'STOCK') {
        col3 = `<span class="num">${f.pe ?? '—'}</span>`;
        col4 = `<span class="num">${formatCr(f.marketCapCr)}</span>`;
        col5 = `<span class="badge badge-neutral">${escapeHtml(i.sector)}</span>`;
      } else if (category === 'MUTUAL_FUND') {
        col3 = `<span class="num fw-700 text-pos">${f.ret1y ?? 0}%</span>`;
        col4 = `<span class="num fw-700 text-pos">${f.ret3y ?? 0}%</span>`;
        col5 = `<span class="badge badge-neutral">Min SIP ₹${f.minSip}</span>`;
      } else if (category === 'ETF') {
        col3 = `<span class="num fw-700 text-pos">${f.ret1y ?? 0}%</span>`;
        col4 = `<span class="num">${f.expenseRatio}%</span>`;
        col5 = `<span class="badge badge-neutral">${escapeHtml(i.subCategory)}</span>`;
      } else if (category === 'BOND') {
        col3 = `<span class="num fw-700 text-pos">${f.ytmPct}%</span>`;
        col4 = `<span class="num">${f.couponPct}%</span>`;
        col5 = `<span class="badge badge-blue">${escapeHtml(f.rating)} · ${escapeHtml(f.maturityDate)}</span>`;
      } else {
        col3 = `<span class="num">$${formatNum(f.usdPrice)}</span>`;
        col4 = `<span class="num">${f.pe ?? '—'}</span>`;
        col5 = `<span class="badge badge-neutral">${escapeHtml(i.sector)}</span>`;
      }

      return `
        <tr class="clickable" onclick="location.hash='#/instrument/${encodeURIComponent(i.symbol)}'" data-live-sym="${escapeHtml(i.symbol)}">
          <td>
            <div class="flex items-center gap-3">
              ${avatarBadge(i.symbol, i.color, 'sm')}
              <div>
                <div class="fw-700">${escapeHtml(i.name)}</div>
                <div class="fs-xs text-muted">${escapeHtml(i.symbol)} · ${escapeHtml(i.exchange)}</div>
              </div>
            </div>
          </td>
          <td>${spark}</td>
          <td class="right">${col3}</td>
          <td class="right">${col4}</td>
          <td>${col5}</td>
          <td class="right">
            <div class="num fw-700" data-price>${formatINR(i.price)}</div>
            <div class="fs-xs num fw-600 ${deltaClass(i.dayChangePct)}" data-chg>${formatPct(i.dayChangePct)}</div>
          </td>
          <td class="right">
            <a href="#/instrument/${encodeURIComponent(i.symbol)}" class="btn btn-soft btn-sm" onclick="event.stopPropagation()">Trade</a>
          </td>
        </tr>
      `;
    }).join('');
  }

  const headers = category === 'STOCK'
    ? ['Instrument', '1M Trend', 'P/E', 'Market Cap', 'Sector', 'Price', 'Action']
    : category === 'MUTUAL_FUND'
      ? ['Scheme', 'Trend', '1Y Ret', '3Y CAGR', 'SIP', 'NAV', 'Action']
      : category === 'ETF'
        ? ['ETF', 'Trend', '1Y Ret', 'Expense', 'Type', 'Price', 'Action']
        : category === 'BOND'
          ? ['Bond / T-Bill', 'Trend', 'YTM', 'Coupon', 'Rating & Maturity', 'Price', 'Action']
          : ['US Stock', 'Trend', 'USD Price', 'P/E', 'Sector', 'INR Price', 'Action'];

  root.innerHTML = `
    ${renderCategoryStrip(category)}
    <div class="flex items-start justify-between wrap gap-3 mb-4">
      <div>
        <h1 style="margin:0;font-size:24px;font-weight:800">${meta.title}</h1>
        <p class="text-secondary mt-1" style="margin-bottom:0">${meta.desc}</p>
      </div>
      <div class="flex gap-2 wrap">
        <input id="mkt-search" class="input" style="width:230px" placeholder="Filter by name or symbol..." />
        <select id="mkt-sort" class="select" style="width:170px">
          <option value="dayChangePct_desc" ${sort === 'dayChangePct_desc' ? 'selected' : ''}>Top Gainers</option>
          <option value="dayChangePct_asc" ${sort === 'dayChangePct_asc' ? 'selected' : ''}>Top Losers</option>
          <option value="ret3y_desc" ${sort === 'ret3y_desc' ? 'selected' : ''}>3Y Return High</option>
          <option value="ret1y_desc" ${sort === 'ret1y_desc' ? 'selected' : ''}>1Y Return High</option>
          <option value="ytm_desc" ${sort === 'ytm_desc' ? 'selected' : ''}>YTM High</option>
          <option value="price_desc" ${sort === 'price_desc' ? 'selected' : ''}>Price High–Low</option>
          <option value="price_asc" ${sort === 'price_asc' ? 'selected' : ''}>Price Low–High</option>
          <option value="name_asc" ${sort === 'name_asc' ? 'selected' : ''}>Name A–Z</option>
        </select>
      </div>
    </div>

    <div class="flex gap-2 wrap mb-4">
      ${subCats.map((s) => `<button class="chip-btn ${s === 'ALL' ? 'active' : ''}" data-sub="${escapeHtml(s)}">${escapeHtml(s)}</button>`).join('')}
    </div>

    <div class="card card-flush">
      <div class="table-wrap">
        <table class="data-table">
          <thead>
            <tr>
              ${headers.map((h, i) => `<th class="${i >= 2 && i !== 4 ? 'right' : ''}">${h}</th>`).join('')}
            </tr>
          </thead>
          <tbody id="market-table-body"></tbody>
        </table>
      </div>
    </div>
  `;

  root.querySelector('#mkt-search').oninput = (e) => { search = e.target.value; renderTable(); };
  root.querySelector('#mkt-sort').onchange = (e) => { sort = e.target.value; renderTable(); };
  root.querySelectorAll('[data-sub]').forEach((btn) => {
    btn.onclick = () => {
      subFilter = btn.dataset.sub;
      root.querySelectorAll('[data-sub]').forEach((b) => b.classList.toggle('active', b === btn));
      renderTable();
    };
  });
  renderTable();
}
