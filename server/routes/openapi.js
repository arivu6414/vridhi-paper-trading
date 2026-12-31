'use strict';

const { API_VERSION, APP_NAME } = require('../config');

function buildOpenApiSpec(baseUrl = 'http://localhost:3000') {
  return {
    openapi: '3.1.0',
    info: {
      title: `${APP_NAME} Paper Trading & AI Agent REST API`,
      version: API_VERSION,
      description:
        'Virtual-money Indian investment platform supporting Stocks, Mutual Funds, ETFs, Bonds, Digital Gold & Silver, SGBs, IPOs, F&O, Fixed Deposits, and US Stocks. Authenticate AI agents using `X-API-Key: <key>` or `Authorization: Bearer <key>`. Supports `Idempotency-Key` headers on order placement.',
    },
    servers: [{ url: baseUrl, description: 'Vridhi Local Paper-Trading Server' }],
    security: [{ ApiKeyAuth: [] }, { BearerAuth: [] }],
    components: {
      securitySchemes: {
        ApiKeyAuth: { type: 'apiKey', in: 'header', name: 'X-API-Key' },
        BearerAuth: { type: 'http', scheme: 'bearer' },
      },
      schemas: {
        Envelope: {
          type: 'object',
          properties: {
            ok: { type: 'boolean' },
            data: {},
            error: {
              type: ['object', 'null'],
              properties: {
                code: { type: 'string' },
                message: { type: 'string' },
              },
            },
            meta: { type: 'object' },
          },
        },
        OrderRequest: {
          type: 'object',
          required: ['symbol', 'side'],
          properties: {
            symbol: { type: 'string', example: 'INFY' },
            side: { type: 'string', enum: ['BUY', 'SELL'] },
            orderType: {
              type: 'string',
              enum: ['MARKET', 'LIMIT', 'STOP_LOSS', 'STOP_LOSS_LIMIT'],
              default: 'MARKET',
            },
            product: { type: 'string', enum: ['CNC', 'MIS'], default: 'CNC' },
            quantity: { type: 'number', example: 10 },
            amount: { type: 'number', description: 'Optional INR amount instead of quantity' },
            limitPrice: { type: 'number', example: 1850 },
            triggerPrice: { type: 'number', example: 1840 },
            notes: { type: 'string', example: 'Momentum rebalance by AI agent' },
          },
        },
      },
    },
    paths: {
      '/api/v1/health': { get: { summary: 'Health & runtime status', tags: ['System'], responses: { 200: { description: 'OK' } } } },
      '/api/v1/market/overview': { get: { summary: 'Indices, gainers, losers, featured categories', tags: ['Market'], responses: { 200: { description: 'OK' } } } },
      '/api/v1/market/control': { post: { summary: 'Pause/resume simulator, set interval, or trigger market shock', tags: ['Market'], responses: { 200: { description: 'OK' } } } },
      '/api/v1/market/price': { post: { summary: 'Override simulated price for a symbol (testing limit/SL triggers)', tags: ['Market'], responses: { 200: { description: 'OK' } } } },
      '/api/v1/instruments': {
        get: {
          summary: 'List & search instruments across all categories',
          tags: ['Instruments'],
          parameters: [
            { name: 'category', in: 'query', schema: { type: 'string' }, description: 'STOCK|MUTUAL_FUND|ETF|BOND|GOLD|SILVER|SGB|IPO|FNO|FD|US_STOCK' },
            { name: 'q', in: 'query', schema: { type: 'string' }, description: 'Search by symbol, name, or sector' },
            { name: 'sector', in: 'query', schema: { type: 'string' } },
            { name: 'sort', in: 'query', schema: { type: 'string' }, description: 'dayChangePct_desc|dayChangePct_asc|price_desc|price_asc|ret1y_desc' },
          ],
          responses: { 200: { description: 'OK' } },
        },
      },
      '/api/v1/instruments/{symbol}': { get: { summary: 'Get full quote, fundamentals, financials, and depth', tags: ['Instruments'], responses: { 200: { description: 'OK' } } } },
      '/api/v1/instruments/{symbol}/candles': { get: { summary: 'Get historical OHLCV candles (1D, 1W, 1M, 6M, 1Y, 3Y, 5Y, ALL)', tags: ['Instruments'], responses: { 200: { description: 'OK' } } } },
      '/api/v1/instruments/{symbol}/depth': { get: { summary: 'Get simulated 5-level bid/ask order book depth', tags: ['Instruments'], responses: { 200: { description: 'OK' } } } },
      '/api/v1/portfolio': { get: { summary: 'Full portfolio snapshot, holdings, positions, allocation & risk analytics', tags: ['Portfolio'], responses: { 200: { description: 'OK' } } } },
      '/api/v1/holdings': { get: { summary: 'List current holdings with live P&L', tags: ['Portfolio'], responses: { 200: { description: 'OK' } } } },
      '/api/v1/positions': { get: { summary: 'List active intraday positions', tags: ['Portfolio'], responses: { 200: { description: 'OK' } } } },
      '/api/v1/positions/{symbol}/square-off': { post: { summary: 'Square off an open MIS position', tags: ['Portfolio'], responses: { 200: { description: 'OK' } } } },
      '/api/v1/orders/preview': {
        post: {
          summary: 'Dry-run order preview (margin, charges, post-trade balance, blockers)',
          tags: ['Trading'],
          requestBody: { required: true, content: { 'application/json': { schema: { $ref: '#/components/schemas/OrderRequest' } } } },
          responses: { 200: { description: 'OK' } },
        },
      },
      '/api/v1/orders': {
        get: { summary: 'List orders with optional status/symbol/source filters', tags: ['Trading'], responses: { 200: { description: 'OK' } } },
        post: {
          summary: 'Place a BUY or SELL paper order (supports Idempotency-Key header)',
          tags: ['Trading'],
          requestBody: { required: true, content: { 'application/json': { schema: { $ref: '#/components/schemas/OrderRequest' } } } },
          responses: { 201: { description: 'Order created' } },
        },
      },
      '/api/v1/orders/batch': { post: { summary: 'Execute multiple orders in a batch array', tags: ['Trading'], responses: { 200: { description: 'Batch result' } } } },
      '/api/v1/orders/{id}': {
        get: { summary: 'Get order details by ID', tags: ['Trading'], responses: { 200: { description: 'OK' } } },
        patch: { summary: 'Modify an OPEN order', tags: ['Trading'], responses: { 200: { description: 'OK' } } },
        delete: { summary: 'Cancel an OPEN order', tags: ['Trading'], responses: { 200: { description: 'OK' } } },
      },
      '/api/v1/sips': {
        get: { summary: 'List all SIP plans', tags: ['SIPs'], responses: { 200: { description: 'OK' } } },
        post: { summary: 'Create a recurring SIP plan', tags: ['SIPs'], responses: { 201: { description: 'Created' } } },
      },
      '/api/v1/sips/{id}/execute': { post: { summary: 'Execute a SIP installment immediately', tags: ['SIPs'], responses: { 200: { description: 'Executed' } } } },
      '/api/v1/sips/{id}/status': { patch: { summary: 'Pause, resume, or cancel a SIP', tags: ['SIPs'], responses: { 200: { description: 'Updated' } } } },
      '/api/v1/ipos': { get: { summary: 'List IPO catalog and user applications', tags: ['IPOs'], responses: { 200: { description: 'OK' } } } },
      '/api/v1/ipos/apply': { post: { summary: 'Apply for an OPEN IPO (blocks virtual mandate)', tags: ['IPOs'], responses: { 201: { description: 'Applied' } } } },
      '/api/v1/ipos/applications/{id}/allot': { post: { summary: 'Simulate IPO allotment or refund', tags: ['IPOs'], responses: { 200: { description: 'Processed' } } } },
      '/api/v1/fds': {
        get: { summary: 'List FD products and active user FDs', tags: ['Fixed Deposits'], responses: { 200: { description: 'OK' } } },
        post: { summary: 'Book a virtual Fixed Deposit', tags: ['Fixed Deposits'], responses: { 201: { description: 'Booked' } } },
      },
      '/api/v1/fds/{id}/redeem': { post: { summary: 'Redeem an active Fixed Deposit', tags: ['Fixed Deposits'], responses: { 200: { description: 'Redeemed' } } } },
      '/api/v1/transactions': { get: { summary: 'Full cash ledger & transaction history', tags: ['Ledger'], responses: { 200: { description: 'OK' } } } },
      '/api/v1/wallet/deposit': { post: { summary: 'Add virtual paper-trading funds', tags: ['Wallet'], responses: { 200: { description: 'Deposited' } } } },
      '/api/v1/wallet/reset': { post: { summary: 'Reset paper-trading account to fresh capital', tags: ['Wallet'], responses: { 200: { description: 'Reset' } } } },
      '/api/v1/watchlists': {
        get: { summary: 'Get all watchlists with live quotes', tags: ['Watchlists'], responses: { 200: { description: 'OK' } } },
        post: { summary: 'Create a watchlist or add item', tags: ['Watchlists'], responses: { 201: { description: 'Created' } } },
      },
      '/api/v1/alerts': {
        get: { summary: 'List price alerts', tags: ['Alerts'], responses: { 200: { description: 'OK' } } },
        post: { summary: 'Create a price alert (ABOVE/BELOW)', tags: ['Alerts'], responses: { 201: { description: 'Created' } } },
      },
      '/api/v1/agent/keys': {
        get: { summary: 'List AI agent API keys (secrets redacted)', tags: ['AI Agents'], responses: { 200: { description: 'OK' } } },
        post: { summary: 'Create a scoped AI agent API key with guardrails', tags: ['AI Agents'], responses: { 201: { description: 'Created' } } },
      },
      '/api/v1/agent/audit': { get: { summary: 'Live audit log of AI agent actions', tags: ['AI Agents'], responses: { 200: { description: 'OK' } } } },
      '/api/v1/agent/tools': { get: { summary: 'OpenAI / Anthropic / MCP-compatible tool definitions', tags: ['AI Agents'], responses: { 200: { description: 'OK' } } } },
      '/api/v1/stream/prices': { get: { summary: 'Server-Sent Events (SSE) live price tick stream', tags: ['Streaming'], responses: { 200: { description: 'SSE stream' } } } },
    },
  };
}

