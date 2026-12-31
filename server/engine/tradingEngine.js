'use strict';

const { DEFAULT_ACCOUNT_ID, DEFAULT_STARTING_CASH } = require('../config');
const { db } = require('../db');
const { calculateCharges } = require('./charges');
const { enforceAgentGuardrails, recordAgentTradeSpend } = require('./auth');
const { AppError } = require('../utils/http');
const {
  round2,
  round4,
  round6,
  pctChange,
  computePortfolioStats,
  computeFdMaturity,
} = require('../utils/math');

function getAccount(state = db.data) {
  const acct = state.accounts.find((a) => a.id === DEFAULT_ACCOUNT_ID) || state.accounts[0];
  if (!acct) {
    throw new AppError(500, 'ACCOUNT_MISSING', 'Primary paper-trading account not found.');
  }
  return acct;
}

function getInstrument(symbol, state = db.data) {
  const norm = String(symbol || '').trim().toUpperCase();
  const inst = state.instruments.find((i) => i.symbol.toUpperCase() === norm);
  if (!inst) {
    throw new AppError(404, 'INSTRUMENT_NOT_FOUND', `Instrument "${symbol}" not found.`);
  }
  return inst;
}

function getExecutionPrice(inst, side) {
  // Digital Gold & Silver have a realistic sell spread
  if ((inst.category === 'GOLD' || inst.category === 'SILVER') && String(side).toUpperCase() === 'SELL') {
    const spread = Number(inst.fundamentals?.sellSpreadPct || 0.025);
    return round2(inst.price * (1 - spread));
  }
  return round2(inst.price);
}

function addTransaction(state, { type, symbol = null, orderId = null, amount, direction, description, source = 'WEB_UI', agentName = null }) {
  const acct = getAccount(state);
  const txn = {
    id: db.newId('txn'),
    accountId: acct.id,
    type,
    symbol,
    orderId,
    amount: round2(amount),
    direction, // CREDIT | DEBIT | INFO
    balanceAfter: round2(acct.cashBalance),
    description,
    source,
    agentName,
    createdAt: new Date().toISOString(),
  };
  state.transactions.unshift(txn);
  return txn;
}

function normalizeQuantity(inst, rawQty, rawAmount, execPrice) {
  let qty = Number(rawQty);
  if ((!Number.isFinite(qty) || qty <= 0) && Number.isFinite(Number(rawAmount)) && Number(rawAmount) > 0) {
    const amt = Number(rawAmount);
    if (inst.fractional) {
      qty = inst.category === 'GOLD' || inst.category === 'SILVER'
        ? round4(amt / execPrice)
        : round4(amt / execPrice);
    } else {
      const lots = Math.floor(amt / (execPrice * (inst.lotSize || 1)));
      qty = lots * (inst.lotSize || 1);
    }
  }

  if (!Number.isFinite(qty) || qty <= 0) {
    throw new AppError(400, 'INVALID_QUANTITY', 'Provide a positive quantity or rupee amount.');
  }

  if (!inst.fractional) {
    if (!Number.isInteger(qty)) {
      throw new AppError(400, 'FRACTIONAL_NOT_ALLOWED', `${inst.symbol} requires whole integer quantities.`);
    }
    const lot = inst.lotSize || 1;
    if (lot > 1 && qty % lot !== 0) {
      throw new AppError(
        400,
        'INVALID_LOT_SIZE',
        `${inst.symbol} must be traded in multiples of lot size ${lot}.`
      );
    }
  } else {
    qty = round4(qty);
    if (qty < (inst.minQty || 0.0001)) {
      throw new AppError(400, 'BELOW_MIN_QTY', `Minimum quantity for ${inst.symbol} is ${inst.minQty}.`);
    }
  }
  return qty;
}

/**
 * Dry-run order calculation without mutating state.
 */
