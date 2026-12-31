import { api } from '../api.js';
import { state, emit, setTheme } from '../state.js';
import { formatINR, escapeHtml } from '../format.js';
import { toast, downloadFile, icons } from '../components/ui.js';
import { renderNavbar, renderTickerStrip } from '../components/navbar.js';

export async function renderSettings(root) {
  root.innerHTML = `<div class="card empty-state">Loading settings...</div>`;
  let settings, portfolio;
  async function load() {
    [settings, portfolio] = await Promise.all([api.get('/settings'), api.get('/portfolio')]);
    state.portfolio = portfolio;
    state.marketStatus = settings.marketStatus;
    state.tickIntervalMs = settings.tickIntervalMs;
  }
  try { await load(); } catch (err) {
    root.innerHTML = `<div class="card text-neg">${escapeHtml(err.message)}</div>`;
    return;
  }

  function render() {
    root.innerHTML = `
      <div class="mb-4">
        <h1 style="margin:0;font-size:24px;font-weight:800">Virtual Wallet &amp; Simulator Settings</h1>
        <p class="text-secondary mt-1">Manage virtual funds, tweak the live market simulator, switch fee models, and export database snapshots.</p>
      </div>

      <div class="grid grid-2">
        <!-- Virtual Wallet -->
        <div class="card flex-col gap-4">
          <div>
            <h2 class="section-title">Virtual Cash Wallet</h2>
            <div class="num fw-700" style="font-size:30px;margin-top:4px">${formatINR(portfolio.account.cashBalance)}</div>
            <div class="fs-xs text-muted">Locked margin / IPO mandates: ${formatINR(portfolio.account.lockedMargin)}</div>
          </div>
          <div>
            <div class="field-label"><span>Add Virtual Money (Instant)</span></div>
            <div class="flex gap-2 wrap">
              <button class="btn btn-soft btn-sm" data-add="100000">+ ₹1,00,000</button>
              <button class="btn btn-soft btn-sm" data-add="500000">+ ₹5,00,000</button>
              <button class="btn btn-soft btn-sm" data-add="1000000">+ ₹10,00,000</button>
            </div>
            <div class="flex gap-2 mt-3">
              <input id="custom-deposit" type="number" class="input num" placeholder="Custom ₹ amount" value="250000" />
              <button class="btn btn-primary" id="btn-custom-dep">Add Funds</button>
            </div>
          </div>
          <div style="border-top:1px solid var(--border);padding-top:14px">
            <div class="field-label"><span>Reset Paper-Trading Account</span></div>
            <p class="fs-xs text-muted" style="margin:0 0 10px">Clears holdings, orders, SIPs, IPO bids, and FDs, and resets cash to ₹10,00,000. A backup snapshot is saved automatically.</p>
            <button class="btn btn-danger-soft btn-sm" id="btn-reset-acct">Reset Account to ₹10,00,000</button>
          </div>
        </div>

        <!-- Market Simulator -->
        <div class="card flex-col gap-4">
          <h2 class="section-title">Market Simulator Engine</h2>
          <div class="flex items-center justify-between">
            <span>Simulation Status</span>
            <button class="btn ${settings.marketStatus === 'LIVE' ? 'btn-primary' : 'btn-outline'} btn-sm" id="btn-sim-toggle">
              ${settings.marketStatus === 'LIVE' ? 'LIVE — Click to Pause' : 'PAUSED — Click to Resume'}
            </button>
          </div>
          <div>
            <div class="field-label"><span>Tick Speed Interval</span></div>
            <select id="sim-interval" class="select">
              <option value="1000" ${settings.tickIntervalMs === 1000 ? 'selected' : ''}>Fast (1 second)</option>
              <option value="3000" ${settings.tickIntervalMs === 3000 ? 'selected' : ''}>Normal (3 seconds)</option>
              <option value="5000" ${settings.tickIntervalMs === 5000 ? 'selected' : ''}>Relaxed (5 seconds)</option>
              <option value="10000" ${settings.tickIntervalMs === 10000 ? 'selected' : ''}>Slow (10 seconds)</option>
            </select>
          </div>
          <div>
            <div class="field-label"><span>Trigger Manual Market Move (Test AI Agents &amp; Limit Orders)</span></div>
            <div class="flex gap-2 wrap">
              <button class="btn btn-soft btn-sm" data-shock="BULL_RALLY">Bull Rally +2.8%</button>
              <button class="btn btn-danger-soft btn-sm" data-shock="CORRECTION">Correction -2.8%</button>
              <button class="btn btn-outline btn-sm" data-shock="STEP">Single Random Tick</button>
            </div>
          </div>
          <div style="border-top:1px solid var(--border);padding-top:14px">
            <div class="field-label"><span>Fee &amp; Brokerage Model</span></div>
            <select id="fee-model" class="select">
              ${Object.entries(settings.feeModels).map(([k, label]) => `
                <option value="${k}" ${settings.feeModel === k ? 'selected' : ''}>${escapeHtml(label)}</option>
              `).join('')}
            </select>
          </div>
        </div>

        <!-- Appearance -->
        <div class="card flex-col gap-3">
          <h2 class="section-title">Appearance</h2>
          <div class="segmented" style="align-self:flex-start">
            <button class="seg-btn ${state.theme === 'light' ? 'active' : ''}" data-theme-set="light">Crisp Light</button>
            <button class="seg-btn ${state.theme === 'dark' ? 'active' : ''}" data-theme-set="dark">Midnight Dark</button>
          </div>
          <p class="fs-xs text-muted" style="margin:0">Vridhi's clean wealth-tech design system works seamlessly in light and dark modes.</p>
        </div>

        <!-- Database Stats & Export -->
        <div class="card flex-col gap-3">
          <h2 class="section-title">Embedded Database</h2>
          <div class="summary-box fs-xs">
            <div class="summary-row"><span class="text-muted">Engine</span><span class="fw-600">${escapeHtml(settings.db.engine)}</span></div>
            <div class="summary-row"><span class="text-muted">File</span><span class="mono">${escapeHtml(settings.db.dbFile)}</span></div>
            <div class="summary-row"><span class="text-muted">Size</span><span class="num">${(settings.db.sizeBytes / 1024).toFixed(1)} KB</span></div>
            <div class="summary-row"><span class="text-muted">Instruments / Orders / Txns</span><span class="num">${settings.db.counts.instruments} / ${settings.db.counts.orders} / ${settings.db.counts.transactions}</span></div>
          </div>
          <div class="flex gap-2">
            <button class="btn btn-outline btn-sm" id="btn-export-db">${icons.download} Export Full JSON Snapshot</button>
          </div>
        </div>
      </div>
    `;

    root.querySelectorAll('[data-add]').forEach((b) => {
      b.onclick = async () => {
        try {
          await api.post('/wallet/deposit', { amount: Number(b.dataset.add) });
          toast(`Added ${formatINR(Number(b.dataset.add))} virtual cash!`, 'success');
          await load(); emit('portfolio-updated', portfolio); render();
        } catch (err) { toast(err.message, 'error'); }
      };
    });
    root.querySelector('#btn-custom-dep').onclick = async () => {
      const val = Number(root.querySelector('#custom-deposit').value);
      try {
        await api.post('/wallet/deposit', { amount: val });
        toast(`Added ${formatINR(val)} virtual cash!`, 'success');
        await load(); emit('portfolio-updated', portfolio); render();
      } catch (err) { toast(err.message, 'error'); }
    };
    root.querySelector('#btn-reset-acct').onclick = async () => {
      if (!confirm('Reset paper-trading account to fresh ₹10,00,000? (A backup snapshot is automatically created.)')) return;
      try {
        await api.post('/wallet/reset', { startingCash: 1000000 });
        toast('Account reset to ₹10,00,000.', 'info');
        await load(); emit('portfolio-updated', portfolio); render();
      } catch (err) { toast(err.message, 'error'); }
    };
    root.querySelector('#btn-sim-toggle').onclick = async () => {
      const next = settings.marketStatus === 'LIVE' ? 'PAUSED' : 'LIVE';
      await api.post('/market/control', { status: next });
      await load(); renderTickerStrip(); render();
    };
    root.querySelector('#sim-interval').onchange = async (e) => {
      await api.patch('/settings', { tickIntervalMs: Number(e.target.value) });
      toast('Tick interval updated.', 'info');
      await load();
    };
    root.querySelectorAll('[data-shock]').forEach((b) => {
      b.onclick = async () => {
        await api.post('/market/control', { action: b.dataset.shock });
        toast(`Market move applied: ${b.dataset.shock.replace('_', ' ')}`, 'info');
        await load(); render();
      };
    });
    root.querySelector('#fee-model').onchange = async (e) => {
      await api.patch('/settings', { feeModel: e.target.value });
      toast('Fee model updated.', 'success');
      await load();
    };
    root.querySelectorAll('[data-theme-set]').forEach((b) => {
      b.onclick = () => {
        setTheme(b.dataset.themeSet);
        renderNavbar();
        render();
      };
    });
    root.querySelector('#btn-export-db').onclick = async () => {
      const snap = await api.get('/settings/export');
      downloadFile(`vridhi-snapshot-${new Date().toISOString().slice(0, 10)}.json`, JSON.stringify(snap, null, 2), 'application/json');
      toast('Snapshot exported.', 'success');
    };
  }

  render();
}
