'use strict';

function round2(n) {
  return Math.round((Number(n) + Number.EPSILON) * 100) / 100;
}

function round4(n) {
  return Math.round((Number(n) + Number.EPSILON) * 10000) / 10000;
}

function round6(n) {
  return Math.round((Number(n) + Number.EPSILON) * 1000000) / 1000000;
}

function clamp(n, min, max) {
  return Math.max(min, Math.min(max, n));
}

function pctChange(current, prev) {
  if (!prev || prev === 0) return 0;
  return round2(((current - prev) / prev) * 100);
}

/** Deterministic seeded PRNG (Mulberry32) */
function createRng(seedInput) {
  let seed = 0;
  const str = String(seedInput || 'vridhi');
  for (let i = 0; i < str.length; i += 1) {
    seed = (seed * 31 + str.charCodeAt(i)) >>> 0;
  }
  return function next() {
    seed |= 0;
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Standard normal sample via Box-Muller */
function randn(rng = Math.random) {
  let u = 0;
  let v = 0;
  while (u === 0) u = rng();
  while (v === 0) v = rng();
  return Math.sqrt(-2.0 * Math.log(u)) * Math.cos(2.0 * Math.PI * v);
}

/** Portfolio analytics from daily/periodic equity points */
function computePortfolioStats(points) {
  if (!Array.isArray(points) || points.length < 2) {
    return {
      totalReturnPct: 0,
      maxDrawdownPct: 0,
      volatilityPct: 0,
      sharpeRatio: 0,
      winRatePct: 0,
    };
  }
  const values = points.map((p) => Number(p.value || 0)).filter((v) => v > 0);
  if (values.length < 2) {
    return {
      totalReturnPct: 0,
      maxDrawdownPct: 0,
      volatilityPct: 0,
      sharpeRatio: 0,
      winRatePct: 0,
    };
  }
  const start = values[0];
  const end = values[values.length - 1];
  const totalReturnPct = pctChange(end, start);

  let peak = values[0];
  let maxDrawdown = 0;
  const returns = [];
  let positiveDays = 0;
  for (let i = 1; i < values.length; i += 1) {
    const v = values[i];
    if (v > peak) peak = v;
    const dd = peak > 0 ? ((peak - v) / peak) * 100 : 0;
    if (dd > maxDrawdown) maxDrawdown = dd;
    const r = (v - values[i - 1]) / values[i - 1];
    returns.push(r);
    if (r >= 0) positiveDays += 1;
  }

  const mean = returns.reduce((s, r) => s + r, 0) / returns.length;
  const variance =
    returns.reduce((s, r) => s + (r - mean) ** 2, 0) / Math.max(1, returns.length - 1);
  const dailyStd = Math.sqrt(variance);
  const annualizedVol = dailyStd * Math.sqrt(252);
  const riskFreeDaily = 0.065 / 252; // 6.5% India T-Bill benchmark
  const sharpe =
    dailyStd > 0 ? ((mean - riskFreeDaily) / dailyStd) * Math.sqrt(252) : 0;

  return {
    totalReturnPct,
    maxDrawdownPct: round2(maxDrawdown),
    volatilityPct: round2(annualizedVol * 100),
    sharpeRatio: round2(sharpe),
    winRatePct: round2((positiveDays / returns.length) * 100),
  };
}

/** Compound interest maturity for Fixed Deposits */
function computeFdMaturity(principal, annualRatePct, tenureDays, compoundingPerYear = 4) {
  const p = Number(principal);
  const r = Number(annualRatePct) / 100;
  const t = Number(tenureDays) / 365;
  const n = compoundingPerYear;
  const maturityAmount = round2(p * Math.pow(1 + r / n, n * t));
  return {
    principal: round2(p),
    interestEarned: round2(maturityAmount - p),
    maturityAmount,
  };
}

module.exports = {
  round2,
  round4,
  round6,
  clamp,
  pctChange,
  createRng,
  randn,
  computePortfolioStats,
  computeFdMaturity,
};