function previewOrder(params, caller = null) {
  const inst = getInstrument(params.symbol);
  if (inst.category === 'IPO') {
    throw new AppError(400, 'USE_IPO_ENDPOINT', 'Use POST /api/v1/ipos/apply to apply for IPOs.');
  }
  if (inst.category === 'FD') {
    throw new AppError(400, 'USE_FD_ENDPOINT', 'Use POST /api/v1/fds to open a Fixed Deposit.');
  }

  const side = String(params.side || 'BUY').toUpperCase();
  if (side !== 'BUY' && side !== 'SELL') {
    throw new AppError(400, 'INVALID_SIDE', 'Order side must be BUY or SELL.');
  }
  const orderType = String(params.orderType || 'MARKET').toUpperCase();
  const allowedTypes = ['MARKET', 'LIMIT', 'STOP_LOSS', 'STOP_LOSS_LIMIT'];
  if (!allowedTypes.includes(orderType)) {
    throw new AppError(400, 'INVALID_ORDER_TYPE', `Order type must be one of: ${allowedTypes.join(', ')}`);
  }
  const product = inst.category === 'STOCK' || inst.category === 'ETF'
    ? (String(params.product || 'CNC').toUpperCase() === 'MIS' ? 'MIS' : 'CNC')
    : 'CNC';

  const marketExecPrice = getExecutionPrice(inst, side);
  const effectivePrice =
    (orderType === 'LIMIT' || orderType === 'STOP_LOSS_LIMIT') && Number(params.limitPrice) > 0
      ? round2(Number(params.limitPrice))
      : marketExecPrice;

  const qty = normalizeQuantity(inst, params.quantity, params.amount, effectivePrice);

  const grossValue = round2(qty * effectivePrice);
  const charges = calculateCharges({
    category: inst.category,
    side,
    product,
    grossValue,
    feeModelKey: db.data.meta.feeModel,
  });

  // Margin required (F&O futures use marginPct, MIS uses 20% intraday leverage)
  let requiredMargin = grossValue;
  if (inst.category === 'FNO' && inst.fundamentals?.contractType === 'FUTURE') {
    requiredMargin = round2(grossValue * Number(inst.fundamentals.marginPct || 0.15));
  } else if (product === 'MIS' && (inst.category === 'STOCK' || inst.category === 'ETF')) {
    requiredMargin = round2(grossValue * 0.2);
  }

  const acct = getAccount();
  const totalDebit = side === 'BUY' ? round2(requiredMargin + charges.total) : 0;
  const totalCredit = side === 'SELL' ? round2(Math.max(0, grossValue - charges.total)) : 0;

  let canExecute = true;
  let blocker = null;
  if (side === 'BUY') {
    if (inst.category === 'MUTUAL_FUND' && inst.fundamentals?.minLumpsum && grossValue < inst.fundamentals.minLumpsum) {
      canExecute = false;
      blocker = `Minimum lumpsum investment is ₹${inst.fundamentals.minLumpsum}.`;
    } else if (totalDebit > acct.cashBalance) {
      canExecute = false;
      blocker = `Insufficient virtual balance. Required ₹${totalDebit}, available ₹${round2(acct.cashBalance)}.`;
    }
  } else {
    const owned = getAvailableQtyToSell(db.data, inst.symbol, product);
    if (qty > owned + 1e-6) {
      canExecute = false;
      blocker = `Insufficient ${product === 'MIS' ? 'intraday position' : 'holdings'}. Available: ${owned}, trying to sell: ${qty}.`;
    }
  }

  if (caller?.isAgent && canExecute) {
    try {
      enforceAgentGuardrails(caller, { category: inst.category, orderValue: grossValue, isBuy: side === 'BUY' });
    } catch (e) {
      canExecute = false;
      blocker = e.message;
    }
  }

  return {
    symbol: inst.symbol,
    name: inst.name,
    category: inst.category,
    side,
    product,
    orderType,
    quantity: qty,
    marketPrice: marketExecPrice,
    effectivePrice,
    limitPrice: params.limitPrice ? round2(Number(params.limitPrice)) : null,
    triggerPrice: params.triggerPrice ? round2(Number(params.triggerPrice)) : null,
    grossValue,
    requiredMargin,
    charges,
    netPayable: totalDebit,
    netReceivable: totalCredit,
    availableCash: round2(acct.cashBalance),
    projectedCashAfter: round2(side === 'BUY' ? acct.cashBalance - totalDebit : acct.cashBalance + totalCredit),
    canExecute,
    blocker,
  };
}

function getAvailableQtyToSell(state, symbol, product) {
  if (product === 'MIS') {
    const pos = state.positions.find((p) => p.symbol === symbol && p.product === 'MIS' && p.quantity > 0);
    return pos ? pos.quantity : 0;
  }
  const hold = state.holdings.find((h) => h.symbol === symbol);
  return hold ? hold.quantity : 0;
}

/**
 * Executes a validated order fill immediately inside an active DB transaction.
 */
