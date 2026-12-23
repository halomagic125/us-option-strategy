import React, { useEffect, useState } from 'react';
import {
  Activity,
  AlertTriangle,
  ArrowLeft,
  Eye,
  KeyRound,
  Lock,
  Mail,
  ShieldCheck,
} from 'lucide-react';
import { isSupabaseConfigured, supabase } from '../lib/supabase.js';

function translateAuthError(message) {
  if (!message) return '發生未知錯誤，請稍後再試。';
  const lower = message.toLowerCase();
  if (lower.includes('invalid login credentials')) return 'Email 或密碼不正確，請重新確認。';
  if (lower.includes('email not confirmed'))
    return '此帳號尚未完成信箱驗證，請先至信箱點擊驗證連結。';
  if (lower.includes('user already registered'))
    return '此 Email 已經註冊過，請切換至「Email 登入」頁籤。';
  if (lower.includes('password should be at least')) return '密碼長度至少需要 6 個字元。';
  if (lower.includes('new password should be different')) return '新密碼不可與原本密碼相同。';
  if (lower.includes('invalid email')) return '請輸入正確格式的 Email 位址。';
  if (lower.includes('rate limit') || lower.includes('only request this after'))
    return '寄送或嘗試次數過於頻繁，請稍候 1 分鐘後再試。';
  if (lower.includes('expired') || lower.includes('invalid token'))
    return '重設連結已失效或過期，請重新寄送重設密碼信。';
  return message;
}

