'use strict';

const path = require('path');

const ROOT_DIR = path.resolve(__dirname, '..');
const DATA_DIR = process.env.VRIDHI_DATA_DIR
  ? path.resolve(process.env.VRIDHI_DATA_DIR)
  : path.join(ROOT_DIR, 'data');

module.exports = {
  APP_NAME: 'Vridhi',
  APP_TAGLINE: 'Paper Investing & AI Agent Trading Sandbox',
  API_VERSION: '1.0.0',
  PORT: Number(process.env.PORT || 3000),
  HOST: process.env.HOST || (process.env.PORT ? '0.0.0.0' : '127.0.0.1'),
  ROOT_DIR,
  PUBLIC_DIR: path.join(ROOT_DIR, 'public'),
  DATA_DIR,
  DB_FILE: path.join(DATA_DIR, 'vridhi.db.json'),
  WAL_FILE: path.join(DATA_DIR, 'vridhi.wal.log'),
  BACKUP_DIR: path.join(DATA_DIR, 'backups'),
  DEFAULT_ACCOUNT_ID: 'acct_primary',
  DEFAULT_STARTING_CASH: 1000000, // ₹10,00,000 virtual capital
  DEMO_AGENT_KEY: 'vr_demo_agent_live_key_2026_paper_only',
  USD_INR_RATE: 84.35,
  DEFAULT_TICK_INTERVAL_MS: 3000,
  SUPPORTED_CATEGORIES: [
    'STOCK',
    'MUTUAL_FUND',
    'ETF',
    'BOND',
    'GOLD',
    'SILVER',
    'SGB',
    'IPO',
    'FNO',
    'FD',
    'US_STOCK',
  ],
  FEE_MODELS: {
    REALISTIC: {
      label: 'Realistic Indian Charges (Groww/SEBI Model)',
      stockDeliveryBrokeragePct: 0.001, // 0.1% capped at ₹20
      stockDeliveryBrokerageCap: 20,
      stockIntradayBrokeragePct: 0.0005, // 0.05% capped at ₹20
      stockIntradayBrokerageCap: 20,
      fnoFlatPerOrder: 20,
      sttDeliveryPct: 0.001,
      sttIntradaySellPct: 0.00025,
      sttFnoSellPct: 0.000625,
      exchangeTxnPct: 0.0000325,
      sebiTurnoverPct: 0.000001,
      stampDutyDeliveryBuyPct: 0.00015,
      stampDutyIntradayBuyPct: 0.00003,
      stampDutyMfBuyPct: 0.00005,
      gstPct: 0.18,
      digitalMetalGstPct: 0.03, // 3% GST on digital gold/silver buy
      usFxMarkupPct: 0.0035,
    },
    ZERO: {
      label: 'Zero Brokerage Sandbox Mode',
      stockDeliveryBrokeragePct: 0,
      stockDeliveryBrokerageCap: 0,
      stockIntradayBrokeragePct: 0,
      stockIntradayBrokerageCap: 0,
      fnoFlatPerOrder: 0,
      sttDeliveryPct: 0,
      sttIntradaySellPct: 0,
      sttFnoSellPct: 0,
      exchangeTxnPct: 0,
      sebiTurnoverPct: 0,
      stampDutyDeliveryBuyPct: 0,
      stampDutyIntradayBuyPct: 0,
      stampDutyMfBuyPct: 0,
      gstPct: 0,
      digitalMetalGstPct: 0,
      usFxMarkupPct: 0,
    },
  },
};
