'use strict';

const crypto = require('crypto');
const { db } = require('../db');
const { hashApiKey } = require('../seed');
const { AppError } = require('../utils/http');
const { round2 } = require('../utils/math');

// In-memory sliding window rate limiter per API key (120 req/min default)
const rateBuckets = new Map();
const MAX_REQ_PER_MIN = 120;

function checkRateLimit(bucketId) {
  const now = Date.now();
  const windowMs = 60 * 1000;
  let arr = rateBuckets.get(bucketId);
  if (!arr) {
    arr = [];
    rateBuckets.set(bucketId, arr);
  }
  while (arr.length && now - arr[0] > windowMs) {
    arr.shift();
  }
  if (arr.length >= MAX_REQ_PER_MIN) {
    throw new AppError(429, 'RATE_LIMITED', `Rate limit exceeded (${MAX_REQ_PER_MIN} requests/min). Retry shortly.`);
  }
  arr.push(now);
}

function extractApiKey(req) {
  const xKey = req.headers['x-api-key'];
  if (xKey && typeof xKey === 'string') return xKey.trim();
  const auth = req.headers.authorization;
  if (auth && typeof auth === 'string' && auth.toLowerCase().startsWith('bearer ')) {
    return auth.slice(7).trim();
  }
  return null;
}

/**
 * Resolves caller identity:
 * - If X-API-Key or Bearer token is present -> authenticates as AI Agent (strict scope + guardrail enforcement)
 * - Otherwise -> treated as local Web UI user (full local sandbox access)
 */
function resolveCaller(req, requiredScope = null) {
  const rawKey = extractApiKey(req);
  if (!rawKey) {
    return {
      isAgent: false,
      source: req.headers['x-agent-name'] ? 'AI_AGENT' : 'WEB_UI',
      agentName: req.headers['x-agent-name'] ? String(req.headers['x-agent-name']).slice(0, 64) : null,
      keyRecord: null,
      scopes: ['read', 'trade', 'manage_portfolio'],
    };
  }

  const hash = hashApiKey(rawKey);
  const keyRecord = db.data.apiKeys.find((k) => k.keyHash === hash);
  if (!keyRecord) {
    throw new AppError(401, 'INVALID_API_KEY', 'Provided API key was not recognized.');
  }
  if (!keyRecord.active) {
    throw new AppError(403, 'API_KEY_DISABLED', `API key "${keyRecord.name}" is disabled or revoked.`);
  }

  checkRateLimit(keyRecord.id);

  if (requiredScope && !keyRecord.scopes.includes(requiredScope)) {
    throw new AppError(
      403,
      'INSUFFICIENT_SCOPE',
      `API key "${keyRecord.name}" lacks required scope "${requiredScope}".`
    );
  }

  // Reset daily spend counter on new calendar day
  const today = new Date().toISOString().slice(0, 10);
  if (keyRecord.dailySpendDate !== today) {
    keyRecord.dailySpendDate = today;
    keyRecord.dailySpendUsed = 0;
  }

  keyRecord.requestsCount = (keyRecord.requestsCount || 0) + 1;
  keyRecord.lastUsedAt = new Date().toISOString();
  db.markDirty(false);

  return {
    isAgent: true,
    source: 'AI_AGENT',
    agentName: keyRecord.name,
    keyRecord,
    scopes: keyRecord.scopes,
  };
}

function enforceAgentGuardrails(caller, { category, orderValue, isBuy }) {
  if (!caller || !caller.isAgent || !caller.keyRecord) return;
  const k = caller.keyRecord;

  if (
    Array.isArray(k.allowedCategories) &&
    k.allowedCategories.length > 0 &&
    !k.allowedCategories.includes(category)
  ) {
    throw new AppError(
      403,
      'CATEGORY_NOT_ALLOWED',
      `Agent "${k.name}" is restricted from trading ${category}. Allowed: ${k.allowedCategories.join(', ')}`
    );
  }

  if (k.maxOrderValue > 0 && orderValue > k.maxOrderValue) {
    throw new AppError(
      403,
      'MAX_ORDER_VALUE_EXCEEDED',
      `Order value ₹${round2(orderValue)} exceeds agent max order limit ₹${k.maxOrderValue}.`
    );
  }

  if (isBuy && k.maxDailySpend > 0) {
    const projected = (k.dailySpendUsed || 0) + orderValue;
    if (projected > k.maxDailySpend) {
      throw new AppError(
        403,
        'MAX_DAILY_SPEND_EXCEEDED',
        `Daily buy spend ₹${round2(projected)} would exceed agent daily limit ₹${k.maxDailySpend}.`
      );
    }
  }
}

