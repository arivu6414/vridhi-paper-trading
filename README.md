# Vridhi — Paper Investing & AI Agent Trading Platform

**Vridhi** is a full-stack, original Groww-inspired paper-trading investment platform built for **virtual money only**. It ships with a real backend, persistent transactional database, simulated live market engine, complete multi-asset trading workflows, portfolio analytics dashboard, and a first-class **REST API suite for external AI agents**.

> **Zero external npm dependencies required.** Works out of the box on Node.js 18+ with instant startup.

---

## Features

### Supported Investment Categories
- **Indian Stocks (NSE/BSE)** — 24 large-cap & mid-cap stocks with Delivery (`CNC`) and Intraday (`MIS`, 5x virtual margin), fundamentals, quarterly revenue/profit charts, and simulated 5-level bid/ask market depth
- **Mutual Funds** — 14 Direct Growth funds (Flexi Cap, Index, Small Cap, Mid Cap, ELSS Tax Saver, International FoF, Liquid/Debt, Hybrid, Commodity) with lumpsum investing, redemption, and recurring **SIP** plans
- **ETFs** — 10 Index, Gold, Silver, Liquid, Gilt, Sector, and Global ETFs
- **Bonds & Treasury Bills** — Government Securities (G-Secs), 91/182/364-Day RBI T-Bills, AAA PSU Corporate Bonds, and SDLs with YTM & maturity tracking
- **Digital Gold, Silver & SGBs** — Buy/sell 24K 99.9% Gold and 999 Silver by ₹ amount or grams with 3% GST & sell spread simulation, plus RBI Sovereign Gold Bonds (2.5% coupon)
- **IPOs** — Open, Upcoming, and Listed Mainboard IPOs with GMP, subscription ratios, virtual UPI mandate blocking, and instant allotment/refund simulation
- **Futures & Options (F&O)** — Index & stock Futures and Call/Put Options with lot-size validation, OI, IV, Delta, and virtual margin blocking
- **Fixed Deposits (FDs)** — Virtual FDs up to 8.65% p.a. with quarterly compounding calculator, senior citizen bonus, and premature withdrawal simulation
- **US Stocks (INR)** — Fractional investing in AAPL, MSFT, NVDA, GOOGL, AMZN, and TSLA priced in INR using simulated FX rate

### Paper-Trading Engine & Analytics
- Virtual wallet starting at **₹10,00,000** (pre-seeded with starter multi-asset holdings so the dashboard feels alive immediately; top-up or reset anytime)
- Order types: **MARKET**, **LIMIT**, **STOP_LOSS**, **STOP_LOSS_LIMIT**, and **SIP**
- Background limit/stop-loss matching engine evaluated on every simulated tick
- Realistic Indian brokerage & statutory tax model (STT, Exchange Txn, SEBI Turnover, Stamp Duty, GST, FX markup) — toggleable with Zero Brokerage Sandbox Mode
- Weighted-average cost basis, realized & unrealized P&L, Sharpe ratio, annualized volatility, max drawdown, diversification score, and portfolio equity curve vs **NIFTY 50**
- Real-time **Server-Sent Events (SSE)** price streaming with live tick flash animations
- Multi-watchlist manager, price alerts, full cash ledger, order receipt modals, and CSV export

---

## Quick Start

Requires **Node.js 18+**. No `npm install` needed!

```bash
cd vridhi
node server/index.js
```

Or on Windows, double-click **`start.bat`**.

Then open:
- **Web App:** http://localhost:3000
- **REST API Base:** http://localhost:3000/api/v1
- **OpenAPI 3.1 Spec:** http://localhost:3000/api/v1/openapi.json
- **LLM / MCP Tool Schemas:** http://localhost:3000/api/v1/agent/tools

---

## Connecting External AI Agents

Vridhi is built so external AI agents (OpenAI, Anthropic, LangChain, MCP servers, custom bots) can discover markets, preview fees, and execute virtual orders safely.

### Authentication
Pass an API key in either header:
- `X-API-Key: <your_api_key>`
- `Authorization: Bearer <your_api_key>`

A pre-seeded sandbox demo key is ready immediately (and can be copied/revoked inside the **AI Agents** tab):
```
vr_demo_agent_live_key_2026_paper_only
```