function executeFill(state, order, inst, fillPrice) {
  const acct = getAccount(state);
  const price = round2(fillPrice);
  const grossValue = round2(order.quantity * price);
  const charges = calculateCharges({
    category: inst.category,
    side: order.side,
    product: order.product,
    grossValue,
    feeModelKey: state.meta.feeModel,
  });

  let requiredCash = grossValue;
  if (inst.category === 'FNO' && inst.fundamentals?.contractType === 'FUTURE') {
    requiredCash = round2(grossValue * Number(inst.fundamentals.marginPct || 0.15));
  } else if (order.product === 'MIS' && (inst.category === 'STOCK' || inst.category === 'ETF')) {
    requiredCash = round2(grossValue * 0.2);
  }

  let realizedPnl = 0;

  if (order.side === 'BUY') {
    const totalDebit = round2(requiredCash + charges.total);
    if (totalDebit > acct.cashBalance + 0.01) {
      throw new AppError(
        400,
        'INSUFFICIENT_FUNDS',
        `Insufficient virtual cash. Needed ₹${totalDebit}, available ₹${round2(acct.cashBalance)}.`
      );
    }
    acct.cashBalance = round2(acct.cashBalance - totalDebit);
    if (requiredCash < grossValue) {
      acct.lockedMargin = round2((acct.lockedMargin || 0) + requiredCash);
    }

    if (order.product === 'MIS') {
      let pos = state.positions.find((p) => p.symbol === inst.symbol && p.product === 'MIS');
      if (!pos) {
        pos = {
          id: db.newId('pos'),
          accountId: acct.id,
          symbol: inst.symbol,
          category: inst.category,
          product: 'MIS',
          quantity: 0,
          avgPrice: 0,
          marginBlocked: 0,
          realizedPnl: 0,
          updatedAt: new Date().toISOString(),
        };
        state.positions.push(pos);
      }
      const newQty = round4(pos.quantity + order.quantity);
      const newCost = pos.quantity * pos.avgPrice + grossValue;
      pos.avgPrice = round4(newCost / newQty);
      pos.quantity = newQty;
      pos.marginBlocked = round2((pos.marginBlocked || 0) + requiredCash);
      pos.updatedAt = new Date().toISOString();
    } else {
      let hold = state.holdings.find((h) => h.symbol === inst.symbol);
      if (!hold) {
        hold = {
          id: db.newId('hold'),
          accountId: acct.id,
          symbol: inst.symbol,
          category: inst.category,
          quantity: 0,
          avgPrice: 0,
          investedValue: 0,
          marginBlocked: 0,
          updatedAt: new Date().toISOString(),
        };
        state.holdings.push(hold);
      }
      const newQty = inst.fractional ? round4(hold.quantity + order.quantity) : hold.quantity + order.quantity;
      const newInvested = round2(hold.investedValue + grossValue);
      hold.quantity = newQty;
      hold.investedValue = newInvested;
      hold.avgPrice = round4(newInvested / newQty);
      if (requiredCash < grossValue) {
        hold.marginBlocked = round2((hold.marginBlocked || 0) + requiredCash);
      }
      hold.updatedAt = new Date().toISOString();
    }

    order.avgFillPrice = price;
    order.filledQty = order.quantity;
    order.grossValue = grossValue;
    order.charges = charges;
    order.netAmount = totalDebit;
    order.status = 'FILLED';
    order.updatedAt = new Date().toISOString();

    addTransaction(state, {
      type: order.source === 'SIP' ? 'SIP_BUY' : 'ORDER_BUY',
      symbol: inst.symbol,
      orderId: order.id,
      amount: totalDebit,
      direction: 'DEBIT',
      description: `Bought ${order.quantity} ${inst.symbol} @ ₹${price} (charges ₹${charges.total})`,
      source: order.source,
      agentName: order.agentName,
    });
  } else {
    // SELL
    if (order.product === 'MIS') {
      const pos = state.positions.find((p) => p.symbol === inst.symbol && p.product === 'MIS');
      if (!pos || order.quantity > pos.quantity + 1e-6) {
        throw new AppError(400, 'INSUFFICIENT_POSITION', `Not enough intraday quantity in ${inst.symbol}.`);
      }
      const costBasis = round2(order.quantity * pos.avgPrice);
      const releasedMargin = round2((pos.marginBlocked || 0) * (order.quantity / pos.quantity));
      realizedPnl = round2(grossValue - costBasis - charges.total);
      const credit = round2(releasedMargin + (grossValue - costBasis) - charges.total);
      acct.cashBalance = round2(acct.cashBalance + Math.max(0, credit));
      acct.lockedMargin = round2(Math.max(0, (acct.lockedMargin || 0) - releasedMargin));
      acct.realizedPnl = round2((acct.realizedPnl || 0) + realizedPnl);

      pos.quantity = round4(pos.quantity - order.quantity);
      pos.marginBlocked = round2(Math.max(0, (pos.marginBlocked || 0) - releasedMargin));
      pos.realizedPnl = round2((pos.realizedPnl || 0) + realizedPnl);
      pos.updatedAt = new Date().toISOString();
      if (pos.quantity <= 0.0001) {
        state.positions = state.positions.filter((p) => p.id !== pos.id);
      }
    } else {
      const hold = state.holdings.find((h) => h.symbol === inst.symbol);
      if (!hold || order.quantity > hold.quantity + 1e-6) {
        throw new AppError(400, 'INSUFFICIENT_HOLDINGS', `Not enough holdings in ${inst.symbol} to sell.`);
      }
      const ratio = order.quantity / hold.quantity;
      const costBasis = round2(hold.investedValue * ratio);
      realizedPnl = round2(grossValue - costBasis - charges.total);
      const netProceeds = round2(Math.max(0, grossValue - charges.total));
      if (hold.marginBlocked > 0) {
        const released = round2(hold.marginBlocked * ratio);
        acct.lockedMargin = round2(Math.max(0, (acct.lockedMargin || 0) - released));
        hold.marginBlocked = round2(Math.max(0, hold.marginBlocked - released));
        acct.cashBalance = round2(acct.cashBalance + Math.max(0, released + (grossValue - costBasis) - charges.total));
      } else {
        acct.cashBalance = round2(acct.cashBalance + netProceeds);
      }
      acct.realizedPnl = round2((acct.realizedPnl || 0) + realizedPnl);

      hold.quantity = inst.fractional ? round4(hold.quantity - order.quantity) : hold.quantity - order.quantity;
      hold.investedValue = round2(Math.max(0, hold.investedValue - costBasis));
      hold.updatedAt = new Date().toISOString();
      if (hold.quantity <= 0.0001) {
        state.holdings = state.holdings.filter((h) => h.id !== hold.id);
      }
    }

    order.avgFillPrice = price;
    order.filledQty = order.quantity;
    order.grossValue = grossValue;
    order.charges = charges;
    order.realizedPnl = realizedPnl;
    order.netAmount = round2(Math.max(0, grossValue - charges.total));
    order.status = 'FILLED';
    order.updatedAt = new Date().toISOString();

    addTransaction(state, {
      type: 'ORDER_SELL',
      symbol: inst.symbol,
      orderId: order.id,
      amount: order.netAmount,
      direction: 'CREDIT',
      description: `Sold ${order.quantity} ${inst.symbol} @ ₹${price} (P&L ${realizedPnl >= 0 ? '+' : ''}₹${realizedPnl})`,
      source: order.source,
      agentName: order.agentName,
    });
  }

  acct.updatedAt = new Date().toISOString();
  return { order, realizedPnl };
}

function shouldExecuteImmediately(order, marketPrice) {
  if (order.orderType === 'MARKET') return true;
  if (order.orderType === 'LIMIT') {
    if (order.side === 'BUY' && marketPrice <= order.limitPrice) return true;
    if (order.side === 'SELL' && marketPrice >= order.limitPrice) return true;
  }
  if (order.orderType === 'STOP_LOSS') {
    if (order.side === 'BUY' && marketPrice >= order.triggerPrice) return true;
    if (order.side === 'SELL' && marketPrice <= order.triggerPrice) return true;
  }
  if (order.orderType === 'STOP_LOSS_LIMIT') {
    if (order.side === 'BUY' && marketPrice >= order.triggerPrice && marketPrice <= order.limitPrice) return true;
    if (order.side === 'SELL' && marketPrice <= order.triggerPrice && marketPrice >= order.limitPrice) return true;
  }
  return false;
}

/**
 * Places a new paper order (MARKET executes immediately; LIMIT/SL remain OPEN until matched).
 */
