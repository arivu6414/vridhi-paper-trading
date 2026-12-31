import { formatINR, formatDate } from './format.js';

function getCssVar(name, fallback) {
  return getComputedStyle(document.documentElement).getPropertyValue(name).trim() || fallback;
}

/** Crisp inline SVG sparkline */
export function renderSparkline(values = [], isPositive = true, width = 92, height = 30) {
  if (!Array.isArray(values) || values.length < 2) {
    return `<svg width="${width}" height="${height}" viewBox="0 0 ${width} ${height}"></svg>`;
  }
  const min = Math.min(...values);
  const max = Math.max(...values);
  const span = max - min || 1;
  const pts = values
    .map((v, i) => {
      const x = ((i / (values.length - 1)) * (width - 2) + 1).toFixed(1);
      const y = (height - 3 - ((v - min) / span) * (height - 6)).toFixed(1);
      return `${x},${y}`;
    })
    .join(' ');
  const color = isPositive ? 'var(--pos)' : 'var(--neg)';
  return `<svg width="${width}" height="${height}" viewBox="0 0 ${width} ${height}" aria-hidden="true">
    <polyline fill="none" stroke="${color}" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" points="${pts}"/>
  </svg>`;
}

/** High-DPI setup helper */
function setupCanvas(canvas) {
  const rect = canvas.getBoundingClientRect();
  const dpr = window.devicePixelRatio || 1;
  const w = Math.max(100, Math.floor(rect.width));
  const h = Math.max(100, Math.floor(rect.height));
  canvas.width = w * dpr;
  canvas.height = h * dpr;
  const ctx = canvas.getContext('2d');
  ctx.scale(dpr, dpr);
  return { ctx, w, h };
}

/**
 * Interactive Price Chart (Area/Line OR Candlestick) with hover crosshair tooltip & optional SMA-20.
 */
