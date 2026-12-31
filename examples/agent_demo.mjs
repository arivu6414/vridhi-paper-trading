/**
 * Example Node.js AI Agent connecting to Vridhi Paper Trading Platform via REST API.
 * Run: node examples/agent_demo.mjs
 */

const BASE = process.env.VRIDHI_API_URL || 'http://localhost:3000/api/v1';
const API_KEY = process.env.VRIDHI_API_KEY || 'vr_demo_agent_live_key_2026_paper_only';

const headers = {
  'Content-Type': 'application/json',
  'X-API-Key': API_KEY,
};

async function call(method, path, body = null, extraHeaders = {}) {
  const res = await fetch(`${BASE}${path}`, {
    method,
    headers: { ...headers, ...extraHeaders },
    body: body ? JSON.stringify(body) : undefined,
  });
  const json = await res.json();
  if (!json.ok) {
    throw new Error(`[${json.error.code}] ${json.error.message}`);
  }
  return json.data;
}

async function main() {
  console.log('1. Fetching virtual portfolio...');
  const portfolio = await call('GET', '/portfolio');
  console.log(`   Available Cash: ₹${portfolio.account.cashBalance.toLocaleString('en-IN')}`);
  console.log(`   Portfolio Value: ₹${portfolio.summary.totalPortfolioValue.toLocaleString('en-IN')}`);

  console.log('\n2. Finding top gaining Indian stock...');
  const stocks = await call('GET', '/instruments?category=STOCK&sort=dayChangePct_desc&limit=3');
  const pick = stocks[0];
  console.log(`   Top Gainer: ${pick.symbol} (${pick.name}) @ ₹${pick.price} (${pick.dayChangePct}%)`);

  console.log('\n3. Dry-running BUY preview (exact Indian charges & guardrails)...');
  const preview = await call('POST', '/orders/preview', {
    symbol: pick.symbol,
    side: 'BUY',
    orderType: 'MARKET',
    quantity: 2,
  });
  console.log(`   Gross: ₹${preview.grossValue}, Charges: ₹${preview.charges.total}, Can Execute: ${preview.canExecute}`);

  if (preview.canExecute) {
    console.log('\n4. Executing idempotent paper BUY order...');
    const idemKey = `demo-node-${pick.symbol}-${new Date().toISOString().slice(0, 10)}`;
    const order = await call(
      'POST',
      '/orders',
      {
        symbol: pick.symbol,
        side: 'BUY',
        orderType: 'MARKET',
        quantity: 2,
        notes: 'Demo momentum trade from examples/agent_demo.mjs',
      },
      { 'Idempotency-Key': idemKey }
    );
    console.log(`   Order ${order.id} -> ${order.status} @ ₹${order.avgFillPrice}`);
  }

  console.log('\n5. Listing OpenAI/MCP-compatible tool schemas...');
  const tools = await call('GET', '/agent/tools');
  console.log(`   Exposed tools: ${tools.tools.map((t) => t.name).join(', ')}`);
}

main().catch((err) => {
  console.error('Agent error:', err.message);
  process.exit(1);
});