function placeOrder(params, caller = { isAgent: false, source: 'WEB_UI', agentName: null }, idempotencyKey = null) {
  const inst = getInstrument(params.symbol);
  if (inst.category === 'IPO') {
    throw new AppError(400, 'USE_IPO_ENDPOINT', 'IPOs must be applied via /api/v1/ipos/apply.');
  }
  if (inst.category === 'FD') {
    throw new AppError(400, 'USE_FD_ENDPOINT', 'Fixed Deposits must be opened via /api/v1/fds.');
  }

  const side = String(params.side || 'BUY').toUpperCase();
  if (side !== 'BUY' && side !== 'SELL') {
    throw new AppError(400, 'INVALID_SIDE', 'side must be BUY or SELL.');
  }
  const orderType = String(params.orderType || 'MARKET').toUpperCase();
  const product = inst.category === 'STOCK' || inst.category === 'ETF'
    ? (String(params.product || 'CNC').toUpperCase() === 'MIS' ? 'MIS' : 'CNC')
    : 'CNC';

  const limitPrice = params.limitPrice !== undefined && params.limitPrice !== null && params.limitPrice !== ''
    ? round2(Number(params.limitPrice))
    : null;
  const triggerPrice = params.triggerPrice !== undefined && params.triggerPrice !== null && params.triggerPrice !== ''
    ? round2(Number(params.triggerPrice))
    : null;

  if ((orderType === 'LIMIT' || orderType === 'STOP_LOSS_LIMIT') && (!limitPrice || limitPrice <= 0)) {
    throw new AppError(400, 'MISSING_LIMIT_PRICE', `limitPrice is required for ${orderType} orders.`);
  }
  if ((orderType === 'STOP_LOSS' || orderType === 'STOP_LOSS_LIMIT') && (!triggerPrice || triggerPrice <= 0)) {
    throw new AppError(400, 'MISSING_TRIGGER_PRICE', `triggerPrice is required for ${orderType} orders.`);
  }

  const execPrice = getExecutionPrice(inst, side);
  const qty = normalizeQuantity(inst, params.quantity, params.amount, limitPrice || execPrice);
  const estimatedGross = round2(qty * (limitPrice || execPrice));

  if (side === 'BUY' && inst.category === 'MUTUAL_FUND' && inst.fundamentals?.minLumpsum && estimatedGross < inst.fundamentals.minLumpsum) {
    throw new AppError(400, 'BELOW_MIN_LUMPSUM', `Minimum lumpsum for ${inst.symbol} is ₹${inst.fundamentals.minLumpsum}.`);
  }

  // Enforce AI Agent guardrails
  enforceAgentGuardrails(caller, {
    category: inst.category,
    orderValue: estimatedGross,
    isBuy: side === 'BUY',
  });

  const result = db.withTransaction('place_order', (state) => {
    const liveInst = getInstrument(inst.symbol, state);
    const liveExecPrice = getExecutionPrice(liveInst, side);

    const order = {
      id: db.newId('ord'),
      accountId: DEFAULT_ACCOUNT_ID,
      symbol: liveInst.symbol,
      name: liveInst.name,
      category: liveInst.category,
      side,
      product,
      orderType,
      quantity: qty,
      filledQty: 0,
      limitPrice,
      triggerPrice,
      avgFillPrice: null,
      grossValue: estimatedGross,
      charges: calculateCharges({
        category: liveInst.category,
        side,
        product,
        grossValue: estimatedGross,
        feeModelKey: state.meta.feeModel,
      }),
      netAmount: estimatedGross,
      realizedPnl: null,
      status: 'OPEN',
      source: params._sourceOverride || caller.source || 'WEB_UI',
      agentName: caller.agentName || null,
      idempotencyKey: idempotencyKey || null,
      notes: params.notes ? String(params.notes).slice(0, 200) : null,
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    };

    if (side === 'SELL') {
      const avail = getAvailableQtyToSell(state, liveInst.symbol, product);
      if (qty > avail + 1e-6) {
        throw new AppError(400, 'INSUFFICIENT_HOLDINGS', `Insufficient holdings to sell ${qty} ${liveInst.symbol}. Available: ${avail}.`);
      }
    }

    if (shouldExecuteImmediately(order, liveExecPrice)) {
      const fillPrice =
        orderType === 'LIMIT'
          ? side === 'BUY'
            ? Math.min(liveExecPrice, limitPrice)
            : Math.max(liveExecPrice, limitPrice)
          : liveExecPrice;
      executeFill(state, order, liveInst, fillPrice);
    } else {
      // Reserve virtual balance check for open BUY orders
      const acct = getAccount(state);
      const needed = round2(estimatedGross + order.charges.total);
      if (side === 'BUY' && needed > acct.cashBalance) {
        throw new AppError(400, 'INSUFFICIENT_FUNDS', `Insufficient virtual balance for limit order. Needed ₹${needed}.`);
      }
    }

    state.orders.unshift(order);
    return order;
  });

  if (result.status === 'FILLED' && caller?.isAgent) {
    recordAgentTradeSpend(caller, side === 'BUY' ? result.netAmount : 0);
  }
  return result;
}

/**
 * Matches all OPEN LIMIT / STOP_LOSS orders against latest market prices on each tick.
 */
function matchPendingOrders() {
  const filled = [];
  const openOrders = db.data.orders.filter((o) => o.status === 'OPEN');
  if (openOrders.length === 0) return filled;

  for (const order of openOrders) {
    const inst = db.data.instruments.find((i) => i.symbol === order.symbol);
    if (!inst) continue;
    const price = getExecutionPrice(inst, order.side);
    if (shouldExecuteImmediately(order, price)) {
      try {
        db.withTransaction(`match_${order.id}`, (state) => {
          const liveOrder = state.orders.find((o) => o.id === order.id);
          const liveInst = state.instruments.find((i) => i.symbol === order.symbol);
          if (!liveOrder || liveOrder.status !== 'OPEN' || !liveInst) return;
          const fillPx = liveOrder.orderType === 'LIMIT' ? liveOrder.limitPrice : price;
          executeFill(state, liveOrder, liveInst, fillPx);
          filled.push(liveOrder);
        });
      } catch (err) {
        order.status = 'REJECTED';
        order.rejectReason = err.message;
        order.updatedAt = new Date().toISOString();
        db.markDirty(false);
      }
    }
  }
  return filled;
}

