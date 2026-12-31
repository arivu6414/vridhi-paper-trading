import { api } from '../api.js';
import { state } from '../state.js';
import { formatINR, formatINRCompact, formatPct, formatQty, formatDate, deltaClass, categoryLabel, categoryColor, escapeHtml } from '../format.js';
import { drawEquityCurve, drawDonutChart } from '../charts.js';
import { avatarBadge, toast } from '../components/ui.js';

export async function renderDashboard(root) {
  root.innerHTML = `<div class="card empty-state">Loading portfolio dashboard...</div>`;
  let activeTab = 'holdings';
  let showBenchmark = true;

  let portfolio, sips, orders, ipoData, fdData;
  async function loadAll() {
    [portfolio, sips, orders, ipoData, fdData] = await Promise.all([
      api.get('/portfolio'),
      api.get('/sips'),
      api.get('/orders'),
      api.get('/ipos'),
      api.get('/fds'),
    ]);
    state.portfolio = portfolio;
  }

  try {
    await loadAll();
  } catch (err) {
    root.innerHTML = `<div class="card text-neg">${escapeHtml(err.message)}</div>`;
    return;
  }

  function render() {
    const s = portfolio.summary;
    const acct = portfolio.account;
    const an = portfolio.analytics || {};

    root.innerHTML = `
      <div class="flex items-center justify-between wrap gap-3 mb-4">
        <div>
          <h1 style="margin:0;font-size:24px;font-weight:800">Portfolio Dashboard</h1>
          <p class="text-secondary mt-1" style="margin-bottom:0">${escapeHtml(acct.name)} · Live virtual valuation across all asset classes</p>
        </div>
        <div class="flex gap-2">
          <a href="#/settings" class="btn btn-outline btn-sm">+ Add Virtual Cash</a>
          <a href="#/explore" class="btn btn-primary btn-sm">Explore Markets</a>
        </div>
      </div>

      <!-- KPI Strip -->
      <div class="grid grid-4 mb-4">
        <div class="card kpi-card">
          <span class="kpi-label">Total Portfolio Value</span>
          <span class="kpi-value">${formatINR(s.totalPortfolioValue)}</span>
          <span class="fs-xs num fw-600 ${deltaClass(s.totalPnl)}">Total P&amp;L: ${s.totalPnl >= 0 ? '+' : ''}${formatINR(s.totalPnl)}</span>
        </div>
        <div class="card kpi-card">
          <span class="kpi-label">Invested vs Current</span>
          <span class="kpi-value">${formatINR(s.currentValue)}</span>
          <span class="fs-xs text-muted num">Invested: ${formatINR(s.investedValue)}</span>
        </div>
        <div class="card kpi-card">
          <span class="kpi-label">Unrealized Returns</span>
          <span class="kpi-value ${deltaClass(s.unrealizedPnl)}">${s.unrealizedPnl >= 0 ? '+' : ''}${formatINR(s.unrealizedPnl)}</span>
          <span class="fs-xs num fw-600 ${deltaClass(s.unrealizedPnlPct)}">${formatPct(s.unrealizedPnlPct)} · Day ${formatINR(s.dayPnl)}</span>
        </div>
        <div class="card kpi-card">
          <span class="kpi-label">Available Cash / Margin</span>
          <span class="kpi-value">${formatINR(acct.cashBalance)}</span>
          <span class="fs-xs text-muted num">Locked: ${formatINR(acct.lockedMargin)} · Realized: ${formatINR(acct.realizedPnl)}</span>
        </div>
      </div>

      <!-- Charts Row -->
      <div class="grid grid-3 mb-4" style="grid-template-columns: 2fr 1fr">
        <div class="card">
          <div class="flex items-center justify-between wrap gap-2 mb-3">
            <div>
              <h2 class="section-title">Portfolio Performance vs NIFTY 50</h2>
              <div class="fs-xs text-muted">Normalized % return · Sharpe ${an.sharpeRatio ?? 0} · Max DD ${an.maxDrawdownPct ?? 0}% · Vol ${an.volatilityPct ?? 0}%</div>
            </div>
            <label class="flex items-center gap-2 fs-xs fw-600" style="cursor:pointer">
              <input type="checkbox" id="chk-bench" ${showBenchmark ? 'checked' : ''} /> Show Nifty 50
            </label>
          </div>
          <div class="chart-canvas-wrap sm"><canvas id="equity-canvas"></canvas></div>
        </div>

        <div class="card flex-col">
          <div class="flex justify-between items-center mb-2">
            <h2 class="section-title">Asset Allocation</h2>
            <span class="badge badge-pos">Div ${an.diversificationScore ?? 0}/100</span>
          </div>
          <div style="height:175px;position:relative"><canvas id="alloc-donut" style="width:100%;height:100%"></canvas></div>
          <div class="flex-col gap-1 mt-2" style="max-height:110px;overflow-y:auto">
            ${portfolio.allocation.byAssetClass.map((a) => `
              <div class="flex justify-between items-center fs-xs">
                <span class="flex items-center gap-2">
                  <span style="width:8px;height:8px;border-radius:2px;background:${categoryColor(a.category)}"></span>
                  ${categoryLabel(a.category)}
                </span>
                <span class="num fw-600">${a.pct}% (${formatINRCompact(a.value)})</span>
              </div>
            `).join('')}
          </div>
        </div>
      </div>

      <!-- Management Tabs -->
      <div class="card card-flush">
        <div style="padding:0 18px">
          <div class="tabs" id="dash-tabs">
            <button class="tab-btn ${activeTab === 'holdings' ? 'active' : ''}" data-dtab="holdings">Holdings (${portfolio.holdings.length})</button>
            <button class="tab-btn ${activeTab === 'positions' ? 'active' : ''}" data-dtab="positions">Intraday (${portfolio.positions.length})</button>
            <button class="tab-btn ${activeTab === 'openOrders' ? 'active' : ''}" data-dtab="openOrders">Open Orders (${s.openOrdersCount})</button>
            <button class="tab-btn ${activeTab === 'sips' ? 'active' : ''}" data-dtab="sips">SIPs (${sips.length})</button>
            <button class="tab-btn ${activeTab === 'ipos' ? 'active' : ''}" data-dtab="ipos">IPOs (${ipoData.applications.length})</button>
            <button class="tab-btn ${activeTab === 'fds' ? 'active' : ''}" data-dtab="fds">Fixed Deposits (${fdData.activeFds.length})</button>
          </div>
        </div>
        <div id="dash-tab-body" style="padding:16px 0"></div>
      </div>
    `;

    drawEquityCurve(root.querySelector('#equity-canvas'), portfolio.equityHistory, showBenchmark);
    drawDonutChart(
      root.querySelector('#alloc-donut'),
      portfolio.allocation.byAssetClass.map((a) => ({ label: a.category, value: a.value, color: categoryColor(a.category) })),
      formatINRCompact(s.totalPortfolioValue)
    );

    root.querySelector('#chk-bench').onchange = (e) => {
      showBenchmark = e.target.checked;
      drawEquityCurve(root.querySelector('#equity-canvas'), portfolio.equityHistory, showBenchmark);
    };

    root.querySelectorAll('[data-dtab]').forEach((b) => {
      b.onclick = () => {
        activeTab = b.dataset.dtab;
        render();
      };
    });

    renderTabContent();
  }

  function renderTabContent() {
    const body = root.querySelector('#dash-tab-body');
    if (activeTab === 'holdings') {
      if (!portfolio.holdings.length) {
        body.innerHTML = `<div class="empty-state">No holdings yet. <a href="#/explore" class="text-brand fw-600">Start investing →</a></div>`;
        return;
      }
      body.innerHTML = `
        <div class="table-wrap">
          <table class="data-table">
            <thead><tr><th>Instrument</th><th>Class</th><th class="right">Qty</th><th class="right">Avg Cost</th><th class="right">LTP</th><th class="right">Current Val</th><th class="right">P&amp;L</th><th class="right">Action</th></tr></thead>
            <tbody>
              ${portfolio.holdings.map((h) => `
                <tr class="clickable" onclick="location.hash='#/instrument/${encodeURIComponent(h.symbol)}'">
                  <td><div class="flex items-center gap-2">${avatarBadge(h.symbol, h.color, 'sm')}<div><div class="fw-700">${escapeHtml(h.shortName)}</div><div class="fs-xs text-muted">${escapeHtml(h.symbol)}</div></div></div></td>
                  <td><span class="badge badge-neutral">${categoryLabel(h.category)}</span></td>
                  <td class="right num">${formatQty(h.quantity, h.fractional)}</td>
                  <td class="right num">${formatINR(h.avgPrice)}</td>
                  <td class="right num fw-600">${formatINR(h.ltp)}</td>
                  <td class="right num fw-700">${formatINR(h.currentValue)}</td>
                  <td class="right"><div class="num fw-700 ${deltaClass(h.pnl)}">${h.pnl >= 0 ? '+' : ''}${formatINR(h.pnl)}</div><div class="fs-xs num ${deltaClass(h.pnlPct)}">${formatPct(h.pnlPct)}</div></td>
                  <td class="right"><a href="#/instrument/${encodeURIComponent(h.symbol)}" class="btn btn-soft btn-sm" onclick="event.stopPropagation()">Manage</a></td>
                </tr>
              `).join('')}
            </tbody>
          </table>
        </div>
      `;
    } else if (activeTab === 'positions') {
      if (!portfolio.positions.length) {
        body.innerHTML = `<div class="empty-state">No open intraday (MIS) positions.</div>`;
        return;
      }
      body.innerHTML = `
        <div class="table-wrap">
          <table class="data-table">
            <thead><tr><th>Symbol</th><th class="right">Qty</th><th class="right">Avg Price</th><th class="right">LTP</th><th class="right">Margin</th><th class="right">Unrealized P&amp;L</th><th class="right">Action</th></tr></thead>
            <tbody>
              ${portfolio.positions.map((p) => `
                <tr>
                  <td class="fw-700">${escapeHtml(p.symbol)} <span class="badge badge-amber">MIS</span></td>
                  <td class="right num">${p.quantity}</td>
                  <td class="right num">${formatINR(p.avgPrice)}</td>
                  <td class="right num">${formatINR(p.ltp)}</td>
                  <td class="right num">${formatINR(p.marginBlocked)}</td>
                  <td class="right num fw-700 ${deltaClass(p.unrealizedPnl)}">${p.unrealizedPnl >= 0 ? '+' : ''}${formatINR(p.unrealizedPnl)}</td>
                  <td class="right"><button class="btn btn-danger-soft btn-sm" data-sq="${escapeHtml(p.symbol)}">Square Off</button></td>
                </tr>
              `).join('')}
            </tbody>
          </table>
        </div>
      `;
      body.querySelectorAll('[data-sq]').forEach((b) => {
        b.onclick = async () => {
          try {
            await api.post(`/positions/${encodeURIComponent(b.dataset.sq)}/square-off`);
            toast(`Squared off ${b.dataset.sq}.`, 'success');
            await loadAll(); render();
          } catch (err) { toast(err.message, 'error'); }
        };
      });
    } else if (activeTab === 'openOrders') {
      const opens = orders.filter((o) => o.status === 'OPEN');
      if (!opens.length) {
        body.innerHTML = `<div class="empty-state">No pending Limit / Stop-Loss orders.</div>`;
        return;
      }
      body.innerHTML = `
        <div class="table-wrap">
          <table class="data-table">
            <thead><tr><th>Symbol</th><th>Side / Type</th><th class="right">Qty</th><th class="right">Target Price</th><th class="right">Est. Value</th><th class="right">Action</th></tr></thead>
            <tbody>
              ${opens.map((o) => `
                <tr>
                  <td class="fw-700">${escapeHtml(o.symbol)}</td>
                  <td><span class="badge ${o.side === 'BUY' ? 'badge-pos' : 'badge-neg'}">${o.side}</span> <span class="badge badge-neutral">${o.orderType}</span></td>
                  <td class="right num">${o.quantity}</td>
                  <td class="right num">${formatINR(o.limitPrice || o.triggerPrice)}</td>
                  <td class="right num">${formatINR(o.grossValue)}</td>
                  <td class="right"><button class="btn btn-danger-soft btn-sm" data-cancel-ord="${escapeHtml(o.id)}">Cancel</button></td>
                </tr>
              `).join('')}
            </tbody>
          </table>
        </div>
      `;
      body.querySelectorAll('[data-cancel-ord]').forEach((b) => {
        b.onclick = async () => {
          try {
            await api.del(`/orders/${encodeURIComponent(b.dataset.cancelOrd)}`);
            toast('Order cancelled.', 'info');
            await loadAll(); render();
          } catch (err) { toast(err.message, 'error'); }
        };
      });
    } else if (activeTab === 'sips') {
      if (!sips.length) {
        body.innerHTML = `<div class="empty-state">No SIP plans yet. Open any mutual fund or stock to start a virtual SIP.</div>`;
        return;
      }
      body.innerHTML = `
        <div class="table-wrap">
          <table class="data-table">
            <thead><tr><th>Instrument</th><th class="right">Amount</th><th>Schedule</th><th class="right">Installments</th><th>Status</th><th class="right">Actions</th></tr></thead>
            <tbody>
              ${sips.map((sip) => `
                <tr>
                  <td><div class="fw-700">${escapeHtml(sip.name)}</div><div class="fs-xs text-muted">${escapeHtml(sip.symbol)}</div></td>
                  <td class="right num fw-700">${formatINR(sip.amount)}</td>
                  <td class="fs-sm">${sip.frequency} · Day ${sip.dayOfMonth}</td>
                  <td class="right num">${sip.installmentsCompleted} (${formatINR(sip.totalInvested)})</td>
                  <td><span class="badge ${sip.status === 'ACTIVE' ? 'badge-pos' : sip.status === 'PAUSED' ? 'badge-amber' : 'badge-neg'}">${sip.status}</span></td>
                  <td class="right">
                    ${sip.status !== 'CANCELLED' ? `
                      <div class="flex gap-1 justify-end" style="justify-content:flex-end">
                        <button class="btn btn-soft btn-sm" data-exec-sip="${escapeHtml(sip.id)}">Run Now</button>
                        <button class="btn btn-outline btn-sm" data-toggle-sip="${escapeHtml(sip.id)}" data-next="${sip.status === 'ACTIVE' ? 'PAUSED' : 'ACTIVE'}">${sip.status === 'ACTIVE' ? 'Pause' : 'Resume'}</button>
                      </div>
                    ` : '—'}
                  </td>
                </tr>
              `).join('')}
            </tbody>
          </table>
        </div>
      `;
      body.querySelectorAll('[data-exec-sip]').forEach((b) => {
        b.onclick = async () => {
          try {
            await api.post(`/sips/${encodeURIComponent(b.dataset.execSip)}/execute`);
            toast('SIP installment executed!', 'success');
            await loadAll(); render();
          } catch (err) { toast(err.message, 'error'); }
        };
      });
      body.querySelectorAll('[data-toggle-sip]').forEach((b) => {
        b.onclick = async () => {
          try {
            await api.patch(`/sips/${encodeURIComponent(b.dataset.toggleSip)}/status`, { status: b.dataset.next });
            toast(`SIP ${b.dataset.next.toLowerCase()}.`, 'info');
            await loadAll(); render();
          } catch (err) { toast(err.message, 'error'); }
        };
      });
    } else if (activeTab === 'ipos') {
      if (!ipoData.applications.length) {
        body.innerHTML = `<div class="empty-state">No IPO applications yet. <a href="#/ipos" class="text-brand fw-600">Browse open IPOs →</a></div>`;
        return;
      }
      body.innerHTML = `
        <div class="table-wrap">
          <table class="data-table">
            <thead><tr><th>IPO</th><th class="right">Lots / Qty</th><th class="right">Bid Price</th><th class="right">Mandate</th><th>Status</th><th class="right">Action</th></tr></thead>
            <tbody>
              ${ipoData.applications.map((a) => `
                <tr>
                  <td class="fw-700">${escapeHtml(a.name)}</td>
                  <td class="right num">${a.lots} lot (${a.quantity})</td>
                  <td class="right num">${formatINR(a.bidPrice)}</td>
                  <td class="right num">${formatINR(a.blockedAmount)}</td>
                  <td><span class="badge ${a.status === 'ALLOTTED' ? 'badge-pos' : a.status === 'PENDING_ALLOTMENT' ? 'badge-amber' : 'badge-neg'}">${a.status.replace('_', ' ')}</span></td>
                  <td class="right">
                    ${a.status === 'PENDING_ALLOTMENT' ? `<button class="btn btn-soft btn-sm" data-allot="${escapeHtml(a.id)}">Simulate Allotment</button>` : '—'}
                  </td>
                </tr>
              `).join('')}
            </tbody>
          </table>
        </div>
      `;
      body.querySelectorAll('[data-allot]').forEach((b) => {
        b.onclick = async () => {
          try {
            const res = await api.post(`/ipos/applications/${encodeURIComponent(b.dataset.allot)}/allot`, {});
            toast(res.status === 'ALLOTTED' ? `Allotted ${res.allottedQty} shares of ${res.name}!` : `Not allotted. ₹${res.blockedAmount} refunded.`, res.status === 'ALLOTTED' ? 'success' : 'info');
            await loadAll(); render();
          } catch (err) { toast(err.message, 'error'); }
        };
      });
    } else if (activeTab === 'fds') {
      if (!fdData.activeFds.length) {
        body.innerHTML = `<div class="empty-state">No virtual Fixed Deposits yet. <a href="#/fixed-deposits" class="text-brand fw-600">Explore FDs →</a></div>`;
        return;
      }
      body.innerHTML = `
        <div class="table-wrap">
          <table class="data-table">
            <thead><tr><th>Issuer</th><th class="right">Principal</th><th class="right">Rate</th><th class="right">Maturity Value</th><th>Maturity Date</th><th>Status</th><th class="right">Action</th></tr></thead>
            <tbody>
              ${fdData.activeFds.map((fd) => `
                <tr>
                  <td><div class="fw-700">${escapeHtml(fd.issuer)}</div><div class="fs-xs text-muted">${escapeHtml(fd.tenureLabel)}</div></td>
                  <td class="right num">${formatINR(fd.principal)}</td>
                  <td class="right num fw-700 text-pos">${fd.interestRatePct}%</td>
                  <td class="right num fw-700">${formatINR(fd.maturityAmount)}</td>
                  <td class="fs-sm">${formatDate(fd.maturityDate)}</td>
                  <td><span class="badge ${fd.status === 'ACTIVE' ? 'badge-pos' : 'badge-neutral'}">${fd.status}</span></td>
                  <td class="right">${fd.status === 'ACTIVE' ? `<button class="btn btn-outline btn-sm" data-redeem-fd="${escapeHtml(fd.id)}">Withdraw</button>` : '—'}</td>
                </tr>
              `).join('')}
            </tbody>
          </table>
        </div>
      `;
      body.querySelectorAll('[data-redeem-fd]').forEach((b) => {
        b.onclick = async () => {
          try {
            const res = await api.post(`/fds/${encodeURIComponent(b.dataset.redeemFd)}/redeem`);
            toast(`FD withdrawn. Credited ${formatINR(res.payoutAmount)}.`, 'success');
            await loadAll(); render();
          } catch (err) { toast(err.message, 'error'); }
        };
      });
    }
  }

  render();
}
