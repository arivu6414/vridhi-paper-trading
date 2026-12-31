import { api } from '../api.js';
import { state, emit } from '../state.js';
import { formatINR, formatQty, escapeHtml } from '../format.js';
import { toast } from './ui.js';

/**
 * Sticky Groww-style Order Ticket component with live dry-run preview & validation.
 */
export function mountOrderTicket(container, inst, options = {}) {
  let side = options.initialSide || 'BUY';
  let product = 'CNC';
  let orderType = 'MARKET';
  let isSipMode = false;
  let inputMode = inst.fractional ? 'AMOUNT' : 'QTY';
  let quantity = inst.lotSize > 1 ? String(inst.lotSize) : (inst.category === 'MUTUAL_FUND' ? '10' : '1');
  let amount = inst.category === 'MUTUAL_FUND' ? String(inst.fundamentals?.minLumpsum || 5000) : '10000';
  let limitPrice = String(inst.price);
  let triggerPrice = String((inst.price * 0.98).toFixed(2));
  let sipAmount = String(inst.fundamentals?.minSip || 1000);
  let sipDay = '5';
  let previewData = null;
  let previewTimer = null;

  const supportsIntraday = inst.category === 'STOCK' || inst.category === 'ETF';
  const supportsSip = ['MUTUAL_FUND', 'ETF', 'STOCK', 'GOLD', 'SILVER'].includes(inst.category);
  const supportsLimit = !['MUTUAL_FUND', 'GOLD', 'SILVER'].includes(inst.category);
  const lotSize = inst.lotSize || 1;

  function render() {
    const cash = state.portfolio?.account?.cashBalance ?? 0;
    const heldQty = inst.holding?.quantity || 0;

    container.innerHTML = `
      <div class="card card-flush">
        <div class="ticket-tabs">
          <button class="ticket-tab buy ${side === 'BUY' && !isSipMode ? 'active' : ''}" data-side="BUY">BUY</button>
          <button class="ticket-tab sell ${side === 'SELL' && !isSipMode ? 'active' : ''}" data-side="SELL">SELL</button>
        </div>
        <div style="padding:16px 18px" class="flex-col gap-3">
          ${supportsSip ? `
            <div class="segmented w-full" style="display:grid;grid-template-columns:1fr 1fr">
              <button class="seg-btn ${!isSipMode ? 'active' : ''}" data-sip-toggle="0">${side === 'BUY' ? 'One-Time' : 'Redeem / Sell'}</button>
              <button class="seg-btn ${isSipMode ? 'active' : ''}" data-sip-toggle="1">Start SIP</button>
            </div>
          ` : ''}

          ${!isSipMode ? `
            ${supportsIntraday ? `
              <div class="flex items-center justify-between gap-2">
                <div class="segmented">
                  <button class="seg-btn ${product === 'CNC' ? 'active' : ''}" data-product="CNC">Delivery</button>
                  <button class="seg-btn ${product === 'MIS' ? 'active' : ''}" data-product="MIS">Intraday</button>
                </div>
                <span class="fs-xs text-muted">${product === 'MIS' ? '5x virtual margin' : 'CNC'}</span>
              </div>
            ` : ''}

            ${supportsLimit ? `
              <div>
                <div class="field-label"><span>Order Type</span></div>
                <select class="select" id="ot-type">
                  <option value="MARKET" ${orderType === 'MARKET' ? 'selected' : ''}>Market (Instant Fill)</option>
                  <option value="LIMIT" ${orderType === 'LIMIT' ? 'selected' : ''}>Limit Order</option>
                  <option value="STOP_LOSS" ${orderType === 'STOP_LOSS' ? 'selected' : ''}>Stop Loss (SL)</option>
                </select>
              </div>
            ` : ''}

            <div>
              <div class="field-label">
                <span>${inputMode === 'AMOUNT' ? 'Investment Amount (₹)' : `Quantity ${lotSize > 1 ? `(Lot: ${lotSize})` : ''}`}</span>
                <button type="button" class="btn-ghost fs-xs fw-600 text-brand" style="border:none;padding:0" id="ot-mode-switch">
                  Switch to ${inputMode === 'AMOUNT' ? 'Qty' : '₹ Amount'}
                </button>
              </div>
              <input type="number" step="${inputMode === 'AMOUNT' ? '100' : (inst.fractional ? '0.01' : lotSize)}" min="0" class="input num fw-600" id="ot-size-input" value="${inputMode === 'AMOUNT' ? escapeHtml(amount) : escapeHtml(quantity)}" />
              <div class="flex gap-1 wrap mt-2">
                ${inputMode === 'AMOUNT'
                  ? ['1000', '5000', '10000', '25000', '50000'].map((v) => `<button type="button" class="chip-btn" data-quick-amt="${v}">₹${Number(v).toLocaleString('en-IN')}</button>`).join('')
                  : (lotSize > 1
                      ? [1, 2, 4, 5].map((m) => `<button type="button" class="chip-btn" data-quick-qty="${m * lotSize}">${m} Lot</button>`).join('')
                      : ['1', '5', '10', '25', '50'].map((q) => `<button type="button" class="chip-btn" data-quick-qty="${q}">${q}</button>`).join('')
                    ) + (side === 'SELL' && heldQty > 0 ? `<button type="button" class="chip-btn" data-quick-qty="${heldQty}">MAX (${formatQty(heldQty, inst.fractional)})</button>` : '')
                }
              </div>
            </div>

            ${orderType === 'LIMIT' ? `
              <div>
                <div class="field-label"><span>Limit Price (₹)</span><span class="text-muted">LTP ₹${inst.price}</span></div>
                <input type="number" step="0.05" class="input num fw-600" id="ot-limit" value="${escapeHtml(limitPrice)}" />
              </div>
            ` : ''}

            ${orderType === 'STOP_LOSS' ? `
              <div>
                <div class="field-label"><span>Trigger Price (₹)</span><span class="text-muted">LTP ₹${inst.price}</span></div>
                <input type="number" step="0.05" class="input num fw-600" id="ot-trigger" value="${escapeHtml(triggerPrice)}" />
              </div>
            ` : ''}

            <div class="summary-box" id="ot-summary">
              <div class="summary-row"><span class="text-muted">Calculating preview...</span></div>
            </div>

            <div class="flex justify-between fs-xs text-muted">
              <span>Available Cash: <strong class="num" style="color:var(--text)">${formatINR(cash)}</strong></span>
              ${heldQty > 0 ? `<span>Held: <strong class="num" style="color:var(--text)">${formatQty(heldQty, inst.fractional)}</strong></span>` : ''}
            </div>

            <button class="btn ${side === 'BUY' ? 'btn-primary' : 'btn-sell'} btn-lg w-full" id="ot-submit-btn">
              ${side === 'BUY' ? `BUY ${escapeHtml(inst.shortName || inst.symbol)}` : `SELL ${escapeHtml(inst.shortName || inst.symbol)}`}
            </button>
          ` : `
            <div>
              <div class="field-label"><span>Monthly SIP Amount (₹)</span><span class="text-muted">Min ₹${inst.fundamentals?.minSip || 100}</span></div>
              <input type="number" step="100" min="${inst.fundamentals?.minSip || 100}" class="input num fw-600" id="ot-sip-amt" value="${escapeHtml(sipAmount)}" />
              <div class="flex gap-1 wrap mt-2">
                ${['500', '1000', '2500', '5000', '10000'].map((v) => `<button type="button" class="chip-btn" data-quick-sip="${v}">₹${Number(v).toLocaleString('en-IN')}</button>`).join('')}
              </div>
            </div>
            <div>
              <div class="field-label"><span>Monthly Deduction Date</span></div>
              <select class="select" id="ot-sip-day">
                ${[1, 5, 10, 15, 20, 25].map((d) => `<option value="${d}" ${String(d) === sipDay ? 'selected' : ''}>${d}th of every month</option>`).join('')}
              </select>
            </div>
            <div class="summary-box fs-sm text-secondary">
              Starts a recurring virtual SIP in <strong>${escapeHtml(inst.shortName || inst.symbol)}</strong>. You can trigger installments anytime from your Portfolio Dashboard.
            </div>
            <button class="btn btn-primary btn-lg w-full" id="ot-sip-submit">Start Virtual SIP</button>
          `}
        </div>
      </div>
    `;

    bindEvents();
    if (!isSipMode) schedulePreview();
  }

  function buildPayload() {
    const p = {
      symbol: inst.symbol,
      side,
      product,
      orderType,
    };
    if (inputMode === 'AMOUNT') p.amount = Number(amount);
    else p.quantity = Number(quantity);
    if (orderType === 'LIMIT') p.limitPrice = Number(limitPrice);
    if (orderType === 'STOP_LOSS') p.triggerPrice = Number(triggerPrice);
    return p;
  }

  function schedulePreview() {
    clearTimeout(previewTimer);
    previewTimer = setTimeout(async () => {
      const box = container.querySelector('#ot-summary');
      const btn = container.querySelector('#ot-submit-btn');
      if (!box) return;
      try {
        const data = await api.post('/orders/preview', buildPayload());
        previewData = data;
        const primaryVal = side === 'BUY' ? data.netPayable : data.netReceivable;
        box.innerHTML = `
          <div class="summary-row"><span class="text-muted">Order Value (${formatQty(data.quantity, inst.fractional)} units)</span><span class="num fw-600">${formatINR(data.grossValue)}</span></div>
          ${data.requiredMargin !== data.grossValue ? `<div class="summary-row"><span class="text-muted">Margin Required</span><span class="num fw-600">${formatINR(data.requiredMargin)}</span></div>` : ''}
          <div class="summary-row"><span class="text-muted">Est. Charges &amp; Taxes</span><span class="num">${formatINR(data.charges.total)}</span></div>
          <div class="summary-row" style="border-top:1px solid var(--border);margin-top:5px;padding-top:6px">
            <span class="fw-700">${side === 'BUY' ? 'Total Payable' : 'Est. Receivable'}</span>
            <span class="num fw-700">${formatINR(primaryVal)}</span>
          </div>
          ${!data.canExecute && data.blocker ? `<div class="fs-xs text-neg fw-600 mt-2">${escapeHtml(data.blocker)}</div>` : ''}
        `;
        if (btn) btn.disabled = !data.canExecute;
      } catch (err) {
        box.innerHTML = `<div class="fs-xs text-neg fw-600">${escapeHtml(err.message)}</div>`;
        if (btn) btn.disabled = true;
      }
    }, 150);
  }

  function bindEvents() {
    container.querySelectorAll('[data-side]').forEach((b) => {
      b.onclick = () => {
        side = b.dataset.side;
        isSipMode = false;
        render();
      };
    });
    container.querySelectorAll('[data-sip-toggle]').forEach((b) => {
      b.onclick = () => {
        isSipMode = b.dataset.sipToggle === '1';
        if (isSipMode) side = 'BUY';
        render();
      };
    });
    container.querySelectorAll('[data-product]').forEach((b) => {
      b.onclick = () => { product = b.dataset.product; render(); };
    });
    const otType = container.querySelector('#ot-type');
    if (otType) otType.onchange = () => { orderType = otType.value; render(); };

    const modeSwitch = container.querySelector('#ot-mode-switch');
    if (modeSwitch) modeSwitch.onclick = () => { inputMode = inputMode === 'AMOUNT' ? 'QTY' : 'AMOUNT'; render(); };

    const sizeInput = container.querySelector('#ot-size-input');
    if (sizeInput) {
      sizeInput.oninput = () => {
        if (inputMode === 'AMOUNT') amount = sizeInput.value;
        else quantity = sizeInput.value;
        schedulePreview();
      };
    }
    container.querySelectorAll('[data-quick-amt]').forEach((b) => {
      b.onclick = () => { amount = b.dataset.quickAmt; render(); };
    });
    container.querySelectorAll('[data-quick-qty]').forEach((b) => {
      b.onclick = () => { quantity = b.dataset.quickQty; render(); };
    });
    const limitIn = container.querySelector('#ot-limit');
    if (limitIn) limitIn.oninput = () => { limitPrice = limitIn.value; schedulePreview(); };
    const trigIn = container.querySelector('#ot-trigger');
    if (trigIn) trigIn.oninput = () => { triggerPrice = trigIn.value; schedulePreview(); };

    const submitBtn = container.querySelector('#ot-submit-btn');
    if (submitBtn) {
      submitBtn.onclick = async () => {
        submitBtn.disabled = true;
        submitBtn.textContent = 'Placing order...';
        try {
          const order = await api.post('/orders', buildPayload());
          const msg = order.status === 'FILLED'
            ? `${order.side} ${formatQty(order.quantity, inst.fractional)} ${order.symbol} filled @ ${formatINR(order.avgFillPrice)}`
            : `${order.orderType} order placed @ ${formatINR(order.limitPrice || order.triggerPrice)} (pending match)`;
          toast(msg, 'success', order.status === 'FILLED' ? 'Order Executed' : 'Order Placed');
          state.portfolio = await api.get('/portfolio');
          emit('portfolio-updated', state.portfolio);
          if (options.onOrderComplete) options.onOrderComplete(order);
          render();
        } catch (err) {
          toast(err.message, 'error', 'Order Failed');
          submitBtn.disabled = false;
          submitBtn.textContent = `${side} ${inst.shortName || inst.symbol}`;
        }
      };
    }

    const sipAmtIn = container.querySelector('#ot-sip-amt');
    if (sipAmtIn) sipAmtIn.oninput = () => { sipAmount = sipAmtIn.value; };
    const sipDayIn = container.querySelector('#ot-sip-day');
    if (sipDayIn) sipDayIn.onchange = () => { sipDay = sipDayIn.value; };
    container.querySelectorAll('[data-quick-sip]').forEach((b) => {
      b.onclick = () => { sipAmount = b.dataset.quickSip; render(); };
    });
    const sipSubmit = container.querySelector('#ot-sip-submit');
    if (sipSubmit) {
      sipSubmit.onclick = async () => {
        sipSubmit.disabled = true;
        try {
          const sip = await api.post('/sips', {
            symbol: inst.symbol,
            amount: Number(sipAmount),
            frequency: 'MONTHLY',
            dayOfMonth: Number(sipDay),
          });
          toast(`Monthly SIP of ${formatINR(sip.amount)} created for ${inst.shortName || inst.symbol}.`, 'success', 'SIP Started');
          if (options.onOrderComplete) options.onOrderComplete(sip);
        } catch (err) {
          toast(err.message, 'error');
        } finally {
          sipSubmit.disabled = false;
        }
      };
    }
  }

  render();
  return { refreshPreview: () => !isSipMode && schedulePreview() };
}
