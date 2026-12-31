import { api } from '../api.js';
import { state } from '../state.js';
import { formatINR, formatINRCompact, formatNum, formatPct, deltaClass, escapeHtml } from '../format.js';
import { avatarBadge, icons } from '../components/ui.js';
import { renderCategoryStrip } from '../components/navbar.js';

export async function renderExplore(root) {
  root.innerHTML = `${renderCategoryStrip('EXPLORE')}<div class="card empty-state">Loading markets...</div>`;
  try {
    const [overview, portfolio, audit] = await Promise.all([
      api.get('/market/overview'),
      api.get('/portfolio'),
      api.get('/agent/audit?limit=4'),
    ]);
    state.overview = overview;
    state.portfolio = portfolio;
    state.indices = overview.indices;

    const s = portfolio.summary;
    const acct = portfolio.account;

    root.innerHTML = `
      ${renderCategoryStrip('EXPLORE')}

      <!-- Hero Portfolio & Discovery Banner -->
      <section class="hero-banner mb-4">
        <div style="position:relative;z-index:1;max-width:560px">
          <div class="badge" style="background:rgba(255,255,255,0.18);color:#fff;margin-bottom:10px">
            Paper Trading Sandbox · Virtual Money Only
          </div>
          <h1 style="margin:0 0 8px;font-size:28px;font-weight:800;letter-spacing:-0.025em;line-height:1.18">
            Invest across India's markets — risk-free &amp; AI-ready.
          </h1>
          <p style="margin:0 0 18px;opacity:0.9;font-size:14px">
            Explore stocks, mutual funds, ETFs, bonds, gold, silver, IPOs, F&amp;O, FDs &amp; US stocks. Connect external AI agents directly via REST APIs.
          </p>
          <div class="flex gap-2 wrap">
            <a href="#/dashboard" class="btn" style="background:#fff;color:#064e3b">Open Portfolio</a>
            <a href="#/agents" class="btn" style="background:rgba(255,255,255,0.16);color:#fff;border:1px solid rgba(255,255,255,0.28)">${icons.bot} Connect AI Agent</a>
          </div>
        </div>
        <div class="hero-stats" style="position:relative;z-index:1">
          <div class="hero-stat-box">
            <div style="font-size:11.5px;opacity:0.8">Total Portfolio</div>
            <div class="num fw-700" style="font-size:21px;margin-top:2px">${formatINRCompact(s.totalPortfolioValue)}</div>
            <div class="fs-xs num mt-1" style="color:#a7f3d0">${formatPct(s.unrealizedPnlPct)} overall</div>
          </div>
          <div class="hero-stat-box">
            <div style="font-size:11.5px;opacity:0.8">Virtual Cash</div>
            <div class="num fw-700" style="font-size:21px;margin-top:2px">${formatINRCompact(acct.cashBalance)}</div>
            <div class="fs-xs mt-1" style="opacity:0.85">Ready to invest</div>
          </div>
        </div>
      </section>

      <!-- Benchmark Indices Grid -->
      <section class="grid grid-5 mb-4">
        ${overview.indices.map((idx) => `
          <div class="card card-compact" data-live-idx="${escapeHtml(idx.symbol)}">
            <div class="fs-xs fw-700 text-muted">${escapeHtml(idx.name)}</div>
            <div class="num fw-700 fs-lg mt-1" data-p>${formatNum(idx.price)}</div>
            <div class="fs-xs num fw-600 ${deltaClass(idx.dayChangePct)}" data-c>${idx.dayChange >= 0 ? '+' : ''}${formatNum(idx.dayChange)} (${formatPct(idx.dayChangePct)})</div>
          </div>
        `).join('')}
      </section>

      <!-- Most Bought Stocks (Groww signature grid) -->
      <section class="mt-5">
        <div class="section-header">
          <h2 class="section-title">Most Bought Stocks on Vridhi</h2>
          <a href="#/stocks" class="see-all">View all ${overview.counts.STOCK || 0} stocks →</a>
        </div>
        <div class="grid grid-6">
          ${overview.mostBought.map((st) => `
            <a href="#/instrument/${encodeURIComponent(st.symbol)}" class="card card-compact card-hover flex-col gap-2" data-live-sym="${escapeHtml(st.symbol)}">
              ${avatarBadge(st.symbol, st.color)}
              <div>
                <div class="fw-700 truncate">${escapeHtml(st.shortName || st.symbol)}</div>
                <div class="fs-xs text-muted truncate">${escapeHtml(st.sector)}</div>
              </div>
              <div class="mt-1">
                <div class="num fw-700" data-price>${formatINR(st.price)}</div>
                <div class="fs-xs num fw-600 ${deltaClass(st.dayChangePct)}" data-chg>${formatPct(st.dayChangePct)}</div>
              </div>
            </a>
          `).join('')}
        </div>
      </section>

      <!-- Gainers & Losers -->
      <section class="grid grid-2 mt-6">
        <div class="card">
          <div class="section-header">
            <h2 class="section-title">Top Gainers Today</h2>
            <a href="#/stocks" class="see-all">See all</a>
          </div>
          ${overview.gainers.map((st) => `
            <a href="#/instrument/${encodeURIComponent(st.symbol)}" class="flex items-center justify-between" style="padding:9px 0;border-bottom:1px solid var(--border)" data-live-sym="${escapeHtml(st.symbol)}">
              <div class="flex items-center gap-3" style="min-width:0">
                ${avatarBadge(st.symbol, st.color, 'sm')}
                <div style="min-width:0">
                  <div class="fw-600 truncate">${escapeHtml(st.name)}</div>
                  <div class="fs-xs text-muted">${escapeHtml(st.symbol)} · ${escapeHtml(st.sector)}</div>
                </div>
              </div>
              <div style="text-align:right">
                <div class="num fw-600" data-price>${formatINR(st.price)}</div>
                <div class="fs-xs num fw-600 text-pos" data-chg>${formatPct(st.dayChangePct)}</div>
              </div>
            </a>
          `).join('')}
        </div>

        <div class="card">
          <div class="section-header">
            <h2 class="section-title">Top Losers Today</h2>
            <a href="#/stocks" class="see-all">See all</a>
          </div>
          ${overview.losers.map((st) => `
            <a href="#/instrument/${encodeURIComponent(st.symbol)}" class="flex items-center justify-between" style="padding:9px 0;border-bottom:1px solid var(--border)" data-live-sym="${escapeHtml(st.symbol)}">
              <div class="flex items-center gap-3" style="min-width:0">
                ${avatarBadge(st.symbol, st.color, 'sm')}
                <div style="min-width:0">
                  <div class="fw-600 truncate">${escapeHtml(st.name)}</div>
                  <div class="fs-xs text-muted">${escapeHtml(st.symbol)} · ${escapeHtml(st.sector)}</div>
                </div>
              </div>
              <div style="text-align:right">
                <div class="num fw-600" data-price>${formatINR(st.price)}</div>
                <div class="fs-xs num fw-600 text-neg" data-chg>${formatPct(st.dayChangePct)}</div>
              </div>
            </a>
          `).join('')}
        </div>
      </section>

      <!-- Popular Mutual Funds -->
      <section class="mt-6">
        <div class="section-header">
          <h2 class="section-title">Popular Mutual Funds</h2>
          <a href="#/mutual-funds" class="see-all">Explore ${overview.counts.MUTUAL_FUND || 0} funds →</a>
        </div>
        <div class="grid grid-3">
          ${overview.topMutualFunds.map((mf) => `
            <a href="#/instrument/${encodeURIComponent(mf.symbol)}" class="card card-hover flex-col gap-3">
              <div class="flex items-center gap-3">
                ${avatarBadge(mf.symbol, mf.color)}
                <div style="min-width:0">
                  <div class="fw-700 truncate">${escapeHtml(mf.name)}</div>
                  <div class="fs-xs text-muted">${escapeHtml(mf.subCategory)} · ★ ${mf.fundamentals?.rating || 5}</div>
                </div>
              </div>
              <div class="flex justify-between items-center" style="border-top:1px solid var(--border);padding-top:10px">
                <div>
                  <div class="fs-xs text-muted">3Y CAGR</div>
                  <div class="fw-700 text-pos num">${mf.fundamentals?.ret3y}%</div>
                </div>
                <div>
                  <div class="fs-xs text-muted">Min SIP</div>
                  <div class="fw-600 num">₹${mf.fundamentals?.minSip}</div>
                </div>
                <div style="text-align:right">
                  <div class="fs-xs text-muted">NAV</div>
                  <div class="fw-600 num">₹${formatNum(mf.price)}</div>
                </div>
              </div>
            </a>
          `).join('')}
        </div>
      </section>

      <!-- Products & Tools Row: IPOs, Gold/Silver, AI Agent Activity -->
      <section class="grid grid-3 mt-6">
        <div class="card flex-col gap-3">
          <div class="section-header" style="margin-bottom:0">
            <h3 class="section-title">Open IPOs</h3>
            <a href="#/ipos" class="see-all">Apply →</a>
          </div>
          ${overview.openIpos.length ? overview.openIpos.map((ipo) => `
            <a href="#/ipos" class="flex items-center justify-between" style="padding:8px 0;border-bottom:1px solid var(--border)">
              <div style="min-width:0">
                <div class="fw-600 truncate">${escapeHtml(ipo.name)}</div>
                <div class="fs-xs text-muted">₹${ipo.fundamentals.priceBandLow}–₹${ipo.fundamentals.priceBandHigh} · Lot ${ipo.fundamentals.lotSize}</div>
              </div>
              <span class="badge badge-pos">+${ipo.fundamentals.gmpPct}% GMP</span>
            </a>
          `).join('') : '<div class="text-muted fs-sm">No open IPOs right now.</div>'}
        </div>

        <div class="card flex-col gap-3">
          <div class="section-header" style="margin-bottom:0">
            <h3 class="section-title">Gold &amp; Silver Vault</h3>
            <a href="#/gold-silver" class="see-all">Trade →</a>
          </div>
          ${overview.metals.gold ? `
            <a href="#/gold-silver" class="flex items-center justify-between" style="padding:8px 0;border-bottom:1px solid var(--border)">
              <div class="flex items-center gap-2">${avatarBadge('AU', '#EAB308', 'sm')}<div><div class="fw-600">24K Digital Gold</div><div class="fs-xs text-muted">99.9% pure · per gram</div></div></div>
              <div style="text-align:right"><div class="num fw-700">${formatINR(overview.metals.gold.price)}</div><div class="fs-xs num ${deltaClass(overview.metals.gold.dayChangePct)}">${formatPct(overview.metals.gold.dayChangePct)}</div></div>
            </a>
          ` : ''}
          ${overview.metals.silver ? `
            <a href="#/gold-silver" class="flex items-center justify-between" style="padding:8px 0">
              <div class="flex items-center gap-2">${avatarBadge('AG', '#94A3B8', 'sm')}<div><div class="fw-600">999 Digital Silver</div><div class="fs-xs text-muted">Fine silver · per gram</div></div></div>
              <div style="text-align:right"><div class="num fw-700">${formatINR(overview.metals.silver.price)}</div><div class="fs-xs num ${deltaClass(overview.metals.silver.dayChangePct)}">${formatPct(overview.metals.silver.dayChangePct)}</div></div>
            </a>
          ` : ''}
          <a href="#/fixed-deposits" class="btn btn-soft btn-sm">Explore 8.65% Fixed Deposits →</a>
        </div>

        <div class="card flex-col gap-3">
          <div class="section-header" style="margin-bottom:0">
            <h3 class="section-title">Recent AI Agent Activity</h3>
            <a href="#/agents" class="see-all">API Console →</a>
          </div>
          ${audit.length ? audit.map((a) => `
            <div style="padding:7px 0;border-bottom:1px solid var(--border)">
              <div class="flex items-center justify-between">
                <span class="badge badge-purple">${escapeHtml(a.agentName)}</span>
                <span class="fs-xs text-muted">${a.statusCode}</span>
              </div>
              <div class="fs-xs text-secondary mt-1 truncate">${escapeHtml(a.summary)}</div>
            </div>
          `).join('') : '<div class="text-muted fs-sm">No agent calls yet.</div>'}
          <a href="#/agents" class="btn btn-outline btn-sm">${icons.bot} Manage API Keys &amp; Docs</a>
        </div>
      </section>
    `;
  } catch (err) {
    root.innerHTML = `${renderCategoryStrip('EXPLORE')}<div class="card text-neg">Failed to load overview: ${escapeHtml(err.message)}</div>`;
  }
}
