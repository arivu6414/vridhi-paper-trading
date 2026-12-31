'use strict';

const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { DATA_DIR, DB_FILE, WAL_FILE, BACKUP_DIR } = require('./config');

const SCHEMA_VERSION = 1;

function createEmptyState() {
  return {
    schemaVersion: SCHEMA_VERSION,
    meta: {
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
      seeded: false,
      marketStatus: 'LIVE', // LIVE | PAUSED
      tickIntervalMs: 3000,
      feeModel: 'REALISTIC', // REALISTIC | ZERO
      tickCount: 0,
      lastTickAt: null,
      usdInrRate: 84.35,
    },
    accounts: [],
    instruments: [],
    candles: {}, // { [symbol]: { [timeframe]: Array<{t,o,h,l,c,v}> } }
    indices: [],
    holdings: [],
    positions: [],
    orders: [],
    transactions: [],
    sips: [],
    ipoApplications: [],
    fixedDeposits: [],
    watchlists: [],
    watchlistItems: [],
    alerts: [],
    apiKeys: [],
    agentAuditLog: [],
    idempotencyKeys: {}, // { [key]: { response, statusCode, createdAt } }
    equityHistory: [], // Array<{ t, date, value, invested, cash, benchmark }>
  };
}

class EmbeddedDB {
  constructor() {
    this.data = createEmptyState();
    this.flushTimer = null;
    this.dirty = false;
    this.inTransaction = false;
    this.ensureDirs();
    this.load();
  }

  ensureDirs() {
    fs.mkdirSync(DATA_DIR, { recursive: true });
    fs.mkdirSync(BACKUP_DIR, { recursive: true });
  }

  load() {
    if (fs.existsSync(DB_FILE)) {
      try {
        const raw = fs.readFileSync(DB_FILE, 'utf8');
        const parsed = JSON.parse(raw);
        this.data = {
          ...createEmptyState(),
          ...parsed,
          meta: {
            ...createEmptyState().meta,
            ...(parsed.meta || {}),
          },
        };
        return;
      } catch (err) {
        console.error('[DB] Failed to load primary DB file, attempting backup recovery:', err.message);
        const recovered = this.recoverLatestBackup();
        if (recovered) {
          this.data = recovered;
          return;
        }
      }
    }
    this.data = createEmptyState();
    this.persistSync();
  }

  recoverLatestBackup() {
    try {
      const files = fs
        .readdirSync(BACKUP_DIR)
        .filter((f) => f.endsWith('.json'))
        .sort()
        .reverse();
      for (const file of files) {
        try {
          const raw = fs.readFileSync(path.join(BACKUP_DIR, file), 'utf8');
          const parsed = JSON.parse(raw);
          if (parsed && parsed.schemaVersion) {
            console.log(`[DB] Recovered state from backup ${file}`);
            return parsed;
          }
        } catch (_e) {
          // try next backup
        }
      }
    } catch (_err) {
      // ignore
    }
    return null;
  }

  appendWal(event, meta = {}) {
    try {
      const line = JSON.stringify({
        ts: new Date().toISOString(),
        event,
        meta,
      });
      fs.appendFileSync(WAL_FILE, line + '\n', 'utf8');
      // Rotate WAL if it exceeds 5 MB
      const stat = fs.statSync(WAL_FILE);
      if (stat.size > 5 * 1024 * 1024) {
        fs.writeFileSync(WAL_FILE, '', 'utf8');
      }
    } catch (_err) {
      // non-fatal
    }
  }

  markDirty(immediate = false, event = null, meta = null) {
    this.data.meta.updatedAt = new Date().toISOString();
    this.dirty = true;
    if (event) {
      this.appendWal(event, meta || {});
    }
    if (this.inTransaction) return;
    if (immediate) {
      if (this.flushTimer) {
        clearTimeout(this.flushTimer);
        this.flushTimer = null;
      }
      this.persistSync();
      return;
    }
    if (!this.flushTimer) {
      this.flushTimer = setTimeout(() => {
        this.flushTimer = null;
        if (this.dirty) {
          this.persistSync();
        }
      }, 250);
    }
  }

  persistSync() {
    this.ensureDirs();
    const tmpFile = `${DB_FILE}.${process.pid}.${Date.now()}.tmp`;
    const serialized = JSON.stringify(this.data);
    fs.writeFileSync(tmpFile, serialized, 'utf8');
    fs.renameSync(tmpFile, DB_FILE);
    this.dirty = false;
  }

  createBackup(label = 'manual') {
    this.ensureDirs();
    const safe = String(label).replace(/[^a-zA-Z0-9_-]/g, '');
    const ts = new Date().toISOString().replace(/[:.]/g, '-');
    const target = path.join(BACKUP_DIR, `vridhi-${safe}-${ts}.json`);
    fs.writeFileSync(target, JSON.stringify(this.data), 'utf8');
    // Keep only latest 10 backups
    const files = fs
      .readdirSync(BACKUP_DIR)
      .filter((f) => f.endsWith('.json'))
      .sort();
    while (files.length > 10) {
      const oldest = files.shift();
      try {
        fs.unlinkSync(path.join(BACKUP_DIR, oldest));
      } catch (_e) {
        // ignore
      }
    }
    return target;
  }

  /**
   * Executes fn inside a rollback-safe atomic transaction.
   * On error, restores the exact pre-transaction state snapshot.
   */
  withTransaction(label, fn) {
    if (this.inTransaction) {
      return fn(this.data);
    }
    const snapshot = JSON.stringify(this.data);
    this.inTransaction = true;
    try {
      const result = fn(this.data);
      this.inTransaction = false;
      this.appendWal('TX_COMMIT', { label });
      this.markDirty(true);
      return result;
    } catch (err) {
      this.data = JSON.parse(snapshot);
      this.inTransaction = false;
      this.appendWal('TX_ROLLBACK', { label, reason: err.message });
      throw err;
    }
  }

  newId(prefix = 'id') {
    return `${prefix}_${crypto.randomBytes(6).toString('hex')}`;
  }

  exportSnapshot() {
    return JSON.parse(JSON.stringify(this.data));
  }

  importSnapshot(snapshot) {
    if (!snapshot || typeof snapshot !== 'object' || !Array.isArray(snapshot.instruments)) {
      throw new Error('Invalid snapshot format: missing instruments array');
    }
    this.createBackup('pre-import');
    this.data = {
      ...createEmptyState(),
      ...snapshot,
      meta: {
        ...createEmptyState().meta,
        ...(snapshot.meta || {}),
        updatedAt: new Date().toISOString(),
      },
    };
    this.persistSync();
    return { importedAt: this.data.meta.updatedAt, instruments: this.data.instruments.length };
  }

  getStats() {
    let sizeBytes = 0;
    try {
      sizeBytes = fs.statSync(DB_FILE).size;
    } catch (_e) {
      sizeBytes = 0;
    }
    return {
      engine: 'Vridhi Embedded Transactional JSON+WAL Store',
      dbFile: DB_FILE,
      sizeBytes,
      schemaVersion: this.data.schemaVersion,
      counts: {
        instruments: this.data.instruments.length,
        holdings: this.data.holdings.length,
        positions: this.data.positions.length,
        orders: this.data.orders.length,
        transactions: this.data.transactions.length,
        sips: this.data.sips.length,
        ipoApplications: this.data.ipoApplications.length,
        fixedDeposits: this.data.fixedDeposits.length,
        apiKeys: this.data.apiKeys.length,
        agentAuditLog: this.data.agentAuditLog.length,
      },
    };
  }
}

const db = new EmbeddedDB();

module.exports = { db, createEmptyState };
