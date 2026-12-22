import React from 'react';
import {
  ArrowDownRight,
  ArrowUpRight,
  Calendar,
  Clock,
  Info,
  ShieldAlert,
  Sparkles,
  Trash2,
} from 'lucide-react';
import PayoffChart from './PayoffChart.jsx';
import { formatCurrency } from '../utils/payoff.js';

function getIvBadgeStyle(ivStatus) {
  if (ivStatus === '偏高') {
    return {
      wrapper: 'border-amber-500/30 bg-amber-500/10 text-amber-300',
      dot: 'bg-amber-400 shadow-[0_0_8px_rgba(251,191,36,0.85)]',
    };
  }
  if (ivStatus === '偏低') {
    return {
      wrapper: 'border-emerald-500/30 bg-emerald-500/10 text-emerald-300',
      dot: 'bg-emerald-400 shadow-[0_0_8px_rgba(52,211,153,0.85)]',
    };
  }
  return {
    wrapper: 'border-sky-500/30 bg-sky-500/10 text-sky-300',
    dot: 'bg-sky-400 shadow-[0_0_8px_rgba(56,189,248,0.85)]',
  };
}

function getActionBadgeStyle(actionType) {
  if (!actionType) return 'border-slate-700 bg-slate-800/80 text-slate-300';
  if (actionType.includes('偏多') || actionType.includes('持股')) {
    return 'border-emerald-500/30 bg-emerald-500/15 text-emerald-300';
  }
  if (actionType.includes('偏空')) {
    return 'border-rose-500/30 bg-rose-500/15 text-rose-300';
  }
  return 'border-violet-500/30 bg-violet-500/15 text-violet-300';
}