function cancelOrder(orderId) {
  return db.withTransaction('cancel_order', (state) => {
    const order = state.orders.find((o) => o.id === orderId);
    if (!order) throw new AppError(404, 'ORDER_NOT_FOUND', `Order "${orderId}" not found.`);
    if (order.status !== 'OPEN') {
      throw new AppError(400, 'ORDER_NOT_CANCELLABLE', `Cannot cancel order in status ${order.status}.`);
    }
    order.status = 'CANCELLED';
    order.updatedAt = new Date().toISOString();
    return order;
  });
}

function modifyOrder(orderId, updates) {
  return db.withTransaction('modify_order', (state) => {
    const order = state.orders.find((o) => o.id === orderId);
    if (!order) throw new AppError(404, 'ORDER_NOT_FOUND', `Order "${orderId}" not found.`);
    if (order.status !== 'OPEN') {
      throw new AppError(400, 'ORDER_NOT_MODIFIABLE', `Only OPEN orders can be modified.`);
    }
    const inst = getInstrument(order.symbol, state);
    if (updates.quantity !== undefined) {
      order.quantity = normalizeQuantity(inst, updates.quantity, null, order.limitPrice || inst.price);
    }
    if (updates.limitPrice !== undefined) {
      order.limitPrice = round2(Number(updates.limitPrice));
    }
    if (updates.triggerPrice !== undefined) {
      order.triggerPrice = round2(Number(updates.triggerPrice));
    }
    order.grossValue = round2(order.quantity * (order.limitPrice || inst.price));
    order.updatedAt = new Date().toISOString();
    return order;
  });
}

function squareOffPosition(symbol, caller = { isAgent: false, source: 'WEB_UI', agentName: null }) {
  const pos = db.data.positions.find((p) => p.symbol === String(symbol).toUpperCase() && p.product === 'MIS');
  if (!pos) throw new AppError(404, 'POSITION_NOT_FOUND', `No open intraday position for ${symbol}.`);
  return placeOrder({
    symbol: pos.symbol,
    side: 'SELL',
    product: 'MIS',
    orderType: 'MARKET',
    quantity: pos.quantity,
    notes: 'Intraday Square Off',
  }, caller);
}

// ==================== SIP ENGINE ====================

function createSip({ symbol, amount, frequency = 'MONTHLY', dayOfMonth = 5 }, caller = { source: 'WEB_UI', agentName: null }) {
  const inst = getInstrument(symbol);
  if (!['MUTUAL_FUND', 'ETF', 'STOCK', 'GOLD', 'SILVER'].includes(inst.category)) {
    throw new AppError(400, 'SIP_NOT_SUPPORTED', `SIP is not supported for ${inst.category}.`);
  }
  const amt = round2(Number(amount));
  const minSip = Number(inst.fundamentals?.minSip || 100);
  if (!Number.isFinite(amt) || amt < minSip) {
    throw new AppError(400, 'BELOW_MIN_SIP', `Minimum SIP amount for ${inst.symbol} is ₹${minSip}.`);
  }
  const nextDate = new Date();
  nextDate.setMonth(nextDate.getMonth() + 1);
  nextDate.setDate(Math.min(28, Math.max(1, Number(dayOfMonth) || 5)));

  const sip = {
    id: db.newId('sip'),
    accountId: DEFAULT_ACCOUNT_ID,
    symbol: inst.symbol,
    name: inst.name,
    category: inst.category,
    amount: amt,
    frequency: String(frequency || 'MONTHLY').toUpperCase(),
    dayOfMonth: Math.min(28, Math.max(1, Number(dayOfMonth) || 5)),
    status: 'ACTIVE',
    installmentsCompleted: 0,
    totalInvested: 0,
    nextRunAt: nextDate.toISOString(),
    source: caller.source || 'WEB_UI',
    agentName: caller.agentName || null,
    createdAt: new Date().toISOString(),
  };

  db.data.sips.unshift(sip);
  db.markDirty(true, 'SIP_CREATED', { id: sip.id, symbol: sip.symbol, amount: amt });
  return sip;
}

function executeSipNow(sipId, caller = { isAgent: false, source: 'SIP', agentName: null }) {
  const sip = db.data.sips.find((s) => s.id === sipId);
  if (!sip) throw new AppError(404, 'SIP_NOT_FOUND', `SIP "${sipId}" not found.`);
  if (sip.status === 'CANCELLED') {
    throw new AppError(400, 'SIP_CANCELLED', 'Cancelled SIP cannot be executed.');
  }
  const order = placeOrder(
    {
      symbol: sip.symbol,
      side: 'BUY',
      product: 'CNC',
      orderType: 'MARKET',
      amount: sip.amount,
      _sourceOverride: 'SIP',
      notes: `SIP installment #${sip.installmentsCompleted + 1}`,
    },
    caller
  );
  sip.installmentsCompleted += 1;
  sip.totalInvested = round2(sip.totalInvested + sip.amount);
  const next = new Date(sip.nextRunAt || Date.now());
  next.setMonth(next.getMonth() + 1);
  sip.nextRunAt = next.toISOString();
  db.markDirty(true, 'SIP_EXECUTED', { id: sip.id, orderId: order.id });
  return { sip, order };
}

function updateSipStatus(sipId, status) {
  const sip = db.data.sips.find((s) => s.id === sipId);
  if (!sip) throw new AppError(404, 'SIP_NOT_FOUND', `SIP "${sipId}" not found.`);
  const allowed = ['ACTIVE', 'PAUSED', 'CANCELLED'];
  const nextStatus = String(status || '').toUpperCase();
  if (!allowed.includes(nextStatus)) {
    throw new AppError(400, 'INVALID_STATUS', `Status must be one of: ${allowed.join(', ')}`);
  }
  sip.status = nextStatus;
  db.markDirty(true, 'SIP_UPDATED', { id: sip.id, status: nextStatus });
  return sip;
}

// ==================== IPO ENGINE ====================

