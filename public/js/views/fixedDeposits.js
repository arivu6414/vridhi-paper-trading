import { api } from '../api.js';
import { state, emit } from '../state.js';
import { formatINR, formatDate, escapeHtml } from '../format.js';
import { avatarBadge, toast, openModal } from '../components/ui.js';
import { renderCategoryStrip } from '../components/navbar.js';

export async function renderFixedDeposits(root) {
  root.innerHTML = `${renderCategoryStrip('FD')}<div class="card empty-state">Loading Fixed Deposits...</div>`;
  let data;
  async function load() { data = await api.get('/fds'); }
  try { await load(); } catch (err) {
    root.innerHTML = `${renderCategoryStrip('FD')}<div class="card text-neg">${escapeHtml(err.message)}</div>`;
    return;
  }

  function render() {
    root.innerHTML = `
      ${renderCategoryStrip('FD')}
      <div class="mb-4">
        <h1 style="margin:0;font-size:24px;font-weight:800">Virtual Fixed Deposits (FDs)</h1>
        <p class="text-secondary mt-1">Earn up to 8.65% p.a. compounded quarterly on idle virtual cash. Includes senior citizen bonus toggle and instant redemption.</p>
      </div>

      <div class="grid grid-3 mb-6">
        ${data.products.map((fd) => {
          const f = fd.fundamentals;
          return `
            <div class="card card-hover flex-col gap-3">
              <div class="flex items-start justify-between">
                <div class="flex items-center gap-3">
                  ${avatarBadge(f.issuer, fd.color)}
                  <div>
                    <div class="fw-700">${escapeHtml(f.issuer)}</div>
                    <div class="fs-xs text-muted">${escapeHtml(f.tenureLabel)} · ${escapeHtml(f.rating)}</div>
                  </div>
                </div>
                <span class="badge badge-pos" style="font-size:13px">${f.interestRatePct}%</span>
              </div>
              <div class="flex justify-between fs-xs text-muted" style="background:var(--bg-subtle);padding:10px 12px;border-radius:10px">
                <span>Min Deposit: <strong style="color:var(--text)">${formatINR(f.minAmount, 0)}</strong></span>
                <span>Senior Bonus: <strong class="text-pos">+${f.seniorBonusPct}%</strong></span>
              </div>
              <button class="btn btn-primary w-full" data-book-fd="${escapeHtml(fd.symbol)}">Book Virtual FD</button>
            </div>
          `;
        }).join('')}
      </div>

      <div class="card card-flush">
        <div style="padding:14px 18px;border-bottom:1px solid var(--border)"><h2 class="section-title">Your Fixed Deposits (${data.activeFds.length})</h2></div>
        ${data.activeFds.length ? `
          <div class="table-wrap">
            <table class="data-table">
              <thead><tr><th>Issuer</th><th class="right">Principal</th><th class="right">Rate</th><th class="right">Est. Interest</th><th class="right">Maturity Value</th><th>Maturity Date</th><th>Status</th><th class="right">Action</th></tr></thead>
              <tbody>
                ${data.activeFds.map((fd) => `
                  <tr>
                    <td><div class="fw-700">${escapeHtml(fd.issuer)}</div><div class="fs-xs text-muted">${escapeHtml(fd.tenureLabel)}</div></td>
                    <td class="right num">${formatINR(fd.principal)}</td>
                    <td class="right num fw-700 text-pos">${fd.interestRatePct}%</td>
                    <td class="right num text-pos">+${formatINR(fd.expectedInterest)}</td>
                    <td class="right num fw-700">${formatINR(fd.maturityAmount)}</td>
                    <td class="fs-sm">${formatDate(fd.maturityDate)}</td>
                    <td><span class="badge ${fd.status === 'ACTIVE' ? 'badge-pos' : 'badge-neutral'}">${fd.status}</span></td>
                    <td class="right">${fd.status === 'ACTIVE' ? `<button class="btn btn-outline btn-sm" data-redeem="${escapeHtml(fd.id)}">Withdraw</button>` : '—'}</td>
                  </tr>
                `).join('')}
              </tbody>
            </table>
          </div>
        ` : `<div class="empty-state">No virtual Fixed Deposits booked yet.</div>`}
      </div>
    `;

    root.querySelectorAll('[data-book-fd]').forEach((b) => {
      b.onclick = () => {
        const fd = data.products.find((p) => p.symbol === b.dataset.bookFd);
        const f = fd.fundamentals;
        openModal({
          title: `Book FD — ${f.issuer} (${f.tenureLabel})`,
          bodyHtml: `
            <div class="flex-col gap-3">
              <div>
                <div class="field-label"><span>Deposit Amount (₹)</span><span>Min ${formatINR(f.minAmount, 0)}</span></div>
                <input id="fd-amt" type="number" step="1000" min="${f.minAmount}" value="${Math.max(25000, f.minAmount)}" class="input num fw-700" />
              </div>
              <label class="flex items-center gap-2 fs-sm" style="cursor:pointer">
                <input type="checkbox" id="fd-senior" /> Senior Citizen (+${f.seniorBonusPct}% extra p.a.)
              </label>
              <div class="summary-box">
                <div class="summary-row"><span class="text-muted">Effective Rate</span><span class="num fw-700 text-pos" id="fd-rate">${f.interestRatePct}%</span></div>
                <div class="summary-row"><span class="text-muted">Estimated Interest</span><span class="num fw-600 text-pos" id="fd-int">₹0</span></div>
                <div class="summary-row" style="border-top:1px solid var(--border);margin-top:5px;padding-top:6px"><span class="fw-700">Maturity Amount</span><span class="num fw-700" id="fd-mat">₹0</span></div>
              </div>
              <button class="btn btn-primary btn-lg w-full" id="fd-confirm">Confirm Virtual FD</button>
            </div>
          `,
          onMount: (el, close) => {
            const calc = () => {
              const p = Math.max(0, Number(el.querySelector('#fd-amt').value) || 0);
              const senior = el.querySelector('#fd-senior').checked;
              const r = f.interestRatePct + (senior ? f.seniorBonusPct : 0);
              const m = p * Math.pow(1 + r / 100 / 4, 4 * (f.tenureDays / 365));
              el.querySelector('#fd-rate').textContent = `${r.toFixed(2)}% p.a.`;
              el.querySelector('#fd-int').textContent = `+${formatINR(m - p)}`;
              el.querySelector('#fd-mat').textContent = formatINR(m);
            };
            el.querySelector('#fd-amt').oninput = calc;
            el.querySelector('#fd-senior').onchange = calc;
            calc();
            el.querySelector('#fd-confirm').onclick = async () => {
              try {
                await api.post('/fds', {
                  symbol: fd.symbol,
                  principal: Number(el.querySelector('#fd-amt').value),
                  isSenior: el.querySelector('#fd-senior').checked,
                });
                toast(`Booked ${f.tenureLabel} FD with ${f.issuer}!`, 'success');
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

    root.querySelectorAll('[data-redeem]').forEach((b) => {
      b.onclick = async () => {
        try {
          const res = await api.post(`/fds/${encodeURIComponent(b.dataset.redeem)}/redeem`);
          toast(`FD withdrawn. Credited ${formatINR(res.payoutAmount)}.`, 'success');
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
