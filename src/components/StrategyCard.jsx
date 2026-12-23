import React from 'react';
import {
  AlertTriangle,
  ArrowDownRight,
  ArrowUpRight,
  Calendar,
  Clock,
  Info,
  Loader2,
  ShieldAlert,
  Sparkles,
  Trash2,
  Zap,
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

function getStrategyBadgeStyle(isSellCall) {
  if (isSellCall) {
    return 'border-amber-500/30 bg-amber-500/15 text-amber-300';
  }
  return 'border-emerald-500/30 bg-emerald-500/15 text-emerald-300';
}

export default function StrategyCard({
  watchlistItem,
  strategy,
  onRemove,
  onFetchNow,
  isFetching = false,
}) {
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
                  {isFetching ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin text-emerald-400" />
                  ) : (
                    <Clock className="h-3.5 w-3.5 text-sky-400" />
                  )}
                  {isFetching ? '背景即時計算中' : '等待排程計算'}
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
              <p>
                {isFetching
                  ? `已送出 ${ticker} 的即時分析任務，正在抓取最新選擇權鏈（約需 30～60 秒），完成後將自動顯示策略卡片。`
                  : '已加入觀察，將於下一個美股收盤日（週一至週五）自動更新策略，或點擊下方按鈕立即抓取。'}
              </p>
            </div>
          </div>

          {onFetchNow && (
            <button
              type="button"
              disabled={isFetching}
              onClick={() => onFetchNow(ticker, ticker)}
              className="mt-4 inline-flex w-full items-center justify-center gap-2 rounded-xl bg-emerald-500 px-4 py-2.5 text-sm font-semibold text-slate-950 shadow-lg shadow-emerald-500/20 transition hover:bg-emerald-400 disabled:cursor-not-allowed disabled:opacity-60"
            >
              {isFetching ? (
                <>
                  <Loader2 className="h-4 w-4 animate-spin" />
                  正在抓取 {ticker} 最新選擇權建議...
                </>
              ) : (
                <>
                  <Zap className="h-4 w-4" />
                  立即抓取現在的 Option 建議
                </>
              )}
            </button>
          )}
        </div>

        <p className="mt-4 text-xs text-slate-500">
          自動排程：每週一至週五台灣時間 21:30 更新最新選擇權鏈
        </p>
      </article>
    );
  }

  const changePct = Number(strategy.change_pct ?? 0);
  const isUp = changePct >= 0;
  const creditEst = Math.abs(Number(strategy.premium_est ?? 0));
  const ivStyle = getIvBadgeStyle(strategy.iv_status);
  const isSellCall =
    strategy.strategy_name === 'Sell Call' || strategy.strategy_name === 'Covered Call';
  const displayStrategyName = isSellCall ? 'Sell Call' : 'Sell Put';

  return (
    <article className="group flex flex-col justify-between rounded-2xl border border-slate-800 bg-slate-900/75 p-5 shadow-lg shadow-black/25 backdrop-blur transition hover:border-emerald-500/40">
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

          <div className="flex items-start gap-1.5">
            <div className="mr-1 text-right">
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

            {onFetchNow && (
              <button
                type="button"
                disabled={isFetching}
                onClick={() => onFetchNow(ticker, ticker)}
                title={`立即重新抓取 ${ticker} 最新 Option 建議`}
                className="rounded-lg p-1.5 text-slate-400 transition hover:bg-emerald-500/15 hover:text-emerald-400 disabled:opacity-50"
              >
                {isFetching ? (
                  <Loader2 className="h-4 w-4 animate-spin text-emerald-400" />
                ) : (
                  <Zap className="h-4 w-4" />
                )}
              </button>
            )}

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
            <Sparkles className="h-4 w-4 text-emerald-400" />
            <span className="text-xs text-slate-400">推薦策略</span>
            <span className="font-mono text-sm font-bold text-white">{displayStrategyName}</span>
          </div>
          <span
            className={`rounded-md border px-2 py-0.5 text-xs font-medium ${getStrategyBadgeStyle(
              isSellCall
            )}`}
          >
            {strategy.action_type || (isSellCall ? '賣方收租 - 備兌賣權' : '賣方收租 - 現金擔保賣權')}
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

          <div className="rounded-xl border border-emerald-500/25 bg-emerald-500/10 p-2.5">
            <div className="font-medium text-emerald-300/90">實收權利金（Credit）</div>
            <div className="mt-1 font-mono text-sm font-bold tabular-nums text-emerald-400">
              +{formatCurrency(creditEst, 2)}
              <span className="text-[11px] font-normal text-emerald-300/80"> /股</span>
            </div>
            <div className="font-mono text-[10px] text-emerald-300/70">
              單口實收 {formatCurrency(creditEst * 100, 0)}
            </div>
          </div>

          <div className="col-span-2 rounded-xl border border-slate-800/80 bg-slate-950/50 p-2.5">
            <div className="text-slate-400">建議履約價（5% ~ 10% 價外）</div>
            <div className="mt-1 font-mono text-sm font-semibold text-white">
              {strategy.strike_price || '—'}
            </div>
          </div>

          <div className="rounded-xl border border-slate-800/80 bg-slate-950/50 p-2.5">
            <div className="text-slate-400">最大獲利（每口）</div>
            <div className="mt-1 font-mono text-sm font-semibold tabular-nums text-emerald-400">
              +{formatCurrency(strategy.max_profit ?? creditEst * 100, 0)}
            </div>
            <div className="text-[10px] text-slate-500">實收權利金 × 100</div>
          </div>

          {isSellCall ? (
            <div className="rounded-xl border border-amber-500/25 bg-amber-500/5 p-2.5">
              <div className="text-amber-300/90">持股要求／指派說明</div>
              <div className="mt-1 text-xs font-medium leading-snug text-amber-200">
                需持有 100 股現股（漲破履約價即以該價賣出）
              </div>
            </div>
          ) : (
            <div className="rounded-xl border border-slate-800/80 bg-slate-950/50 p-2.5">
              <div className="text-slate-400">接股保證金／最大風險</div>
              <div className="mt-1 font-mono text-sm font-semibold tabular-nums text-rose-400">
                {strategy.max_risk != null ? formatCurrency(strategy.max_risk, 0) : '—'}
              </div>
              <div className="text-[10px] text-slate-500">單口接股所需現金</div>
            </div>
          )}

          <div className="col-span-2 flex flex-wrap items-center justify-between gap-1 rounded-xl border border-slate-800/80 bg-slate-950/50 px-3 py-2">
            <div>
              <span className="text-slate-400">損益兩平點（Breakeven）</span>
              {!isSellCall && (
                <span className="ml-1.5 text-[10px] text-slate-500">跌破此價才開始虧損</span>
              )}
            </div>
            <span className="font-mono text-sm font-semibold tabular-nums text-slate-100">
              {strategy.breakeven || '—'}
            </span>
          </div>
        </div>

        {/* 賣方到期損益圖 */}
        <div className="mt-3.5">
          <PayoffChart strategy={strategy} />
        </div>
      </div>

      {/* 操作理由與風險提示 */}
      <div className="mt-3.5 space-y-2 rounded-xl border border-slate-800/80 bg-slate-950/60 p-3 text-xs leading-relaxed text-slate-300">
        {isSellCall && (
          <div className="flex items-center gap-1.5 rounded-lg border border-amber-500/35 bg-amber-500/10 px-2.5 py-1.5 font-medium text-amber-300">
            <AlertTriangle className="h-3.5 w-3.5 shrink-0 text-amber-400" />
            <span>需搭配 100 股現股（Covered Call），避免誤作無擔保賣權</span>
          </div>
        )}
        <div className="flex items-center gap-1.5 font-medium text-slate-200">
          <ShieldAlert className="h-3.5 w-3.5 text-amber-400" />
          操作理由與風險提示
        </div>
        <p className="text-slate-300/90">{strategy.rationale || '暫無說明'}</p>
      </div>
    </article>
  );
}