function applyIpo({ symbol, lots = 1, bidPrice = null, category = 'RETAIL', upiId = 'paper@vridhi' }, caller = { source: 'WEB_UI', agentName: null }) {
  return db.withTransaction('apply_ipo', (state) => {
    const inst = getInstrument(symbol, state);
    if (inst.category !== 'IPO') {
      throw new AppError(400, 'NOT_AN_IPO', `${symbol} is not an IPO instrument.`);
    }
    if (inst.fundamentals?.ipoStatus !== 'OPEN') {
      throw new AppError(400, 'IPO_NOT_OPEN', `${inst.name} is currently ${inst.fundamentals?.ipoStatus} and not accepting bids.`);
    }
    const existing = state.ipoApplications.find(
      (a) => a.symbol === inst.symbol && a.status === 'PENDING_ALLOTMENT'
    );
    if (existing) {
      throw new AppError(400, 'ALREADY_APPLIED', `You already have an active bid for ${inst.name}.`);
    }

    const numLots = Math.max(1, Math.floor(Number(lots) || 1));
    const low = Number(inst.fundamentals.priceBandLow);
    const high = Number(inst.fundamentals.priceBandHigh);
    const px = bidPrice ? round2(Number(bidPrice)) : high;
    if (px < low || px > high) {
      throw new AppError(400, 'INVALID_BID_PRICE', `Bid price must be between ₹${low} and ₹${high}.`);
    }

    const qty = numLots * Number(inst.fundamentals.lotSize);
    const blockedAmount = round2(qty * px);
    const acct = getAccount(state);
    if (blockedAmount > acct.cashBalance) {
      throw new AppError(400, 'INSUFFICIENT_FUNDS', `Need ₹${blockedAmount} virtual balance for mandate block.`);
    }

    acct.cashBalance = round2(acct.cashBalance - blockedAmount);
    acct.lockedMargin = round2((acct.lockedMargin || 0) + blockedAmount);

    const app = {
      id: db.newId('ipo'),
      accountId: acct.id,
      symbol: inst.symbol,
      name: inst.name,
      category: String(category).toUpperCase(),
      lots: numLots,
      lotSize: Number(inst.fundamentals.lotSize),
      quantity: qty,
      bidPrice: px,
      blockedAmount,
      upiId: String(upiId || 'paper@vridhi'),
      status: 'PENDING_ALLOTMENT',
      allottedQty: 0,
      source: caller.source || 'WEB_UI',
      agentName: caller.agentName || null,
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    };
    state.ipoApplications.unshift(app);

    addTransaction(state, {
      type: 'IPO_MANDATE_BLOCK',
      symbol: inst.symbol,
      amount: blockedAmount,
      direction: 'DEBIT',
      description: `UPI mandate blocked for ${numLots} lot(s) of ${inst.name} @ ₹${px}`,
      source: caller.source,
      agentName: caller.agentName,
    });

    return app;
  });
}

function simulateIpoAllotment(applicationId, forceOutcome = null) {
  return db.withTransaction('ipo_allotment', (state) => {
    const app = state.ipoApplications.find((a) => a.id === applicationId);
    if (!app) throw new AppError(404, 'IPO_APP_NOT_FOUND', 'IPO application not found.');
    if (app.status !== 'PENDING_ALLOTMENT') {
      throw new AppError(400, 'ALREADY_PROCESSED', `IPO application already in status ${app.status}.`);
    }

    const inst = getInstrument(app.symbol, state);
    const acct = getAccount(state);
    const allotted =
      forceOutcome === 'ALLOTTED'
        ? true
        : forceOutcome === 'NOT_ALLOTTED'
          ? false
          : Math.random() < 0.65; // generous sandbox allotment odds

    acct.lockedMargin = round2(Math.max(0, (acct.lockedMargin || 0) - app.blockedAmount));

    if (allotted) {
      app.status = 'ALLOTTED';
      app.allottedQty = app.quantity;
      const gmpBoost = Number(inst.fundamentals?.gmp || 0);
      const listingPx = round2(app.bidPrice + gmpBoost);
      inst.price = listingPx;
      inst.dayChange = round2(listingPx - app.bidPrice);
      inst.dayChangePct = pctChange(listingPx, app.bidPrice);

      let hold = state.holdings.find((h) => h.symbol === inst.symbol);
      if (!hold) {
        hold = {
          id: db.newId('hold'),
          accountId: acct.id,
          symbol: inst.symbol,
          category: 'IPO',
          quantity: app.quantity,
          avgPrice: app.bidPrice,
          investedValue: app.blockedAmount,
          updatedAt: new Date().toISOString(),
        };
        state.holdings.push(hold);
      } else {
        hold.quantity += app.quantity;
        hold.investedValue = round2(hold.investedValue + app.blockedAmount);
        hold.avgPrice = round4(hold.investedValue / hold.quantity);
      }

      addTransaction(state, {
        type: 'IPO_ALLOTTED',
        symbol: inst.symbol,
        amount: app.blockedAmount,
        direction: 'INFO',
        description: `ALLOTTED ${app.quantity} shares of ${inst.name} @ ₹${app.bidPrice}. Est. listing ₹${listingPx}.`,
        source: 'SYSTEM',
      });
    } else {
      app.status = 'NOT_ALLOTTED';
      app.allottedQty = 0;
      acct.cashBalance = round2(acct.cashBalance + app.blockedAmount);
      addTransaction(state, {
        type: 'IPO_REFUND',
        symbol: inst.symbol,
        amount: app.blockedAmount,
        direction: 'CREDIT',
        description: `Mandate released & refunded for ${inst.name} (not allotted).`,
        source: 'SYSTEM',
      });
    }

    app.updatedAt = new Date().toISOString();
    return app;
  });
}

// ==================== FIXED DEPOSITS ====================