export default function StrategyCard({ watchlistItem, strategy, onRemove }) {
  const ticker = watchlistItem.ticker;
  const notes = watchlistItem.notes;

  // 尚無今日策略的待更新卡片
  if (!strategy) {
    return (
      <article className="flex flex-col justify-between rounded-2xl border border-dashed border-slate-700/90 bg-slate-900/50 p-5 backdrop-blur">
        <div>
          <div className="flex items-start justify-between gap-3">
            <div>
              <div className="flex items-center gap-2.5">
                <h3 className="font-mono text-2xl font-bold tracking-tight text-white">{ticker}</h3>
                <span className="inline-flex items-center gap-1.5 rounded-full border border-slate-700 bg-slate-800/80 px-2.5 py-0.5 text-xs text-slate-300">
                  <Clock className="h-3.5 w-3.5 text-sky-400" />
                  等待排程計算
                </span>
              </div>
              {notes && <p className="mt-1 text-xs text-slate-400">備註：{notes}</p>}
            </div>

            {onRemove && (
              <button
                type="button"
                onClick={() => onRemove(watchlistItem)}
                title={`移除觀察 ${ticker}`}
                className="rounded-lg p-1.5 text-slate-500 transition hover:bg-rose-500/10 hover:text-rose-400"
              >
                <Trash2 className="h-4 w-4" />
              </button>
            )}
          </div>

          <div className="mt-5 rounded-xl border border-sky-500/20 bg-sky-500/5 p-4 text-sm leading-relaxed text-sky-200/90">
            <div className="flex items-start gap-2.5">
              <Info className="mt-0.5 h-4 w-4 shrink-0 text-sky-400" />
              <p>已加入觀察，將於下一個美股收盤日（週一至週五）自動更新策略。</p>
            </div>
          </div>
        </div>

        <p className="mt-4 text-xs text-slate-500">
          排程時間：每週一至週五台灣時間 21:30 自動抓取最新選擇權鏈
        </p>
      </article>
    );
  }

  const changePct = Number(strategy.change_pct ?? 0);
  const isUp = changePct >= 0;
  const premiumEst = Number(strategy.premium_est ?? 0);
  const isCredit = premiumEst >= 0;
  const ivStyle = getIvBadgeStyle(strategy.iv_status);

  return (
    <article className="group flex flex-col justify-between rounded-2xl border border-slate-800 bg-slate-900/75 p-5 shadow-lg shadow-black/25 backdrop-blur transition hover:border-sky-500/40">
      <div>
        {/* 卡片頂部：代號、現價與漲跌幅 */}
        <div className="flex items-start justify-between gap-3">
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <h3 className="font-mono text-2xl font-bold tracking-tight text-white">{ticker}</h3>
              <span
                className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-xs font-medium ${ivStyle.wrapper}`}
              >
                <span className={`h-2 w-2 rounded-full ${ivStyle.dot}`} />
                波動率 {strategy.iv_status || '中性'}
                <span className="font-mono opacity-85">
                  ({Number(strategy.iv_hv_ratio ?? 0).toFixed(2)}x)
                </span>
              </span>
            </div>
            {notes && <p className="mt-1 text-xs text-slate-400">備註：{notes}</p>}
          </div>

          <div className="flex items-start gap-2">
            <div className="text-right">
              <div className="font-mono text-xl font-semibold tabular-nums text-white">
                {formatCurrency(strategy.spot_price, 2)}
              </div>
              <div
                className={`inline-flex items-center justify-end gap-0.5 font-mono text-xs font-medium tabular-nums ${
                  isUp ? 'text-emerald-400' : 'text-rose-400'
                }`}
              >
                {isUp ? (
                  <ArrowUpRight className="h-3.5 w-3.5" />
                ) : (
                  <ArrowDownRight className="h-3.5 w-3.5" />
                )}
                {isUp ? '+' : ''}
                {changePct.toFixed(2)}%
              </div>
            </div>

            {onRemove && (
              <button
                type="button"
                onClick={() => onRemove(watchlistItem)}
                title={`移除觀察 ${ticker}`}
                className="rounded-lg p-1.5 text-slate-500 transition hover:bg-rose-500/10 hover:text-rose-400"
              >
                <Trash2 className="h-4 w-4" />
              </button>
            )}
          </div>
        </div>

        {/* 推薦策略標頭 */}
        <div className="mt-4 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-slate-800/90 bg-slate-950/70 px-3.5 py-2.5">
          <div className="flex items-center gap-2">
            <Sparkles className="h-4 w-4 text-sky-400" />
            <span className="text-xs text-slate-400">推薦策略</span>
            <span className="font-mono text-sm font-bold text-sky-300">
              {strategy.strategy_name}
            </span>
          </div>
          <span
            className={`rounded-md border px-2 py-0.5 text-xs font-medium ${getActionBadgeStyle(
              strategy.action_type
            )}`}
          >
            {strategy.action_type || '策略模擬'}
          </span>
        </div>

        {/* 核心參數格 */}
        <div className="mt-3.5 grid grid-cols-2 gap-2.5 text-xs">
          <div className="rounded-xl border border-slate-800/80 bg-slate-950/50 p-2.5">
            <div className="flex items-center gap-1 text-slate-400">
              <Calendar className="h-3.5 w-3.5 text-slate-500" />
              到期日 / DTE
            </div>
            <div className="mt-1 font-mono text-sm font-semibold tabular-nums text-slate-100">
              {strategy.expiration_date || '—'}
              <span className="ml-1.5 text-xs font-normal text-sky-400">
                ({strategy.dte ?? '—'} 天)
              </span>
            </div>
          </div>

          <div className="rounded-xl border border-slate-800/80 bg-slate-950/50 p-2.5">
            <div className="text-slate-400">預估權利金</div>
            <div
              className={`mt-1 font-mono text-sm font-semibold tabular-nums ${
                isCredit ? 'text-emerald-400' : 'text-amber-300'
              }`}
            >
              {isCredit ? '淨收 ' : '淨付 '}
              {formatCurrency(Math.abs(premiumEst), 2)}
              <span className="text-[11px] font-normal text-slate-400"> /股</span>
            </div>
            <div className="font-mono text-[10px] text-slate-500">
              單口約 {formatCurrency(Math.abs(premiumEst) * 100, 0)}
            </div>
          </div>

          <div className="col-span-2 rounded-xl border border-slate-800/80 bg-slate-950/50 p-2.5">
            <div className="text-slate-400">建議履約價</div>
            <div className="mt-1 font-mono text-sm font-semibold text-white">
              {strategy.strike_price || '—'}
            </div>
          </div>

          <div className="rounded-xl border border-slate-800/80 bg-slate-950/50 p-2.5">
            <div className="text-slate-400">最大獲利（每口）</div>
            <div className="mt-1 font-mono text-sm font-semibold tabular-nums text-emerald-400">
              {strategy.max_profit != null ? formatCurrency(strategy.max_profit, 0) : '隨股價上漲'}
            </div>
          </div>

          <div className="rounded-xl border border-slate-800/80 bg-slate-950/50 p-2.5">
            <div className="text-slate-400">最大風險（每口）</div>
            <div className="mt-1 font-mono text-sm font-semibold tabular-nums text-rose-400">
              {strategy.max_risk != null ? formatCurrency(strategy.max_risk, 0) : '—'}
            </div>
          </div>

          <div className="col-span-2 flex items-center justify-between rounded-xl border border-slate-800/80 bg-slate-950/50 px-3 py-2">
            <span className="text-slate-400">損益兩平點（Breakeven）</span>
            <span className="font-mono text-sm font-semibold tabular-nums text-slate-100">
              {strategy.breakeven || '—'}
            </span>
          </div>
        </div>

        {/* 簡易到期損益圖 */}
        <div className="mt-3.5">
          <PayoffChart strategy={strategy} />
        </div>
      </div>

      {/* 操作理由與風險提示 */}
      <div className="mt-3.5 rounded-xl border border-slate-800/80 bg-slate-950/60 p-3 text-xs leading-relaxed text-slate-300">
        <div className="mb-1 flex items-center gap-1.5 font-medium text-slate-200">
          <ShieldAlert className="h-3.5 w-3.5 text-amber-400" />
          操作理由與風險提示
        </div>
        <p className="text-slate-300/90">{strategy.rationale || '暫無說明'}</p>
      </div>
    </article>
  );
}
