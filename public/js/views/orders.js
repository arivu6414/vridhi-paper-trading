import { api } from '../api.js';
import { formatINR, formatDateTime, formatQty, categoryLabel, escapeHtml } from '../format.js';
import { toast, openModal, downloadFile, icons } from '../components/ui.js';

export async function renderOrders(root) {
  root.innerHTML = `<div class="card empty-state">Loading orders &amp; transactions...</div>`;
  let activeTab = 'orders';
  let statusFilter = 'ALL';
  let sourceFilter = 'ALL';
  let orders = [];
  let txns = [];

  async function load() {
    [orders, txns] = await Promise.all([api.get('/orders'), api.get('/transactions')]);
  }
  try { await load(); } catch (err) {
    root.innerHTML = `<div class="card text-neg">${escapeHtml(err.message)}</div>`;
    return;
  }

  function exportCsv() {
    if (activeTab === 'ledger') {
      const header = 'ID,Date,Type,Symbol,Direction,Amount,BalanceAfter,Source,Description';
      const rows = txns.map((t) => [t.id, t.createdAt, t.type, t.symbol || '', t.direction, t.amount, t.balanceAfter, t.source, `"${String(t.description || '').replace(/"/g, '""')}"`].join(','));
      downloadFile('vridhi-ledger.csv', [header, ...rows].join('\n'), 'text/csv;charset=utf-8');
    } else {
      const header = 'OrderID,Date,Symbol,Side,Type,Product,Qty,FillPrice,Charges,NetAmount,Status,Source,Agent';
      const rows = orders.map((o) => [o.id, o.createdAt, o.symbol, o.side, o.orderType, o.product, o.quantity, o.avgFillPrice || o.limitPrice || '', o.charges?.total || 0, o.netAmount, o.status, o.source, o.agentName || ''].join(','));
      downloadFile('vridhi-orders.csv', [header, ...rows].join('\n'), 'text/csv;charset=utf-8');
    }
    toast('CSV exported.', 'success');
  }

  function render() {
    const filteredOrders = orders.filter((o) =>
      (statusFilter === 'ALL' || o.status === statusFilter) &&
      (sourceFilter === 'ALL' || o.source === sourceFilter)
    );
    const filteredTxns = txns.filter((t) => sourceFilter === 'ALL' || t.source === sourceFilter);

    root.innerHTML = `
      <div class="flex items-center justify-between wrap gap-3 mb-4">
        <div>
          <h1 style="margin:0;font-size:24px;font-weight:800">Orders &amp; Transaction History</h1>
          <p class="text-secondary mt-1">Track every executed fill, pending limit/SL order, SIP installment, IPO mandate, and AI agent trade.</p>
        </div>
        <button class="btn btn-outline btn-sm" id="btn-export-csv">${icons.download} Export CSV</button>
      </div>

      <div class="card card-flush">
        <div class="flex items-center justify-between wrap gap-3" style="padding:0 18px;border-bottom:1px solid var(--border)">
          <div class="tabs" style="border-bottom:none">
            <button class="tab-btn ${activeTab === 'orders' ? 'active' : ''}" data-otab="orders">Orders (${orders.length})</button>
            <button class="tab-btn ${activeTab === 'ledger' ? 'active' : ''}" data-otab="ledger">Cash Ledger (${txns.length})</button>
          </div>
          <div class="flex gap-2 wrap" style="padding:8px 0">
            ${activeTab === 'orders' ? `
              <select id="f-status" class="select" style="width:135px;padding:6px 10px">
                <option value="ALL" ${statusFilter === 'ALL' ? 'selected' : ''}>All Status</option>
                <option value="FILLED" ${statusFilter === 'FILLED' ? 'selected' : ''}>Filled</option>
                <option value="OPEN" ${statusFilter === 'OPEN' ? 'selected' : ''}>Open</option>
                <option value="CANCELLED" ${statusFilter === 'CANCELLED' ? 'selected' : ''}>Cancelled</option>
              </select>
            ` : ''}
            <select id="f-source" class="select" style="width:140px;padding:6px 10px">
              <option value="ALL" ${sourceFilter === 'ALL' ? 'selected' : ''}>All Sources</option>
              <option value="WEB_UI" ${sourceFilter === 'WEB_UI' ? 'selected' : ''}>Web UI</option>
              <option value="AI_AGENT" ${sourceFilter === 'AI_AGENT' ? 'selected' : ''}>AI Agent</option>
              <option value="SIP" ${sourceFilter === 'SIP' ? 'selected' : ''}>SIP</option>
            </select>
          </div>
        </div>

        <div class="table-wrap">
          ${activeTab === 'orders' ? (filteredOrders.length ? `
            <table class="data-table">
              <thead><tr><th>Time</th><th>Instrument</th><th>Side / Type</th><th class="right">Qty</th><th class="right">Price</th><th class="right">Charges</th><th class="right">Net Amt</th><th>Status</th><th>Source</th><th class="right">Action</th></tr></thead>
              <tbody>
                ${filteredOrders.map((o) => `
                  <tr>
                    <td class="fs-xs text-muted">${formatDateTime(o.createdAt)}</td>
                    <td><div class="fw-700">${escapeHtml(o.symbol)}</div><div class="fs-xs text-muted">${categoryLabel(o.category)} · ${o.product}</div></td>
                    <td><span class="badge ${o.side === 'BUY' ? 'badge-pos' : 'badge-neg'}">${o.side}</span> <span class="badge badge-neutral">${o.orderType}</span></td>
                    <td class="right num">${formatQty(o.quantity, true)}</td>
                    <td class="right num fw-600">${formatINR(o.avgFillPrice ?? o.limitPrice ?? o.triggerPrice ?? 0)}</td>
                    <td class="right num fs-xs">${formatINR(o.charges?.total || 0)}</td>
                    <td class="right num fw-700">${formatINR(o.netAmount)}</td>
                    <td><span class="badge ${o.status === 'FILLED' ? 'badge-pos' : o.status === 'OPEN' ? 'badge-amber' : 'badge-neutral'}">${o.status}</span></td>
                    <td>${o.source === 'AI_AGENT' ? `<span class="badge badge-purple">${escapeHtml(o.agentName || 'AI Agent')}</span>` : `<span class="badge badge-neutral">${escapeHtml(o.source)}</span>`}</td>
                    <td class="right">
                      <div class="flex gap-1" style="justify-content:flex-end">
                        <button class="btn btn-ghost btn-sm" data-receipt="${escapeHtml(o.id)}">Receipt</button>
                        ${o.status === 'OPEN' ? `<button class="btn btn-danger-soft btn-sm" data-cancel="${escapeHtml(o.id)}">Cancel</button>` : ''}
                      </div>
                    </td>
                  </tr>
                `).join('')}
              </tbody>
            </table>
          ` : `<div class="empty-state">No orders match filters.</div>`)
          : (filteredTxns.length ? `
            <table class="data-table">
              <thead><tr><th>Time</th><th>Type</th><th>Description</th><th>Source</th><th class="right">Amount</th><th class="right">Balance After</th></tr></thead>
              <tbody>
                ${filteredTxns.map((t) => `
                  <tr>
                    <td class="fs-xs text-muted">${formatDateTime(t.createdAt)}</td>
                    <td><span class="badge badge-neutral">${escapeHtml(t.type)}</span></td>
                    <td class="fs-sm">${escapeHtml(t.description)}</td>
                    <td>${t.source === 'AI_AGENT' ? `<span class="badge badge-purple">${escapeHtml(t.agentName || 'AI Agent')}</span>` : `<span class="badge badge-neutral">${escapeHtml(t.source)}</span>`}</td>
                    <td class="right num fw-700 ${t.direction === 'CREDIT' ? 'text-pos' : t.direction === 'DEBIT' ? 'text-neg' : ''}">${t.direction === 'CREDIT' ? '+' : t.direction === 'DEBIT' ? '-' : ''}${formatINR(t.amount)}</td>
                    <td class="right num">${formatINR(t.balanceAfter)}</td>
                  </tr>
                `).join('')}
              </tbody>
            </table>
          ` : `<div class="empty-state">No ledger entries.</div>`)}
        </div>
      </div>
    `;

    root.querySelector('#btn-export-csv').onclick = exportCsv;
    root.querySelectorAll('[data-otab]').forEach((b) => {
      b.onclick = () => { activeTab = b.dataset.otab; render(); };
    });
    const fs = root.querySelector('#f-status');
    if (fs) fs.onchange = () => { statusFilter = fs.value; render(); };
    root.querySelector('#f-source').onchange = (e) => { sourceFilter = e.target.value; render(); };

    root.querySelectorAll('[data-cancel]').forEach((b) => {
      b.onclick = async () => {
        try {
          await api.del(`/orders/${encodeURIComponent(b.dataset.cancel)}`);
          toast('Order cancelled.', 'info');
          await load(); render();
        } catch (err) { toast(err.message, 'error'); }
      };
    });

    root.querySelectorAll('[data-receipt]').forEach((b) => {
      b.onclick = () => {
        const o = orders.find((x) => x.id === b.dataset.receipt);
        if (!o) return;
        const c = o.charges || {};
        openModal({
          title: `Order Receipt — ${o.symbol}`,
          bodyHtml: `
            <div class="flex-col gap-3">
              <div class="summary-box">
                <div class="summary-row"><span class="text-muted">Order ID</span><span class="mono fs-xs">${escapeHtml(o.id)}</span></div>
                <div class="summary-row"><span class="text-muted">Status</span><span class="fw-700">${o.status}</span></div>
                <div class="summary-row"><span class="text-muted">Side / Product / Type</span><span>${o.side} · ${o.product} · ${o.orderType}</span></div>
                <div class="summary-row"><span class="text-muted">Quantity</span><span class="num fw-600">${o.quantity}</span></div>
                <div class="summary-row"><span class="text-muted">Execution Price</span><span class="num fw-600">${formatINR(o.avgFillPrice ?? o.limitPrice ?? 0)}</span></div>
                <div class="summary-row"><span class="text-muted">Source</span><span>${escapeHtml(o.source)}${o.agentName ? ` (${escapeHtml(o.agentName)})` : ''}</span></div>
                ${o.idempotencyKey ? `<div class="summary-row"><span class="text-muted">Idempotency Key</span><span class="mono fs-xs">${escapeHtml(o.idempotencyKey)}</span></div>` : ''}
                ${o.notes ? `<div class="summary-row"><span class="text-muted">Agent Notes</span><span class="fs-xs">${escapeHtml(o.notes)}</span></div>` : ''}
              </div>
              <div class="summary-box">
                <div class="fs-xs fw-700 text-muted mb-2">CHARGES BREAKDOWN</div>
                <div class="summary-row"><span>Brokerage</span><span class="num">${formatINR(c.brokerage || 0)}</span></div>
                <div class="summary-row"><span>STT</span><span class="num">${formatINR(c.stt || 0)}</span></div>
                <div class="summary-row"><span>Exchange Txn + SEBI</span><span class="num">${formatINR((c.exchangeTxn || 0) + (c.sebi || 0))}</span></div>
                <div class="summary-row"><span>Stamp Duty</span><span class="num">${formatINR(c.stampDuty || 0)}</span></div>
                <div class="summary-row"><span>GST</span><span class="num">${formatINR(c.gst || 0)}</span></div>
                <div class="summary-row" style="border-top:1px solid var(--border);padding-top:6px;margin-top:4px"><span class="fw-700">Total Charges</span><span class="num fw-700">${formatINR(c.total || 0)}</span></div>
              </div>
            </div>
          `,
        });
      };
    });
  }

  render();
}
