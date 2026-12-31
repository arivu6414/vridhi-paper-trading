const inrFormatter = new Intl.NumberFormat('en-IN', {
  style: 'currency',
  currency: 'INR',
  maximumFractionDigits: 2,
  minimumFractionDigits: 2,
});

const inrCompact = new Intl.NumberFormat('en-IN', {
  style: 'currency',
  currency: 'INR',
  maximumFractionDigits: 0,
});

export function formatINR(val, decimals = 2) {
  const n = Number(val);
  if (!Number.isFinite(n)) return '₹0.00';
  if (decimals === 0) return inrCompact.format(n);
  return inrFormatter.format(n);
}

export function formatINRCompact(val) {
  const n = Number(val);
  if (!Number.isFinite(n)) return '₹0';
  const abs = Math.abs(n);
  const sign = n < 0 ? '-' : '';
  if (abs >= 1e7) return `${sign}₹${(abs / 1e7).toFixed(2)} Cr`;
  if (abs >= 1e5) return `${sign}₹${(abs / 1e5).toFixed(2)} L`;
  return inrCompact.format(n);
}

export function formatCr(crVal) {
  const n = Number(crVal);
  if (!Number.isFinite(n)) return '—';
  if (n >= 100000) return `₹${(n / 100000).toFixed(2)}L Cr`;
  return `₹${n.toLocaleString('en-IN', { maximumFractionDigits: 0 })} Cr`;
}

export function formatPct(val, showSign = true) {
  const n = Number(val);
  if (!Number.isFinite(n)) return '0.00%';
  const sign = showSign && n > 0 ? '+' : '';
  return `${sign}${n.toFixed(2)}%`;
}

export function formatQty(val, fractional = false) {
  const n = Number(val);
  if (!Number.isFinite(n)) return '0';
  if (!fractional && Number.isInteger(n)) return n.toLocaleString('en-IN');
  return n.toLocaleString('en-IN', { maximumFractionDigits: 4 });
}

export function formatNum(val) {
  const n = Number(val);
  if (!Number.isFinite(n)) return '0';
  return n.toLocaleString('en-IN', { maximumFractionDigits: 2 });
}

export function formatDateTime(iso) {
  if (!iso) return '—';
  const d = new Date(iso);
  return d.toLocaleString('en-IN', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

export function formatDate(iso) {
  if (!iso) return '—';
  return new Date(iso).toLocaleDateString('en-IN', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
  });
}

export function deltaClass(val) {
  const n = Number(val);
  if (n > 0) return 'text-pos';
  if (n < 0) return 'text-neg';
  return 'text-muted';
}

export function categoryLabel(cat) {
  const map = {
    STOCK: 'Stocks',
    MUTUAL_FUND: 'Mutual Funds',
    ETF: 'ETFs',
    BOND: 'Bonds',
    GOLD: 'Gold',
    SILVER: 'Silver',
    SGB: 'SGB',
    IPO: 'IPO',
    FNO: 'F&O',
    FD: 'Fixed Deposits',
    US_STOCK: 'US Stocks',
    CASH: 'Cash',
  };
  return map[cat] || cat;
}

export function categoryColor(cat) {
  const map = {
    STOCK: '#00B386',
    MUTUAL_FUND: '#2563EB',
    ETF: '#0EA5E9',
    BOND: '#0F766E',
    GOLD: '#EAB308',
    SILVER: '#94A3B8',
    SGB: '#CA8A04',
    IPO: '#E11D48',
    FNO: '#7C3AED',
    FD: '#D97706',
    US_STOCK: '#4F46E5',
    CASH: '#64748B',
  };
  return map[cat] || '#00B386';
}

export function escapeHtml(str) {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}
