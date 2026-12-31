import { api } from '../api.js';
import { state, emit } from '../state.js';
import { formatINR, formatPct, deltaClass, escapeHtml } from '../format.js';
import { avatarBadge, toast } from '../components/ui.js';
import { renderCategoryStrip } from '../components/navbar.js';

export async function renderGoldSilver(root) {
  root.innerHTML = `${renderCategoryStrip('GOLD')}<div class="card empty-state">Loading precious metals...</div>`;
  let metals, sgbs, portfolio;
  async function load() {
    const [all, port] = await Promise.all([
      api.get('/instruments?category=GOLD,SILVER,SGB'),
      api.get('/portfolio'),
    ]);
    metals = all.filter((i) => i.category === 'GOLD' || i.category === 'SILVER');
    sgbs = all.filter((i) => i.category === 'SGB');
    portfolio = port;
    state.portfolio = port;
  }

  try { await load(); } catch (err) {
    root.innerHTML = `${renderCategoryStrip('GOLD')}<div class="card text-neg">${escapeHtml(err.message)}</div>`;
    return;
  }

  let selectedSym = metals[0]?.symbol || 'GOLD24K';
  let side = 'BUY';
  let amount = '5000';

  function render() {
    const metal = metals.find((m) => m.symbol === selectedSym) || metals[0];
    const held = portfolio.holdings.find((h) => h.symbol === metal.symbol);
    const spread = Number(metal.fundamentals?.sellSpreadPct || 0.025);
    const gstPct = Number(metal.fundamentals?.gstPct || 3);
    const execPx = side === 'SELL' ? metal.price * (1 - spread) : metal.price;
    const amtNum = Math.max(0, Number(amount) || 0);
    const estGrams = execPx > 0 ? amtNum / execPx : 0;
    const estGst = side === 'BUY' ? amtNum * (gstPct / 100) : 0;
    const netTotal = side === 'BUY' ? amtNum + estGst : Math.max(0, amtNum);

    root.innerHTML = `
      ${renderCategoryStrip('GOLD')}
      <div class="mb-4">
        <h1 style="margin:0;font-size:24px;font-weight:800">Gold, Silver &amp; SGBs</h1>
        <p class="text-secondary mt-1">Invest in 24K 99.9% Digital Gold, 999 Digital Silver (by ₹ or grams), and RBI Sovereign Gold Bonds paying 2.5% p.a. coupon.</p>
      </div>

      <div class="split-layout">
        <div class="flex-col gap-4">
          <div class="grid grid-2">
            ${metals.map((m) => {
              const h = portfolio.holdings.find((x) => x.symbol === m.symbol);
              return `
                <div class="card card-hover ${m.symbol === selectedSym ? 'active' : ''}" style="cursor:pointer;${m.symbol === selectedSym ? 'border-color:var(--brand);box-shadow:0 0 0 2px var(--brand-soft)' : ''}" data-pick-metal="${escapeHtml(m.symbol)}" data-live-sym="${escapeHtml(m.symbol)}">
                  <div class="flex items-center justify-between mb-3">
                    <div class="flex items-center gap-3">
                      ${avatarBadge(m.category === 'GOLD' ? 'AU' : 'AG', m.color)}
                      <div>
                        <div class="fw-700">${escapeHtml(m.name)}</div>
                        <div class="fs-xs text-muted">${escapeHtml(m.fundamentals?.vaultPartner || 'Vault')}</div>
                      </div>
                    </div>
                    <span class="badge ${m.category === 'GOLD' ? 'badge-amber' : 'badge-neutral'}">${m.category}</span>
                  </div>
                  <div class="flex items-baseline justify-between">
                    <div>
                      <span class="num fw-700 fs-xl" data-price>${formatINR(m.price)}</span>
                      <span class="fs-xs text-muted">/ gram</span>
                    </div>
                    <span class="fs-sm num fw-600 ${deltaClass(m.dayChangePct)}" data-chg>${formatPct(m.dayChangePct)}</span>
                  </div>
                  <div class="flex justify-between fs-xs text-muted mt-3" style="border-top:1px solid var(--border);padding-top:10px">
                    <span>Your Vault: <strong style="color:var(--text)">${h ? h.quantity.toFixed(4) : '0.0000'} g</strong></span>
                    <span>Value: <strong style="color:var(--text)">${h ? formatINR(h.currentValue) : '₹0.00'}</strong></span>
                  </div>
                </div>
              `;
            }).join('')}
          </div>

          <div class="card">
            <h2 class="section-title mb-3">Sovereign Gold Bonds (SGB) — 2.5% Annual Interest</h2>
            <div class="grid grid-2">
              ${sgbs.map((s) => `
                <a href="#/instrument/${encodeURIComponent(s.symbol)}" class="card card-compact card-hover flex-col gap-2">
                  <div class="flex items-center justify-between">
                    <div class="fw-700">${escapeHtml(s.name)}</div>
                    <span class="badge badge-pos">2.5% p.a.</span>
                  </div>
                  <div class="fs-xs text-muted">Maturity: ${escapeHtml(s.fundamentals?.maturityDate)} · ${escapeHtml(s.fundamentals?.rating)}</div>
                  <div class="flex items-center justify-between mt-1">
                    <span class="num fw-700 fs-lg">${formatINR(s.price)}/g</span>
                    <span class="btn btn-soft btn-sm">Trade SGB</span>
                  </div>
                </a>
              `).join('')}
            </div>
          </div>
        </div>

        <!-- Sticky Gold/Silver Converter Ticket -->
        <div class="sticky-panel card card-flush">
          <div class="ticket-tabs">
            <button class="ticket-tab buy ${side === 'BUY' ? 'active' : ''}" data-gs-side="BUY">BUY ${metal.category}</button>
            <button class="ticket-tab sell ${side === 'SELL' ? 'active' : ''}" data-gs-side="SELL">SELL ${metal.category}</button>
          </div>
          <div style="padding:18px" class="flex-col gap-3">
            <div>
              <div class="field-label"><span>Amount in ₹</span><span class="text-muted">Rate: ${formatINR(execPx)}/g</span></div>
              <input type="number" id="gs-amt" class="input num fw-700 fs-lg" min="10" step="100" value="${escapeHtml(amount)}" />
              <div class="flex gap-1 wrap mt-2">
                ${['500', '1000', '5000', '10000', '25000'].map((v) => `<button type="button" class="chip-btn" data-gs-q="${v}">₹${Number(v).toLocaleString('en-IN')}</button>`).join('')}
              </div>
            </div>

            <div class="summary-box">
              <div class="summary-row"><span class="text-muted">Estimated Weight</span><span class="num fw-700" id="gs-weight">${estGrams.toFixed(4)} grams</span></div>
              ${side === 'BUY'
                ? `<div class="summary-row"><span class="text-muted">GST (${gstPct}%)</span><span class="num" id="gs-gst">${formatINR(estGst)}</span></div>`
                : `<div class="summary-row"><span class="text-muted">Sell Spread Applied</span><span class="num">${(spread * 100).toFixed(1)}%</span></div>`}
              <div class="summary-row" style="border-top:1px solid var(--border);margin-top:5px;padding-top:6px">
                <span class="fw-700">${side === 'BUY' ? 'Total Payable' : 'Est. Credit'}</span>
                <span class="num fw-700" id="gs-total">${formatINR(netTotal)}</span>
              </div>
            </div>

            <div class="flex justify-between fs-xs text-muted">
              <span>Wallet: <strong style="color:var(--text)">${formatINR(portfolio.account.cashBalance)}</strong></span>
              <span>Vault: <strong style="color:var(--text)">${held ? held.quantity.toFixed(4) : '0.0000'} g</strong></span>
            </div>

            <button class="btn ${side === 'BUY' ? 'btn-primary' : 'btn-sell'} btn-lg w-full" id="gs-submit">
              ${side === 'BUY' ? `Buy ${estGrams.toFixed(3)}g ${metal.category}` : `Sell ${estGrams.toFixed(3)}g ${metal.category}`}
            </button>
          </div>
        </div>
      </div>
    `;

    root.querySelectorAll('[data-pick-metal]').forEach((card) => {
      card.onclick = () => { selectedSym = card.dataset.pickMetal; render(); };
    });
    root.querySelectorAll('[data-gs-side]').forEach((b) => {
      b.onclick = () => { side = b.dataset.gsSide; render(); };
    });
    root.querySelectorAll('[data-gs-q]').forEach((b) => {
      b.onclick = () => { amount = b.dataset.gsQ; render(); };
    });
    root.querySelector('#gs-amt').oninput = (e) => {
      amount = e.target.value;
      const num = Math.max(0, Number(amount) || 0);
      const g = execPx > 0 ? num / execPx : 0;
      const gst = side === 'BUY' ? num * (gstPct / 100) : 0;
      const total = side === 'BUY' ? num + gst : Math.max(0, num);
      const wEl = root.querySelector('#gs-weight');
      const gEl = root.querySelector('#gs-gst');
      const tEl = root.querySelector('#gs-total');
      if (wEl) wEl.textContent = `${g.toFixed(4)} grams`;
      if (gEl) gEl.textContent = formatINR(gst);
      if (tEl) tEl.textContent = formatINR(total);
      root.querySelector('#gs-submit').textContent = `${side === 'BUY' ? 'Buy' : 'Sell'} ${g.toFixed(3)}g ${metal.category}`;
    };
    root.querySelector('#gs-submit').onclick = async () => {
      const btn = root.querySelector('#gs-submit');
      btn.disabled = true;
      try {
        const order = await api.post('/orders', {
          symbol: metal.symbol,
          side,
          orderType: 'MARKET',
          amount: Number(amount),
        });
        toast(`${side} ${order.quantity}g ${metal.category} @ ${formatINR(order.avgFillPrice)}/g`, 'success', 'Vault Order Filled');
        await load();
        emit('portfolio-updated', portfolio);
        render();
      } catch (err) {
        toast(err.message, 'error');
        btn.disabled = false;
      }
    };
  }

  render();
}
