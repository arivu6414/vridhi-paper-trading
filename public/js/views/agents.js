import { api } from '../api.js';
import { formatINRCompact, formatDateTime, escapeHtml } from '../format.js';
import { toast, openModal, copyText, icons } from '../components/ui.js';

export async function renderAgents(root) {
  root.innerHTML = `<div class="card empty-state">Loading AI Agent Console...</div>`;
  let keys = [];
  let audit = [];
  let activeSnippet = 'curl';
  let playgroundResp = null;

  const baseUrl = window.location.origin;

  async function load() {
    [keys, audit] = await Promise.all([api.get('/agent/keys'), api.get('/agent/audit?limit=50')]);
  }
  try { await load(); } catch (err) {
    root.innerHTML = `<div class="card text-neg">${escapeHtml(err.message)}</div>`;
    return;
  }

  const demoKey = keys.find((k) => k.rawHint)?.rawHint || '<YOUR_API_KEY>';

  const PLAYGROUND_PRESETS = [
    { label: 'Get Portfolio', method: 'GET', path: '/api/v1/portfolio', body: '' },
    { label: 'Search Mutual Funds', method: 'GET', path: '/api/v1/instruments?category=MUTUAL_FUND&sort=ret3y_desc', body: '' },
    { label: 'Preview Order (Dry Run)', method: 'POST', path: '/api/v1/orders/preview', body: JSON.stringify({ symbol: 'INFY', side: 'BUY', orderType: 'MARKET', quantity: 5 }, null, 2) },
    { label: 'Place Virtual BUY Order', method: 'POST', path: '/api/v1/orders', body: JSON.stringify({ symbol: 'INFY', side: 'BUY', orderType: 'MARKET', quantity: 2, notes: 'Executed via Agent Console' }, null, 2) },
    { label: 'Agent Tool Schemas', method: 'GET', path: '/api/v1/agent/tools', body: '' },
    { label: 'Get Market Overview', method: 'GET', path: '/api/v1/market/overview', body: '' },
  ];

  function getSnippet(lang) {
    if (lang === 'curl') {
      return `# 1. Inspect portfolio & virtual cash
curl -H "X-API-Key: ${demoKey}" ${baseUrl}/api/v1/portfolio

# 2. Place an idempotent paper BUY order
curl -X POST ${baseUrl}/api/v1/orders \\
  -H "Content-Type: application/json" \\
  -H "X-API-Key: ${demoKey}" \\
  -H "Idempotency-Key: agent-order-001" \\
  -d '{"symbol":"INFY","side":"BUY","orderType":"MARKET","quantity":5,"notes":"AI momentum entry"}'`;
    }
    if (lang === 'python') {
      return `import requests

BASE = "${baseUrl}/api/v1"
HEADERS = {"X-API-Key": "${demoKey}"}

# Read virtual portfolio
portfolio = requests.get(f"{BASE}/portfolio", headers=HEADERS).json()["data"]
print("Cash:", portfolio["account"]["cashBalance"])

# Dry-run check before executing
preview = requests.post(f"{BASE}/orders/preview", headers=HEADERS, json={
    "symbol": "MF-PPFC", "side": "BUY", "amount": 10000
}).json()["data"]

if preview["canExecute"]:
    order = requests.post(f"{BASE}/orders", headers={**HEADERS, "Idempotency-Key": "py-sip-001"}, json={
        "symbol": "MF-PPFC", "side": "BUY", "amount": 10000, "notes": "Auto rebalance"
    }).json()["data"]
    print("Filled:", order["id"], order["avgFillPrice"])`;
    }
    if (lang === 'node') {
      return `const BASE = "${baseUrl}/api/v1";
const headers = {
  "Content-Type": "application/json",
  "X-API-Key": "${demoKey}",
  "Idempotency-Key": "node-trade-" + Date.now(),
};

const res = await fetch(\`\${BASE}/orders\`, {
  method: "POST",
  headers,
  body: JSON.stringify({
    symbol: "GOLDBEES",
    side: "BUY",
    orderType: "MARKET",
    quantity: 20,
    notes: "Gold hedge allocation",
  }),
});
const payload = await res.json();
console.log(payload);`;
    }
    return `# OpenAI / Anthropic / MCP Tool Definitions endpoint:
GET ${baseUrl}/api/v1/agent/tools

# OpenAPI 3.1.0 Specification:
GET ${baseUrl}/api/v1/openapi.json

# Real-time Server-Sent Events (SSE) Price Feed:
GET ${baseUrl}/api/v1/stream/prices`;
  }

  function render() {
    root.innerHTML = `
      <section class="hero-banner mb-5" style="background:linear-gradient(125deg, #1e1b4b 0%, #312e81 55%, #0f766e 100%)">
        <div style="position:relative;z-index:1;max-width:650px">
          <div class="badge" style="background:rgba(255,255,255,0.16);color:#fff;margin-bottom:10px">
            ${icons.bot} External AI Agent Integration Hub
          </div>
          <h1 style="margin:0 0 8px;font-size:26px;font-weight:800">Connect AI Agents via REST APIs</h1>
          <p style="margin:0 0 16px;opacity:0.9;font-size:13.5px">
            Issue scoped API keys with risk guardrails (max order value, daily spend limit, allowed asset classes, kill switch). Supports <code class="mono">Idempotency-Key</code>, dry-run order previews, SSE live ticks, OpenAPI 3.1, and full audit logging.
          </p>
          <div class="flex gap-2 wrap">
            <button class="btn" style="background:#fff;color:#1e1b4b" id="btn-create-key">+ Generate Agent API Key</button>
            <a href="/api/v1/openapi.json" target="_blank" rel="noopener" class="btn" style="background:rgba(255,255,255,0.15);color:#fff;border:1px solid rgba(255,255,255,0.28)">OpenAPI 3.1 JSON</a>
            <a href="/api/v1/agent/tools" target="_blank" rel="noopener" class="btn" style="background:rgba(255,255,255,0.15);color:#fff;border:1px solid rgba(255,255,255,0.28)">LLM Tool Schemas</a>
          </div>
        </div>
        <div class="hero-stats" style="position:relative;z-index:1">
          <div class="hero-stat-box">
            <div style="font-size:11px;opacity:0.8">REST Base URL</div>
            <div class="mono fw-700 fs-sm mt-1">${escapeHtml(baseUrl)}/api/v1</div>
          </div>
          <div class="hero-stat-box">
            <div style="font-size:11px;opacity:0.8">Active Keys / Logged Calls</div>
            <div class="num fw-700 fs-xl mt-1">${keys.filter((k) => k.active).length} / ${audit.length}</div>
          </div>
        </div>
      </section>

      <!-- API Keys & Guardrails -->
      <section class="card card-flush mb-5">
        <div class="flex items-center justify-between wrap gap-2" style="padding:16px 18px;border-bottom:1px solid var(--border)">
          <h2 class="section-title">API Keys &amp; Risk Guardrails</h2>
          <span class="fs-xs text-muted">Header: <code class="mono">X-API-Key: &lt;key&gt;</code> or <code class="mono">Authorization: Bearer &lt;key&gt;</code></span>
        </div>
        <div class="table-wrap">
          <table class="data-table">
            <thead><tr><th>Agent Name</th><th>Key</th><th>Scopes</th><th class="right">Max Order</th><th class="right">Daily Limit</th><th class="right">Usage</th><th>Status</th><th class="right">Actions</th></tr></thead>
            <tbody>
              ${keys.map((k) => `
                <tr>
                  <td class="fw-700">${escapeHtml(k.name)}</td>
                  <td>
                    <div class="flex items-center gap-2">
                      <span class="mono fs-xs">${escapeHtml(k.prefix)}</span>
                      ${k.rawHint ? `<button class="chip-btn" data-copy-key="${escapeHtml(k.rawHint)}" title="Copy pre-seeded demo key">${icons.copy} Copy Demo Key</button>` : ''}
                    </div>
                  </td>
                  <td>${k.scopes.map((s) => `<span class="badge badge-blue" style="margin-right:2px">${s}</span>`).join('')}</td>
                  <td class="right num">${k.maxOrderValue ? formatINRCompact(k.maxOrderValue) : 'Unlimited'}</td>
                  <td class="right num fs-xs">${k.maxDailySpend ? `${formatINRCompact(k.dailySpendUsed)} / ${formatINRCompact(k.maxDailySpend)}` : 'Unlimited'}</td>
                  <td class="right num fs-xs">${k.requestsCount} req · ${k.tradesCount} trades</td>
                  <td><span class="badge ${k.active ? 'badge-pos' : 'badge-neg'}">${k.active ? 'ACTIVE' : 'PAUSED'}</span></td>
                  <td class="right">
                    <div class="flex gap-1" style="justify-content:flex-end">
                      <button class="btn btn-outline btn-sm" data-toggle-key="${escapeHtml(k.id)}" data-active="${k.active ? '0' : '1'}">${k.active ? 'Kill Switch' : 'Enable'}</button>
                      <button class="btn btn-danger-soft btn-sm" data-revoke-key="${escapeHtml(k.id)}">Revoke</button>
                    </div>
                  </td>
                </tr>
              `).join('')}
            </tbody>
          </table>
        </div>
      </section>

      <!-- Live API Playground + Code Snippets -->
      <section class="grid grid-2 mb-5">
        <div class="card flex-col gap-3">
          <div class="section-header" style="margin-bottom:0">
            <h2 class="section-title">Live API Playground</h2>
            <span class="badge badge-pos">Interactive</span>
          </div>
          <div class="flex gap-1 wrap">
            ${PLAYGROUND_PRESETS.map((p, idx) => `<button class="chip-btn" data-preset="${idx}">${p.label}</button>`).join('')}
          </div>
          <div class="flex gap-2">
            <select id="pg-method" class="select" style="width:105px">
              <option value="GET">GET</option>
              <option value="POST">POST</option>
              <option value="PATCH">PATCH</option>
              <option value="DELETE">DELETE</option>
            </select>
            <input id="pg-path" class="input mono fs-sm" value="/api/v1/portfolio" />
          </div>
          <div>
            <div class="field-label"><span>Authenticate with API Key (optional for local test)</span></div>
            <input id="pg-key" class="input mono fs-xs" value="${escapeHtml(demoKey)}" placeholder="X-API-Key" />
          </div>
          <div>
            <div class="field-label"><span>JSON Body (for POST/PATCH)</span></div>
            <textarea id="pg-body" class="textarea" placeholder='{"symbol":"INFY","side":"BUY","quantity":2}'></textarea>
          </div>
          <button class="btn btn-primary" id="pg-send">Execute Request</button>
          <div id="pg-output">${playgroundResp ? renderPgResp(playgroundResp) : '<div class="fs-xs text-muted">Click a preset and execute to inspect live JSON responses.</div>'}</div>
        </div>

        <div class="card flex-col gap-3">
          <div class="flex items-center justify-between wrap gap-2">
            <h2 class="section-title">Quickstart Integration Snippets</h2>
            <button class="btn btn-outline btn-sm" id="btn-copy-snippet">${icons.copy} Copy</button>
          </div>
          <div class="segmented" style="align-self:flex-start">
            <button class="seg-btn ${activeSnippet === 'curl' ? 'active' : ''}" data-snip="curl">cURL</button>
            <button class="seg-btn ${activeSnippet === 'python' ? 'active' : ''}" data-snip="python">Python</button>
            <button class="seg-btn ${activeSnippet === 'node' ? 'active' : ''}" data-snip="node">Node.js</button>
            <button class="seg-btn ${activeSnippet === 'spec' ? 'active' : ''}" data-snip="spec">OpenAPI / SSE</button>
          </div>
          <pre class="code-block" id="snip-code" style="margin:0;flex:1">${escapeHtml(getSnippet(activeSnippet))}</pre>
          <div class="fs-xs text-muted">Tip: Ready-to-run agent scripts are also saved in <code class="mono">examples/agent_demo.py</code> and <code class="mono">examples/agent_demo.mjs</code>.</div>
        </div>
      </section>

      <!-- Live Agent Audit Log -->
      <section class="card card-flush">
        <div class="flex items-center justify-between" style="padding:16px 18px;border-bottom:1px solid var(--border)">
          <h2 class="section-title">Agent &amp; Trade Audit Log (${audit.length})</h2>
          <button class="btn btn-outline btn-sm" id="btn-refresh-audit">Refresh</button>
        </div>
        <div class="table-wrap">
          <table class="data-table">
            <thead><tr><th>Time</th><th>Actor</th><th>Action</th><th>Endpoint</th><th class="right">Status</th><th class="right">Latency</th><th>Summary</th></tr></thead>
            <tbody>
              ${audit.length ? audit.map((a) => `
                <tr>
                  <td class="fs-xs text-muted">${formatDateTime(a.createdAt)}</td>
                  <td><span class="badge ${a.agentName === 'web-user' ? 'badge-neutral' : 'badge-purple'}">${escapeHtml(a.agentName)}</span></td>
                  <td class="fs-xs fw-700">${escapeHtml(a.action)}</td>
                  <td class="mono fs-xs">${a.method} ${escapeHtml(a.endpoint)}</td>
                  <td class="right"><span class="badge ${a.statusCode < 400 ? 'badge-pos' : 'badge-neg'}">${a.statusCode}</span></td>
                  <td class="right fs-xs num">${a.latencyMs}ms</td>
                  <td class="fs-xs">${escapeHtml(a.summary)}</td>
                </tr>
              `).join('') : `<tr><td colspan="7" class="empty-state">No audit logs recorded yet.</td></tr>`}
            </tbody>
          </table>
        </div>
      </section>
    `;

    bindEvents();
  }

  function renderPgResp(r) {
    return `
      <div>
        <div class="flex justify-between items-center mb-1 fs-xs">
          <span class="badge ${r.ok ? 'badge-pos' : 'badge-neg'}">HTTP ${r.status}</span>
          <span class="text-muted num">${r.latencyMs} ms</span>
        </div>
        <pre class="code-block" style="max-height:240px;margin:0">${escapeHtml(typeof r.data === 'string' ? r.data : JSON.stringify(r.data, null, 2))}</pre>
      </div>
    `;
  }

  function bindEvents() {
    root.querySelectorAll('[data-copy-key]').forEach((b) => {
      b.onclick = () => copyText(b.dataset.copyKey, 'Demo API key copied!');
    });
    root.querySelectorAll('[data-snip]').forEach((b) => {
      b.onclick = () => {
        activeSnippet = b.dataset.snip;
        root.querySelectorAll('[data-snip]').forEach((x) => x.classList.toggle('active', x === b));
        root.querySelector('#snip-code').textContent = getSnippet(activeSnippet);
      };
    });
    root.querySelector('#btn-copy-snippet').onclick = () => copyText(getSnippet(activeSnippet), 'Snippet copied!');

    root.querySelectorAll('[data-preset]').forEach((b) => {
      b.onclick = () => {
        const p = PLAYGROUND_PRESETS[Number(b.dataset.preset)];
        root.querySelector('#pg-method').value = p.method;
        root.querySelector('#pg-path').value = p.path;
        root.querySelector('#pg-body').value = p.body;
      };
    });

    root.querySelector('#pg-send').onclick = async () => {
      const method = root.querySelector('#pg-method').value;
      const path = root.querySelector('#pg-path').value.trim();
      const apiKey = root.querySelector('#pg-key').value.trim();
      const bodyStr = root.querySelector('#pg-body').value.trim();
      const headers = {};
      if (apiKey) headers['X-API-Key'] = apiKey;
      const res = await api.raw(method, path, bodyStr || null, headers);
      playgroundResp = res;
      root.querySelector('#pg-output').innerHTML = renderPgResp(res);
      await load();
    };

    root.querySelector('#btn-refresh-audit').onclick = async () => { await load(); render(); };

    root.querySelectorAll('[data-toggle-key]').forEach((b) => {
      b.onclick = async () => {
        try {
          await api.patch(`/agent/keys/${encodeURIComponent(b.dataset.toggleKey)}`, { active: b.dataset.active === '1' });
          toast(`API key ${b.dataset.active === '1' ? 'enabled' : 'disabled (kill switch)'}.`, 'info');
          await load(); render();
        } catch (err) { toast(err.message, 'error'); }
      };
    });

    root.querySelectorAll('[data-revoke-key]').forEach((b) => {
      b.onclick = async () => {
        try {
          await api.del(`/agent/keys/${encodeURIComponent(b.dataset.revokeKey)}`);
          toast('API key revoked.', 'info');
          await load(); render();
        } catch (err) { toast(err.message, 'error'); }
      };
    });

    root.querySelector('#btn-create-key').onclick = () => {
      openModal({
        title: 'Create AI Agent API Key',
        bodyHtml: `
          <div class="flex-col gap-3">
            <div>
              <div class="field-label"><span>Agent Name</span></div>
              <input id="nk-name" class="input" placeholder="e.g. momentum-claude-bot" />
            </div>
            <div>
              <div class="field-label"><span>Permissions / Scopes</span></div>
              <div class="flex gap-3 wrap">
                <label class="flex items-center gap-1 fs-sm"><input type="checkbox" id="sc-read" checked /> read</label>
                <label class="flex items-center gap-1 fs-sm"><input type="checkbox" id="sc-trade" checked /> trade</label>
                <label class="flex items-center gap-1 fs-sm"><input type="checkbox" id="sc-mgmt" /> manage_portfolio</label>
              </div>
            </div>
            <div class="grid grid-2" style="gap:10px">
              <div>
                <div class="field-label"><span>Max Order Value (₹)</span></div>
                <input id="nk-maxord" type="number" class="input num" value="100000" />
              </div>
              <div>
                <div class="field-label"><span>Max Daily Spend (₹)</span></div>
                <input id="nk-maxday" type="number" class="input num" value="500000" />
              </div>
            </div>
            <button class="btn btn-primary w-full" id="nk-submit">Generate Key</button>
          </div>
        `,
        onMount: (el, close) => {
          el.querySelector('#nk-submit').onclick = async () => {
            const scopes = [];
            if (el.querySelector('#sc-read').checked) scopes.push('read');
            if (el.querySelector('#sc-trade').checked) scopes.push('trade');
            if (el.querySelector('#sc-mgmt').checked) scopes.push('manage_portfolio');
            try {
              const created = await api.post('/agent/keys', {
                name: el.querySelector('#nk-name').value,
                scopes,
                maxOrderValue: Number(el.querySelector('#nk-maxord').value),
                maxDailySpend: Number(el.querySelector('#nk-maxday').value),
              });
              close();
              await load();
              render();
              openModal({
                title: 'Save Your API Key Now',
                bodyHtml: `
                  <p class="fs-sm text-secondary">This key is shown only once. Copy it and pass it in <code class="mono">X-API-Key</code>.</p>
                  <div class="code-block" style="user-select:all;margin-bottom:12px">${escapeHtml(created.apiKey)}</div>
                  <button class="btn btn-primary w-full" id="copy-new-key">${icons.copy} Copy API Key</button>
                `,
                onMount: (mEl, mClose) => {
                  mEl.querySelector('#copy-new-key').onclick = () => {
                    copyText(created.apiKey, 'API key copied!');
                    mClose();
                  };
                },
              });
            } catch (err) { toast(err.message, 'error'); }
          };
        },
      });
    };
  }

  render();
}
