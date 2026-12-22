/**
 * 解析策略履約價並計算到期損益（每口合約 100 股，單位：USD）
 */

export function extractNumbers(text) {
  if (!text) return [];
  const matches = String(text).match(/\d+(?:\.\d+)?/g);
  return matches ? matches.map(Number).filter((n) => Number.isFinite(n)) : [];
}

export function buildPayoffData(strategy) {
  const spot = Number(strategy.spot_price);
  const prem = Number(strategy.premium_est);
  const name = (strategy.strategy_name || '').trim();
  const strikes = extractNumbers(strategy.strike_price);

  if (!Number.isFinite(spot) || spot <= 0 || !Number.isFinite(prem) || strikes.length === 0) {
    return null;
  }

  let payoffAt = null;
  let breakevens = [];

  if (name === 'Sell Put' && strikes.length >= 1) {
    const k = strikes[0];
    payoffAt = (s) => (prem - Math.max(k - s, 0)) * 100;
    breakevens = [k - prem];
  } else if (name === 'Bull Put Spread' && strikes.length >= 2) {
    const kShort = Math.max(strikes[0], strikes[1]);
    const kLong = Math.min(strikes[0], strikes[1]);
    payoffAt = (s) => (prem - Math.max(kShort - s, 0) + Math.max(kLong - s, 0)) * 100;
    breakevens = [kShort - prem];
  } else if (name === 'Covered Call' && strikes.length >= 1) {
    const k = strikes[0];
    payoffAt = (s) => (s - spot + prem - Math.max(s - k, 0)) * 100;
    breakevens = [spot - prem];
  } else if (name === 'Bull Call Spread' && strikes.length >= 2) {
    const kLong = Math.min(strikes[0], strikes[1]);
    const kShort = Math.max(strikes[0], strikes[1]);
    const debit = Math.abs(prem);
    payoffAt = (s) => (Math.max(s - kLong, 0) - Math.max(s - kShort, 0) - debit) * 100;
    breakevens = [kLong + debit];
  } else if (name === 'Bear Call Spread' && strikes.length >= 2) {
    const kShort = Math.min(strikes[0], strikes[1]);
    const kLong = Math.max(strikes[0], strikes[1]);
    payoffAt = (s) => (prem - Math.max(s - kShort, 0) + Math.max(s - kLong, 0)) * 100;
    breakevens = [kShort + prem];
  } else if (name === 'Iron Condor' && strikes.length >= 4) {
    const sorted = [...strikes].sort((a, b) => a - b);
    const [kLP, kSP, kSC, kLC] = sorted;
    payoffAt = (s) =>
      (prem -
        Math.max(kSP - s, 0) +
        Math.max(kLP - s, 0) -
        Math.max(s - kSC, 0) +
        Math.max(s - kLC, 0)) *
      100;
    breakevens = [kSP - prem, kSC + prem];
  } else {
    return null;
  }

  const anchors = [spot, ...strikes, ...breakevens].filter((n) => Number.isFinite(n) && n > 0);
  const rawMin = Math.min(...anchors);
  const rawMax = Math.max(...anchors);
  const span = Math.max(rawMax - rawMin, spot * 0.16);
  const minPrice = Math.max(0.5, rawMin - span * 0.45);
  const maxPrice = rawMax + span * 0.45;

  const steps = 64;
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
  minPnl -= pnlRange * 0.12;
  maxPnl += pnlRange * 0.12;

  return {
    points,
    minPrice,
    maxPrice,
    minPnl,
    maxPnl,
    spot,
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
