'use strict';

const { API_VERSION, APP_NAME, FEE_MODELS } = require('../config');
const { db } = require('../db');
const { simulator } = require('../market/simulator');
const engine = require('../engine/tradingEngine');
const auth = require('../engine/auth');
const { buildOpenApiSpec, buildAgentToolSchemas } = require('./openapi');
const { ok, fail, readJsonBody, AppError, setCorsHeaders } = require('../utils/http');

function matchRoute(method, pathname, pattern, reqMethod) {
  if (method !== reqMethod) return null;
  const pParts = pattern.split('/').filter(Boolean);
  const uParts = pathname.split('/').filter(Boolean);
  if (pParts.length !== uParts.length) return null;
  const params = {};
  for (let i = 0; i < pParts.length; i += 1) {
    if (pParts[i].startsWith(':')) {
      params[pParts[i].slice(1)] = decodeURIComponent(uParts[i]);
    } else if (pParts[i] !== uParts[i]) {
      return null;
    }
  }
  return params;
}

function buildBaseUrl(req) {
  const proto = req.headers['x-forwarded-proto'] || 'http';
  const host = req.headers.host || 'localhost:3000';
  return `${proto}://${host}`;
}

async function handleApi(req, res, parsedUrl) {
  const start = Date.now();
  const method = req.method.toUpperCase();
  const pathname = parsedUrl.pathname;
  const query = Object.fromEntries(parsedUrl.searchParams.entries());

  if (method === 'OPTIONS') {
    setCorsHeaders(res);
    res.writeHead(204);
    res.end();
    return true;
  }

  let caller = null;

  try {
    // 1. SSE live price stream
    if (method === 'GET' && pathname === '/api/v1/stream/prices') {
      setCorsHeaders(res);
      res.writeHead(200, {
        'Content-Type': 'text/event-stream; charset=utf-8',
        'Cache-Control': 'no-cache, no-transform',
        Connection: 'keep-alive',
      });
      res.write(
        `event: connected\ndata: ${JSON.stringify({
          app: APP_NAME,
          marketStatus: db.data.meta.marketStatus,
          tickIntervalMs: db.data.meta.tickIntervalMs,
        })}\n\n`
      );
      simulator.addSseClient(res);
      return true;
    }

    // 2. OpenAPI & Agent Tools (public metadata)
    if (method === 'GET' && pathname === '/api/v1/openapi.json') {
      setCorsHeaders(res);
      const spec = buildOpenApiSpec(buildBaseUrl(req));
      const body = JSON.stringify(spec, null, 2);
      res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' });
      res.end(body);
      return true;
    }

    if (method === 'GET' && pathname === '/api/v1/agent/tools') {
      ok(res, buildAgentToolSchemas(buildBaseUrl(req)));
      return true;
    }

    if (method === 'GET' && pathname === '/api/v1/health') {
      ok(res, {
        status: 'ok',
        app: APP_NAME,
        version: API_VERSION,
        paperTradingOnly: true,
        marketStatus: db.data.meta.marketStatus,
        tickCount: db.data.meta.tickCount,
        feeModel: db.data.meta.feeModel,
        db: db.getStats(),
      });
      return true;
    }

    // Determine required scope based on HTTP method
    const isRead = method === 'GET';
    const isAdmin =
      pathname.startsWith('/api/v1/wallet/') ||
      pathname.startsWith('/api/v1/agent/keys') ||
      pathname.startsWith('/api/v1/settings');
    const requiredScope = isAdmin ? 'manage_portfolio' : isRead ? 'read' : 'trade';
    caller = auth.resolveCaller(req, requiredScope);

    // ==================== MARKET OVERVIEW & CONTROL ====================
    if (method === 'GET' && pathname === '/api/v1/market/overview') {
      const stocks = db.data.instruments.filter((i) => i.category === 'STOCK');
      const gainers = [...stocks].sort((a, b) => b.dayChangePct - a.dayChangePct).slice(0, 5);
      const losers = [...stocks].sort((a, b) => a.dayChangePct - b.dayChangePct).slice(0, 5);
      const mostBought = stocks.filter((s) => s.tags?.includes('MOST_BOUGHT')).slice(0, 6);
      const topMf = db.data.instruments
        .filter((i) => i.category === 'MUTUAL_FUND')
        .sort((a, b) => (b.fundamentals?.ret3y || 0) - (a.fundamentals?.ret3y || 0))
        .slice(0, 6);
      const topEtf = db.data.instruments.filter((i) => i.category === 'ETF').slice(0, 6);
      const openIpos = db.data.instruments.filter(
        (i) => i.category === 'IPO' && i.fundamentals?.ipoStatus === 'OPEN'
      );
      const gold = db.data.instruments.find((i) => i.symbol === 'GOLD24K');
      const silver = db.data.instruments.find((i) => i.symbol === 'SILVER999');

      ok(res, {
        indices: db.data.indices,
        marketStatus: db.data.meta.marketStatus,
        tickIntervalMs: db.data.meta.tickIntervalMs,
        tickCount: db.data.meta.tickCount,
        usdInrRate: db.data.meta.usdInrRate,
        feeModel: db.data.meta.feeModel,
        gainers,
        losers,
        mostBought,
        topMutualFunds: topMf,
        topEtfs: topEtf,
        openIpos,
        metals: { gold, silver },
        counts: db.data.instruments.reduce((acc, i) => {
          acc[i.category] = (acc[i.category] || 0) + 1;
          return acc;
        }, {}),
      });
      return true;
    }

    if (method === 'POST' && pathname === '/api/v1/market/control') {
      const body = await readJsonBody(req);
      const result = {};
      if (body.status) Object.assign(result, simulator.setStatus(body.status));
      if (body.tickIntervalMs) Object.assign(result, simulator.setIntervalMs(body.tickIntervalMs));
      if (body.action === 'STEP') {
        result.tick = simulator.tick(Number(body.biasPct || 0));
      } else if (body.action === 'BULL_RALLY') {
        result.tick = simulator.tick(2.8);
      } else if (body.action === 'CORRECTION') {
        result.tick = simulator.tick(-2.8);
      }
      if (caller?.isAgent) {
        auth.logAgentAudit({ caller, method, endpoint: pathname, action: 'MARKET_CONTROL', statusCode: 200, summary: JSON.stringify(body), latencyMs: Date.now() - start });
      }
      ok(res, { ...result, marketStatus: db.data.meta.marketStatus, tickIntervalMs: db.data.meta.tickIntervalMs });
      return true;
    }

    if (method === 'POST' && pathname === '/api/v1/market/price') {
      const body = await readJsonBody(req);
      if (!body.symbol || !body.price) {
        throw new AppError(400, 'INVALID_INPUT', 'Provide symbol and price.');
      }
      const updated = simulator.setPrice(body.symbol, body.price);
      if (!updated) throw new AppError(404, 'INSTRUMENT_NOT_FOUND', `Symbol ${body.symbol} not found.`);
      ok(res, updated);
      return true;
    }

    // ==================== INSTRUMENTS ====================
    if (method === 'GET' && pathname === '/api/v1/instruments') {
      let items = [...db.data.instruments];
      if (query.category && query.category !== 'ALL') {
        const cats = query.category.toUpperCase().split(',').map((s) => s.trim());
        items = items.filter((i) => cats.includes(i.category));
      }
      if (query.subCategory && query.subCategory !== 'ALL') {
        const sub = query.subCategory.toLowerCase();
        items = items.filter((i) => (i.subCategory || '').toLowerCase().includes(sub));
      }
      if (query.sector && query.sector !== 'ALL') {
        const sec = query.sector.toLowerCase();
        items = items.filter((i) => (i.sector || '').toLowerCase().includes(sec));
      }
      if (query.tag) {
        const tag = query.tag.toUpperCase();
        items = items.filter((i) => (i.tags || []).includes(tag));
      }
      if (query.q) {
        const q = query.q.trim().toLowerCase();
        items = items.filter(
          (i) =>
            i.symbol.toLowerCase().includes(q) ||
            i.name.toLowerCase().includes(q) ||
            (i.sector || '').toLowerCase().includes(q) ||
            (i.subCategory || '').toLowerCase().includes(q)
        );
      }
      if (query.sort) {
        const sort = query.sort;
        items.sort((a, b) => {
          if (sort === 'dayChangePct_desc') return b.dayChangePct - a.dayChangePct;
          if (sort === 'dayChangePct_asc') return a.dayChangePct - b.dayChangePct;
          if (sort === 'price_desc') return b.price - a.price;
          if (sort === 'price_asc') return a.price - b.price;
          if (sort === 'ret1y_desc') return (b.fundamentals?.ret1y || 0) - (a.fundamentals?.ret1y || 0);
          if (sort === 'ret3y_desc') return (b.fundamentals?.ret3y || 0) - (a.fundamentals?.ret3y || 0);
          if (sort === 'ytm_desc') return (b.fundamentals?.ytmPct || 0) - (a.fundamentals?.ytmPct || 0);
          if (sort === 'name_asc') return a.name.localeCompare(b.name);
          return 0;
        });
      }
      const includeSpark = query.sparkline === 'true';
      if (includeSpark) {
        items = items.map((i) => {
          const c = db.data.candles[i.symbol]?.['1M'] || db.data.candles[i.symbol]?.['1D'] || [];
          return { ...i, sparkline: c.slice(-20).map((p) => p.c) };
        });
      }
      const limit = Math.min(200, Math.max(1, Number(query.limit) || 100));
      ok(res, items.slice(0, limit), { total: items.length });
      return true;
    }

    let params;
    if ((params = matchRoute(method, pathname, '/api/v1/instruments/:symbol', 'GET'))) {
      const inst = engine.getInstrument(params.symbol);
      const holding = db.data.holdings.find((h) => h.symbol === inst.symbol) || null;
      const position = db.data.positions.find((p) => p.symbol === inst.symbol) || null;
      const depth = simulator.getMarketDepth(inst.symbol);
      ok(res, {
        ...inst,
        holding: holding
          ? {
              ...holding,
              currentValue: Number((holding.quantity * inst.price).toFixed(2)),
              pnl: Number((holding.quantity * inst.price - holding.investedValue).toFixed(2)),
            }
          : null,
        position,
        depth,
      });
      return true;
    }

    if ((params = matchRoute(method, pathname, '/api/v1/instruments/:symbol/candles', 'GET'))) {
      const tf = (query.timeframe || '1M').toUpperCase();
      const candles = simulator.getCandles(params.symbol, tf);
      ok(res, { symbol: params.symbol.toUpperCase(), timeframe: tf, candles });
      return true;
    }

    if ((params = matchRoute(method, pathname, '/api/v1/instruments/:symbol/depth', 'GET'))) {
      ok(res, simulator.getMarketDepth(params.symbol));
      return true;
    }

    // ==================== PORTFOLIO & HOLDINGS ====================
    if (method === 'GET' && pathname === '/api/v1/portfolio') {
      ok(res, engine.getPortfolioSnapshot());
      return true;
    }

    if (method === 'GET' && pathname === '/api/v1/holdings') {
      const snap = engine.getPortfolioSnapshot();
      let holdings = snap.holdings;
      if (query.category) {
        holdings = holdings.filter((h) => h.category === query.category.toUpperCase());
      }
      ok(res, holdings, { summary: snap.summary });
      return true;
    }

    if (method === 'GET' && pathname === '/api/v1/positions') {
      ok(res, engine.getPortfolioSnapshot().positions);
      return true;
    }

    if ((params = matchRoute(method, pathname, '/api/v1/positions/:symbol/square-off', 'POST'))) {
      const order = engine.squareOffPosition(params.symbol, caller);
      if (caller?.isAgent) {
        auth.logAgentAudit({ caller, method, endpoint: pathname, action: 'SQUARE_OFF', symbol: params.symbol.toUpperCase(), statusCode: 200, summary: `Squared off ${order.quantity} ${order.symbol} @ ₹${order.avgFillPrice}`, latencyMs: Date.now() - start });
      }
      ok(res, order);
      return true;
    }

    // ==================== ORDERS & TRADING ====================
    if (method === 'POST' && pathname === '/api/v1/orders/preview') {
      const body = await readJsonBody(req);
      ok(res, engine.previewOrder(body, caller));
      return true;
    }

    if (method === 'POST' && pathname === '/api/v1/orders/batch') {
      const body = await readJsonBody(req);
      const list = Array.isArray(body.orders) ? body.orders : [];
      if (list.length === 0 || list.length > 25) {
        throw new AppError(400, 'INVALID_BATCH', 'Provide between 1 and 25 orders in "orders" array.');
      }
      const results = list.map((ord) => {
        try {
          const placed = engine.placeOrder(ord, caller);
          return { ok: true, order: placed };
        } catch (err) {
          return { ok: false, symbol: ord.symbol, error: { code: err.code || 'ORDER_FAILED', message: err.message } };
        }
      });
      auth.logAgentAudit({
        caller,
        method,
        endpoint: pathname,
        action: 'BATCH_ORDERS',
        statusCode: 200,
        summary: `Batch of ${list.length}: ${results.filter((r) => r.ok).length} succeeded`,
        latencyMs: Date.now() - start,
      });
      ok(res, { results, succeeded: results.filter((r) => r.ok).length, failed: results.filter((r) => !r.ok).length });
      return true;
    }

    if (method === 'GET' && pathname === '/api/v1/orders') {
      let orders = [...db.data.orders];
      if (query.status && query.status !== 'ALL') {
        orders = orders.filter((o) => o.status === query.status.toUpperCase());
      }
      if (query.symbol) {
        orders = orders.filter((o) => o.symbol === query.symbol.toUpperCase());
      }
      if (query.source && query.source !== 'ALL') {
        orders = orders.filter((o) => o.source === query.source.toUpperCase());
      }
      ok(res, orders, { total: orders.length });
      return true;
    }

    if (method === 'POST' && pathname === '/api/v1/orders') {
      const idemKey = req.headers['idempotency-key'] ? String(req.headers['idempotency-key']).trim() : null;
      if (idemKey) {
        const cached = auth.getIdempotentResponse(idemKey);
        if (cached) {
          ok(res, cached.data, { idempotentReplay: true }, cached.statusCode, { 'X-Idempotent-Replay': 'true' });
          return true;
        }
      }
      const body = await readJsonBody(req);
      const order = engine.placeOrder(body, caller, idemKey);
      if (idemKey) auth.saveIdempotentResponse(idemKey, 201, order);
      auth.logAgentAudit({
        caller,
        method,
        endpoint: pathname,
        action: 'PLACE_ORDER',
        symbol: order.symbol,
        statusCode: 201,
        summary: `${order.side} ${order.quantity} ${order.symbol} (${order.orderType}) ${order.status === 'FILLED' ? `@ ₹${order.avgFillPrice}` : '@ limit ₹' + order.limitPrice}`,
        latencyMs: Date.now() - start,
      });
      simulator.broadcast('order', { order });
      ok(res, order, { portfolio: engine.getPortfolioSnapshot().summary }, 201);
      return true;
    }

    if ((params = matchRoute(method, pathname, '/api/v1/orders/:id', 'GET'))) {
      const order = db.data.orders.find((o) => o.id === params.id);
      if (!order) throw new AppError(404, 'ORDER_NOT_FOUND', `Order "${params.id}" not found.`);
      ok(res, order);
      return true;
    }

    if ((params = matchRoute(method, pathname, '/api/v1/orders/:id', 'PATCH'))) {
      const body = await readJsonBody(req);
      const order = engine.modifyOrder(params.id, body);
      ok(res, order);
      return true;
    }

    if ((params = matchRoute(method, pathname, '/api/v1/orders/:id', 'DELETE'))) {
      const order = engine.cancelOrder(params.id);
      ok(res, order);
      return true;
    }

    // ==================== SIPs ====================
    if (method === 'GET' && pathname === '/api/v1/sips') {
      ok(res, db.data.sips);
      return true;
    }

    if (method === 'POST' && pathname === '/api/v1/sips') {
      const body = await readJsonBody(req);
      const sip = engine.createSip(body, caller);
      auth.logAgentAudit({ caller, method, endpoint: pathname, action: 'CREATE_SIP', symbol: sip.symbol, statusCode: 201, summary: `SIP ₹${sip.amount}/${sip.frequency} in ${sip.symbol}`, latencyMs: Date.now() - start });
      ok(res, sip, {}, 201);
      return true;
    }

    if ((params = matchRoute(method, pathname, '/api/v1/sips/:id/execute', 'POST'))) {
      const result = engine.executeSipNow(params.id, caller);
      ok(res, result);
      return true;
    }

    if ((params = matchRoute(method, pathname, '/api/v1/sips/:id/status', 'PATCH'))) {
      const body = await readJsonBody(req);
      ok(res, engine.updateSipStatus(params.id, body.status));
      return true;
    }

    // ==================== IPOs ====================
    if (method === 'GET' && pathname === '/api/v1/ipos') {
      const ipos = db.data.instruments.filter((i) => i.category === 'IPO');
      ok(res, { ipos, applications: db.data.ipoApplications });
      return true;
    }

    if (method === 'POST' && pathname === '/api/v1/ipos/apply') {
      const body = await readJsonBody(req);
      const app = engine.applyIpo(body, caller);
      auth.logAgentAudit({ caller, method, endpoint: pathname, action: 'APPLY_IPO', symbol: app.symbol, statusCode: 201, summary: `Applied ${app.lots} lot(s) of ${app.name} (blocked ₹${app.blockedAmount})`, latencyMs: Date.now() - start });
      ok(res, app, {}, 201);
      return true;
    }

    if ((params = matchRoute(method, pathname, '/api/v1/ipos/applications/:id/allot', 'POST'))) {
      const body = await readJsonBody(req);
      ok(res, engine.simulateIpoAllotment(params.id, body.outcome || null));
      return true;
    }

    // ==================== FIXED DEPOSITS ====================
    if (method === 'GET' && pathname === '/api/v1/fds') {
      const products = db.data.instruments.filter((i) => i.category === 'FD');
      ok(res, { products, activeFds: db.data.fixedDeposits });
      return true;
    }

    if (method === 'POST' && pathname === '/api/v1/fds') {
      const body = await readJsonBody(req);
      const fd = engine.openFixedDeposit(body, caller);
      auth.logAgentAudit({ caller, method, endpoint: pathname, action: 'BOOK_FD', symbol: fd.symbol, statusCode: 201, summary: `Booked FD ₹${fd.principal} @ ${fd.interestRatePct}% with ${fd.issuer}`, latencyMs: Date.now() - start });
      ok(res, fd, {}, 201);
      return true;
    }

    if ((params = matchRoute(method, pathname, '/api/v1/fds/:id/redeem', 'POST'))) {
      ok(res, engine.redeemFixedDeposit(params.id));
      return true;
    }

    // ==================== TRANSACTIONS & WALLET ====================
    if (method === 'GET' && pathname === '/api/v1/transactions') {
      let txns = [...db.data.transactions];
      if (query.type && query.type !== 'ALL') {
        txns = txns.filter((t) => t.type === query.type.toUpperCase());
      }
      if (query.symbol) {
        txns = txns.filter((t) => t.symbol === query.symbol.toUpperCase());
      }
      if (query.source && query.source !== 'ALL') {
        txns = txns.filter((t) => t.source === query.source.toUpperCase());
      }
      ok(res, txns, { total: txns.length });
      return true;
    }

    if (method === 'POST' && pathname === '/api/v1/wallet/deposit') {
      const body = await readJsonBody(req);
      const acct = engine.addVirtualFunds(body.amount, body.note || 'Virtual wallet top-up');
      ok(res, acct);
      return true;
    }

    if (method === 'POST' && pathname === '/api/v1/wallet/reset') {
      const body = await readJsonBody(req);
      const acct = engine.resetSandboxAccount(body.startingCash);
      ok(res, acct);
      return true;
    }

    // ==================== WATCHLISTS ====================
    if (method === 'GET' && pathname === '/api/v1/watchlists') {
      const instMap = new Map(db.data.instruments.map((i) => [i.symbol, i]));
      const result = db.data.watchlists.map((wl) => ({
        ...wl,
        items: db.data.watchlistItems
          .filter((it) => it.watchlistId === wl.id)
          .map((it) => ({
            ...it,
            instrument: instMap.get(it.symbol) || null,
          }))
          .filter((it) => it.instrument),
      }));
      ok(res, result);
      return true;
    }

    if (method === 'POST' && pathname === '/api/v1/watchlists') {
      const body = await readJsonBody(req);
      if (body.symbol) {
        const wlId = body.watchlistId || db.data.watchlists[0]?.id;
        const wl = db.data.watchlists.find((w) => w.id === wlId);
        if (!wl) throw new AppError(404, 'WATCHLIST_NOT_FOUND', 'Watchlist not found.');
        const inst = engine.getInstrument(body.symbol);
        const exists = db.data.watchlistItems.find((i) => i.watchlistId === wl.id && i.symbol === inst.symbol);
        if (exists) {
          ok(res, exists, { alreadyAdded: true });
          return true;
        }
        const item = { id: db.newId('wli'), watchlistId: wl.id, symbol: inst.symbol, addedAt: new Date().toISOString() };
        db.data.watchlistItems.push(item);
        db.markDirty(true);
        ok(res, item, {}, 201);
        return true;
      }
      const name = String(body.name || '').trim();
      if (!name) throw new AppError(400, 'INVALID_NAME', 'Watchlist name required.');
      const wl = { id: db.newId('wl'), name: name.slice(0, 40), createdAt: new Date().toISOString() };
      db.data.watchlists.push(wl);
      db.markDirty(true);
      ok(res, wl, {}, 201);
      return true;
    }

    if ((params = matchRoute(method, pathname, '/api/v1/watchlists/:watchlistId/items/:symbol', 'DELETE'))) {
      const sym = params.symbol.toUpperCase();
      db.data.watchlistItems = db.data.watchlistItems.filter(
        (i) => !(i.watchlistId === params.watchlistId && i.symbol === sym)
      );
      db.markDirty(true);
      ok(res, { removed: sym });
      return true;
    }

    // ==================== ALERTS ====================
    if (method === 'GET' && pathname === '/api/v1/alerts') {
      ok(res, db.data.alerts);
      return true;
    }

    if (method === 'POST' && pathname === '/api/v1/alerts') {
      const body = await readJsonBody(req);
      const inst = engine.getInstrument(body.symbol);
      const targetPrice = Number(body.targetPrice);
      const condition = String(body.condition || 'ABOVE').toUpperCase() === 'BELOW' ? 'BELOW' : 'ABOVE';
      if (!Number.isFinite(targetPrice) || targetPrice <= 0) {
        throw new AppError(400, 'INVALID_PRICE', 'Valid positive targetPrice required.');
      }
      const alert = {
        id: db.newId('alt'),
        symbol: inst.symbol,
        name: inst.name,
        condition,
        targetPrice,
        currentPriceAtCreation: inst.price,
        status: 'ACTIVE',
        createdAt: new Date().toISOString(),
      };
      db.data.alerts.unshift(alert);
      db.markDirty(true);
      ok(res, alert, {}, 201);
      return true;
    }

    if ((params = matchRoute(method, pathname, '/api/v1/alerts/:id', 'DELETE'))) {
      db.data.alerts = db.data.alerts.filter((a) => a.id !== params.id);
      db.markDirty(true);
      ok(res, { deleted: params.id });
      return true;
    }

    // ==================== AI AGENTS: KEYS & AUDIT ====================
    if (method === 'GET' && pathname === '/api/v1/agent/keys') {
      ok(res, db.data.apiKeys.map(auth.sanitizeKey));
      return true;
    }

    if (method === 'POST' && pathname === '/api/v1/agent/keys') {
      const body = await readJsonBody(req);
      const created = auth.createApiKey(body);
      ok(res, created, {}, 201);
      return true;
    }

    if ((params = matchRoute(method, pathname, '/api/v1/agent/keys/:id', 'PATCH'))) {
      const body = await readJsonBody(req);
      const key = db.data.apiKeys.find((k) => k.id === params.id);
      if (!key) throw new AppError(404, 'KEY_NOT_FOUND', 'API key not found.');
      if (typeof body.active === 'boolean') key.active = body.active;
      if (body.maxOrderValue !== undefined) key.maxOrderValue = Math.max(0, Number(body.maxOrderValue) || 0);
      if (body.maxDailySpend !== undefined) key.maxDailySpend = Math.max(0, Number(body.maxDailySpend) || 0);
      if (Array.isArray(body.allowedCategories)) key.allowedCategories = body.allowedCategories;
      db.markDirty(true);
      ok(res, auth.sanitizeKey(key));
      return true;
    }

    if ((params = matchRoute(method, pathname, '/api/v1/agent/keys/:id', 'DELETE'))) {
      const before = db.data.apiKeys.length;
      db.data.apiKeys = db.data.apiKeys.filter((k) => k.id !== params.id);
      if (db.data.apiKeys.length === before) throw new AppError(404, 'KEY_NOT_FOUND', 'API key not found.');
      db.markDirty(true);
      ok(res, { revoked: params.id });
      return true;
    }

    if (method === 'GET' && pathname === '/api/v1/agent/audit') {
      const limit = Math.min(200, Math.max(1, Number(query.limit) || 100));
      ok(res, db.data.agentAuditLog.slice(0, limit), { total: db.data.agentAuditLog.length });
      return true;
    }

    // ==================== SETTINGS & SNAPSHOTS ====================
    if (method === 'GET' && pathname === '/api/v1/settings') {
      ok(res, {
        feeModel: db.data.meta.feeModel,
        feeModels: Object.fromEntries(Object.entries(FEE_MODELS).map(([k, v]) => [k, v.label])),
        marketStatus: db.data.meta.marketStatus,
        tickIntervalMs: db.data.meta.tickIntervalMs,
        usdInrRate: db.data.meta.usdInrRate,
        db: db.getStats(),
      });
      return true;
    }

    if (method === 'PATCH' && pathname === '/api/v1/settings') {
      const body = await readJsonBody(req);
      if (body.feeModel && FEE_MODELS[body.feeModel]) {
        db.data.meta.feeModel = body.feeModel;
      }
      if (body.tickIntervalMs) {
        simulator.setIntervalMs(body.tickIntervalMs);
      }
      if (body.marketStatus) {
        simulator.setStatus(body.marketStatus);
      }
      db.markDirty(true);
      ok(res, {
        feeModel: db.data.meta.feeModel,
        marketStatus: db.data.meta.marketStatus,
        tickIntervalMs: db.data.meta.tickIntervalMs,
      });
      return true;
    }

    if (method === 'GET' && pathname === '/api/v1/settings/export') {
      ok(res, db.exportSnapshot());
      return true;
    }

    if (method === 'POST' && pathname === '/api/v1/settings/import') {
      const body = await readJsonBody(req, 15 * 1024 * 1024);
      ok(res, db.importSnapshot(body.snapshot || body));
      return true;
    }

    fail(res, 404, 'ROUTE_NOT_FOUND', `API endpoint not found: ${method} ${pathname}`);
    return true;
  } catch (err) {
    const status = err.statusCode || 500;
    const code = err.code || 'INTERNAL_ERROR';
    const message = err.message || 'Unexpected server error';
    if (status >= 500) {
      console.error(`[API ERROR] ${method} ${pathname}:`, err);
    }
    if (caller?.isAgent && !isReadSafe(method)) {
      auth.logAgentAudit({
        caller,
        method,
        endpoint: pathname,
        action: 'ERROR',
        statusCode: status,
        summary: `${code}: ${message}`,
        latencyMs: Date.now() - start,
      });
    }
    fail(res, status, code, message, err.details || null);
    return true;
  }
}

function isReadSafe(method) {
  return method === 'GET' || method === 'HEAD' || method === 'OPTIONS';
}

module.exports = { handleApi };