function openFixedDeposit({ symbol, principal, isSenior = false }, caller = { source: 'WEB_UI', agentName: null }) {
  return db.withTransaction('open_fd', (state) => {
    const inst = getInstrument(symbol, state);
    if (inst.category !== 'FD') {
      throw new AppError(400, 'NOT_AN_FD', `${symbol} is not a Fixed Deposit.`);
    }
    const amt = round2(Number(principal));
    const min = Number(inst.fundamentals.minAmount || 1000);
    if (!Number.isFinite(amt) || amt < min) {
      throw new AppError(400, 'BELOW_MIN_FD', `Minimum FD amount is ₹${min}.`);
    }
    const acct = getAccount(state);
    if (amt > acct.cashBalance) {
      throw new AppError(400, 'INSUFFICIENT_FUNDS', `Insufficient virtual balance for ₹${amt} FD.`);
    }

    const baseRate = Number(inst.fundamentals.interestRatePct);
    const rate = round2(baseRate + (isSenior ? Number(inst.fundamentals.seniorBonusPct || 0.5) : 0));
    const tenureDays = Number(inst.fundamentals.tenureDays || 365);
    const calc = computeFdMaturity(amt, rate, tenureDays, 4);
    const maturityDate = new Date(Date.now() + tenureDays * 86400000).toISOString().slice(0, 10);

    acct.cashBalance = round2(acct.cashBalance - amt);

    const fd = {
      id: db.newId('fd'),
      accountId: acct.id,
      symbol: inst.symbol,
      name: inst.name,
      issuer: inst.fundamentals.issuer,
      principal: amt,
      interestRatePct: rate,
      tenureDays,
      tenureLabel: inst.fundamentals.tenureLabel,
      maturityAmount: calc.maturityAmount,
      expectedInterest: calc.interestEarned,
      maturityDate,
      status: 'ACTIVE',
      source: caller.source || 'WEB_UI',
      agentName: caller.agentName || null,
      createdAt: new Date().toISOString(),
    };
    state.fixedDeposits.unshift(fd);

    addTransaction(state, {
      type: 'FD_BOOKED',
      symbol: inst.symbol,
      amount: amt,
      direction: 'DEBIT',
      description: `Booked ${inst.fundamentals.tenureLabel} FD with ${inst.fundamentals.issuer} @ ${rate}% p.a.`,
      source: caller.source,
      agentName: caller.agentName,
    });

    return fd;
  });
}

function redeemFixedDeposit(fdId) {
  return db.withTransaction('redeem_fd', (state) => {
    const fd = state.fixedDeposits.find((f) => f.id === fdId);
    if (!fd) throw new AppError(404, 'FD_NOT_FOUND', 'Fixed deposit not found.');
    if (fd.status !== 'ACTIVE') throw new AppError(400, 'FD_NOT_ACTIVE', `FD is already ${fd.status}.`);

    const acct = getAccount(state);
    const daysHeld = Math.max(1, Math.floor((Date.now() - new Date(fd.createdAt).getTime()) / 86400000));
    const effectiveRate = Math.max(3, fd.interestRatePct - 1.0); // premature withdrawal simulation
    const accrued = computeFdMaturity(fd.principal, effectiveRate, daysHeld, 4);

    acct.cashBalance = round2(acct.cashBalance + accrued.maturityAmount);
    acct.realizedPnl = round2((acct.realizedPnl || 0) + accrued.interestEarned);
    fd.status = 'CLOSED';
    fd.closedAt = new Date().toISOString();
    fd.payoutAmount = accrued.maturityAmount;

    addTransaction(state, {
      type: 'FD_REDEEMED',
      symbol: fd.symbol,
      amount: accrued.maturityAmount,
      direction: 'CREDIT',
      description: `Redeemed FD ${fd.issuer} (principal ₹${fd.principal} + interest ₹${accrued.interestEarned})`,
      source: 'WEB_UI',
    });

    return fd;
  });
}

// ==================== WALLET & SANDBOX ====================

function addVirtualFunds(amount, note = 'Virtual wallet top-up') {
  const amt = round2(Number(amount));
  if (!Number.isFinite(amt) || amt <= 0 || amt > 100000000) {
    throw new AppError(400, 'INVALID_AMOUNT', 'Amount must be between ₹1 and ₹10,00,00,000.');
  }
  return db.withTransaction('add_funds', (state) => {
    const acct = getAccount(state);
    acct.cashBalance = round2(acct.cashBalance + amt);
    acct.totalDeposits = round2((acct.totalDeposits || 0) + amt);
    acct.updatedAt = new Date().toISOString();
    addTransaction(state, {
      type: 'DEPOSIT',
      amount: amt,
      direction: 'CREDIT',
      description: note,
      source: 'WEB_UI',
    });
    return acct;
  });
}

function resetSandboxAccount(startingCash = DEFAULT_STARTING_CASH) {
  const cash = round2(Math.max(10000, Number(startingCash) || DEFAULT_STARTING_CASH));
  db.createBackup('pre-reset');
  return db.withTransaction('reset_account', (state) => {
    const acct = getAccount(state);
    acct.cashBalance = cash;
    acct.lockedMargin = 0;
    acct.startingCash = cash;
    acct.totalDeposits = cash;
    acct.realizedPnl = 0;
    acct.updatedAt = new Date().toISOString();

    state.holdings = [];
    state.positions = [];
    state.orders = [];
    state.sips = [];
    state.ipoApplications = [];
    state.fixedDeposits = [];
    state.transactions = [
      {
        id: db.newId('txn'),
        accountId: acct.id,
        type: 'DEPOSIT',
        symbol: null,
        orderId: null,
        amount: cash,
        direction: 'CREDIT',
        balanceAfter: cash,
        description: 'Paper-trading account reset to fresh virtual capital',
        source: 'SYSTEM',
        agentName: null,
        createdAt: new Date().toISOString(),
      },
    ];
    state.equityHistory = [
      {
        t: Date.now(),
        date: new Date().toISOString().slice(0, 10),
        value: cash,
        invested: 0,
        cash,
        benchmark: state.indices[0]?.price || 24385.5,
      },
    ];
    return acct;
  });
}

