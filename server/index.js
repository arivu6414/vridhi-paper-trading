'use strict';

const http = require('http');
const { PORT, HOST, PUBLIC_DIR, APP_NAME, DEMO_AGENT_KEY } = require('./config');
const { db } = require('./db');
const { seedDatabase } = require('./seed');
const { simulator } = require('./market/simulator');
const { handleApi } = require('./routes/api');
const { serveStatic } = require('./utils/http');

// Initialize database and seed catalog idempotently
seedDatabase(db);

// Start real-time simulated market tick engine
simulator.start();

const server = http.createServer((req, res) => {
  const parsedUrl = new URL(req.url || '/', `http://${req.headers.host || 'localhost'}`);

  if (parsedUrl.pathname.startsWith('/api/')) {
    handleApi(req, res, parsedUrl);
    return;
  }

  serveStatic(req, res, PUBLIC_DIR, parsedUrl.pathname);
});

server.listen(PORT, HOST, () => {
  const displayHost = HOST === '0.0.0.0' ? 'localhost' : HOST;
  console.log('');
  console.log('===============================================================');
  console.log(`  ${APP_NAME} — Paper Trading & AI Agent Investment Platform`);
  console.log('===============================================================');
  console.log(`  Web App:       http://${displayHost}:${PORT}`);
  console.log(`  REST API Base: http://${displayHost}:${PORT}/api/v1`);
  console.log(`  OpenAPI Spec:  http://${displayHost}:${PORT}/api/v1/openapi.json`);
  console.log(`  Agent Tools:   http://${displayHost}:${PORT}/api/v1/agent/tools`);
  console.log(`  Demo API Key:  ${DEMO_AGENT_KEY}`);
  console.log(`  Database:      ${db.getStats().dbFile}`);
  console.log('  Mode:          PAPER TRADING ONLY (Virtual Money ₹10,00,000)');
  console.log('===============================================================');
  console.log('');
});

function shutdown(signal) {
  console.log(`\n[${APP_NAME}] Received ${signal}. Flushing database & shutting down...`);
  simulator.stop();
  try {
    db.persistSync();
  } catch (err) {
    console.error('[DB] Error flushing on shutdown:', err.message);
  }
  server.close(() => process.exit(0));
  setTimeout(() => process.exit(0), 2000).unref();
}

process.on('SIGINT', () => shutdown('SIGINT'));
process.on('SIGTERM', () => shutdown('SIGTERM'));
