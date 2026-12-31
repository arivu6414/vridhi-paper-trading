import { api } from '../api.js';
import { formatINR, formatPct, deltaClass, escapeHtml } from '../format.js';
import { renderCategoryStrip } from '../components/navbar.js';

export async function renderFno(root) {
  root.innerHTML = `${renderCategoryStrip('FNO')}<div class="card empty-state">Loading F&amp;O contracts...</div>`;
  let items = [];
  try {
    items = await api.get('/instruments?category=FNO');
  } catch (err) {
    root.innerHTML = `${renderCategoryStrip('FNO')}<div class="card text-neg">${escapeHtml(err.message)}</div>`;
    return;
  }

  const futures = items.filter((i) => i.fundamentals?.contractType === 'FUTURE');
  const options = items.filter((i) => i.fundamentals?.contractType !== 'FUTURE');

  root.innerHTML = `
    ${renderCategoryStrip('FNO')}
    <div class="mb-4">
      <div class="flex items-center gap-2">
        <h1 style="margin:0;font-size:24px;font-weight:800">Futures &amp; Options (F&amp;O)</h1>
        <span class="badge badge-purple">Paper Margin Engine</span>
      </div>
      <p class="text-secondary mt-1">Trade simulated index &amp; stock Futures and Call/Put Options with lot-size validation, OI, IV, Delta, and virtual margin blocking.</p>
    </div>

    <div class="card card-flush mb-5">
      <div style="padding:14px 18px;border-bottom:1px solid var(--border)"><h2 class="section-title">Index Futures</h2></div>
      <div class="table-wrap">
        <table class="data-table">
          <thead><tr><th>Contract</th><th>Expiry</th><th class="right">Lot Size</th><th class="right">OI</th><th class="right">IV</th><th class="right">LTP</th><th class="right">Action</th></tr></thead>
          <tbody>
            ${futures.map((c) => `
              <tr class="clickable" onclick="location.hash='#/instrument/${encodeURIComponent(c.symbol)}'" data-live-sym="${escapeHtml(c.symbol)}">
                <td><div class="fw-700">${escapeHtml(c.name)}</div><div class="fs-xs text-muted">${escapeHtml(c.symbol)} · ~${Math.round((c.fundamentals.marginPct || 0.15) * 100)}% margin</div></td>
                <td class="fs-sm">${escapeHtml(c.fundamentals.expiry)}</td>
                <td class="right num">${c.lotSize}</td>
                <td class="right num">${(c.fundamentals.oi / 100000).toFixed(1)}L</td>
                <td class="right num">${c.fundamentals.iv}%</td>
                <td class="right"><div class="num fw-700" data-price>${formatINR(c.price)}</div><div class="fs-xs num ${deltaClass(c.dayChangePct)}" data-chg>${formatPct(c.dayChangePct)}</div></td>
                <td class="right"><a href="#/instrument/${encodeURIComponent(c.symbol)}" class="btn btn-soft btn-sm" onclick="event.stopPropagation()">Trade</a></td>
              </tr>
            `).join('')}
          </tbody>
        </table>
      </div>
    </div>

    <div class="card card-flush">
      <div style="padding:14px 18px;border-bottom:1px solid var(--border)"><h2 class="section-title">Active Options Contracts (Calls &amp; Puts)</h2></div>
      <div class="table-wrap">
        <table class="data-table">
          <thead><tr><th>Contract</th><th>Type</th><th class="right">Strike</th><th class="right">Lot</th><th class="right">OI</th><th class="right">IV / Delta</th><th class="right">Premium</th><th class="right">Action</th></tr></thead>
          <tbody>
            ${options.map((c) => `
              <tr class="clickable" onclick="location.hash='#/instrument/${encodeURIComponent(c.symbol)}'" data-live-sym="${escapeHtml(c.symbol)}">
                <td><div class="fw-700">${escapeHtml(c.name)}</div><div class="fs-xs text-muted">${escapeHtml(c.fundamentals.expiry)}</div></td>
                <td><span class="badge ${c.fundamentals.contractType === 'CE' ? 'badge-pos' : 'badge-neg'}">${c.fundamentals.contractType === 'CE' ? 'CALL (CE)' : 'PUT (PE)'}</span></td>
                <td class="right num fw-600">${c.fundamentals.strike}</td>
                <td class="right num">${c.lotSize}</td>
                <td class="right num">${(c.fundamentals.oi / 100000).toFixed(1)}L</td>
                <td class="right num fs-xs">${c.fundamentals.iv}% / Δ${c.fundamentals.delta}</td>
                <td class="right"><div class="num fw-700" data-price>${formatINR(c.price)}</div><div class="fs-xs num ${deltaClass(c.dayChangePct)}" data-chg>${formatPct(c.dayChangePct)}</div></td>
                <td class="right"><a href="#/instrument/${encodeURIComponent(c.symbol)}" class="btn btn-soft btn-sm" onclick="event.stopPropagation()">Trade</a></td>
              </tr>
            `).join('')}
          </tbody>
        </table>
      </div>
    </div>
  `;
}