// ==================== PORTFOLIO & ANALYTICS ====================

function getPortfolioSnapshot() {
  const state = db.data;
  const acct = getAccount(state);
  const instMap = new Map(state.instruments.map((i) => [i.symbol, i]));

  let investedValue = 0;
  let currentValue = 0;
  let dayPnl = 0;
  const assetAllocation = {};
  const sectorAllocation = {};

  const enrichedHoldings = state.holdings.map((h) => {
    const inst = instMap.get(h.symbol);
    const ltp = inst ? inst.price : h.avgPrice;
    const prev = inst ? inst.prevClose : h.avgPrice;
    const curVal = round2(h.quantity * ltp);
    const invVal = round2(h.investedValue);
    const pnl = round2(curVal - invVal);
    const pnlPct = pctChange(curVal, invVal);
    const dPnl = round2(h.quantity * (ltp - prev));

    investedValue += invVal;
    currentValue += curVal;
    dayPnl += dPnl;

    assetAllocation[h.category] = round2((assetAllocation[h.category] || 0) + curVal);
    const sec = inst?.sector || h.category;
    sectorAllocation[sec] = round2((sectorAllocation[sec] || 0) + curVal);

    return {
      ...h,
      name: inst?.name || h.symbol,
      shortName: inst?.shortName || h.symbol,
      color: inst?.color || '#00B386',
      sector: sec,
      ltp,
      dayChangePct: inst?.dayChangePct || 0,
      currentValue: curVal,
      investedValue: invVal,
      pnl,
      pnlPct,
      dayPnl: dPnl,
      fractional: Boolean(inst?.fractional),
    };
  });

  const activeFds = state.fixedDeposits.filter((f) => f.status === 'ACTIVE');
  const fdTotal = activeFds.reduce((s, f) => s + f.principal, 0);
  if (fdTotal > 0) {
    assetAllocation.FD = round2((assetAllocation.FD || 0) + fdTotal);
    investedValue += fdTotal;
    currentValue += fdTotal;
  }

  const enrichedPositions = state.positions.map((p) => {
    const inst = instMap.get(p.symbol);
    const ltp = inst ? inst.price : p.avgPrice;
    const unrealized = round2((ltp - p.avgPrice) * p.quantity);
    return {
      ...p,
      name: inst?.name || p.symbol,
      ltp,
      unrealizedPnl: unrealized,
      currentValue: round2(ltp * p.quantity),
    };
  });

  const intradayPnl = enrichedPositions.reduce((s, p) => s + p.unrealizedPnl, 0);
  const unrealizedPnl = round2(currentValue - investedValue + intradayPnl);
  const totalPortfolioValue = round2(acct.cashBalance + (acct.lockedMargin || 0) + currentValue + intradayPnl);
  const cashWeight = round2(acct.cashBalance);
  assetAllocation.CASH = cashWeight;

  const stats = computePortfolioStats(state.equityHistory);

  // Diversification score (Herfindahl-based, 0-100)
  const allocValues = Object.entries(assetAllocation)
    .filter(([k, v]) => k !== 'CASH' && v > 0)
    .map(([, v]) => v);
  const investedTotal = allocValues.reduce((s, v) => s + v, 0);
  let diversificationScore = 0;
  if (investedTotal > 0) {
    const hhi = allocValues.reduce((s, v) => s + (v / investedTotal) ** 2, 0);
    diversificationScore = Math.round(Math.min(100, (1 - hhi) * 125));
  }

  return {
    account: {
      id: acct.id,
      name: acct.name,
      cashBalance: round2(acct.cashBalance),
      lockedMargin: round2(acct.lockedMargin || 0),
      realizedPnl: round2(acct.realizedPnl || 0),
      totalDeposits: round2(acct.totalDeposits || acct.startingCash),
    },
    summary: {
      totalPortfolioValue,
      investedValue: round2(investedValue),
      currentValue: round2(currentValue),
      unrealizedPnl,
      unrealizedPnlPct: pctChange(currentValue, investedValue),
      dayPnl: round2(dayPnl + intradayPnl),
      dayPnlPct: investedValue > 0 ? round2(((dayPnl + intradayPnl) / investedValue) * 100) : 0,
      realizedPnl: round2(acct.realizedPnl || 0),
      totalPnl: round2(unrealizedPnl + (acct.realizedPnl || 0)),
      openOrdersCount: state.orders.filter((o) => o.status === 'OPEN').length,
      activeSipsCount: state.sips.filter((s) => s.status === 'ACTIVE').length,
      activeFdsCount: activeFds.length,
      pendingIposCount: state.ipoApplications.filter((a) => a.status === 'PENDING_ALLOTMENT').length,
    },
    holdings: enrichedHoldings.sort((a, b) => b.currentValue - a.currentValue),
    positions: enrichedPositions,
    allocation: {
      byAssetClass: Object.entries(assetAllocation)
        .map(([category, value]) => ({
          category,
          value: round2(value),
          pct: totalPortfolioValue > 0 ? round2((value / totalPortfolioValue) * 100) : 0,
        }))
        .sort((a, b) => b.value - a.value),
      bySector: Object.entries(sectorAllocation)
        .map(([sector, value]) => ({
          sector,
          value: round2(value),
          pct: currentValue > 0 ? round2((value / currentValue) * 100) : 0,
        }))
        .sort((a, b) => b.value - a.value),
    },
    analytics: {
      ...stats,
      diversificationScore,
    },
    equityHistory: state.equityHistory,
  };
}

module.exports = {
  getAccount,
  getInstrument,
  getExecutionPrice,
  previewOrder,
  placeOrder,
  matchPendingOrders,
  cancelOrder,
  modifyOrder,
  squareOffPosition,
  createSip,
  executeSipNow,
  updateSipStatus,
  applyIpo,
  simulateIpoAllotment,
  openFixedDeposit,
  redeemFixedDeposit,
  addVirtualFunds,
  resetSandboxAccount,
  getPortfolioSnapshot,
};
