# 美股選擇權策略每日看板（US Option Strategy Dashboard）

全繁體中文的「美股 Option Strategy（選擇權策略）每日自動更新儀表板」，結合 **Vite + React + Tailwind CSS**、**Supabase（Email 登入與個人觀察清單）**、**Python (`yfinance`) 自動化策略分析** 與 **GitHub Pages + GitHub Actions**。

## 功能特色

- **個人化帳號與觀察清單（Supabase Auth + RLS）**：支援 Email 註冊／登入／登出，每位使用者僅能管理自己的美股觀察清單與備註。
- **每日盤前自動策略更新（GitHub Actions + Python）**：每週一至週五台灣時間 21:30 自動彙整所有使用者追蹤的標的（清單為空時預設追蹤 `NVDA`、`TSLA`、`AAPL`、`QQQ`），透過 `yfinance` 計算均線（MA20 / MA60）、20 日歷史波動率（HV20）與 30～45 天到期選擇權鏈，產生最新策略並寫入 Supabase。
- **純賣方收租策略模型（Sell Put / Sell Call）**：依 MA20 乖離率分流推薦 `Sell Put（現金擔保賣權）` 與 `Sell Call（備兌賣權）`，優先挑選 30～45 天到期、現價 5%～10% 價外履約價，並附盤後 `bid/ask` 為 0 時改採 `lastPrice` 的防呆估算與低波動率提醒。
- **深色金融視覺與到期損益圖**：每張個股卡片顯示現價、漲跌幅、波動率狀態燈號、履約價、權利金、最大獲利／最大風險、損益兩平點、操作理由與 SVG 簡易到期損益曲線。

---

## 快速部署與設定步驟

### 1. 設定 Supabase
1. 至 [Supabase](https://supabase.com/) 建立新專案。
2. 開啟左側 **SQL Editor**，貼上並執行 [`supabase/schema.sql`](supabase/schema.sql)，建立 `user_watchlist` 與 `option_strategies` 資料表及 RLS 安全規則。
3. 前往 **Authentication → Providers → Email** 確認 Email 登入已啟用（若希望註冊後立即免驗證信登入，可暫時關閉 Confirm email）。
4. **啟用忘記密碼重設信跳轉**：前往 **Authentication → URL Configuration**，將您的網站網址（例如 `https://halomagic125.github.io/us-option-strategy/`）加入 **Site URL** 與 **Redirect URLs**（建議一併加入 `https://halomagic125.github.io/us-option-strategy/**`）。
5. 前往 **Project Settings → API** 取得 `Project URL`、`anon public` key 與 `service_role` key。

### 2. 啟用「一鍵立即抓取 Option 建議」（Supabase Edge Function）
為避免在前端暴露 GitHub Token，前端的「立即抓取」按鈕透過 Supabase Edge Function 安全觸發 GitHub Actions：
1. 至 GitHub **Settings → Developer settings → Personal access tokens → Fine-grained tokens** 建立新 Token：
   - Repository access：只勾選 `us-option-strategy`
   - Repository permissions：**Actions → Read and write**
2. 至 Supabase Dashboard → **Edge Functions** → **Deploy a new function → Via Editor**：
   - Function 名稱輸入 **`trigger-update`**
   - 貼上 [`supabase/functions/trigger-update/index.ts`](supabase/functions/trigger-update/index.ts) 內容並部署。
3. 至 Supabase Dashboard → **Edge Functions → Secrets** 新增 Secret：
   - Name：`GITHUB_PAT`
   - Value：步驟 1 產生的 Fine-grained Token。

### 3. 設定 GitHub Secrets 與 Pages
1. 至 GitHub Repository **Settings → Secrets and variables → Actions → Repository secrets** 新增以下 4 個 Secrets：
   - `VITE_SUPABASE_URL`：Supabase Project URL
   - `VITE_SUPABASE_ANON_KEY`：Supabase `anon public` key
   - `SUPABASE_URL`：Supabase Project URL
   - `SUPABASE_SERVICE_ROLE_KEY`：Supabase `service_role` key（**切勿放至前端環境變數**）
2. 至 **Settings → Pages → Build and deployment → Source** 選擇 **GitHub Actions**。
3. 將程式碼推送至 `main` 分支，即可觸發 `deploy_pages.yml` 自動部署網站；並可於 **Actions → Daily Update Option Strategies → Run workflow** 手動執行第一次策略更新。

---

## 本機開發與測試

### 前端啟動
```bash
cp .env.example .env.local
# 填入 VITE_SUPABASE_URL 與 VITE_SUPABASE_ANON_KEY

npm install
npm run dev
```

### Python 腳本測試（乾跑模式，不寫入 Supabase）
```bash
pip install -r scripts/requirements.txt
python scripts/update_options.py --dry-run
```
乾跑結果會輸出至 `public/data/strategies.json`。若已設定 `SUPABASE_URL` 與 `SUPABASE_SERVICE_ROLE_KEY` 環境變數，直接執行 `python scripts/update_options.py` 即可同步寫入 Supabase。

---

> **免責聲明**：本工具僅供資料分析與策略模擬參考，不構成投資建議。
