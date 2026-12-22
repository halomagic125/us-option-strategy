import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Filter, Layers } from 'lucide-react';
import { isSupabaseConfigured, supabase } from './lib/supabase.js';
import AuthView from './components/AuthView.jsx';
import Header from './components/Header.jsx';
import WatchlistManager from './components/WatchlistManager.jsx';
import StrategyCard from './components/StrategyCard.jsx';

export default function App() {
  const [session, setSession] = useState(null);
  const [authLoading, setAuthLoading] = useState(true);
  const [isPreviewMode, setIsPreviewMode] = useState(false);

  const [watchlist, setWatchlist] = useState([]);
  const [strategies, setStrategies] = useState([]);
  const [dataLoading, setDataLoading] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [feedback, setFeedback] = useState(null);
  const [strategyFilter, setStrategyFilter] = useState('ALL');

  // 監聽 Supabase 登入狀態
  useEffect(() => {
    if (!isSupabaseConfigured || !supabase) {
      setAuthLoading(false);
      return undefined;
    }

    supabase.auth.getSession().then(({ data }) => {
      setSession(data.session ?? null);
      setAuthLoading(false);
    });

    const {
      data: { subscription },
    } = supabase.auth.onAuthStateChange((_event, nextSession) => {
      setSession(nextSession ?? null);
    });

    return () => subscription.unsubscribe();
  }, []);

  // 載入本機預覽備援資料（public/data/strategies.json）
  const loadPreviewData = useCallback(async () => {
    setDataLoading(true);
    try {
      const resp = await fetch('./data/strategies.json', { cache: 'no-store' });
      if (!resp.ok) throw new Error('找不到本機備援檔案 public/data/strategies.json');
      const payload = await resp.json();
      const list = Array.isArray(payload.strategies) ? payload.strategies : [];
      setStrategies(list);
      setWatchlist(
        list.map((s) => ({
          id: `preview-${s.ticker}`,
          ticker: s.ticker,
          notes: '',
          created_at: payload.updated_at || new Date().toISOString(),
        }))
      );
    } catch (err) {
      setFeedback({ type: 'error', message: err.message });
    } finally {
      setDataLoading(false);
    }
  }, []);

  // 從 Supabase 載入個人觀察清單與對應策略
  const loadSupabaseData = useCallback(async () => {
    if (!supabase || !session?.user) return;
    setDataLoading(true);
    try {
      const [watchRes, stratRes] = await Promise.all([
        supabase
          .from('user_watchlist')
          .select('id, ticker, notes, created_at')
          .order('created_at', { ascending: false }),
        supabase.from('option_strategies').select('*'),
      ]);

      if (watchRes.error) throw watchRes.error;
      if (stratRes.error) throw stratRes.error;

      setWatchlist(watchRes.data || []);
      setStrategies(stratRes.data || []);
    } catch (err) {
      setFeedback({
        type: 'error',
        message: `讀取資料失敗：${err.message || '請確認 Supabase Schema 與 RLS 已正確建立'}`,
      });
    } finally {
      setDataLoading(false);
    }
  }, [session]);

  useEffect(() => {
    if (isPreviewMode) {
      loadPreviewData();
    } else if (session?.user) {
      loadSupabaseData();
    } else {
      setWatchlist([]);
      setStrategies([]);
    }
  }, [isPreviewMode, session, loadPreviewData, loadSupabaseData]);

  const strategyMap = useMemo(() => {
    const map = {};
    for (const s of strategies) {
      if (s?.ticker) map[s.ticker.toUpperCase()] = s;
    }
    return map;
  }, [strategies]);

  // 最後資料更新時間：取策略表中最新的 updated_at
  const lastUpdated = useMemo(() => {
    const timestamps = strategies
      .map((s) => s.updated_at)
      .filter(Boolean)
      .sort();
    return timestamps.length > 0 ? timestamps[timestamps.length - 1] : null;
  }, [strategies]);

  // 新增觀察個股
  const handleAddTicker = async (ticker, notes) => {
    setFeedback(null);
    if (!/^[A-Z0-9.\-^]{1,12}$/.test(ticker)) {
      setFeedback({ type: 'error', message: '美股代號格式不正確（僅限英數與 . - ^）。' });
      return false;
    }

    if (watchlist.some((item) => item.ticker === ticker)) {
      setFeedback({ type: 'info', message: `${ticker} 已在您的觀察清單中。` });
      return false;
    }

    if (isPreviewMode) {
      const newItem = {
        id: `preview-${ticker}-${Date.now()}`,
        ticker,
        notes,
        created_at: new Date().toISOString(),
      };
      setWatchlist((prev) => [newItem, ...prev]);
      const hasStrat = Boolean(strategyMap[ticker]);
      setFeedback({
        type: hasStrat ? 'success' : 'info',
        message: hasStrat
          ? `已將 ${ticker} 加入觀察清單（本機預覽模式）。`
          : `${ticker} 已加入觀察，將於下一個美股收盤日（週一至週五）自動更新策略。`,
      });
      return true;
    }

    if (!supabase || !session?.user) return false;

    setSubmitting(true);
    try {
      const { data, error } = await supabase
        .from('user_watchlist')
        .insert({
          user_id: session.user.id,
          ticker,
          notes,
        })
        .select('id, ticker, notes, created_at')
        .single();

      if (error) {
        if (error.code === '23505') {
          setFeedback({ type: 'info', message: `${ticker} 已在您的觀察清單中。` });
          return false;
        }
        throw error;
      }

      setWatchlist((prev) => [data, ...prev]);
      const hasStrat = Boolean(strategyMap[ticker]);
      setFeedback({
        type: hasStrat ? 'success' : 'info',
        message: hasStrat
          ? `已將 ${ticker} 加入您的觀察清單並載入最新策略！`
          : `${ticker} 已加入觀察，將於下一個美股收盤日（週一至週五）自動更新策略。`,
      });
      return true;
    } catch (err) {
      setFeedback({ type: 'error', message: `新增失敗：${err.message}` });
      return false;
    } finally {
      setSubmitting(false);
    }
  };

  // 移除觀察個股
  const handleRemoveTicker = async (item) => {
    setFeedback(null);
    if (isPreviewMode) {
      setWatchlist((prev) => prev.filter((w) => w.ticker !== item.ticker));
      setFeedback({ type: 'success', message: `已從觀察清單移除 ${item.ticker}。` });
      return;
    }

    if (!supabase || !session?.user) return;

    try {
      const { error } = await supabase.from('user_watchlist').delete().eq('id', item.id);
      if (error) throw error;
      setWatchlist((prev) => prev.filter((w) => w.id !== item.id));
      setFeedback({ type: 'success', message: `已從觀察清單移除 ${item.ticker}。` });
    } catch (err) {
      setFeedback({ type: 'error', message: `移除失敗：${err.message}` });
    }
  };

  const handleSignOut = async () => {
    setFeedback(null);
    if (isPreviewMode) {
      setIsPreviewMode(false);
      return;
    }
    if (supabase) {
      await supabase.auth.signOut();
    }
  };

  // 可選策略篩選清單
  const availableStrategyNames = useMemo(() => {
    const set = new Set();
    watchlist.forEach((item) => {
      const s = strategyMap[item.ticker];
      if (s?.strategy_name) set.add(s.strategy_name);
    });
    return Array.from(set).sort();
  }, [watchlist, strategyMap]);

  // 僅篩選使用者觀察清單中的個股
  const filteredWatchlist = useMemo(() => {
    if (strategyFilter === 'ALL') return watchlist;
    if (strategyFilter === 'PENDING') {
      return watchlist.filter((item) => !strategyMap[item.ticker]);
    }
    return watchlist.filter((item) => strategyMap[item.ticker]?.strategy_name === strategyFilter);
  }, [watchlist, strategyMap, strategyFilter]);

  if (authLoading) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-slate-950 text-sm text-slate-400">
        正在驗證登入狀態...
      </div>
    );
  }

  if (!session && !isPreviewMode) {
    return <AuthView onEnterPreview={() => setIsPreviewMode(true)} />;
  }

  return (
    <div className="flex min-h-screen flex-col">
      <Header
        userEmail={isPreviewMode ? 'preview@local' : session?.user?.email || ''}
        lastUpdated={lastUpdated}
        isRefreshing={dataLoading}
        onRefresh={isPreviewMode ? loadPreviewData : loadSupabaseData}
        onSignOut={handleSignOut}
        isPreviewMode={isPreviewMode}
      />

      <main className="mx-auto w-full max-w-7xl flex-1 space-y-6 px-4 py-6 sm:px-6 lg:px-8">
        {/* 我的觀察個股管理區 */}
        <WatchlistManager
          watchlist={watchlist}
          strategyMap={strategyMap}
          onAdd={handleAddTicker}
          onRemove={handleRemoveTicker}
          isSubmitting={submitting}
          feedback={feedback}
        />

        {/* 個人策略卡片標題與篩選 */}
        <section className="space-y-4">
          <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <div className="flex items-center gap-2">
              <Layers className="h-5 w-5 text-sky-400" />
              <h2 className="text-lg font-bold text-white">個人觀察個股策略總覽</h2>
            </div>

            {watchlist.length > 0 && (
              <div className="flex flex-wrap items-center gap-1.5 text-xs">
                <Filter className="mr-1 h-3.5 w-3.5 text-slate-500" />
                <button
                  type="button"
                  onClick={() => setStrategyFilter('ALL')}
                  className={`rounded-lg px-2.5 py-1 font-medium transition ${
                    strategyFilter === 'ALL'
                      ? 'bg-sky-500 text-slate-950'
                      : 'border border-slate-800 bg-slate-900 text-slate-300 hover:border-slate-700'
                  }`}
                >
                  全部 ({watchlist.length})
                </button>
                {availableStrategyNames.map((name) => (
                  <button
                    key={name}
                    type="button"
                    onClick={() => setStrategyFilter(name)}
                    className={`rounded-lg px-2.5 py-1 font-mono font-medium transition ${
                      strategyFilter === name
                        ? 'bg-sky-500 text-slate-950'
                        : 'border border-slate-800 bg-slate-900 text-slate-300 hover:border-slate-700'
                    }`}
                  >
                    {name}
                  </button>
                ))}
                {watchlist.some((w) => !strategyMap[w.ticker]) && (
                  <button
                    type="button"
                    onClick={() => setStrategyFilter('PENDING')}
                    className={`rounded-lg px-2.5 py-1 font-medium transition ${
                      strategyFilter === 'PENDING'
                        ? 'bg-sky-500 text-slate-950'
                        : 'border border-slate-800 bg-slate-900 text-slate-300 hover:border-slate-700'
                    }`}
                  >
                    待排程更新
                  </button>
                )}
              </div>
            )}
          </div>

          {dataLoading && watchlist.length === 0 ? (
            <div className="grid grid-cols-1 gap-5 md:grid-cols-2 xl:grid-cols-3">
              {[1, 2, 3].map((n) => (
                <div
                  key={n}
                  className="h-96 animate-pulse rounded-2xl border border-slate-800 bg-slate-900/50"
                />
              ))}
            </div>
          ) : filteredWatchlist.length === 0 ? (
            <div className="rounded-2xl border border-dashed border-slate-800 bg-slate-900/40 px-6 py-14 text-center">
              <p className="text-sm font-medium text-slate-300">
                {watchlist.length === 0
                  ? '您的觀察清單目前為空，請先在上方新增感興趣的美股代號（例如 NVDA、MSFT、QQQ）。'
                  : '目前篩選條件下沒有符合的個股策略。'}
              </p>
              <p className="mt-1.5 text-xs text-slate-500">
                看板僅顯示您個人儲存追蹤的標的，確保畫面專注清爽。
              </p>
            </div>
          ) : (
            <div className="grid grid-cols-1 gap-5 md:grid-cols-2 xl:grid-cols-3">
              {filteredWatchlist.map((item) => (
                <StrategyCard
                  key={item.id || item.ticker}
                  watchlistItem={item}
                  strategy={strategyMap[item.ticker]}
                  onRemove={handleRemoveTicker}
                />
              ))}
            </div>
          )}
        </section>
      </main>

      <footer className="mt-10 border-t border-slate-800/80 bg-slate-950/60 py-5 text-center text-xs text-slate-500">
        <div className="mx-auto max-w-7xl px-4">
          本工具僅供資料分析與策略模擬參考，不構成投資建議。
        </div>
      </footer>
    </div>
  );
}