### Guardrails & Safety
Every API key created in the **AI Agents** console supports:
- **Scopes:** `read`, `trade`, `manage_portfolio`
- **Max Order Value (₹)**
- **Max Daily Spend (₹)**
- **Allowed Asset Categories**
- **One-click Kill Switch** & instant revocation
- **`Idempotency-Key` header** to prevent duplicate order execution on retries
- **Full Audit Log** recording actor, endpoint, HTTP status, latency, and trade summary

### Key REST Endpoints

| Method | Endpoint | Purpose |
|--------|----------|---------|
| `GET` | `/api/v1/health` | Health check & DB stats |
| `GET` | `/api/v1/market/overview` | Indices, gainers, losers, top funds, open IPOs |
| `GET` | `/api/v1/instruments` | Search & filter across all asset classes (`?category=`, `?q=`, `?sort=`, `?sparkline=true`) |
| `GET` | `/api/v1/instruments/:symbol` | Full quote, fundamentals, holdings & 5-level depth |
| `GET` | `/api/v1/instruments/:symbol/candles` | Historical OHLCV (`?timeframe=1D\|1W\|1M\|6M\|1Y\|3Y\|5Y\|ALL`) |
| `GET` | `/api/v1/portfolio` | Cash balance, holdings, positions, allocation, Sharpe/drawdown |
| `POST` | `/api/v1/orders/preview` | Dry-run order: margin, Indian charges, blockers |
| `POST` | `/api/v1/orders` | Place BUY/SELL order (`MARKET`, `LIMIT`, `STOP_LOSS`) |
| `POST` | `/api/v1/orders/batch` | Execute up to 25 orders in one call |
| `PATCH` / `DELETE` | `/api/v1/orders/:id` | Modify or cancel an OPEN order |
| `POST` | `/api/v1/sips` | Create recurring SIP plan |
| `POST` | `/api/v1/ipos/apply` | Apply for an OPEN IPO (virtual mandate block) |
| `POST` | `/api/v1/ipos/applications/:id/allot` | Simulate IPO allotment or refund |
| `POST` | `/api/v1/fds` | Open virtual Fixed Deposit |
| `GET` | `/api/v1/transactions` | Full cash flow ledger |
| `GET` | `/api/v1/stream/prices` | Real-time SSE price tick stream |
| `POST` | `/api/v1/market/control` | Pause/resume sim, adjust speed, trigger rally/correction |
| `POST` | `/api/v1/market/price` | Override a symbol price (for testing LIMIT/SL triggers) |
| `GET` | `/api/v1/agent/tools` | Tool schemas for OpenAI / Anthropic / MCP agents |
| `GET` | `/api/v1/openapi.json` | Full OpenAPI 3.1 specification |

### Example Agent Scripts
- **Node.js:** `node examples/agent_demo.mjs`
- **Python:** `python examples/agent_demo.py`

### Example cURL
```bash
# Check virtual portfolio
curl -H "X-API-Key: vr_demo_agent_live_key_2026_paper_only" \
  http://localhost:3000/api/v1/portfolio

# Place an idempotent paper BUY order
curl -X POST http://localhost:3000/api/v1/orders \
  -H "Content-Type: application/json" \
  -H "X-API-Key: vr_demo_agent_live_key_2026_paper_only" \
  -H "Idempotency-Key: agent-demo-001" \
  -d '{"symbol":"INFY","side":"BUY","orderType":"MARKET","quantity":5,"notes":"Momentum trade"}'
```

---

## Persistence & Architecture

Data is persisted automatically in `data/vridhi.db.json` using **atomic temp-file rename writes**, a write-ahead log (`data/vridhi.wal.log`), automatic pre-reset/pre-import backups (`data/backups/`), and rollback-safe `withTransaction()` semantics inside the trading engine.

A reference PostgreSQL/SQLite schema is provided in `docs/schema.sql`.

---

## Disclaimer

Vridhi is an independent, original **paper-trading simulator**. All market prices, fundamentals, IPO GMPs, and balances are simulated using virtual money for educational, UI, and AI-agent testing purposes only. It is not affiliated with Groww or any real brokerage.
