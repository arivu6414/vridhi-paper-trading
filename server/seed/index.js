'use strict';

const crypto = require('crypto');
const {
  DEFAULT_ACCOUNT_ID,
  DEFAULT_STARTING_CASH,
  DEMO_AGENT_KEY,
  USD_INR_RATE,
} = require('../config');
const { INDICES, buildCatalogInstruments } = require('./catalog');
const { createRng, randn, round2 } = require('../utils/math');

function hashApiKey(rawKey) {
  return crypto.createHash('sha256').update(String(rawKey)).digest('hex');
}

function generateCandlesForPrice(symbol, currentPrice, volatility, timeframe) {
  const configs = {
    '1D': { count: 78, stepMs: 5 * 60 * 1000, volMult: 0.55 },
    '1W': { count: 42, stepMs: 4 * 60 * 60 * 1000, volMult: 1.2 },
    '1M': { count: 30, stepMs: 24 * 60 * 60 * 1000, volMult: 2.1 },
    '6M': { count: 60, stepMs: 3 * 24 * 60 * 60 * 1000, volMult: 3.4 },
    '1Y': { count: 52, stepMs: 7 * 24 * 60 * 60 * 1000, volMult: 5.0 },
    '3Y': { count: 72, stepMs: 15 * 24 * 60 * 60 * 1000, volMult: 7.2 },
    '5Y': { count: 60, stepMs: 30 * 24 * 60 * 60 * 1000, volMult: 9.0 },
    ALL: { count: 72, stepMs: 30 * 24 * 60 * 60 * 1000, volMult: 10.5 },
  };
  const cfg = configs[timeframe] || configs['1M'];
  const rng = createRng(`${symbol}_${timeframe}`);
  const effectiveVol = Math.max(0.0005, (volatility || 0.002) * cfg.volMult);
  const now = Date.now();
  const series = new Array(cfg.count);

  // Walk backwards from currentPrice for realistic continuity ending at currentPrice
  let close = Number(currentPrice);
  const driftBias = (rng() - 0.36) * 0.008; // gentle upward equity bias
  for (let i = cfg.count - 1; i >= 0; i -= 1) {
    const t = now - (cfg.count - 1 - i) * cfg.stepMs;
    const shock = randn(rng) * effectiveVol + driftBias;
    const open = i === 0 ? close : Math.max(0.01, close / (1 + shock));
    const spread = Math.max(0.0004, Math.abs(randn(rng)) * effectiveVol * 0.8);
    const high = Math.max(open, close) * (1 + spread);
    const low = Math.max(0.01, Math.min(open, close) * (1 - spread));
    const vol = Math.floor(15000 + rng() * 185000 * (1 + Math.abs(shock) * 40));
    series[i] = {
      t,
      o: round2(open),
      h: round2(high),
      l: round2(low),
      c: round2(close),
      v: vol,
    };
    close = open;
  }
  return series;
}

function buildStarterEquityHistory() {
  const rng = createRng('vridhi_equity_curve_2026');
  const points = [];
  const days = 90;
  const now = Date.now();
  let portfolio = 925000;
  let benchmark = 22950;
  for (let i = days; i >= 0; i -= 1) {
    const t = now - i * 24 * 60 * 60 * 1000;
    const date = new Date(t).toISOString().slice(0, 10);
    const marketMove = randn(rng) * 0.009 + 0.0011;
    const alpha = randn(rng) * 0.004 + 0.0004;
    if (i < days) {
      benchmark = round2(benchmark * (1 + marketMove));
      portfolio = round2(portfolio * (1 + marketMove + alpha));
    }
    points.push({
      t,
      date,
      value: portfolio,
      invested: 425000,
      cash: round2(portfolio - 425000),
      benchmark,
    });
  }
  return points;
}

