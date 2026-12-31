import { api } from '../api.js';
import { formatINR, formatPct, deltaClass, categoryLabel, escapeHtml } from '../format.js';
import { avatarBadge, toast, openModal } from '../components/ui.js';

export async function renderWatchlist(root) {
  root.innerHTML = `<div class="card empty-state">Loading watchlists &amp; alerts...</div>`;
  let watchlists = [];
  let alerts = [];
  let activeWlId = null;

  async function load() {
    [watchlists, alerts] = await Promise.all([api.get('/watchlists'), api.get('/alerts')]);
    if (!activeWlId && watchlists.length) activeWlId = watchlists[0].id;
  }
  try { await load(); } catch (err) {
    root.innerHTML = `<div class="card text-neg">${escapeHtml(err.message)}</div>`;
    return;
  }

  function render() {
    const activeWl = watchlists.find((w) => w.id === activeWlId) || watchlists[0];
    root.innerHTML = `
      <div class="flex items-center justify-between wrap gap-3 mb-4">
        <div>
          <h1 style="margin:0;font-size:24px;font-weight:800">Watchlists &amp; Price Alerts</h1>
          <p class="text-secondary mt-1">Organize stocks, funds, ETFs, and crypto-free assets into custom lists and trigger instant alerts.</p>
        </div>
        <button class="btn btn-primary btn-sm" id="btn-new-wl">+ New Watchlist</button>
      </div>

      <div class="split-layout">
        <div class="card card-flush">
          <div style="padding:0 18px;border-bottom:1px solid var(--border)" class="tabs">
            ${watchlists.map((w) => `
              <button class="tab-btn ${w.id === activeWl?.id ? 'active' : ''}" data-wl="${escapeHtml(w.id)}">${escapeHtml(w.name)} (${w.items.length})</button>
            `).join('')}
          </div>
          ${activeWl && activeWl.items.length ? `
            <div class="table-wrap">
              <table class="data-table">
                <thead><tr><th>Instrument</th><th>Class</th><th class="right">LTP</th><th class="right">Change</th><th class="right">Actions</th></tr></thead>
                <tbody>
                  ${activeWl.items.map((it) => {
                    const inst = it.instrument;
                    return `
                      <tr class="clickable" onclick="location.hash='#/instrument/${encodeURIComponent(inst.symbol)}'" data-live-sym="${escapeHtml(inst.symbol)}">
                        <td><div class="flex items-center gap-2">${avatarBadge(inst.symbol, inst.color, 'sm')}<div><div class="fw-700">${escapeHtml(inst.name)}</div><div class="fs-xs text-muted">${escapeHtml(inst.symbol)}</div></div></div></td>
                        <td><span class="badge badge-neutral">${categoryLabel(inst.category)}</span></td>
                        <td class="right num fw-700" data-price>${formatINR(inst.price)}</td>
                        <td class="right num fw-600 ${deltaClass(inst.dayChangePct)}" data-chg>${formatPct(inst.dayChangePct)}</td>
                        <td class="right">
                          <div class="flex gap-1" style="justify-content:flex-end">
                            <a href="#/instrument/${encodeURIComponent(inst.symbol)}" class="btn btn-soft btn-sm" onclick="event.stopPropagation()">Trade</a>
                            <button class="btn btn-ghost btn-sm text-neg" data-rm-sym="${escapeHtml(inst.symbol)}" onclick="event.stopPropagation()">Remove</button>
                          </div>
                        </td>
                      </tr>
                    `;
                  }).join('')}
                </tbody>
              </table>
            </div>
          ` : `<div class="empty-state">This watchlist is empty. Open any instrument and click "Watchlist" to add it.</div>`}
        </div>

        <div class="card">
          <div class="section-header">
            <h2 class="section-title">Price Alerts (${alerts.length})</h2>
          </div>
          ${alerts.length ? alerts.map((a) => `
            <div class="flex items-center justify-between" style="padding:10px 0;border-bottom:1px solid var(--border)">
              <div>
                <div class="fw-700">${escapeHtml(a.symbol)} <span class="badge ${a.status === 'TRIGGERED' ? 'badge-pos' : 'badge-amber'}">${a.status}</span></div>
                <div class="fs-xs text-muted">${a.condition} ${formatINR(a.targetPrice)}</div>
              </div>
              <button class="btn btn-ghost btn-sm text-neg" data-del-alert="${escapeHtml(a.id)}">Delete</button>
            </div>
          `).join('') : `<div class="empty-state" style="padding:24px 8px">No active alerts yet. Set alerts from any instrument detail page.</div>`}
        </div>
      </div>
    `;

    root.querySelectorAll('[data-wl]').forEach((b) => {
      b.onclick = () => { activeWlId = b.dataset.wl; render(); };
    });
    root.querySelectorAll('[data-rm-sym]').forEach((b) => {
      b.onclick = async () => {
        try {
          await api.del(`/watchlists/${encodeURIComponent(activeWl.id)}/items/${encodeURIComponent(b.dataset.rmSym)}`);
          toast(`Removed ${b.dataset.rmSym}.`, 'info');
          await load(); render();
        } catch (err) { toast(err.message, 'error'); }
      };
    });
    root.querySelectorAll('[data-del-alert]').forEach((b) => {
      b.onclick = async () => {
        try {
          await api.del(`/alerts/${encodeURIComponent(b.dataset.delAlert)}`);
          await load(); render();
        } catch (err) { toast(err.message, 'error'); }
      };
    });
    root.querySelector('#btn-new-wl').onclick = () => {
      openModal({
        title: 'Create Watchlist',
        bodyHtml: `
          <div class="flex-col gap-3">
            <input id="wl-name" class="input" placeholder="e.g. Momentum Picks" />
            <button class="btn btn-primary w-full" id="wl-create-btn">Create</button>
          </div>
        `,
        onMount: (el, close) => {
          el.querySelector('#wl-create-btn').onclick = async () => {
            try {
              const wl = await api.post('/watchlists', { name: el.querySelector('#wl-name').value });
              activeWlId = wl.id;
              await load(); close(); render();
            } catch (err) { toast(err.message, 'error'); }
          };
        },
      });
    };
  }

  render();
}
