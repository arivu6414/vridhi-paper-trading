'use strict';

const fs = require('fs');
const path = require('path');

const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.mjs': 'application/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.ico': 'image/x-icon',
  '.woff2': 'font/woff2',
  '.txt': 'text/plain; charset=utf-8',
};

function setCorsHeaders(res) {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader(
    'Access-Control-Allow-Methods',
    'GET, POST, PUT, PATCH, DELETE, OPTIONS'
  );
  res.setHeader(
    'Access-Control-Allow-Headers',
    'Content-Type, Authorization, X-API-Key, Idempotency-Key, X-Agent-Name'
  );
  res.setHeader('Access-Control-Expose-Headers', 'X-Request-Id, X-Idempotent-Replay');
}

function sendJson(res, statusCode, payload, extraHeaders = {}) {
  setCorsHeaders(res);
  const body = JSON.stringify(payload);
  res.writeHead(statusCode, {
    'Content-Type': 'application/json; charset=utf-8',
    'Content-Length': Buffer.byteLength(body),
    ...extraHeaders,
  });
  res.end(body);
}

function ok(res, data, meta = {}, statusCode = 200, extraHeaders = {}) {
  return sendJson(
    res,
    statusCode,
    {
      ok: true,
      data,
      error: null,
      meta: {
        timestamp: new Date().toISOString(),
        ...meta,
      },
    },
    extraHeaders
  );
}

function fail(res, statusCode, code, message, details = null) {
  return sendJson(res, statusCode, {
    ok: false,
    data: null,
    error: {
      code,
      message,
      ...(details ? { details } : {}),
    },
    meta: {
      timestamp: new Date().toISOString(),
    },
  });
}

function readJsonBody(req, limitBytes = 2 * 1024 * 1024) {
  return new Promise((resolve, reject) => {
    let size = 0;
    const chunks = [];
    req.on('data', (chunk) => {
      size += chunk.length;
      if (size > limitBytes) {
        const err = new Error('Request payload too large');
        err.code = 'PAYLOAD_TOO_LARGE';
        err.statusCode = 413;
        reject(err);
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => {
      if (chunks.length === 0) {
        resolve({});
        return;
      }
      const raw = Buffer.concat(chunks).toString('utf8').trim();
      if (!raw) {
        resolve({});
        return;
      }
      try {
        resolve(JSON.parse(raw));
      } catch (_err) {
        const err = new Error('Invalid JSON request body');
        err.code = 'INVALID_JSON';
        err.statusCode = 400;
        reject(err);
      }
    });
    req.on('error', reject);
  });
}

function serveStatic(req, res, publicDir, urlPath) {
  const safePath = path
    .normalize(decodeURIComponent(urlPath))
    .replace(/^(\.\.(\/|\\|$))+/, '');
  let target = path.join(publicDir, safePath === '/' ? 'index.html' : safePath);

  if (!target.startsWith(publicDir)) {
    fail(res, 403, 'FORBIDDEN', 'Access denied');
    return;
  }

  let stat = null;
  try {
    stat = fs.statSync(target);
  } catch (_e) {
    stat = null;
  }

  // SPA fallback for extension-less client routes
  if (!stat || stat.isDirectory()) {
    const ext = path.extname(urlPath);
    if (ext && ext !== '.html') {
      fail(res, 404, 'NOT_FOUND', `Static asset not found: ${urlPath}`);
      return;
    }
    target = path.join(publicDir, 'index.html');
  }

  const ext = path.extname(target).toLowerCase();
  const contentType = MIME_TYPES[ext] || 'application/octet-stream';
  fs.readFile(target, (err, content) => {
    if (err) {
      fail(res, 404, 'NOT_FOUND', 'File not found');
      return;
    }
    res.writeHead(200, {
      'Content-Type': contentType,
      'Cache-Control': ext === '.html' ? 'no-cache' : 'public, max-age=300',
    });
    res.end(content);
  });
}

class AppError extends Error {
  constructor(statusCode, code, message, details = null) {
    super(message);
    this.statusCode = statusCode;
    this.code = code;
    this.details = details;
  }
}

module.exports = {
  setCorsHeaders,
  sendJson,
  ok,
  fail,
  readJsonBody,
  serveStatic,
  AppError,
};
