import React from 'react';
import { Activity, LogOut, RefreshCw, User } from 'lucide-react';
import { formatTaipeiTime } from '../utils/payoff.js';

export default function Header({
  userEmail,
  lastUpdated,
  isRefreshing,
  onRefresh,
  onSignOut,
  isPreviewMode,
}) {
  return (
    <header className="sticky top-0 z-20 border-b border-slate-800/80 bg-slate-950/85 backdrop-blur-md">
      <div className="mx-auto flex max-w-7xl flex-col gap-3 px-4 py-4 sm:flex-row sm:items-center sm:justify-between sm:px-6 lg:px-8">
        <div className="flex items-center gap-3">
          <div className="flex h-10 w-10 items-center justify-center rounded-xl border border-sky-500/30 bg-sky-500/15 text-sky-400 shadow-inner">
            <Activity className="h-5 w-5" />
          </div>
          <div>
            <div className="flex items-center gap-2">
              <h1 className="text-lg font-bold tracking-tight text-white sm:text-xl">
                美股選擇權策略每日看板
              </h1>
              {isPreviewMode && (
                <span className="rounded-full border border-amber-500/30 bg-amber-500/10 px-2 py-0.5 text-[11px] font-medium text-amber-300">
                  本機預覽模式
                </span>
              )}
            </div>
            <p className="text-xs text-slate-400">
              最後資料更新時間：
              <span className="ml-1 font-mono tabular-nums text-slate-300">
                {formatTaipeiTime(lastUpdated)}（台北時間）
              </span>
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <div className="inline-flex items-center gap-1.5 rounded-lg border border-slate-800 bg-slate-900/90 px-3 py-1.5 text-xs text-slate-300">
            <User className="h-3.5 w-3.5 text-sky-400" />
            <span className="max-w-[200px] truncate font-mono">{userEmail}</span>
          </div>

          <button
            type="button"
            onClick={onRefresh}
            disabled={isRefreshing}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-700 bg-slate-900 px-3 py-1.5 text-xs font-medium text-slate-200 transition hover:border-sky-500/50 hover:text-white disabled:opacity-50"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${isRefreshing ? 'animate-spin' : ''}`} />
            重新整理
          </button>

          <button
            type="button"
            onClick={onSignOut}
            className="inline-flex items-center gap-1.5 rounded-lg border border-rose-500/30 bg-rose-500/10 px-3 py-1.5 text-xs font-medium text-rose-300 transition hover:bg-rose-500/20 hover:text-rose-200"
          >
            <LogOut className="h-3.5 w-3.5" />
            {isPreviewMode ? '結束預覽' : '登出'}
          </button>
        </div>
      </div>
    </header>
  );
}