export function drawPriceChart(canvas, candles = [], options = {}) {
  if (!canvas || !Array.isArray(candles) || candles.length < 2) return;
  const mode = options.mode || 'line'; // 'line' | 'candle'
  const showSma = Boolean(options.showSma);
  const timeframe = options.timeframe || '1M';

  const draw = (hoverIdx = null) => {
    const { ctx, w, h } = setupCanvas(canvas);
    const pad = { top: 18, right: 64, bottom: 26, left: 8 };
    const plotW = w - pad.left - pad.right;
    const plotH = h - pad.top - pad.bottom;

    const first = candles[0].c;
    const last = candles[candles.length - 1].c;
    const isPos = last >= first;
    const posCol = getCssVar('--pos', '#00b386');
    const negCol = getCssVar('--neg', '#e5484d');
    const mainCol = isPos ? posCol : negCol;
    const gridCol = getCssVar('--border', '#e3e8ee');
    const textCol = getCssVar('--text-muted', '#7c8798');
    const bgCol = getCssVar('--bg-elevated', '#ffffff');
    const inkCol = getCssVar('--text', '#111827');

    let minP = Infinity;
    let maxP = -Infinity;
    for (const c of candles) {
      if (mode === 'candle') {
        if (c.l < minP) minP = c.l;
        if (c.h > maxP) maxP = c.h;
      } else {
        if (c.c < minP) minP = c.c;
        if (c.c > maxP) maxP = c.c;
      }
    }
    const padRange = (maxP - minP || maxP * 0.02 || 1) * 0.1;
    minP -= padRange;
    maxP += padRange;
    const span = maxP - minP || 1;

    const xOf = (i) => pad.left + (i / (candles.length - 1)) * plotW;
    const yOf = (p) => pad.top + ((maxP - p) / span) * plotH;

    // Horizontal grid + Y-axis labels
    ctx.font = '11px system-ui, sans-serif';
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    const steps = 4;
    for (let s = 0; s <= steps; s += 1) {
      const val = maxP - (span * s) / steps;
      const y = yOf(val);
      ctx.strokeStyle = gridCol;
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.setLineDash([3, 3]);
      ctx.moveTo(pad.left, y);
      ctx.lineTo(w - pad.right, y);
      ctx.stroke();
      ctx.setLineDash([]);
      ctx.fillStyle = textCol;
      ctx.fillText(val >= 1000 ? val.toFixed(0) : val.toFixed(2), w - pad.right + 8, y);
    }

    // Draw X-axis date ticks
    ctx.textAlign = 'center';
    ctx.textBaseline = 'top';
    const xTicks = [0, Math.floor(candles.length * 0.33), Math.floor(candles.length * 0.66), candles.length - 1];
    for (const ti of xTicks) {
      const d = new Date(candles[ti].t);
      const label = timeframe === '1D'
        ? d.toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit' })
        : d.toLocaleDateString('en-IN', { day: '2-digit', month: 'short' });
      ctx.fillStyle = textCol;
      ctx.fillText(label, Math.min(w - pad.right - 22, Math.max(pad.left + 22, xOf(ti))), h - 18);
    }

    if (mode === 'candle') {
      const bodyW = Math.max(2, Math.min(10, (plotW / candles.length) * 0.65));
      for (let i = 0; i < candles.length; i += 1) {
        const c = candles[i];
        const x = xOf(i);
        const up = c.c >= c.o;
        const col = up ? posCol : negCol;
        ctx.strokeStyle = col;
        ctx.fillStyle = col;
        ctx.lineWidth = 1.2;
        ctx.beginPath();
        ctx.moveTo(x, yOf(c.h));
        ctx.lineTo(x, yOf(c.l));
        ctx.stroke();
        const top = yOf(Math.max(c.o, c.c));
        const bot = yOf(Math.min(c.o, c.c));
        ctx.fillRect(x - bodyW / 2, top, bodyW, Math.max(1.5, bot - top));
      }
    } else {
      // Smooth gradient fill + line
      const grad = ctx.createLinearGradient(0, pad.top, 0, pad.top + plotH);
      grad.addColorStop(0, isPos ? 'rgba(0, 179, 134, 0.22)' : 'rgba(229, 72, 77, 0.2)');
      grad.addColorStop(1, 'rgba(0, 0, 0, 0)');

      ctx.beginPath();
      ctx.moveTo(xOf(0), yOf(candles[0].c));
      for (let i = 1; i < candles.length; i += 1) {
        ctx.lineTo(xOf(i), yOf(candles[i].c));
      }
      ctx.lineTo(xOf(candles.length - 1), pad.top + plotH);
      ctx.lineTo(xOf(0), pad.top + plotH);
      ctx.closePath();
      ctx.fillStyle = grad;
      ctx.fill();

      ctx.beginPath();
      ctx.moveTo(xOf(0), yOf(candles[0].c));
      for (let i = 1; i < candles.length; i += 1) {
        ctx.lineTo(xOf(i), yOf(candles[i].c));
      }
      ctx.strokeStyle = mainCol;
      ctx.lineWidth = 2.2;
      ctx.stroke();
    }

    // Optional SMA-10 overlay
    if (showSma && candles.length >= 10) {
      const period = Math.min(20, Math.max(5, Math.floor(candles.length / 4)));
      ctx.beginPath();
      let started = false;
      for (let i = period - 1; i < candles.length; i += 1) {
        let sum = 0;
        for (let j = i - period + 1; j <= i; j += 1) sum += candles[j].c;
        const x = xOf(i);
        const y = yOf(sum / period);
        if (!started) { ctx.moveTo(x, y); started = true; }
        else ctx.lineTo(x, y);
      }
      ctx.strokeStyle = '#6366f1';
      ctx.lineWidth = 1.6;
      ctx.setLineDash([4, 3]);
      ctx.stroke();
      ctx.setLineDash([]);
    }

    // Hover crosshair & tooltip
    if (hoverIdx !== null && hoverIdx >= 0 && hoverIdx < candles.length) {
      const c = candles[hoverIdx];
      const hx = xOf(hoverIdx);
      const hy = yOf(c.c);
      ctx.strokeStyle = textCol;
      ctx.lineWidth = 1;
      ctx.setLineDash([3, 3]);
      ctx.beginPath();
      ctx.moveTo(hx, pad.top);
      ctx.lineTo(hx, pad.top + plotH);
      ctx.stroke();
      ctx.setLineDash([]);

      ctx.fillStyle = mainCol;
      ctx.beginPath();
      ctx.arc(hx, hy, 4.5, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = bgCol;
      ctx.lineWidth = 2;
      ctx.stroke();

      const dt = new Date(c.t);
      const timeStr = timeframe === '1D'
        ? dt.toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit' })
        : formatDate(c.t);
      const txt1 = mode === 'candle'
        ? `O:${c.o} H:${c.h} L:${c.l} C:${c.c}`
        : formatINR(c.c);
      ctx.font = '600 12px system-ui, sans-serif';
      const boxW = Math.max(ctx.measureText(txt1).width, ctx.measureText(timeStr).width) + 20;
      const boxH = 42;
      const bx = Math.min(w - pad.right - boxW - 4, Math.max(pad.left + 4, hx - boxW / 2));
      const by = pad.top + 4;
      ctx.fillStyle = bgCol;
      ctx.strokeStyle = gridCol;
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.roundRect(bx, by, boxW, boxH, 8);
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = inkCol;
      ctx.textAlign = 'left';
      ctx.textBaseline = 'top';
      ctx.fillText(txt1, bx + 10, by + 7);
      ctx.fillStyle = textCol;
      ctx.font = '11px system-ui, sans-serif';
      ctx.fillText(timeStr, bx + 10, by + 23);
    }
  };

  draw(null);

  canvas.onmousemove = (e) => {
    const rect = canvas.getBoundingClientRect();
    const x = e.clientX - rect.left;
    const plotW = Math.max(1, rect.width - 72);
    const ratio = Math.min(1, Math.max(0, (x - 8) / plotW));
    const idx = Math.round(ratio * (candles.length - 1));
    draw(idx);
  };
  canvas.onmouseleave = () => draw(null);
}

/** Dual-series Equity Curve vs Benchmark (normalized %) */
export function drawEquityCurve(canvas, points = [], showBenchmark = true) {
  if (!canvas || !Array.isArray(points) || points.length < 2) return;
  const { ctx, w, h } = setupCanvas(canvas);
  const pad = { top: 18, right: 56, bottom: 26, left: 10 };
  const plotW = w - pad.left - pad.right;
  const plotH = h - pad.top - pad.bottom;

  const baseP = points[0].value || 1;
  const baseB = points[0].benchmark || 1;
  const pSeries = points.map((p) => ((p.value - baseP) / baseP) * 100);
  const bSeries = points.map((p) => ((p.benchmark - baseB) / baseB) * 100);

  const allVals = showBenchmark ? [...pSeries, ...bSeries] : [...pSeries];
  let minV = Math.min(...allVals, 0);
  let maxV = Math.max(...allVals, 1);
  const padV = (maxV - minV || 1) * 0.12;
  minV -= padV;
  maxV += padV;
  const span = maxV - minV || 1;

  const xOf = (i) => pad.left + (i / (points.length - 1)) * plotW;
  const yOf = (v) => pad.top + ((maxV - v) / span) * plotH;
  const gridCol = getCssVar('--border', '#e3e8ee');
  const textCol = getCssVar('--text-muted', '#7c8798');
  const brand = getCssVar('--brand', '#00b386');

  ctx.font = '11px system-ui, sans-serif';
  ctx.textAlign = 'left';
  ctx.textBaseline = 'middle';
  for (let s = 0; s <= 4; s += 1) {
    const val = maxV - (span * s) / 4;
    const y = yOf(val);
    ctx.strokeStyle = gridCol;
    ctx.setLineDash([3, 3]);
    ctx.beginPath();
    ctx.moveTo(pad.left, y);
    ctx.lineTo(w - pad.right, y);
    ctx.stroke();
    ctx.setLineDash([]);
    ctx.fillStyle = textCol;
    ctx.fillText(`${val >= 0 ? '+' : ''}${val.toFixed(1)}%`, w - pad.right + 6, y);
  }

  // Zero line
  const zeroY = yOf(0);
  ctx.strokeStyle = textCol;
  ctx.globalAlpha = 0.4;
  ctx.beginPath();
  ctx.moveTo(pad.left, zeroY);
  ctx.lineTo(w - pad.right, zeroY);
  ctx.stroke();
  ctx.globalAlpha = 1;

  // Benchmark line
  if (showBenchmark) {
    ctx.beginPath();
    ctx.moveTo(xOf(0), yOf(bSeries[0]));
    for (let i = 1; i < bSeries.length; i += 1) ctx.lineTo(xOf(i), yOf(bSeries[i]));
    ctx.strokeStyle = '#6366f1';
    ctx.lineWidth = 1.6;
    ctx.setLineDash([4, 3]);
    ctx.stroke();
    ctx.setLineDash([]);
  }

  // Portfolio fill + line
  const grad = ctx.createLinearGradient(0, pad.top, 0, pad.top + plotH);
  grad.addColorStop(0, 'rgba(0, 179, 134, 0.22)');
  grad.addColorStop(1, 'rgba(0, 179, 134, 0)');
  ctx.beginPath();
  ctx.moveTo(xOf(0), yOf(pSeries[0]));
  for (let i = 1; i < pSeries.length; i += 1) ctx.lineTo(xOf(i), yOf(pSeries[i]));
  ctx.lineTo(xOf(pSeries.length - 1), pad.top + plotH);
  ctx.lineTo(xOf(0), pad.top + plotH);
  ctx.closePath();
  ctx.fillStyle = grad;
  ctx.fill();

  ctx.beginPath();
  ctx.moveTo(xOf(0), yOf(pSeries[0]));
  for (let i = 1; i < pSeries.length; i += 1) ctx.lineTo(xOf(i), yOf(pSeries[i]));
  ctx.strokeStyle = brand;
  ctx.lineWidth = 2.3;
  ctx.stroke();

  // Date labels
  ctx.textAlign = 'center';
  ctx.textBaseline = 'top';
  ctx.fillStyle = textCol;
  for (const idx of [0, Math.floor(points.length / 2), points.length - 1]) {
    ctx.fillText(points[idx].date.slice(5), Math.min(w - pad.right - 20, Math.max(pad.left + 20, xOf(idx))), h - 18);
  }
}

/** Donut chart for Asset Allocation */
export function drawDonutChart(canvas, slices = [], centerLabel = 'Total') {
  if (!canvas || !slices.length) return;
  const { ctx, w, h } = setupCanvas(canvas);
  const cx = w / 2;
  const cy = h / 2;
  const outer = Math.min(w, h) * 0.42;
  const inner = outer * 0.62;
  const total = slices.reduce((s, x) => s + Math.max(0, x.value), 0) || 1;
  let angle = -Math.PI / 2;

  for (const slice of slices) {
    const sweep = (Math.max(0, slice.value) / total) * Math.PI * 2;
    ctx.beginPath();
    ctx.arc(cx, cy, outer, angle, angle + sweep);
    ctx.arc(cx, cy, inner, angle + sweep, angle, true);
    ctx.closePath();
    ctx.fillStyle = slice.color;
    ctx.fill();
    angle += sweep;
  }

  ctx.fillStyle = getCssVar('--text', '#111827');
  ctx.font = '700 13px system-ui, sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(centerLabel, cx, cy - 6);
  ctx.fillStyle = getCssVar('--text-muted', '#7c8798');
  ctx.font = '500 11px system-ui, sans-serif';
  ctx.fillText(`${slices.length} assets`, cx, cy + 12);
}

/** Quarterly Revenue/Profit Bar Chart */
export function drawFinancialBars(canvas, quarters = [], revenue = [], profit = []) {
  if (!canvas || !quarters.length) return;
  const { ctx, w, h } = setupCanvas(canvas);
  const pad = { top: 20, right: 16, bottom: 28, left: 16 };
  const plotW = w - pad.left - pad.right;
  const plotH = h - pad.top - pad.bottom;
  const maxVal = Math.max(...revenue, ...profit, 1) * 1.15;
  const groupW = plotW / quarters.length;
  const barW = Math.min(26, groupW * 0.32);

  const posCol = getCssVar('--pos', '#00b386');
  const blueCol = getCssVar('--accent-blue', '#2563eb');
  const textCol = getCssVar('--text-muted', '#7c8798');

  ctx.font = '11px system-ui, sans-serif';
  ctx.textAlign = 'center';
  for (let i = 0; i < quarters.length; i += 1) {
    const cx = pad.left + groupW * i + groupW / 2;
    const revH = (revenue[i] / maxVal) * plotH;
    const profH = (profit[i] / maxVal) * plotH;

    ctx.fillStyle = blueCol;
    ctx.beginPath();
    ctx.roundRect(cx - barW - 2, pad.top + plotH - revH, barW, revH, [4, 4, 0, 0]);
    ctx.fill();

    ctx.fillStyle = posCol;
    ctx.beginPath();
    ctx.roundRect(cx + 2, pad.top + plotH - profH, barW, profH, [4, 4, 0, 0]);
    ctx.fill();

    ctx.fillStyle = textCol;
    ctx.textBaseline = 'top';
    ctx.fillText(quarters[i], cx, h - 18);
  }
}
