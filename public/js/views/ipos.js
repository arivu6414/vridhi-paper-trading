import { api } from '../api.js';
import { state, emit } from '../state.js';
import { formatINR, formatCr, escapeHtml } from '../format.js';
import { avatarBadge, toast, openModal } from '../components/ui.js';
import { renderCategoryStrip } from '../components/navbar.js';

export async function renderIpos(root) {
  root.innerHTML = `${renderCategoryStrip('IPO')}<div class="card empty-state">Loading IPO Center...</div>`;
  let activeTab = 'OPEN';
  let data;
  async function load() {
    data = await api.get('/ipos');
  }
  try { await load(); } catch (err) {
    root.innerHTML = `${renderCategoryStrip('IPO')}<div class="card text-neg">${escapeHtml(err.message)}</div>`;
    return;
  }

  function render() {
    const filtered = data.ipos.filter((i) => activeTab === 'ALL' || i.fundamentals?.ipoStatus === activeTab);

    root.innerHTML = `
      ${renderCategoryStrip('IPO')}
      <div class="mb-4">
        <h1 style="margin:0;font-size:24px;font-weight:800">IPO Center</h1>
        <p class="text-secondary mt-1">Apply for Open Mainboard IPOs with virtual UPI mandate blocking, then simulate allotment or refund instantly.</p>
      </div>

      <div class="tabs mb-4">
        ${['OPEN', 'UPCOMING', 'LISTED', 'ALL'].map((t) => `
          <button class="tab-btn ${activeTab === t ? 'active' : ''}" data-ipotab="${t}">
            ${t === 'ALL' ? 'All IPOs' : t.charAt(0) + t.slice(1).toLowerCase()}
          </button>
        `).join('')}
      </div>

      <div class="grid grid-2 mb-6">
        ${filtered.map((ipo) => {
          const f = ipo.fundamentals || {};
          const applied = data.applications.find((a) => a.symbol === ipo.symbol && a.status === 'PENDING_ALLOTMENT');
          return `
            <div class="card flex-col gap-3">
              <div class="flex items-start justify-between gap-2">
                <div class="flex items-center gap-3">
                  ${avatarBadge(ipo.symbol, ipo.color)}
                  <div>
                    <div class="fw-700 fs-md">${escapeHtml(ipo.name)}</div>
                    <div class="fs-xs text-muted">${escapeHtml(ipo.sector)} · Issue ${formatCr(f.issueSizeCr)}</div>
                  </div>
                </div>
                <span class="badge ${f.ipoStatus === 'OPEN' ? 'badge-pos' : f.ipoStatus === 'UPCOMING' ? 'badge-blue' : 'badge-neutral'}">${f.ipoStatus}</span>
              </div>

              <p class="fs-sm text-secondary" style="margin:0">${escapeHtml(ipo.about)}</p>

              <div class="grid grid-4" style="gap:8px;background:var(--bg-subtle);padding:10px 12px;border-radius:10px">
                <div><div class="fs-xs text-muted">Price Band</div><div class="num fw-700 fs-sm">₹${f.priceBandLow}–₹${f.priceBandHigh}</div></div>
                <div><div class="fs-xs text-muted">Min Invest</div><div class="num fw-700 fs-sm">${formatINR(f.minInvestment, 0)}</div></div>
                <div><div class="fs-xs text-muted">Est. GMP</div><div class="num fw-700 fs-sm text-pos">+₹${f.gmp} (${f.gmpPct}%)</div></div>
                <div><div class="fs-xs text-muted">Subscribed</div><div class="num fw-700 fs-sm">${f.subscriptionX}x</div></div>
              </div>

              <div class="flex items-center justify-between">
                <span class="fs-xs text-muted">${f.openDate} → ${f.closeDate} · Lists ${f.listingDate}</span>
                ${f.ipoStatus === 'OPEN'
                  ? (applied
                      ? `<span class="badge badge-amber">Bid Pending</span>`
                      : `<button class="btn btn-primary btn-sm" data-apply="${escapeHtml(ipo.symbol)}">Apply Now</button>`)
                  : f.ipoStatus === 'LISTED' && f.listingPrice
                    ? `<span class="badge badge-pos">Listed @ ₹${f.listingPrice}</span>`
                    : `<span class="badge badge-neutral">Opens ${f.openDate}</span>`
                }
              </div>
            </div>
          `;
        }).join('')}
      </div>

      ${data.applications.length ? `
        <div class="card card-flush">
          <div style="padding:16px 18px;border-bottom:1px solid var(--border)"><h2 class="section-title">Your IPO Applications</h2></div>
          <div class="table-wrap">
            <table class="data-table">
              <thead><tr><th>IPO</th><th class="right">Lots / Qty</th><th class="right">Bid Price</th><th class="right">Blocked Mandate</th><th>Status</th><th class="right">Action</th></tr></thead>
              <tbody>
                ${data.applications.map((a) => `
                  <tr>
                    <td class="fw-700">${escapeHtml(a.name)}</td>
                    <td class="right num">${a.lots} lot (${a.quantity})</td>
                    <td class="right num">${formatINR(a.bidPrice)}</td>
                    <td class="right num fw-600">${formatINR(a.blockedAmount)}</td>
                    <td><span class="badge ${a.status === 'ALLOTTED' ? 'badge-pos' : a.status === 'PENDING_ALLOTMENT' ? 'badge-amber' : 'badge-neg'}">${a.status.replace('_', ' ')}</span></td>
                    <td class="right">
                      ${a.status === 'PENDING_ALLOTMENT' ? `
                        <div class="flex gap-1" style="justify-content:flex-end">
                          <button class="btn btn-soft btn-sm" data-sim-allot="${escapeHtml(a.id)}">Simulate Allotment</button>
                        </div>` : '—'}
                    </td>
                  </tr>
                `).join('')}
              </tbody>
            </table>
          </div>
        </div>
      ` : ''}
    `;

    root.querySelectorAll('[data-ipotab]').forEach((b) => {
      b.onclick = () => { activeTab = b.dataset.ipotab; render(); };
    });

    root.querySelectorAll('[data-apply]').forEach((b) => {
      b.onclick = () => {
        const ipo = data.ipos.find((x) => x.symbol === b.dataset.apply);
        if (!ipo) return;
        const f = ipo.fundamentals;
        openModal({
          title: `Apply: ${ipo.name}`,
          bodyHtml: `
            <div class="flex-col gap-3">
              <div class="summary-box fs-sm">
                <div class="summary-row"><span class="text-muted">Price Band</span><span class="num fw-600">₹${f.priceBandLow} – ₹${f.priceBandHigh}</span></div>
                <div class="summary-row"><span class="text-muted">Lot Size</span><span class="num fw-600">${f.lotSize} shares</span></div>
              </div>
              <div>
                <div class="field-label"><span>Number of Lots (1–13)</span></div>
                <input id="ipo-lots" type="number" min="1" max="13" value="1" class="input num fw-700" />
              </div>
              <div>
                <div class="field-label"><span>Bid Price (Cut-off ₹${f.priceBandHigh})</span></div>
                <input id="ipo-px" type="number" min="${f.priceBandLow}" max="${f.priceBandHigh}" value="${f.priceBandHigh}" class="input num fw-700" />
              </div>
              <div>
                <div class="field-label"><span>Simulated UPI Mandate ID</span></div>
                <input id="ipo-upi" class="input" value="paper@vridhi" />
              </div>
              <div class="summary-box">
                <div class="summary-row"><span class="fw-700">Virtual Mandate Block</span><span class="num fw-700" id="ipo-total">${formatINR(f.lotSize * f.priceBandHigh)}</span></div>
              </div>
              <button class="btn btn-primary btn-lg w-full" id="ipo-confirm">Submit Paper IPO Bid</button>
            </div>
          `,
          onMount: (el, close) => {
            const recalc = () => {
              const l = Math.max(1, Number(el.querySelector('#ipo-lots').value) || 1);
              const p = Number(el.querySelector('#ipo-px').value) || f.priceBandHigh;
              el.querySelector('#ipo-total').textContent = formatINR(l * f.lotSize * p);
            };
            el.querySelector('#ipo-lots').oninput = recalc;
            el.querySelector('#ipo-px').oninput = recalc;
            el.querySelector('#ipo-confirm').onclick = async () => {
              try {
                await api.post('/ipos/apply', {
                  symbol: ipo.symbol,
                  lots: Number(el.querySelector('#ipo-lots').value),
                  bidPrice: Number(el.querySelector('#ipo-px').value),
                  upiId: el.querySelector('#ipo-upi').value,
                });
                toast(`IPO bid submitted for ${ipo.name}! Virtual mandate blocked.`, 'success');
                state.portfolio = await api.get('/portfolio');
                emit('portfolio-updated', state.portfolio);
                await load();
                close();
                render();
              } catch (err) { toast(err.message, 'error'); }
            };
          },
        });
      };
    });

    root.querySelectorAll('[data-sim-allot]').forEach((b) => {
      b.onclick = async () => {
        try {
          const res = await api.post(`/ipos/applications/${encodeURIComponent(b.dataset.simAllot)}/allot`, {});
          toast(res.status === 'ALLOTTED' ? `Congratulations! Allotted ${res.allottedQty} shares.` : `Not allotted. ${formatINR(res.blockedAmount)} refunded.`, res.status === 'ALLOTTED' ? 'success' : 'info');
          state.portfolio = await api.get('/portfolio');
          emit('portfolio-updated', state.portfolio);
          await load();
          render();
        } catch (err) { toast(err.message, 'error'); }
      };
    });
  }

  render();
}