function seedDatabase(db) {
  if (db.data.meta.seeded && db.data.instruments.length > 0) {
    return;
  }

  db.withTransaction('seed_initial_state', (state) => {
    state.meta.usdInrRate = USD_INR_RATE;
    state.meta.marketStatus = 'LIVE';
    state.meta.feeModel = 'REALISTIC';
    state.meta.tickIntervalMs = 3000;

    // 1. Primary Virtual Paper-Trading Account
    state.accounts = [
      {
        id: DEFAULT_ACCOUNT_ID,
        name: 'Arjun Mehta (Paper Account)',
        email: 'arjun.paper@vridhi.local',
        cashBalance: 575000, // Remaining virtual cash after starter demo positions
        lockedMargin: 0,
        startingCash: DEFAULT_STARTING_CASH,
        realizedPnl: 12480.5,
        totalDeposits: DEFAULT_STARTING_CASH,
        createdAt: new Date(Date.now() - 90 * 86400000).toISOString(),
        updatedAt: new Date().toISOString(),
      },
    ];

    // 2. Indices & Complete Instrument Catalog
    state.indices = INDICES.map((idx) => ({
      ...idx,
      open: idx.prevClose,
      high: round2(Math.max(idx.price, idx.prevClose) * 1.005),
      low: round2(Math.min(idx.price, idx.prevClose) * 0.995),
      dayChange: round2(idx.price - idx.prevClose),
      dayChangePct: round2(((idx.price - idx.prevClose) / idx.prevClose) * 100),
    }));

    const catalog = buildCatalogInstruments();
    state.instruments = catalog;

    // 3. Deterministic historical OHLCV candles for every instrument
    state.candles = {};
    for (const inst of catalog) {
      state.candles[inst.symbol] = {
        '1D': generateCandlesForPrice(inst.symbol, inst.price, inst.volatility, '1D'),
        '1M': generateCandlesForPrice(inst.symbol, inst.price, inst.volatility, '1M'),
        '1Y': generateCandlesForPrice(inst.symbol, inst.price, inst.volatility, '1Y'),
      };
    }

    const bySym = Object.fromEntries(catalog.map((i) => [i.symbol, i]));

    // 4. Starter Realistic Holdings across multiple asset classes (₹4,25,000 approx invested)
    state.holdings = [
      {
        id: 'hold_demo_1',
        accountId: DEFAULT_ACCOUNT_ID,
        symbol: 'RELIANCE',
        category: 'STOCK',
        quantity: 60,
        avgPrice: 1218.5,
        investedValue: round2(60 * 1218.5),
        updatedAt: new Date(Date.now() - 28 * 86400000).toISOString(),
      },
      {
        id: 'hold_demo_2',
        accountId: DEFAULT_ACCOUNT_ID,
        symbol: 'TCS',
        category: 'STOCK',
        quantity: 20,
        avgPrice: 3940.0,
        investedValue: round2(20 * 3940.0),
        updatedAt: new Date(Date.now() - 22 * 86400000).toISOString(),
      },
      {
        id: 'hold_demo_3',
        accountId: DEFAULT_ACCOUNT_ID,
        symbol: 'HDFCBANK',
        category: 'STOCK',
        quantity: 45,
        avgPrice: 1685.2,
        investedValue: round2(45 * 1685.2),
        updatedAt: new Date(Date.now() - 18 * 86400000).toISOString(),
      },
      {
        id: 'hold_demo_4',
        accountId: DEFAULT_ACCOUNT_ID,
        symbol: 'MF-PPFC',
        category: 'MUTUAL_FUND',
        quantity: 1210.452,
        avgPrice: 78.48,
        investedValue: 94996.27,
        updatedAt: new Date(Date.now() - 45 * 86400000).toISOString(),
      },
      {
        id: 'hold_demo_5',
        accountId: DEFAULT_ACCOUNT_ID,
        symbol: 'NIFTYBEES',
        category: 'ETF',
        quantity: 180,
        avgPrice: 254.1,
        investedValue: round2(180 * 254.1),
        updatedAt: new Date(Date.now() - 35 * 86400000).toISOString(),
      },
      {
        id: 'hold_demo_6',
        accountId: DEFAULT_ACCOUNT_ID,
        symbol: 'GSEC718-33',
        category: 'BOND',
        quantity: 400,
        avgPrice: 101.25,
        investedValue: 40500,
        updatedAt: new Date(Date.now() - 50 * 86400000).toISOString(),
      },
      {
        id: 'hold_demo_7',
        accountId: DEFAULT_ACCOUNT_ID,
        symbol: 'GOLD24K',
        category: 'GOLD',
        quantity: 5.5,
        avgPrice: 7210.0,
        investedValue: 39655,
        updatedAt: new Date(Date.now() - 40 * 86400000).toISOString(),
      },
    ];

    // 5. Starter Active SIP
    state.sips = [
      {
        id: 'sip_demo_1',
        accountId: DEFAULT_ACCOUNT_ID,
        symbol: 'MF-NIFTY50',
        name: bySym['MF-NIFTY50'].name,
        category: 'MUTUAL_FUND',
        amount: 10000,
        frequency: 'MONTHLY',
        dayOfMonth: 5,
        status: 'ACTIVE',
        installmentsCompleted: 4,
        totalInvested: 40000,
        nextRunAt: '2027-01-05T09:30:00.000Z',
        createdAt: new Date(Date.now() - 120 * 86400000).toISOString(),
      },
      {
        id: 'sip_demo_2',
        accountId: DEFAULT_ACCOUNT_ID,
        symbol: 'MF-PPFC',
        name: bySym['MF-PPFC'].name,
        category: 'MUTUAL_FUND',
        amount: 15000,
        frequency: 'MONTHLY',
        dayOfMonth: 15,
        status: 'ACTIVE',
        installmentsCompleted: 3,
        totalInvested: 45000,
        nextRunAt: '2027-01-15T09:30:00.000Z',
        createdAt: new Date(Date.now() - 95 * 86400000).toISOString(),
      },
    ];

    // 6. Starter Sample Executed Orders & Transactions
    state.orders = [
      {
        id: 'ord_demo_1',
        accountId: DEFAULT_ACCOUNT_ID,
        symbol: 'RELIANCE',
        name: bySym.RELIANCE.name,
        category: 'STOCK',
        side: 'BUY',
        product: 'CNC',
        orderType: 'MARKET',
        quantity: 60,
        filledQty: 60,
        limitPrice: null,
        triggerPrice: null,
        avgFillPrice: 1218.5,
        grossValue: 73110,
        charges: { brokerage: 20, stt: 73.11, exchangeTxn: 2.38, sebi: 0.07, stampDuty: 10.97, gst: 4.04, total: 110.57 },
        netAmount: 73220.57,
        status: 'FILLED',
        source: 'WEB_UI',
        agentName: null,
        createdAt: new Date(Date.now() - 28 * 86400000).toISOString(),
        updatedAt: new Date(Date.now() - 28 * 86400000).toISOString(),
      },
      {
        id: 'ord_demo_2',
        accountId: DEFAULT_ACCOUNT_ID,
        symbol: 'MF-PPFC',
        name: bySym['MF-PPFC'].name,
        category: 'MUTUAL_FUND',
        side: 'BUY',
        product: 'CNC',
        orderType: 'MARKET',
        quantity: 1210.452,
        filledQty: 1210.452,
        limitPrice: null,
        triggerPrice: null,
        avgFillPrice: 78.48,
        grossValue: 94996.27,
        charges: { brokerage: 0, stt: 0, exchangeTxn: 0, sebi: 0, stampDuty: 4.75, gst: 0, total: 4.75 },
        netAmount: 95001.02,
        status: 'FILLED',
        source: 'AI_AGENT',
        agentName: 'demo-portfolio-agent',
        createdAt: new Date(Date.now() - 18 * 86400000).toISOString(),
        updatedAt: new Date(Date.now() - 18 * 86400000).toISOString(),
      },
      {
        id: 'ord_demo_3',
        accountId: DEFAULT_ACCOUNT_ID,
        symbol: 'GOLD24K',
        name: bySym.GOLD24K.name,
        category: 'GOLD',
        side: 'BUY',
        product: 'CNC',
        orderType: 'MARKET',
        quantity: 5.5,
        filledQty: 5.5,
        limitPrice: null,
        triggerPrice: null,
        avgFillPrice: 7210.0,
        grossValue: 39655,
        charges: { brokerage: 0, stt: 0, exchangeTxn: 0, sebi: 0, stampDuty: 0, gst: 1189.65, total: 1189.65 },
        netAmount: 40844.65,
        status: 'FILLED',
        source: 'WEB_UI',
        agentName: null,
        createdAt: new Date(Date.now() - 10 * 86400000).toISOString(),
        updatedAt: new Date(Date.now() - 10 * 86400000).toISOString(),
      },
    ];

    state.transactions = [
      {
        id: 'txn_demo_0',
        accountId: DEFAULT_ACCOUNT_ID,
        type: 'DEPOSIT',
        symbol: null,
        orderId: null,
        amount: DEFAULT_STARTING_CASH,
        direction: 'CREDIT',
        balanceAfter: DEFAULT_STARTING_CASH,
        description: 'Initial virtual paper-trading capital credited',
        source: 'SYSTEM',
        agentName: null,
        createdAt: new Date(Date.now() - 90 * 86400000).toISOString(),
      },
      {
        id: 'txn_demo_1',
        accountId: DEFAULT_ACCOUNT_ID,
        type: 'ORDER_BUY',
        symbol: 'RELIANCE',
        orderId: 'ord_demo_1',
        amount: 73220.57,
        direction: 'DEBIT',
        balanceAfter: 926779.43,
        description: 'Bought 60 RELIANCE @ ₹1,218.50 (incl. ₹110.57 charges)',
        source: 'WEB_UI',
        agentName: null,
        createdAt: new Date(Date.now() - 28 * 86400000).toISOString(),
      },
      {
        id: 'txn_demo_2',
        accountId: DEFAULT_ACCOUNT_ID,
        type: 'ORDER_BUY',
        symbol: 'MF-PPFC',
        orderId: 'ord_demo_2',
        amount: 95001.02,
        direction: 'DEBIT',
        balanceAfter: 831778.41,
        description: 'Invested in 1210.452 units MF-PPFC @ NAV ₹78.48',
        source: 'AI_AGENT',
        agentName: 'demo-portfolio-agent',
        createdAt: new Date(Date.now() - 18 * 86400000).toISOString(),
      },
      {
        id: 'txn_demo_3',
        accountId: DEFAULT_ACCOUNT_ID,
        type: 'ORDER_BUY',
        symbol: 'GOLD24K',
        orderId: 'ord_demo_3',
        amount: 40844.65,
        direction: 'DEBIT',
        balanceAfter: 575000,
        description: 'Bought 5.5g 24K Digital Gold @ ₹7,210.00/g (incl. 3% GST)',
        source: 'WEB_UI',
        agentName: null,
        createdAt: new Date(Date.now() - 10 * 86400000).toISOString(),
      },
    ];

    // 7. Default Watchlists
    state.watchlists = [
      { id: 'wl_default', name: 'My Watchlist', createdAt: new Date().toISOString() },
      { id: 'wl_ai', name: 'AI Radar', createdAt: new Date().toISOString() },
    ];
    state.watchlistItems = [
      { id: 'wli_1', watchlistId: 'wl_default', symbol: 'INFY', addedAt: new Date().toISOString() },
      { id: 'wli_2', watchlistId: 'wl_default', symbol: 'ZOMATO', addedAt: new Date().toISOString() },
      { id: 'wli_3', watchlistId: 'wl_default', symbol: 'HAL', addedAt: new Date().toISOString() },
      { id: 'wli_4', watchlistId: 'wl_default', symbol: 'GOLDBEES', addedAt: new Date().toISOString() },
      { id: 'wli_5', watchlistId: 'wl_ai', symbol: 'NVDA', addedAt: new Date().toISOString() },
      { id: 'wli_6', watchlistId: 'wl_ai', symbol: 'KPITTECH', addedAt: new Date().toISOString() },
      { id: 'wli_7', watchlistId: 'wl_ai', symbol: 'TRENT', addedAt: new Date().toISOString() },
    ];

    // 8. Pre-seeded Demo AI Agent API Key (so external AI agents can connect immediately!)
    state.apiKeys = [
      {
        id: 'key_demo_agent',
        name: 'demo-portfolio-agent',
        prefix: DEMO_AGENT_KEY.slice(0, 14) + '...',
        keyHash: hashApiKey(DEMO_AGENT_KEY),
        rawHint: DEMO_AGENT_KEY, // Only shown for the sandbox demo key
        scopes: ['read', 'trade', 'manage_portfolio'],
        maxOrderValue: 250000,
        maxDailySpend: 500000,
        dailySpendUsed: 0,
        dailySpendDate: new Date().toISOString().slice(0, 10),
        allowedCategories: [], // empty = all categories allowed
        active: true,
        requestsCount: 3,
        tradesCount: 1,
        lastUsedAt: new Date(Date.now() - 18 * 86400000).toISOString(),
        createdAt: new Date(Date.now() - 30 * 86400000).toISOString(),
      },
    ];

    state.agentAuditLog = [
      {
        id: 'aud_demo_1',
        keyId: 'key_demo_agent',
        agentName: 'demo-portfolio-agent',
        method: 'POST',
        endpoint: '/api/v1/orders',
        action: 'PLACE_ORDER',
        symbol: 'MF-PPFC',
        statusCode: 201,
        summary: 'BUY 1210.452 MF-PPFC @ ₹78.48 (₹95,001.02)',
        latencyMs: 14,
        createdAt: new Date(Date.now() - 18 * 86400000).toISOString(),
      },
    ];

    state.equityHistory = buildStarterEquityHistory();
    state.meta.seeded = true;
  });
}

module.exports = {
  seedDatabase,
  hashApiKey,
  generateCandlesForPrice,
};
