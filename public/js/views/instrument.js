import { api } from '../api.js';
import { formatINR, formatNum, formatPct, formatQty, formatCr, deltaClass, categoryLabel, escapeHtml } from '../format.js';
import { drawPriceChart, drawFinancialBars } from '../charts.js';
import { avatarBadge, toast, openModal, icons } from '../components/ui.js';
import { mountOrderTicket } from '../components/orderTicket.js';

export async function renderInstrument(root, symbol) {
  root.innerHTML = `<div class="card empty-state">Loading ${escapeHtml(symbol)}...</div>`;
  let inst;
  try {
    inst = await api.get(`/instruments/${encodeURIComponent(symbol)}`);
  } catch (err) {
    root.innerHTML = `<div class="card text-neg">Instrument not found: ${escapeHtml(err.message)}</div>`;
    return;
  }

  let timeframe = '1M';
  let chartMode = 'line';
  let showSma = false;
  let activeTab = 'overview';
  let candles = [];

  const f = inst.fundamentals || {};
  const rangePct = inst.week52High > inst.week52Low
    ? Math.min(100, Math.max(0, ((inst.price - inst.week52Low) / (inst.week52High - inst.week52Low)) * 100))
    : 50;
  const dayPct = inst.high > inst.low
    ? Math.min(100, Math.max(0, ((inst.price - inst.low) / (inst.high - inst.low)) * 100))
    : 50;

  root.innerHTML = `
    <div class="flex items-center justify-between wrap gap-2 mb-3">
      <div class="fs-sm text-muted">
        <a href="#/explore" class="hover-underline">Explore</a> / ${categoryLabel(inst.category)} / <strong style="color:var(--text)">${escapeHtml(inst.symbol)}</strong>
      </div>
      <div class="flex gap-2">
        <button class="btn btn-outline btn-sm" id="btn-add-wl">${icons.bookmark} Watchlist</button>
        <button class="btn btn-outline btn-sm" id="btn-add-alert">${icons.bell} Alert</button>
      </div>
    </div>

    <div class="split-layout">
      <div class="flex-col gap-4">
        <!-- Main Header + Chart Card -->
        <div class="card" data-live-sym="${escapeHtml(inst.symbol)}">
          <div class="flex items-center justify-between wrap gap-3">
            <div class="flex items-center gap-3">
              ${avatarBadge(inst.symbol, inst.color, 'lg')}
              <div>
                <h1 style="margin:0;font-size:21px;font-weight:800">${escapeHtml(inst.name)}</h1>
                <div class="flex gap-2 mt-1 wrap">
                  <span class="badge badge-neutral">${escapeHtml(inst.symbol)}</span>
                  <span class="badge badge-blue">${escapeHtml(inst.exchange)}</span>
                  <span class="badge badge-neutral">${escapeHtml(inst.subCategory || inst.sector)}</span>
                </div>
              </div>
            </div>
            <div style="text-align:right">
              <div class="num fw-700" style="font-size:28px;letter-spacing:-0.02em" id="inst-live-price" data-price>${formatINR(inst.price)}</div>
              <div class="num fw-600 fs-sm ${deltaClass(inst.dayChangePct)}" id="inst-live-chg" data-chg>
                ${inst.dayChange >= 0 ? '+' : ''}${formatNum(inst.dayChange)} (${formatPct(inst.dayChangePct)}) today
              </div>
            </div>
          </div>

          <div class="chart-canvas-wrap mt-4">
            <canvas id="inst-chart-canvas"></canvas>
          </div>

          <div class="flex items-center justify-between wrap gap-3 mt-3" style="border-top:1px solid var(--border);padding-top:12px">
            <div class="flex gap-1 wrap" id="tf-group">
              ${['1D', '1W', '1M', '6M', '1Y', '3Y', '5Y', 'ALL'].map((tf) => `
                <button class="chip-btn ${tf === timeframe ? 'active' : ''}" data-tf="${tf}">${tf}</button>
              `).join('')}
            </div>
            <div class="flex gap-2">
              <button class="chip-btn" id="btn-sma">SMA</button>
              <div class="segmented">
                <button class="seg-btn active" data-cmode="line">Line</button>
                <button class="seg-btn" data-cmode="candle">Candles</button>
              </div>
            </div>
          </div>
        </div>

        <!-- Tabs: Overview / Financials / Market Depth -->
        <div class="card">
          <div class="tabs mb-4" id="inst-tabs">
            <button class="tab-btn active" data-tab="overview">Overview</button>
            ${inst.financials ? '<button class="tab-btn" data-tab="financials">Financials</button>' : ''}
            <button class="tab-btn" data-tab="depth">Market Depth</button>
            <button class="tab-btn" data-tab="about">About</button>
          </div>
          <div id="inst-tab-body"></div>
        </div>
      </div>

      <!-- Sticky Order Ticket -->
      <div class="sticky-panel flex-col gap-3">
        ${inst.category === 'IPO'
          ? `<div class="card"><h3 class="section-title mb-2">IPO Application</h3><p class="text-secondary fs-sm">IPOs are applied through the IPO Center with virtual UPI mandate blocking.</p><a href="#/ipos" class="btn btn-primary w-full">Go to IPO Center</a></div>`
          : inst.category === 'FD'
            ? `<div class="card"><h3 class="section-title mb-2">Fixed Deposit</h3><p class="text-secondary fs-sm">Book this virtual FD and calculate quarterly compound returns.</p><a href="#/fixed-deposits" class="btn btn-primary w-full">Open FD Calculator</a></div>`
            : `<div id="inst-order-ticket"></div>`
        }

        <div id="inst-holding-card"></div>
      </div>
    </div>
  `;

  async function loadChart() {
    try {
      const data = await api.get(`/instruments/${encodeURIComponent(inst.symbol)}/candles?timeframe=${timeframe}`);
      candles = data.candles || [];
      drawPriceChart(root.querySelector('#inst-chart-canvas'), candles, { mode: chartMode, showSma, timeframe });
    } catch (_e) { /* ignore */ }
  }

  function renderHoldingCard() {
    const hc = root.querySelector('#inst-holding-card');
    if (!hc) return;
    if (!inst.holding) { hc.innerHTML = ''; return; }
    const h = inst.holding;
    const curVal = h.quantity * inst.price;
    const pnl = curVal - h.investedValue;
    const pnlPct = h.investedValue > 0 ? (pnl / h.investedValue) * 100 : 0;
    hc.innerHTML = `
      <div class="card card-compact">
        <div class="fs-xs fw-700 text-muted mb-2" style="text-transform:uppercase;letter-spacing:0.05em">Your Position</div>
        <div class="summary-row"><span class="text-muted">Quantity Held</span><span class="num fw-700">${formatQty(h.quantity, inst.fractional)}</span></div>
        <div class="summary-row"><span class="text-muted">Avg Buy Price</span><span class="num fw-600">${formatINR(h.avgPrice)}</span></div>
        <div class="summary-row"><span class="text-muted">Current Value</span><span class="num fw-600">${formatINR(curVal)}</span></div>
        <div class="summary-row"><span class="text-muted">Unrealized P&amp;L</span><span class="num fw-700 ${deltaClass(pnl)}">${pnl >= 0 ? '+' : ''}${formatINR(pnl)} (${formatPct(pnlPct)})</span></div>
      </div>
    `;
  }

  function renderFundamentalsGrid() {
    const entries = [];
    if (inst.category === 'STOCK') {
      entries.push(['Market Cap', formatCr(f.marketCapCr)], ['P/E Ratio', f.pe], ['P/B Ratio', f.pb], ['ROE', `${f.roe}%`], ['Div Yield', `${f.divYield}%`], ['EPS (TTM)', `₹${f.eps}`], ['Debt / Equity', f.debtEquity], ['Industry P/E', f.industryPe]);
    } else if (inst.category === 'MUTUAL_FUND') {
      entries.push(['AMC', f.amc], ['Plan', f.plan], ['1Y Return', `${f.ret1y}%`], ['3Y CAGR', `${f.ret3y}%`], ['5Y CAGR', `${f.ret5y}%`], ['Expense Ratio', `${f.expenseRatio}%`], ['AUM', formatCr(f.aumCr)], ['Exit Load', f.exitLoad], ['Min SIP', `₹${f.minSip}`], ['Risk', f.risk]);
    } else if (inst.category === 'ETF') {
      entries.push(['1Y Return', `${f.ret1y}%`], ['Expense Ratio', `${f.expenseRatio}%`], ['Tracking Error', `${f.trackingError}%`], ['AUM', formatCr(f.aumCr)]);
    } else if (inst.category === 'BOND') {
      entries.push(['Issuer', f.issuer], ['YTM', `${f.ytmPct}% p.a.`], ['Coupon', `${f.couponPct}%`], ['Rating', f.rating], ['Maturity', f.maturityDate], ['Face Value', `₹${f.faceValue}`], ['Frequency', f.couponFreq]);
    } else if (inst.category === 'FNO') {
      entries.push(['Underlying', f.underlying], ['Type', f.contractType], ['Expiry', f.expiry], ['Lot Size', f.lotSize], ['Open Interest', Number(f.oi).toLocaleString('en-IN')], ['IV', `${f.iv}%`], ['Delta', f.delta]);
    } else if (inst.category === 'US_STOCK') {
      entries.push(['USD Price', `$${formatNum(f.usdPrice)}`], ['FX Rate', `₹${f.fxRate}/USD`], ['P/E Ratio', f.pe], ['Market Cap', `$${f.marketCapB}B`], ['Div Yield', `${f.divYield}%`]);
    } else {
      entries.push(['Unit', f.unitLabel || 'unit'], ['Purity / Rating', f.rating || '99.9%'], ['GST (Buy)', `${f.gstPct || 0}%`], ['Partner', f.vaultPartner || '—']);
    }
    return `
      <div class="grid grid-4" style="gap:12px">
        ${entries.map(([k, v]) => `
          <div style="background:var(--bg-subtle);padding:11px 13px;border-radius:10px">
            <div class="fs-xs text-muted">${escapeHtml(k)}</div>
            <div class="fw-700 num mt-1">${escapeHtml(v ?? '—')}</div>
          </div>
        `).join('')}
      </div>
    `;
  }

  function renderTab() {
    const body = root.querySelector('#inst-tab-body');
    if (!body) return;
    if (activeTab === 'overview') {
      body.innerHTML = `
        <div class="grid grid-2 mb-4" style="gap:20px">
          <div>
            <div class="flex justify-between fs-xs fw-600"><span>Today's Low: ${formatINR(inst.low)}</span><span>Today's High: ${formatINR(inst.high)}</span></div>
            <div class="range-bar"><div class="range-marker" style="left:${dayPct}%"></div></div>
          </div>
          <div>
            <div class="flex justify-between fs-xs fw-600"><span>52W Low: ${formatINR(inst.week52Low)}</span><span>52W High: ${formatINR(inst.week52High)}</span></div>
            <div class="range-bar"><div class="range-marker" style="left:${rangePct}%"></div></div>
          </div>
        </div>
        <h3 class="section-title mb-3">Key Metrics &amp; Fundamentals</h3>
        ${renderFundamentalsGrid()}
      `;
    } else if (activeTab === 'financials' && inst.financials) {
      body.innerHTML = `
        <div class="flex items-center justify-between mb-3">
          <h3 class="section-title">Quarterly Revenue vs Net Profit (₹ Cr)</h3>
          <div class="flex gap-3 fs-xs">
            <span><span style="display:inline-block;width:10px;height:10px;background:var(--accent-blue);border-radius:2px;margin-right:4px"></span>Revenue</span>
            <span><span style="display:inline-block;width:10px;height:10px;background:var(--pos);border-radius:2px;margin-right:4px"></span>Net Profit</span>
          </div>
        </div>
        <div class="chart-canvas-wrap sm"><canvas id="fin-bar-canvas"></canvas></div>
      `;
      drawFinancialBars(body.querySelector('#fin-bar-canvas'), inst.financials.quarters, inst.financials.revenueCr, inst.financials.profitCr);
    } else if (activeTab === 'depth') {
      const d = inst.depth || { bids: [], asks: [], totalBidQty: 0, totalAskQty: 0, spread: 0 };
      const maxQty = Math.max(...d.bids.map((b) => b.qty), ...d.asks.map((a) => a.qty), 1);
      body.innerHTML = `
        <div class="flex justify-between items-center mb-3">
          <span class="fw-600">Simulated 5-Level Order Book</span>
          <span class="badge badge-neutral">Spread: ₹${d.spread}</span>
        </div>
        <div class="depth-row">
          <div>
            <div class="flex justify-between fs-xs fw-700 text-muted mb-2"><span>BID QTY</span><span>BUY PRICE</span></div>
            ${d.bids.map((b) => `
              <div class="depth-bar-row">
                <div class="depth-bar-bg bid" style="width:${(b.qty / maxQty) * 100}%"></div>
                <span class="num">${b.qty}</span>
                <span class="num fw-700 text-pos">${formatINR(b.price)}</span>
              </div>
            `).join('')}
            <div class="flex justify-between fs-xs fw-700 mt-2"><span>Total</span><span class="num text-pos">${d.totalBidQty.toLocaleString('en-IN')}</span></div>
          </div>
          <div>
            <div class="flex justify-between fs-xs fw-700 text-muted mb-2"><span>SELL PRICE</span><span>ASK QTY</span></div>
            ${d.asks.map((a) => `
              <div class="depth-bar-row">
                <div class="depth-bar-bg ask" style="width:${(a.qty / maxQty) * 100}%"></div>
                <span class="num fw-700 text-neg">${formatINR(a.price)}</span>
                <span class="num">${a.qty}</span>
              </div>
            `).join('')}
            <div class="flex justify-between fs-xs fw-700 mt-2"><span>Total</span><span class="num text-neg">${d.totalAskQty.toLocaleString('en-IN')}</span></div>
          </div>
        </div>
      `;
    } else {
      body.innerHTML = `
        <p class="text-secondary" style="font-size:14px;line-height:1.65">${escapeHtml(inst.about || 'Simulated paper-trading instrument on Vridhi.')}</p>
        ${inst.isin ? `<div class="fs-xs text-muted mt-3">ISIN: <span class="mono">${escapeHtml(inst.isin)}</span></div>` : ''}
      `;
    }
  }

  // Bind controls
  root.querySelectorAll('[data-tf]').forEach((b) => {
    b.onclick = () => {
      timeframe = b.dataset.tf;
      root.querySelectorAll('[data-tf]').forEach((x) => x.classList.toggle('active', x === b));
      loadChart();
    };
  });
  root.querySelectorAll('[data-cmode]').forEach((b) => {
    b.onclick = () => {
      chartMode = b.dataset.cmode;
      root.querySelectorAll('[data-cmode]').forEach((x) => x.classList.toggle('active', x === b));
      drawPriceChart(root.querySelector('#inst-chart-canvas'), candles, { mode: chartMode, showSma, timeframe });
    };
  });
  root.querySelector('#btn-sma').onclick = (e) => {
    showSma = !showSma;
    e.currentTarget.classList.toggle('active', showSma);
    drawPriceChart(root.querySelector('#inst-chart-canvas'), candles, { mode: chartMode, showSma, timeframe });
  };
  root.querySelectorAll('[data-tab]').forEach((b) => {
    b.onclick = () => {
      activeTab = b.dataset.tab;
      root.querySelectorAll('[data-tab]').forEach((x) => x.classList.toggle('active', x === b));
      renderTab();
    };
  });

  root.querySelector('#btn-add-wl').onclick = async () => {
    try {
      await api.post('/watchlists', { symbol: inst.symbol });
      toast(`${inst.symbol} added to your watchlist.`, 'success');
    } catch (err) { toast(err.message, 'error'); }
  };

  root.querySelector('#btn-add-alert').onclick = () => {
    openModal({
      title: `Price Alert for ${inst.symbol}`,
      bodyHtml: `
        <div class="flex-col gap-3">
          <div>
            <div class="field-label"><span>Condition</span></div>
            <select id="al-cond" class="select">
              <option value="ABOVE">Price crosses ABOVE</option>
              <option value="BELOW">Price drops BELOW</option>
            </select>
          </div>
          <div>
            <div class="field-label"><span>Target Price (₹)</span><span>Current ₹${inst.price}</span></div>
            <input id="al-px" type="number" step="0.05" class="input num fw-600" value="${(inst.price * 1.03).toFixed(2)}" />
          </div>
          <button class="btn btn-primary w-full" id="al-save">Create Price Alert</button>
        </div>
      `,
      onMount: (el, close) => {
        el.querySelector('#al-save').onclick = async () => {
          try {
            await api.post('/alerts', {
              symbol: inst.symbol,
              condition: el.querySelector('#al-cond').value,
              targetPrice: Number(el.querySelector('#al-px').value),
            });
            toast(`Alert set for ${inst.symbol}.`, 'success');
            close();
          } catch (err) { toast(err.message, 'error'); }
        };
      },
    });
  };

  const ticketEl = root.querySelector('#inst-order-ticket');
  if (ticketEl) {
    mountOrderTicket(ticketEl, inst, {
      onOrderComplete: async () => {
        inst = await api.get(`/instruments/${encodeURIComponent(symbol)}`);
        renderHoldingCard();
      },
    });
  }

  renderHoldingCard();
  renderTab();
  await loadChart();
}
