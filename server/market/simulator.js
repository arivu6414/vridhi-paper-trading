'use strict';

const { db } = require('../db');
const { generateCandlesForPrice } = require('../seed');
const { matchPendingOrders, getPortfolioSnapshot } = require('../engine/tradingEngine');
const { round2, pctChange, randn, clamp } = require('../utils/math');

class MarketSimulator {
  constructor() {
    this.timer = null;
    this.sseClients = new Set();
  }

  start() {
    this.stop();
    const interval = clamp(Number(db.data.meta.tickIntervalMs) || 3000, 1000, 30000);
    if (db.data.meta.marketStatus !== 'LIVE') return;
    this.timer = setInterval(() => this.tick(), interval);
  }

  stop() {
    if (this.timer) {
      clearInterval(this.timer);
      this.timer = null;
    }
  }

  setStatus(status) {
    const next = String(status).toUpperCase() === 'PAUSED' ? 'PAUSED' : 'LIVE';
    db.data.meta.marketStatus = next;
    db.markDirty(true);
    if (next === 'LIVE') this.start();
    else this.stop();
    this.broadcast('status', { marketStatus: next, tickIntervalMs: db.data.meta.tickIntervalMs });
    return { marketStatus: next, tickIntervalMs: db.data.meta.tickIntervalMs };
  }

  setIntervalMs(ms) {
    const clamped = clamp(Number(ms) || 3000, 1000, 30000);
    db.data.meta.tickIntervalMs = clamped;
    db.markDirty(true);
    if (db.data.meta.marketStatus === 'LIVE') this.start();
    return { marketStatus: db.data.meta.marketStatus, tickIntervalMs: clamped };
  }

  addSseClient(res) {
    this.sseClients.add(res);
    res.on('close', () => {
      this.sseClients.delete(res);
    });
  }

  broadcast(event, payload) {
    if (this.sseClients.size === 0) return;
    const msg = `event: ${event}\ndata: ${JSON.stringify(payload)}\n\n`;
    for (const client of this.sseClients) {
      try {
        client.write(msg);
      } catch (_err) {
        this.sseClients.delete(client);
      }
    }
  }

  tick(biasPct = 0) {
    const updates = [];
    const indexUpdates = [];
    const now = Date.now();

    // Update benchmark indices
    for (const idx of db.data.indices) {
      const shock = randn() * (idx.volatility || 0.0018) * 0.45 + biasPct / 100;
      const next = round2(Math.max(100, idx.price * (1 + shock)));
      idx.price = next;
      idx.high = round2(Math.max(idx.high, next));
      idx.low = round2(Math.min(idx.low, next));
      idx.dayChange = round2(next - idx.prevClose);
      idx.dayChangePct = pctChange(next, idx.prevClose);
      indexUpdates.push({
        symbol: idx.symbol,
        price: idx.price,
        dayChange: idx.dayChange,
        dayChangePct: idx.dayChangePct,
      });
    }

    // Update tradeable instruments
    for (const inst of db.data.instruments) {
      if (!inst.volatility || inst.volatility <= 0) continue;
      if (inst.category === 'IPO' && inst.fundamentals?.ipoStatus !== 'LISTED') continue;

      const drift = (inst.prevClose - inst.price) / Math.max(1, inst.prevClose) * 0.015; // soft mean reversion
      const shock = randn() * inst.volatility * 0.48 + drift + biasPct / 100;
      const next = round2(Math.max(0.5, inst.price * (1 + shock)));
      if (next === inst.price) continue;

      inst.price = next;
      inst.high = round2(Math.max(inst.high || next, next));
      inst.low = round2(Math.min(inst.low || next, next));
      inst.dayChange = round2(next - inst.prevClose);
      inst.dayChangePct = pctChange(next, inst.prevClose);
      inst.week52High = round2(Math.max(inst.week52High || next, next));
      inst.week52Low = round2(Math.min(inst.week52Low || next, next));
      if (inst.volume > 0) {
        inst.volume += Math.floor(Math.random() * 6500 + 800);
      }

      // Append/update last candle in 1D series
      const cMap = db.data.candles[inst.symbol];
      if (cMap && Array.isArray(cMap['1D']) && cMap['1D'].length > 0) {
        const last = cMap['1D'][cMap['1D'].length - 1];
        if (now - last.t > 60000) {
          cMap['1D'].push({ t: now, o: last.c, h: Math.max(last.c, next), l: Math.min(last.c, next), c: next, v: Math.floor(5000 + Math.random() * 25000) });
          if (cMap['1D'].length > 120) cMap['1D'].shift();
        } else {
          last.c = next;
          last.h = round2(Math.max(last.h, next));
          last.l = round2(Math.min(last.l, next));
          last.v += Math.floor(Math.random() * 2000);
        }
      }

      updates.push({
        symbol: inst.symbol,
        price: inst.price,
        dayChange: inst.dayChange,
        dayChangePct: inst.dayChangePct,
        volume: inst.volume,
      });
    }

    db.data.meta.tickCount = (db.data.meta.tickCount || 0) + 1;
    db.data.meta.lastTickAt = new Date().toISOString();

    // Check pending limit/stop-loss orders
    const filledOrders = matchPendingOrders();

    // Check price alerts
    const triggeredAlerts = [];
    for (const alert of db.data.alerts) {
      if (alert.status !== 'ACTIVE') continue;
      const inst = db.data.instruments.find((i) => i.symbol === alert.symbol);
      if (!inst) continue;
      if (
        (alert.condition === 'ABOVE' && inst.price >= alert.targetPrice) ||
        (alert.condition === 'BELOW' && inst.price <= alert.targetPrice)
      ) {
        alert.status = 'TRIGGERED';
        alert.triggeredAt = new Date().toISOString();
        alert.triggeredPrice = inst.price;
        triggeredAlerts.push(alert);
      }
    }

    // Record equity history snapshot every 20 ticks
    if (db.data.meta.tickCount % 20 === 0) {
      const snap = getPortfolioSnapshot();
      const today = new Date().toISOString().slice(0, 10);
      const last = db.data.equityHistory[db.data.equityHistory.length - 1];
      const point = {
        t: now,
        date: today,
        value: snap.summary.totalPortfolioValue,
        invested: snap.summary.investedValue,
        cash: snap.account.cashBalance,
        benchmark: db.data.indices[0]?.price || 24385.5,
      };
      if (last && last.date === today) {
        db.data.equityHistory[db.data.equityHistory.length - 1] = point;
      } else {
        db.data.equityHistory.push(point);
        if (db.data.equityHistory.length > 365) db.data.equityHistory.shift();
      }
    }

    db.markDirty(false);

    this.broadcast('tick', {
      ts: now,
      tickCount: db.data.meta.tickCount,
      indices: indexUpdates,
      prices: updates,
      filledOrders: filledOrders.map((o) => ({
        id: o.id,
        symbol: o.symbol,
        side: o.side,
        quantity: o.quantity,
        avgFillPrice: o.avgFillPrice,
      })),
      triggeredAlerts,
    });

    return { tickCount: db.data.meta.tickCount, updated: updates.length, filledOrders };
  }

