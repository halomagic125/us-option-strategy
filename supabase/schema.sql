-- ============================================================================
-- 美股選擇權策略每日自動更新儀表板 - Supabase 資料庫結構與 RLS 安全規則
-- 請於 Supabase Dashboard -> SQL Editor 貼上並執行本檔案
-- ============================================================================

-- 啟用 UUID 產生函式（Supabase 預設已啟用，此處為防呆）
create extension if not exists pgcrypto;

-- ----------------------------------------------------------------------------
-- 1. 個人觀察清單：public.user_watchlist
-- ----------------------------------------------------------------------------
create table if not exists public.user_watchlist (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  ticker text not null check (
    ticker = upper(ticker)
    and ticker ~ '^[A-Z0-9.\-^]{1,12}$'
  ),
  notes text not null default '',
  created_at timestamptz not null default now(),
  constraint user_watchlist_user_ticker_unique unique (user_id, ticker)
);

create index if not exists idx_user_watchlist_user_id
  on public.user_watchlist (user_id);

create index if not exists idx_user_watchlist_ticker
  on public.user_watchlist (ticker);

alter table public.user_watchlist enable row level security;

-- 清除舊策略以便重複執行腳本（冪等）
drop policy if exists "Users can view own watchlist" on public.user_watchlist;
drop policy if exists "Users can insert own watchlist" on public.user_watchlist;
drop policy if exists "Users can update own watchlist" on public.user_watchlist;
drop policy if exists "Users can delete own watchlist" on public.user_watchlist;

-- RLS：使用者僅能讀取、新增、修改、刪除「自己」的觀察清單
create policy "Users can view own watchlist"
  on public.user_watchlist
  for select
  to authenticated
  using (auth.uid() = user_id);

create policy "Users can insert own watchlist"
  on public.user_watchlist
  for insert
  to authenticated
  with check (auth.uid() = user_id);

create policy "Users can update own watchlist"
  on public.user_watchlist
  for update
  to authenticated
  using (auth.uid() = user_id)
  with check (auth.uid() = user_id);

create policy "Users can delete own watchlist"
  on public.user_watchlist
  for delete
  to authenticated
  using (auth.uid() = user_id);

revoke all on public.user_watchlist from anon;
grant select, insert, update, delete on public.user_watchlist to authenticated;

-- ----------------------------------------------------------------------------
-- 2. 每日選擇權策略：public.option_strategies
-- ----------------------------------------------------------------------------
create table if not exists public.option_strategies (
  ticker text primary key check (
    ticker = upper(ticker)
    and ticker ~ '^[A-Z0-9.\-^]{1,12}$'
  ),
  spot_price numeric(12, 4),
  change_pct numeric(8, 4),
  iv_hv_ratio numeric(8, 4),
  iv_status text,
  strategy_name text,
  action_type text,
  expiration_date date,
  dte integer,
  strike_price text,
  premium_est numeric(12, 4),
  max_profit numeric(14, 2),
  max_risk numeric(14, 2),
  breakeven text,
  rationale text,
  updated_at timestamptz not null default now()
);

alter table public.option_strategies enable row level security;

drop policy if exists "Authenticated users can view option strategies" on public.option_strategies;

-- RLS：所有已登入使用者皆可讀取策略資料
create policy "Authenticated users can view option strategies"
  on public.option_strategies
  for select
  to authenticated
  using (true);

-- 寫入權限僅保留給 service_role（GitHub Actions 排程腳本使用，天然繞過 RLS）
revoke all on public.option_strategies from anon;
revoke insert, update, delete on public.option_strategies from authenticated;
grant select on public.option_strategies to authenticated;
