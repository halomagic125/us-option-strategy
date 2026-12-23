import React, { useState } from 'react';
import { BookmarkPlus, ExternalLink, Loader2, Plus, Sparkles, X, Zap } from 'lucide-react';

const SUGGESTED_TICKERS = ['NVDA', 'TSLA', 'AAPL', 'QQQ', 'MSFT', 'AMD'];

export default function WatchlistManager({
  watchlist,
  strategyMap,
  onAdd,
  onRemove,
  onFetchNow,
  fetchingTickers,
  isSubmitting,
  feedback,
}) {
  const [tickerInput, setTickerInput] = useState('');
  const [notesInput, setNotesInput] = useState('');

  const handleSubmit = async (e) => {
    e.preventDefault();
    const cleaned = tickerInput.trim().toUpperCase();
    if (!cleaned) return;
    const ok = await onAdd(cleaned, notesInput.trim());
    if (ok) {
      setTickerInput('');
      setNotesInput('');
    }
  };

  const trackedSet = new Set(watchlist.map((item) => item.ticker));
  const pendingTickers = watchlist
    .filter((item) => !strategyMap[item.ticker])
    .map((item) => item.ticker);
  const readyCount = watchlist.length - pendingTickers.length;
  const isFetchingBatch = fetchingTickers.has('__BATCH__');

  const handleBatchFetch = () => {
    if (!onFetchNow || watchlist.length === 0) return;
    const targets = pendingTickers.length > 0 ? pendingTickers : watchlist.map((w) => w.ticker);
    onFetchNow(targets.join(','), '__BATCH__');
  };

  return (
    <section className="rounded-2xl border border-slate-800 bg-slate-900/70 p-5 shadow-lg shadow-black/20 backdrop-blur">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex items-center gap-2.5">
          <div className="flex h-8 w-8 items-center justify-center rounded-lg border border-emerald-500/30 bg-emerald-500/10 text-emerald-400">
            <BookmarkPlus className="h-4 w-4" />
          </div>
          <div>
            <h2 className="text-base font-semibold text-white">我的觀察個股管理</h2>
            <p className="text-xs text-slate-400">
              新增美股代號後可點擊「立即抓取」，或等待每個交易日美股開盤前自動計算
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2 text-xs">
          <span className="rounded-lg border border-slate-800 bg-slate-950/70 px-2.5 py-1 text-slate-300">
            觀察中 <strong className="font-mono text-white">{watchlist.length}</strong> 檔
          </span>
          <span className="rounded-lg border border-emerald-500/20 bg-emerald-500/10 px-2.5 py-1 text-emerald-300">
            已有策略 <strong className="font-mono">{readyCount}</strong>
          </span>
          {pendingTickers.length > 0 && (
            <span className="rounded-lg border border-sky-500/20 bg-sky-500/10 px-2.5 py-1 text-sky-300">
              待更新 <strong className="font-mono">{pendingTickers.length}</strong>
            </span>
          )}
          {watchlist.length > 0 && onFetchNow && (
            <button
              type="button"
              onClick={handleBatchFetch}
              disabled={isFetchingBatch}
              className="inline-flex items-center gap-1.5 rounded-lg border border-emerald-500/40 bg-emerald-500/15 px-3 py-1 font-medium text-emerald-300 transition hover:bg-emerald-500/25 disabled:cursor-not-allowed disabled:opacity-60"
            >
              {isFetchingBatch ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              ) : (
                <Zap className="h-3.5 w-3.5" />
              )}
              {isFetchingBatch
                ? '抓取中...'
                : pendingTickers.length > 0
                  ? `立即抓取待更新 (${pendingTickers.length})`
                  : '立即更新全部策略'}
            </button>
          )}
        </div>
      </div>

      {/* 新增表單 */}
      <form onSubmit={handleSubmit} className="mt-4 flex flex-col gap-2.5 sm:flex-row">
        <input
          type="text"
          value={tickerInput}
          onChange={(e) =>
            setTickerInput(e.target.value.toUpperCase().replace(/[^A-Z0-9.\-^]/g, '').slice(0, 12))
          }
          placeholder="輸入美股代號（例如 MSFT、AMD、NVDA）"
          className="w-full rounded-xl border border-slate-700/90 bg-slate-950/80 px-3.5 py-2.5 font-mono text-sm text-white placeholder:font-sans placeholder:text-slate-500 focus:border-sky-500 focus:outline-none focus:ring-2 focus:ring-sky-500/20 sm:w-64"
          required
        />
        <input
          type="text"
          value={notesInput}
          onChange={(e) => setNotesInput(e.target.value.slice(0, 80))}
          placeholder="個人備註（選填，例如：財報前留意波動）"
          className="flex-1 rounded-xl border border-slate-700/90 bg-slate-950/80 px-3.5 py-2.5 text-sm text-white placeholder:text-slate-500 focus:border-sky-500 focus:outline-none focus:ring-2 focus:ring-sky-500/20"
        />
        <button
          type="submit"
          disabled={isSubmitting || !tickerInput.trim()}
          className="inline-flex items-center justify-center gap-1.5 rounded-xl bg-sky-500 px-5 py-2.5 text-sm font-semibold text-slate-950 shadow-sm shadow-sky-500/20 transition hover:bg-sky-400 disabled:cursor-not-allowed disabled:opacity-50"
        >
          <Plus className="h-4 w-4" />
          {isSubmitting ? '加入中...' : '加入觀察'}
        </button>
      </form>

      {/* 操作回饋訊息 */}
      {feedback && (
        <div
          className={`mt-3 flex flex-wrap items-center justify-between gap-2 rounded-xl border px-3.5 py-2.5 text-xs ${
            feedback.type === 'error'
              ? 'border-rose-500/30 bg-rose-500/10 text-rose-300'
              : feedback.type === 'info'
                ? 'border-sky-500/30 bg-sky-500/10 text-sky-200'
                : 'border-emerald-500/30 bg-emerald-500/10 text-emerald-300'
          }`}
        >
          <span>{feedback.message}</span>
          <div className="flex items-center gap-2">
            {feedback.actionTicker && onFetchNow && (
              <button
                type="button"
                disabled={fetchingTickers.has(feedback.actionTicker)}
                onClick={() => onFetchNow(feedback.actionTicker, feedback.actionTicker)}
                className="inline-flex items-center gap-1 rounded-lg bg-emerald-500 px-2.5 py-1 font-semibold text-slate-950 transition hover:bg-emerald-400 disabled:opacity-60"
              >
                {fetchingTickers.has(feedback.actionTicker) ? (
                  <Loader2 className="h-3 w-3 animate-spin" />
                ) : (
                  <Zap className="h-3 w-3" />
                )}
                立即抓取 {feedback.actionTicker} 建議
              </button>
            )}
            {feedback.fallbackUrl && (
              <a
                href={feedback.fallbackUrl}
                target="_blank"
                rel="noreferrer"
                className="inline-flex items-center gap-1 rounded-lg border border-slate-600 bg-slate-900/90 px-2.5 py-1 font-medium text-slate-200 transition hover:border-sky-400 hover:text-sky-300"
              >
                前往 GitHub Actions 手動觸發
                <ExternalLink className="h-3 w-3" />
              </a>
            )}
          </div>
        </div>
      )}

      {/* 已追蹤標籤列 */}
      <div className="mt-4">
        {watchlist.length > 0 ? (
          <div className="flex flex-wrap gap-2">
            {watchlist.map((item) => {
              const hasStrategy = Boolean(strategyMap[item.ticker]);
              const isFetching = fetchingTickers.has(item.ticker);
              return (
                <span
                  key={item.id || item.ticker}
                  className="inline-flex items-center gap-2 rounded-full border border-slate-700/90 bg-slate-950/80 py-1 pl-3 pr-2 text-xs text-slate-200"
                >
                  <span
                    className={`h-2 w-2 rounded-full ${
                      isFetching
                        ? 'animate-ping bg-amber-400'
                        : hasStrategy
                          ? 'bg-emerald-400'
                          : 'bg-sky-400'
                    }`}
                    title={
                      isFetching ? '即時抓取中' : hasStrategy ? '已有今日策略' : '等待下次排程更新'
                    }
                  />
                  <span className="font-mono font-semibold text-white">{item.ticker}</span>
                  {item.notes && (
                    <span className="max-w-[140px] truncate text-slate-400">· {item.notes}</span>
                  )}
                  <button
                    type="button"
                    onClick={() => onRemove(item)}
                    aria-label={`移除 ${item.ticker}`}
                    className="rounded-full p-0.5 text-slate-500 transition hover:bg-rose-500/15 hover:text-rose-400"
                  >
                    <X className="h-3.5 w-3.5" />
                  </button>
                </span>
              );
            })}
          </div>
        ) : (
          <div className="flex flex-wrap items-center gap-2 text-xs text-slate-400">
            <Sparkles className="h-3.5 w-3.5 text-sky-400" />
            <span>尚未加入觀察個股，點選熱門標的快速開始：</span>
            {SUGGESTED_TICKERS.filter((t) => !trackedSet.has(t)).map((ticker) => (
              <button
                key={ticker}
                type="button"
                disabled={isSubmitting}
                onClick={() => onAdd(ticker, '')}
                className="rounded-full border border-slate-700 bg-slate-800/80 px-2.5 py-0.5 font-mono text-slate-200 transition hover:border-sky-500/60 hover:text-sky-300"
              >
                + {ticker}
              </button>
            ))}
          </div>
        )}
      </div>
    </section>
  );
}