/** Tool schemas ready to plug directly into OpenAI / Anthropic / LangChain / MCP agents */
function buildAgentToolSchemas(baseUrl = 'http://localhost:3000') {
  return {
    baseUrl,
    authHeader: 'X-API-Key: <your_api_key>',
    tools: [
      {
        name: 'get_portfolio',
        method: 'GET',
        path: '/api/v1/portfolio',
        description: 'Fetch virtual cash balance, invested value, unrealized/realized P&L, holdings, sector/asset allocation, Sharpe ratio, max drawdown, and diversification score.',
        parameters: { type: 'object', properties: {}, required: [] },
      },
      {
        name: 'search_instruments',
        method: 'GET',
        path: '/api/v1/instruments',
        description: 'Discover Indian stocks, mutual funds, ETFs, bonds, digital gold/silver, SGBs, IPOs, F&O contracts, fixed deposits, and US stocks.',
        parameters: {
          type: 'object',
          properties: {
            category: { type: 'string', enum: ['STOCK', 'MUTUAL_FUND', 'ETF', 'BOND', 'GOLD', 'SILVER', 'SGB', 'IPO', 'FNO', 'FD', 'US_STOCK'] },
            q: { type: 'string', description: 'Search keyword' },
            sort: { type: 'string', description: 'dayChangePct_desc | dayChangePct_asc | price_desc | ret1y_desc' },
          },
          required: [],
        },
      },
      {
        name: 'get_instrument_quote',
        method: 'GET',
        path: '/api/v1/instruments/{symbol}',
        description: 'Get live price, fundamentals, financials, 52W range, and market depth for a symbol.',
        parameters: {
          type: 'object',
          properties: { symbol: { type: 'string', description: 'Ticker symbol e.g. RELIANCE, MF-PPFC, GOLDBEES, GOLD24K' } },
          required: ['symbol'],
        },
      },
      {
        name: 'preview_order',
        method: 'POST',
        path: '/api/v1/orders/preview',
        description: 'Dry-run an order to inspect exact brokerage, STT, GST, margin required, and whether balance/guardrails allow it.',
        parameters: {
          type: 'object',
          properties: {
            symbol: { type: 'string' },
            side: { type: 'string', enum: ['BUY', 'SELL'] },
            orderType: { type: 'string', enum: ['MARKET', 'LIMIT', 'STOP_LOSS'], default: 'MARKET' },
            product: { type: 'string', enum: ['CNC', 'MIS'], default: 'CNC' },
            quantity: { type: 'number' },
            amount: { type: 'number' },
            limitPrice: { type: 'number' },
            triggerPrice: { type: 'number' },
          },
          required: ['symbol', 'side'],
        },
      },
      {
        name: 'place_order',
        method: 'POST',
        path: '/api/v1/orders',
        description: 'Execute a virtual BUY or SELL order across stocks, mutual funds, ETFs, bonds, gold/silver, SGBs, F&O, or US stocks.',
        parameters: {
          type: 'object',
          properties: {
            symbol: { type: 'string' },
            side: { type: 'string', enum: ['BUY', 'SELL'] },
            orderType: { type: 'string', enum: ['MARKET', 'LIMIT', 'STOP_LOSS'], default: 'MARKET' },
            product: { type: 'string', enum: ['CNC', 'MIS'], default: 'CNC' },
            quantity: { type: 'number' },
            amount: { type: 'number', description: 'Invest by rupee amount (auto-computes units/qty)' },
            limitPrice: { type: 'number' },
            triggerPrice: { type: 'number' },
            notes: { type: 'string', description: 'Reasoning trace logged in audit trail' },
          },
          required: ['symbol', 'side'],
        },
      },
      {
        name: 'create_sip',
        method: 'POST',
        path: '/api/v1/sips',
        description: 'Start a recurring paper SIP in a mutual fund, ETF, stock, or digital gold/silver.',
        parameters: {
          type: 'object',
          properties: {
            symbol: { type: 'string' },
            amount: { type: 'number' },
            frequency: { type: 'string', enum: ['MONTHLY', 'WEEKLY'], default: 'MONTHLY' },
            dayOfMonth: { type: 'number', default: 5 },
          },
          required: ['symbol', 'amount'],
        },
      },
      {
        name: 'apply_ipo',
        method: 'POST',
        path: '/api/v1/ipos/apply',
        description: 'Apply for an OPEN IPO by blocking virtual funds as a UPI mandate.',
        parameters: {
          type: 'object',
          properties: {
            symbol: { type: 'string' },
            lots: { type: 'number', default: 1 },
            bidPrice: { type: 'number' },
          },
          required: ['symbol'],
        },
      },
      {
        name: 'book_fixed_deposit',
        method: 'POST',
        path: '/api/v1/fds',
        description: 'Open a virtual Fixed Deposit with quarterly compounding.',
        parameters: {
          type: 'object',
          properties: {
            symbol: { type: 'string' },
            principal: { type: 'number' },
            isSenior: { type: 'boolean', default: false },
          },
          required: ['symbol', 'principal'],
        },
      },
    ],
  };
}

module.exports = { buildOpenApiSpec, buildAgentToolSchemas };
