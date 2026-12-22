/**
 * 解析純賣方選擇權策略（Sell Put / Sell Call）履約價並計算到期損益（每口合約 100 股，單位：USD）
 */

export function extractNumbers(text) {
  if (!text) return [];
  const matches = String(text).match(/\d+(?:\.\d+)?/g);
  return matches ? matches.map(Number).filter((n) => Number.isFinite(n)) : [];
}

export function buildPayoffData(strategy) {
  const spot = Number(strategy.spot_price);
  const prem = Math.abs(Number(strategy.premium_est));
  const name = (strategy.strategy_name || '').trim();
  const strikes = extractNumbers(strategy.strike_price);

  if (!Number.isFinite(spot) || spot <= 0 || !Number.isFinite(prem) || strikes.length === 0) {
    return null;
  }

  const k = strikes[0];
  let payoffAt = null;
  let breakevens = [];
  let minPrice = 0;
  let maxPrice = 0;

  if (name === 'Sell Put') {
    // 賣方 Sell Put：到期股價 >= 履約價時為平線最大獲利 (+prem*100)，跌破履約價後斜線遞減
    payoffAt = (s) => (prem - Math.max(k - s, 0)) * 100;
    const be = k - prem;
    breakevens = [be];
    const leftPad = Math.max(prem * 2.6, k * 0.08);
    const rightPad = Math.max(spot - k, k * 0.08) + k * 0.05;
    minPrice = Math.max(0.5, k - leftPad);
    maxPrice = Math.max(spot, k) + rightPad * 0.6;
  } else if (name === 'Sell Call' || name === 'Covered Call') {
    // 賣方 Sell Call（選擇權賣方端）：到期股價 <= 履約價時為平線最大獲利 (+prem*100)，突破履約價後斜線遞減
    payoffAt = (s) => (prem - Math.max(s - k, 0)) * 100;
    const be = k + prem;
    breakevens = [be];
    const leftPad = Math.max(k - spot, k * 0.08) + k * 0.05;
    const rightPad = Math.max(prem * 2.6, k * 0.08);
    minPrice = Math.max(0.5, Math.min(spot, k) - leftPad * 0.6);
    maxPrice = k + rightPad;
  } else {
    return null;
  }

  const steps = 72;
  const points = [];
  for (let i = 0; i <= steps; i += 1) {
    const price = minPrice + ((maxPrice - minPrice) * i) / steps;
    points.push({
      price,
      pnl: payoffAt(price),
    });
  }

  const pnls = points.map((p) => p.pnl);
  let minPnl = Math.min(...pnls, 0);
  let maxPnl = Math.max(...pnls, 0);
  const pnlRange = Math.max(maxPnl - minPnl, 100);
  minPnl -= pnlRange * 0.14;
  maxPnl += pnlRange * 0.22;

  return {
    points,
    minPrice,
    maxPrice,
    minPnl,
    maxPnl,
    spot,
    strike: k,
    breakevens: breakevens.filter((b) => b >= minPrice && b <= maxPrice),
    payoffAt,
  };
}

export function formatCurrency(value, digits = 2) {
  const num = Number(value);
  if (!Number.isFinite(num)) return '—';
  return `$${num.toLocaleString('en-US', {
    minimumFractionDigits: digits,
    maximumFractionDigits: digits,
  })}`;
}

export function formatTaipeiTime(isoString) {
  if (!isoString) return '尚未更新';
  const dt = new Date(isoString);
  if (Number.isNaN(dt.getTime())) return '尚未更新';
  return new Intl.DateTimeFormat('zh-TW', {
    timeZone: 'Asia/Taipei',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  }).format(dt);
}