function recordAgentTradeSpend(caller, buyValue) {
  if (!caller || !caller.isAgent || !caller.keyRecord) return;
  const live = db.data.apiKeys.find((k) => k.id === caller.keyRecord.id);
  if (!live) return;
  live.tradesCount = (live.tradesCount || 0) + 1;
  if (buyValue > 0) {
    live.dailySpendUsed = round2((live.dailySpendUsed || 0) + buyValue);
  }
  db.markDirty(true);
}

function createApiKey({
  name,
  scopes = ['read', 'trade'],
  maxOrderValue = 100000,
  maxDailySpend = 500000,
  allowedCategories = [],
}) {
  const cleanName = String(name || '').trim();
  if (!cleanName || cleanName.length < 2) {
    throw new AppError(400, 'INVALID_NAME', 'API key name must be at least 2 characters.');
  }
  const validScopes = ['read', 'trade', 'manage_portfolio'];
  const filteredScopes = Array.isArray(scopes)
    ? [...new Set(scopes.filter((s) => validScopes.includes(s)))]
    : ['read'];
  if (filteredScopes.length === 0) filteredScopes.push('read');

  const rawKey = `vr_agent_${crypto.randomBytes(18).toString('base64url')}`;
  const record = {
    id: db.newId('key'),
    name: cleanName.slice(0, 64),
    prefix: `${rawKey.slice(0, 16)}...`,
    keyHash: hashApiKey(rawKey),
    rawHint: null,
    scopes: filteredScopes,
    maxOrderValue: Math.max(0, Number(maxOrderValue) || 0),
    maxDailySpend: Math.max(0, Number(maxDailySpend) || 0),
    dailySpendUsed: 0,
    dailySpendDate: new Date().toISOString().slice(0, 10),
    allowedCategories: Array.isArray(allowedCategories) ? allowedCategories : [],
    active: true,
    requestsCount: 0,
    tradesCount: 0,
    lastUsedAt: null,
    createdAt: new Date().toISOString(),
  };

  db.data.apiKeys.unshift(record);
  db.markDirty(true, 'API_KEY_CREATED', { id: record.id, name: record.name });

  return {
    apiKey: rawKey, // Returned once upon creation
    key: sanitizeKey(record),
  };
}

function sanitizeKey(k) {
  return {
    id: k.id,
    name: k.name,
    prefix: k.prefix,
    rawHint: k.rawHint || null,
    scopes: k.scopes,
    maxOrderValue: k.maxOrderValue,
    maxDailySpend: k.maxDailySpend,
    dailySpendUsed: k.dailySpendUsed || 0,
    dailySpendDate: k.dailySpendDate,
    allowedCategories: k.allowedCategories || [],
    active: Boolean(k.active),
    requestsCount: k.requestsCount || 0,
    tradesCount: k.tradesCount || 0,
    lastUsedAt: k.lastUsedAt,
    createdAt: k.createdAt,
  };
}

function logAgentAudit({ caller, method, endpoint, action, symbol = null, statusCode, summary, latencyMs = 0 }) {
  const entry = {
    id: db.newId('aud'),
    keyId: caller?.keyRecord?.id || null,
    agentName: caller?.agentName || (caller?.isAgent ? 'unknown-agent' : 'web-user'),
    method,
    endpoint,
    action,
    symbol,
    statusCode,
    summary,
    latencyMs,
    createdAt: new Date().toISOString(),
  };
  db.data.agentAuditLog.unshift(entry);
  if (db.data.agentAuditLog.length > 300) {
    db.data.agentAuditLog.length = 300;
  }
  db.markDirty(false);
  return entry;
}

function getIdempotentResponse(key) {
  if (!key) return null;
  const entry = db.data.idempotencyKeys[key];
  if (!entry) return null;
  return entry;
}

function saveIdempotentResponse(key, statusCode, data) {
  if (!key) return;
  db.data.idempotencyKeys[key] = {
    statusCode,
    data,
    createdAt: new Date().toISOString(),
  };
  // Prune old entries beyond 500
  const keys = Object.keys(db.data.idempotencyKeys);
  if (keys.length > 500) {
    keys.slice(0, keys.length - 500).forEach((k) => delete db.data.idempotencyKeys[k]);
  }
  db.markDirty(false);
}

module.exports = {
  resolveCaller,
  enforceAgentGuardrails,
  recordAgentTradeSpend,
  createApiKey,
  sanitizeKey,
  logAgentAudit,
  getIdempotentResponse,
  saveIdempotentResponse,
};