  /** Allows AI agents or UI to set an explicit simulated price (great for testing LIMIT / SL orders!) */
  setPrice(symbol, newPrice) {
    const norm = String(symbol || '').toUpperCase();
    const inst = db.data.instruments.find((i) => i.symbol === norm);
    if (!inst) return null;
    const px = round2(Math.max(0.1, Number(newPrice)));
    inst.price = px;
    inst.high = round2(Math.max(inst.high || px, px));
    inst.low = round2(Math.min(inst.low || px, px));
    inst.dayChange = round2(px - inst.prevClose);
    inst.dayChangePct = pctChange(px, inst.prevClose);
    const filledOrders = matchPendingOrders();
    db.markDirty(true);
    this.broadcast('tick', {
      ts: Date.now(),
      tickCount: db.data.meta.tickCount,
      indices: [],
      prices: [{ symbol: inst.symbol, price: inst.price, dayChange: inst.dayChange, dayChangePct: inst.dayChangePct, volume: inst.volume }],
      filledOrders,
      triggeredAlerts: [],
    });
    return { instrument: inst, filledOrders };
  }

  getCandles(symbol, timeframe = '1M') {
    const norm = String(symbol || '').toUpperCase();
    const tf = String(timeframe || '1M').toUpperCase();
    const inst = db.data.instruments.find((i) => i.symbol === norm);
    if (!inst) return [];
    if (!db.data.candles[norm]) db.data.candles[norm] = {};
    if (!db.data.candles[norm][tf]) {
      db.data.candles[norm][tf] = generateCandlesForPrice(norm, inst.price, inst.volatility, tf);
      db.markDirty(false);
    }
    return db.data.candles[norm][tf];
  }

  /** Generates a realistic simulated 5-level bid/ask market depth ladder */
  getMarketDepth(symbol) {
    const norm = String(symbol || '').toUpperCase();
    const inst = db.data.instruments.find((i) => i.symbol === norm);
    if (!inst) return { bids: [], asks: [], spread: 0 };
    const step = inst.price >= 5000 ? 1.0 : inst.price >= 1000 ? 0.5 : inst.price >= 100 ? 0.1 : 0.05;
    const bids = [];
    const asks = [];
    let totalBidQty = 0;
    let totalAskQty = 0;
    for (let i = 1; i <= 5; i += 1) {
      const bidPx = round2(inst.price - step * i);
      const askPx = round2(inst.price + step * i);
      const bidQty = Math.floor(40 + Math.random() * 480 * (6 - i));
      const askQty = Math.floor(40 + Math.random() * 480 * (6 - i));
      totalBidQty += bidQty;
      totalAskQty += askQty;
      bids.push({ price: bidPx, qty: bidQty, orders: Math.floor(2 + Math.random() * 14) });
      asks.push({ price: askPx, qty: askQty, orders: Math.floor(2 + Math.random() * 14) });
    }
    return {
      symbol: inst.symbol,
      ltp: inst.price,
      bids,
      asks,
      totalBidQty,
      totalAskQty,
      spread: round2(asks[0].price - bids[0].price),
    };
  }
}

const simulator = new MarketSimulator();

module.exports = { simulator };