export default function AuthView({
  onEnterPreview,
  isRecoveryMode = false,
  onRecoveryComplete,
}) {
  const [mode, setMode] = useState(isRecoveryMode ? 'recovery' : 'login'); // 'login' | 'signup' | 'forgot' | 'recovery'
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [loading, setLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');
  const [infoMsg, setInfoMsg] = useState('');

  useEffect(() => {
    if (isRecoveryMode) {
      setMode('recovery');
      setErrorMsg('');
      setInfoMsg('');
    }
  }, [isRecoveryMode]);

  const switchMode = (nextMode) => {
    setMode(nextMode);
    setErrorMsg('');
    setInfoMsg('');
    setPassword('');
    setConfirmPassword('');
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    setErrorMsg('');
    setInfoMsg('');

    if (!isSupabaseConfigured || !supabase) {
      setErrorMsg('尚未設定 Supabase 環境變數（VITE_SUPABASE_URL / VITE_SUPABASE_ANON_KEY）。');
      return;
    }

    if (mode === 'forgot') {
      if (!email.trim()) {
        setErrorMsg('請先輸入您註冊時使用的 Email。');
        return;
      }
      setLoading(true);
      try {
        const redirectTo = `${window.location.origin}${window.location.pathname}`;
        const { error } = await supabase.auth.resetPasswordForEmail(email.trim(), {
          redirectTo,
        });
        if (error) throw error;
        setInfoMsg(
          '重設密碼信已寄出！請至信箱點擊連結設定新密碼（若未收到請檢查垃圾信件匣）。'
        );
      } catch (err) {
        setErrorMsg(translateAuthError(err?.message));
      } finally {
        setLoading(false);
      }
      return;
    }

    if (mode === 'recovery') {
      if (password.length < 6) {
        setErrorMsg('新密碼長度至少需要 6 個字元。');
        return;
      }
      if (password !== confirmPassword) {
        setErrorMsg('兩次輸入的新密碼不一致，請重新確認。');
        return;
      }
      setLoading(true);
      try {
        const { error } = await supabase.auth.updateUser({ password });
        if (error) throw error;
        setInfoMsg('密碼已成功重設！正在為您進入看板...');
        if (onRecoveryComplete) {
          setTimeout(() => onRecoveryComplete(), 900);
        }
      } catch (err) {
        setErrorMsg(translateAuthError(err?.message));
      } finally {
        setLoading(false);
      }
      return;
    }

    if (mode === 'signup' && password !== confirmPassword) {
      setErrorMsg('兩次輸入的密碼不一致，請重新確認。');
      return;
    }

    if (password.length < 6) {
      setErrorMsg('密碼長度至少需要 6 個字元。');
      return;
    }

    setLoading(true);
    try {
      if (mode === 'login') {
        const { error } = await supabase.auth.signInWithPassword({
          email: email.trim(),
          password,
        });
        if (error) throw error;
      } else {
        const { data, error } = await supabase.auth.signUp({
          email: email.trim(),
          password,
        });
        if (error) throw error;
        if (!data.session) {
          setInfoMsg('註冊成功！若專案已啟用信箱驗證，請先至信箱點擊確認連結後再登入。');
          setMode('login');
          setPassword('');
          setConfirmPassword('');
        }
      }
    } catch (err) {
      setErrorMsg(translateAuthError(err?.message));
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="flex min-h-screen flex-col justify-between px-4 py-10">
      <div className="mx-auto flex w-full max-w-md flex-1 flex-col justify-center">
        {/* 品牌標頭 */}
        <div className="mb-7 text-center">
          <div className="mx-auto mb-4 flex h-14 w-14 items-center justify-center rounded-2xl border border-sky-500/30 bg-sky-500/15 text-sky-400 shadow-lg shadow-sky-500/10">
            <Activity className="h-7 w-7" />
          </div>
          <h1 className="text-2xl font-bold tracking-tight text-white">美股選擇權策略每日看板</h1>
          <p className="mt-2 text-sm text-slate-400">
            純賣方收租策略（Sell Put / Sell Call）與到期損益分析的個人化看板
          </p>
        </div>

        {/* 尚未設定 Supabase 環境變數提示 */}
        {!isSupabaseConfigured && (
          <div className="mb-5 rounded-2xl border border-amber-500/30 bg-amber-500/10 p-4 text-xs leading-relaxed text-amber-200">
            <div className="flex items-start gap-2.5">
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-400" />
              <div>
                <p className="font-semibold text-amber-300">尚未偵測到 Supabase 連線設定</p>
                <p className="mt-1 text-amber-200/85">
                  請先設定環境變數 <code className="font-mono">VITE_SUPABASE_URL</code> 與{' '}
                  <code className="font-mono">VITE_SUPABASE_ANON_KEY</code>
                  ，或點擊下方按鈕使用備援資料進行本機畫面預覽。
                </p>
                <button
                  type="button"
                  onClick={onEnterPreview}
                  className="mt-3 inline-flex items-center gap-1.5 rounded-lg border border-amber-400/40 bg-amber-400/15 px-3 py-1.5 font-medium text-amber-200 transition hover:bg-amber-400/25"
                >
                  <Eye className="h-3.5 w-3.5" />
                  進入本機預覽模式（讀取 strategies.json）
                </button>
              </div>
            </div>
          </div>
        )}

        {/* 登入／註冊／忘記密碼／重設密碼卡片 */}
        <div className="rounded-2xl border border-slate-800 bg-slate-900/85 p-6 shadow-2xl shadow-black/40 backdrop-blur">
          {mode === 'login' || mode === 'signup' ? (
            <div className="mb-6 grid grid-cols-2 rounded-xl border border-slate-800 bg-slate-950/70 p-1 text-sm font-medium">
              <button
                type="button"
                onClick={() => switchMode('login')}
                className={`rounded-lg py-2 transition ${
                  mode === 'login'
                    ? 'bg-sky-500 text-slate-950 shadow-sm'
                    : 'text-slate-400 hover:text-slate-200'
                }`}
              >
                Email 登入
              </button>
              <button
                type="button"
                onClick={() => switchMode('signup')}
                className={`rounded-lg py-2 transition ${
                  mode === 'signup'
                    ? 'bg-sky-500 text-slate-950 shadow-sm'
                    : 'text-slate-400 hover:text-slate-200'
                }`}
              >
                註冊新帳號
              </button>
            </div>
          ) : (
            <div className="mb-5">
              {mode === 'forgot' && (
                <button
                  type="button"
                  onClick={() => switchMode('login')}
                  className="mb-3 inline-flex items-center gap-1 text-xs text-slate-400 transition hover:text-sky-300"
                >
                  <ArrowLeft className="h-3.5 w-3.5" />
                  返回 Email 登入
                </button>
              )}
              <div className="flex items-center gap-2 text-white">
                <KeyRound className="h-5 w-5 text-sky-400" />
                <h2 className="text-base font-bold">
                  {mode === 'forgot' ? '忘記密碼？透過 Email 重設' : '設定您的新密碼'}
                </h2>
              </div>
              <p className="mt-1 text-xs leading-relaxed text-slate-400">
                {mode === 'forgot'
                  ? '請輸入您註冊時使用的 Email，系統將寄送一封密碼重設連結給您。'
                  : '驗證連結已確認，請輸入新的登入密碼（至少 6 位字元）。'}
              </p>
            </div>
          )}

          <form onSubmit={handleSubmit} className="space-y-4">
            {mode !== 'recovery' && (
              <div>
                <label htmlFor="email" className="mb-1.5 block text-xs font-medium text-slate-300">
                  電子郵件（Email）
                </label>
                <div className="relative">
                  <Mail className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-500" />
                  <input
                    id="email"
                    type="email"
                    autoComplete="email"
                    required
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    placeholder="name@example.com"
                    className="w-full rounded-xl border border-slate-700/90 bg-slate-950/80 py-2.5 pl-10 pr-3.5 text-sm text-white placeholder:text-slate-500 focus:border-sky-500 focus:outline-none focus:ring-2 focus:ring-sky-500/20"
                  />
                </div>
              </div>
            )}

            {mode !== 'forgot' && (
              <div>
                <div className="mb-1.5 flex items-center justify-between">
                  <label htmlFor="password" className="block text-xs font-medium text-slate-300">
                    {mode === 'recovery' ? '新密碼' : '密碼'}
                  </label>
                  {mode === 'login' && (
                    <button
                      type="button"
                      onClick={() => switchMode('forgot')}
                      className="text-xs font-medium text-sky-400 transition hover:text-sky-300 hover:underline"
                    >
                      忘記密碼？
                    </button>
                  )}
                </div>
                <div className="relative">
                  <Lock className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-500" />
                  <input
                    id="password"
                    type="password"
                    autoComplete={mode === 'login' ? 'current-password' : 'new-password'}
                    required
                    minLength={6}
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder="至少 6 位英數字"
                    className="w-full rounded-xl border border-slate-700/90 bg-slate-950/80 py-2.5 pl-10 pr-3.5 text-sm text-white placeholder:text-slate-500 focus:border-sky-500 focus:outline-none focus:ring-2 focus:ring-sky-500/20"
                  />
                </div>
              </div>
            )}

            {(mode === 'signup' || mode === 'recovery') && (
              <div>
                <label
                  htmlFor="confirm-password"
                  className="mb-1.5 block text-xs font-medium text-slate-300"
                >
                  {mode === 'recovery' ? '確認新密碼' : '確認密碼'}
                </label>
                <div className="relative">
                  <Lock className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-500" />
                  <input
                    id="confirm-password"
                    type="password"
                    autoComplete="new-password"
                    required
                    minLength={6}
                    value={confirmPassword}
                    onChange={(e) => setConfirmPassword(e.target.value)}
                    placeholder="再次輸入密碼"
                    className="w-full rounded-xl border border-slate-700/90 bg-slate-950/80 py-2.5 pl-10 pr-3.5 text-sm text-white placeholder:text-slate-500 focus:border-sky-500 focus:outline-none focus:ring-2 focus:ring-sky-500/20"
                  />
                </div>
              </div>
            )}

            {errorMsg && (
              <div className="rounded-xl border border-rose-500/30 bg-rose-500/10 px-3.5 py-2.5 text-xs text-rose-300">
                {errorMsg}
              </div>
            )}

            {infoMsg && (
              <div className="rounded-xl border border-emerald-500/30 bg-emerald-500/10 px-3.5 py-2.5 text-xs text-emerald-300">
                {infoMsg}
              </div>
            )}

            <button
              type="submit"
              disabled={loading || !isSupabaseConfigured}
              className="w-full rounded-xl bg-sky-500 py-2.5 text-sm font-semibold text-slate-950 shadow-lg shadow-sky-500/20 transition hover:bg-sky-400 disabled:cursor-not-allowed disabled:opacity-50"
            >
              {loading
                ? '處理中...'
                : mode === 'login'
                  ? '登入看板'
                  : mode === 'signup'
                    ? '建立個人帳號'
                    : mode === 'forgot'
                      ? '寄送重設密碼信'
                      : '確認更新密碼'}
            </button>
          </form>

          <div className="mt-5 flex items-center justify-center gap-1.5 text-[11px] text-slate-500">
            <ShieldCheck className="h-3.5 w-3.5 text-emerald-500/80" />
            <span>透過 Supabase Auth 與 RLS 保護您的個人觀察清單</span>
          </div>
        </div>
      </div>

      <footer className="mt-8 text-center text-xs text-slate-500">
        本工具僅供資料分析與策略模擬參考，不構成投資建議。
      </footer>
    </div>
  );
}
