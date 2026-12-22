import React, { useMemo, useState } from 'react';
import { buildPayoffData } from '../utils/payoff.js';

export default function PayoffChart({ strategy }) {
  const data = useMemo(() => buildPayoffData(strategy), [strategy]);
  const [hoverIdx, setHoverIdx] = useState(null);

  if (!data) {
    return (
      <div className="rounded-lg border border-slate-800/80 bg-slate-950/60 px-3 py-4 text-center text-xs text-slate-500">
        暫無法繪製此策略到期損益圖
      </div>
    );
  }

  const width = 340;
  const height = 136;
  const pad = { top: 16, right: 14, bottom: 24, left: 48 };
  const plotW = width - pad.left - pad.right;
  const plotH = height - pad.top - pad.bottom;

  const toX = (price) =>
    pad.left + ((price - data.minPrice) / (data.maxPrice - data.minPrice)) * plotW;
  const toY = (pnl) =>
    pad.top + ((data.maxPnl - pnl) / (data.maxPnl - data.minPnl)) * plotH;

  const zeroY = toY(0);
  const spotX = toX(data.spot);
  const strikeX = toX(data.strike);

  const linePath = data.points
    .map((pt, i) => `${i === 0 ? 'M' : 'L'} ${toX(pt.price).toFixed(1)} ${toY(pt.pnl).toFixed(1)}`)
    .join(' ');

  const areaPath = `${linePath} L ${toX(data.maxPrice).toFixed(1)} ${zeroY.toFixed(
    1
  )} L ${toX(data.minPrice).toFixed(1)} ${zeroY.toFixed(1)} Z`;

  const clipId = `payoff-${strategy.ticker}-${strategy.strategy_name}`.replace(/[^a-zA-Z0-9_-]/g, '');
  const hovered = hoverIdx !== null ? data.points[hoverIdx] : null;
  const isSellCall =
    strategy.strategy_name === 'Sell Call' || strategy.strategy_name === 'Covered Call';

  const handleMouseMove = (e) => {
    const rect = e.currentTarget.getBoundingClientRect();
    const relX = ((e.clientX - rect.left) / rect.width) * width;
    const ratio = Math.min(1, Math.max(0, (relX - pad.left) / plotW));
    const idx = Math.round(ratio * (data.points.length - 1));
    setHoverIdx(idx);
  };

  return (
    <div className="rounded-xl border border-slate-800/90 bg-slate-950/75 p-3">
      <div className="mb-1.5 flex items-center justify-between text-[11px]">
        <span className="font-medium text-slate-400">
          賣方到期損益圖{isSellCall ? '（選擇權端）' : '（每口 100 股）'}
        </span>
        {hovered ? (
          <span className="font-mono tabular-nums text-slate-200">
            到期價 ${hovered.price.toFixed(1)} →{' '}
            <span className={hovered.pnl >= 0 ? 'text-emerald-400' : 'text-rose-400'}>
              {hovered.pnl >= 0 ? '+' : '-'}${Math.abs(hovered.pnl).toFixed(0)}
            </span>
          </span>
        ) : (
          <span className="text-slate-500">移動游標檢視各價位損益</span>
        )}
      </div>

      <svg
        viewBox={`0 0 ${width} ${height}`}
        className="h-32 w-full select-none overflow-visible"
        onMouseMove={handleMouseMove}
        onMouseLeave={() => setHoverIdx(null)}
        role="img"
        aria-label={`${strategy.ticker} ${strategy.strategy_name} 賣方到期損益圖`}
      >
        <defs>
          <clipPath id={`${clipId}-profit`}>
            <rect x={pad.left} y={pad.top} width={plotW} height={Math.max(0, zeroY - pad.top)} />
          </clipPath>
          <clipPath id={`${clipId}-loss`}>
            <rect
              x={pad.left}
              y={zeroY}
              width={plotW}
              height={Math.max(0, height - pad.bottom - zeroY)}
            />
          </clipPath>
        </defs>

        {/* 零軸線 */}
        <line
          x1={pad.left}
          y1={zeroY}
          x2={width - pad.right}
          y2={zeroY}
          stroke="#475569"
          strokeWidth="1"
          strokeDasharray="3 3"
        />

        {/* 獲利與虧損面積 */}
        <path d={areaPath} fill="rgba(16, 185, 129, 0.24)" clipPath={`url(#${clipId}-profit)`} />
        <path d={areaPath} fill="rgba(244, 63, 94, 0.20)" clipPath={`url(#${clipId}-loss)`} />

        {/* 賣方損益折線 */}
        <path
          d={linePath}
          fill="none"
          stroke="#10b981"
          strokeWidth="2.1"
          strokeLinejoin="round"
          strokeLinecap="round"
        />

        {/* 履約價垂直線 */}
        <line
          x1={strikeX}
          y1={pad.top}
          x2={strikeX}
          y2={height - pad.bottom}
          stroke="#38bdf8"
          strokeWidth="1.1"
          strokeDasharray="2 3"
        />
        <text
          x={Math.min(width - pad.right - 22, Math.max(pad.left + 22, strikeX))}
          y={height - 5}
          textAnchor="middle"
          className="fill-sky-400 font-mono text-[9px]"
        >
          履約 ${data.strike}
        </text>

        {/* 現價垂直線 */}
        <line
          x1={spotX}
          y1={pad.top}
          x2={spotX}
          y2={height - pad.bottom}
          stroke="#f59e0b"
          strokeWidth="1.2"
          strokeDasharray="3 3"
        />
        <text
          x={Math.min(width - pad.right - 14, Math.max(pad.left + 14, spotX))}
          y={pad.top - 4}
          textAnchor="middle"
          className="fill-amber-400 font-mono text-[9px]"
        >
          現價
        </text>

        {/* 損益兩平點 */}
        {data.breakevens.map((be, idx) => (
          <circle
            key={idx}
            cx={toX(be)}
            cy={zeroY}
            r="3.2"
            fill="#020617"
            stroke="#e2e8f0"
            strokeWidth="1.5"
          />
        ))}

        {/* Hover 準心 */}
        {hovered && (
          <>
            <line
              x1={toX(hovered.price)}
              y1={pad.top}
              x2={toX(hovered.price)}
              y2={height - pad.bottom}
              stroke="#94a3b8"
              strokeWidth="1"
              strokeDasharray="2 2"
            />
            <circle
              cx={toX(hovered.price)}
              cy={toY(hovered.pnl)}
              r="3.5"
              fill={hovered.pnl >= 0 ? '#10b981' : '#f43f5e'}
              stroke="#0f172a"
              strokeWidth="1.5"
            />
          </>
        )}

        {/* Y 軸標籤 */}
        <text
          x={pad.left - 6}
          y={zeroY + 3}
          textAnchor="end"
          className="fill-slate-400 font-mono text-[9px]"
        >
          $0
        </text>
        <text
          x={pad.left - 6}
          y={pad.top + 6}
          textAnchor="end"
          className="fill-emerald-400/90 font-mono text-[9px]"
        >
          +${Math.round(data.maxPnl).toLocaleString()}
        </text>
        <text
          x={pad.left - 6}
          y={height - pad.bottom}
          textAnchor="end"
          className="fill-rose-400/90 font-mono text-[9px]"
        >
          -${Math.abs(Math.round(data.minPnl)).toLocaleString()}
        </text>

        {/* X 軸左右價位 */}
        <text
          x={pad.left}
          y={height - 5}
          textAnchor="start"
          className="fill-slate-500 font-mono text-[9px]"
        >
          ${data.minPrice.toFixed(0)}
        </text>
        <text
          x={width - pad.right}
          y={height - 5}
          textAnchor="end"
          className="fill-slate-500 font-mono text-[9px]"
        >
          ${data.maxPrice.toFixed(0)}
        </text>
      </svg>
    </div>
  );
}
