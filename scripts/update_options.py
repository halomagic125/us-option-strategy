#!/usr/bin/env python3
"""
美股選擇權策略每日自動更新腳本（純賣方收租版：Sell Put / Sell Call）
- 從 Supabase user_watchlist 讀取所有使用者追蹤之美股代號（去重，若空則用預設清單）
- 使用 yfinance 抓取收盤價、MA20、20 日歷史波動率（HV20）與 30~45 天選擇權鏈
- 依 MA20 乖離率分流推薦 Sell Put（現金擔保賣權）或 Sell Call（備兌賣權）
- 將最新結果 upsert 寫入 Supabase option_strategies，並同步輸出 public/data/strategies.json
"""

from __future__ import annotations

import argparse
import json
import math
import os
import sys
import time
from datetime import date, datetime, timezone
from pathlib import Path
from typing import Any

import numpy as np
import pandas as pd
import requests
import yfinance as yf

DEFAULT_TICKERS = ["NVDA", "TSLA", "AAPL", "QQQ"]
OUTPUT_JSON_PATH = Path(__file__).resolve().parent.parent / "public" / "data" / "strategies.json"
LOW_IV_WARNING = (
    "⚠️ 目前波動率偏低、權利金相對較薄，建議挑選較近距離履約價或等待波動率升高再進場。"
)


def _is_valid_num(val: Any) -> bool:
    try:
        f = float(val)
        return math.isfinite(f)
    except (TypeError, ValueError):
        return False


def format_strike_num(strike: float) -> str:
    if abs(strike - round(strike)) < 1e-6:
        return f"${int(round(strike))}"
    return f"${strike:.2f}".rstrip("0").rstrip(".")


def estimate_option_price(row: pd.Series) -> tuple[float | None, bool]:
    """
    計算單腳選擇權賣方實收權利金（Credit）：
    優先取 (bid + ask) / 2；若盤後 bid/ask 為 0 或缺失，改以 lastPrice 防呆估算。
    回傳 (price, used_fallback)
    """
    bid = row.get("bid")
    ask = row.get("ask")
    last_price = row.get("lastPrice")

    if _is_valid_num(bid) and _is_valid_num(ask):
        b, a = float(bid), float(ask)
        if b > 0 and a > 0 and a >= b:
            return round((b + a) / 2.0, 4), False

    if _is_valid_num(last_price) and float(last_price) > 0:
        return round(float(last_price), 4), True

    if _is_valid_num(bid) and float(bid) > 0:
        return round(float(bid), 4), True

    if _is_valid_num(ask) and float(ask) > 0:
        return round(float(ask) * 0.9, 4), True

    return None, True


def pick_expiration(expirations: tuple[str, ...] | list[str]) -> tuple[str, int] | None:
    """挑選距離今日 30~45 天（DTE）且最接近 37 天的到期日，若無則做防呆退回。"""
    today = date.today()
    parsed: list[tuple[str, int]] = []
    for exp_str in expirations:
        try:
            exp_dt = date.fromisoformat(exp_str)
            dte = (exp_dt - today).days
            if dte >= 1:
                parsed.append((exp_str, dte))
        except ValueError:
            continue

    if not parsed:
        return None

    in_window = [item for item in parsed if 30 <= item[1] <= 45]
    if in_window:
        return min(in_window, key=lambda x: abs(x[1] - 37))

    ge_14 = [item for item in parsed if item[1] >= 14]
    if ge_14:
        return min(ge_14, key=lambda x: abs(x[1] - 37))

    return max(parsed, key=lambda x: x[1])


def pick_otm_contract(
    df: pd.DataFrame,
    target_strike: float,
    preferred_min: float,
    preferred_max: float,
    fallback_min: float | None = None,
    fallback_max: float | None = None,
) -> tuple[pd.Series, float, bool] | None:
    """
    優先在 5%~10% 價外區間內選出最接近目標履約價且具備有效報價的合約；
    若履約價間距較寬導致區間內無合約，退回一般價外合約防呆。
    """
    if df is None or df.empty:
        return None

    preferred = df[(df["strike"] >= preferred_min) & (df["strike"] <= preferred_max)]
    for candidate_df in (preferred, df):
        sub = candidate_df.copy()
        if candidate_df is df:
            if fallback_min is not None:
                sub = sub[sub["strike"] > fallback_min]
            if fallback_max is not None:
                sub = sub[sub["strike"] < fallback_max]
        if sub.empty:
            continue
        sub = sub.assign(_dist=(sub["strike"] - target_strike).abs()).sort_values("_dist")
        for _, row in sub.head(8).iterrows():
            price, used_fb = estimate_option_price(row)
            if price is not None and price > 0:
                return row, price, used_fb

    return None


def compute_atm_iv(calls: pd.DataFrame, puts: pd.DataFrame, spot: float) -> float | None:
    """取得平值（ATM）附近選擇權的中位數隱含波動率（IV）。"""
    ivs: list[float] = []
    for df in (calls, puts):
        if df is None or df.empty or "impliedVolatility" not in df.columns:
            continue
        nearest = df.assign(_dist=(df["strike"] - spot).abs()).sort_values("_dist").head(3)
        for val in nearest["impliedVolatility"]:
            if _is_valid_num(val):
                f = float(val)
                if 0.05 <= f <= 5.0:
                    ivs.append(f)

    if not ivs:
        return None
    return float(np.median(ivs))


def build_sell_put(
    puts: pd.DataFrame,
    spot: float,
    ma20: float,
    bias_pct: float,
    iv_hv_ratio: float,
    iv_note: str,
) -> dict[str, Any] | None:
    """Sell Put（Cash-Secured Put）：挑選現價下方約 5%~10% 價外 Put。"""
    picked = pick_otm_contract(
        puts,
        target_strike=spot * 0.925,
        preferred_min=spot * 0.90,
        preferred_max=spot * 0.95,
        fallback_max=spot * 0.995,
    )
    if not picked:
        return None

    row, prem, used_fb = picked
    strike = float(row["strike"])
    otm_pct = ((spot - strike) / spot) * 100.0
    max_profit = round(prem * 100, 2)
    max_risk = round(max(strike - prem, 0.01) * 100, 2)
    be_price = strike - prem
    breakeven = f"${be_price:.2f}"
    fb_tip = "（盤後以成交價估算）" if used_fb else ""

    trend_desc = (
        f"收盤價站上 MA20（${ma20:.2f}，乖離 {bias_pct:+.1f}%），趨勢溫和偏多"
        if spot >= ma20
        else f"收盤價小幅回檔整理（MA20 ${ma20:.2f}，乖離 {bias_pct:+.1f}% 仍在 -5% ~ +8% 區間）"
    )
    rationale = (
        f"{trend_desc}，{iv_note}。建議賣出價外約 {otm_pct:.1f}% 的 {format_strike_num(strike)} Put 收租{fb_tip}，"
        f"單口實收權利金約 ${max_profit:,.0f}，跌破 {breakeven} 才開始虧損；"
        f"風險提示：需備妥單口接股所需現金 ${max_risk:,.0f}（現金擔保賣權），若股價大跌須願承接現股。"
    )
    if iv_hv_ratio < 0.85:
        rationale = f"{rationale} {LOW_IV_WARNING}"

    return {
        "strategy_name": "Sell Put",
        "action_type": "賣方收租 - 現金擔保賣權",
        "strike_price": f"Sell {format_strike_num(strike)} Put",
        "premium_est": round(prem, 2),
        "max_profit": max_profit,
        "max_risk": max_risk,
        "breakeven": breakeven,
        "rationale": rationale,
    }


def build_sell_call(
    calls: pd.DataFrame,
    spot: float,
    ma20: float,
    bias_pct: float,
    iv_hv_ratio: float,
    iv_note: str,
) -> dict[str, Any] | None:
    """Sell Call（Covered Call）：挑選現價上方約 5%~10% 價外 Call。"""
    picked = pick_otm_contract(
        calls,
        target_strike=spot * 1.075,
        preferred_min=spot * 1.05,
        preferred_max=spot * 1.10,
        fallback_min=spot * 1.005,
    )
    if not picked:
        return None

    row, prem, used_fb = picked
    strike = float(row["strike"])
    otm_pct = ((strike - spot) / spot) * 100.0
    max_profit = round(prem * 100, 2)
    assign_exit = strike + prem
    hold_be = max(spot - prem, 0.01)
    breakeven = f"${assign_exit:.2f}（被指派出場均價）"
    fb_tip = "（盤後以成交價估算）" if used_fb else ""

    trend_desc = (
        f"短線漲多過熱（高於 MA20 ${ma20:.2f} 達 {bias_pct:+.1f}%，正乖離 > +8%）"
        if bias_pct > 8.0
        else f"趨勢偏空承壓（低於 MA20 ${ma20:.2f}，乖離 {bias_pct:+.1f}% < -5%）"
    )
    rationale = (
        f"{trend_desc}，{iv_note}。建議搭配 100 股現股賣出價外約 {otm_pct:.1f}% 的 {format_strike_num(strike)} Call 收租{fb_tip}，"
        f"單口實收權利金約 ${max_profit:,.0f}（現股持有成本保護至 ${hold_be:.2f}，若漲破履約價則以均價 ${assign_exit:.2f} 被指派出場）；"
        f"風險提示：務必持有 100 股現股操作（Covered Call），切勿無擔保裸賣 Call。"
    )
    if iv_hv_ratio < 0.85:
        rationale = f"{rationale} {LOW_IV_WARNING}"

    return {
        "strategy_name": "Sell Call",
        "action_type": "賣方收租 - 備兌賣權",
        "strike_price": f"Sell {format_strike_num(strike)} Call",
        "premium_est": round(prem, 2),
        "max_profit": max_profit,
        # 維持 Supabase numeric 欄位不變，前端對應顯示「需持有 100 股現股（漲破履約價即以該價賣出）」
        "max_risk": None,
        "breakeven": breakeven,
        "rationale": rationale,
    }


def analyze_ticker(ticker: str) -> dict[str, Any] | None:
    """抓取單一美股行情與選擇權鏈，產出純賣方收租策略紀錄。"""
    print(f"[INFO] 正在分析 {ticker} ...")
    tk = yf.Ticker(ticker)

    hist = tk.history(period="6mo", auto_adjust=True)
    if hist is None or hist.empty or len(hist) < 22:
        print(f"[WARN] {ticker} 歷史價格資料不足，跳過。")
        return None

    close = hist["Close"].dropna()
    if len(close) < 22:
        print(f"[WARN] {ticker} 有效收盤價不足，跳過。")
        return None

    spot = float(close.iloc[-1])
    prev_close = float(close.iloc[-2])
    change_pct = ((spot - prev_close) / prev_close) * 100.0 if prev_close > 0 else 0.0

    ma20 = float(close.tail(20).mean())
    bias_pct = ((spot - ma20) / ma20) * 100.0 if ma20 > 0 else 0.0

    log_ret = np.log(close / close.shift(1)).dropna()
    hv20 = float(log_ret.tail(20).std(ddof=1) * math.sqrt(252))
    hv20 = max(hv20, 0.05)

    expirations = tk.options
    if not expirations:
        print(f"[WARN] {ticker} 無可用選擇權鏈，跳過。")
        return None

    exp_choice = pick_expiration(expirations)
    if not exp_choice:
        print(f"[WARN] {ticker} 找不到合適的到期日，跳過。")
        return None

    exp_date, dte = exp_choice
    chain = tk.option_chain(exp_date)
    calls, puts = chain.calls, chain.puts

    atm_iv = compute_atm_iv(calls, puts, spot)
    if atm_iv is None:
        atm_iv = hv20
    iv_hv_ratio = round(atm_iv / hv20, 2)

    if iv_hv_ratio >= 1.15:
        iv_status = "偏高"
        iv_note = f"IV/HV 為 {iv_hv_ratio:.2f}（波動率偏高、權利金豐厚）"
    elif iv_hv_ratio < 0.85:
        iv_status = "偏低"
        iv_note = f"IV/HV 為 {iv_hv_ratio:.2f}（波動率偏低）"
    else:
        iv_status = "中性"
        iv_note = f"IV/HV 為 {iv_hv_ratio:.2f}（波動率處於合理區間）"

    # 純賣方策略二元分流：
    # 1. 趨勢偏空（收盤價 < MA20 且乖離 < -5%）或短線漲多過熱（正乖離 > +8%）-> Sell Call
    # 2. 其餘（趨勢偏多或回檔整理，MA20 乖離率介於 -5% ~ +8%）-> Sell Put
    is_sell_call = (spot < ma20 and bias_pct < -5.0) or (bias_pct > 8.0)

    if is_sell_call:
        strategy = build_sell_call(calls, spot, ma20, bias_pct, iv_hv_ratio, iv_note)
    else:
        strategy = build_sell_put(puts, spot, ma20, bias_pct, iv_hv_ratio, iv_note)

    if not strategy:
        print(f"[WARN] {ticker} 選擇權報價流動性不足，無法產出有效策略，跳過。")
        return None

    now_iso = datetime.now(timezone.utc).isoformat()
    return {
        "ticker": ticker,
        "spot_price": round(spot, 2),
        "change_pct": round(change_pct, 2),
        "iv_hv_ratio": iv_hv_ratio,
        "iv_status": iv_status,
        "strategy_name": strategy["strategy_name"],
        "action_type": strategy["action_type"],
        "expiration_date": exp_date,
        "dte": int(dte),
        "strike_price": strategy["strike_price"],
        "premium_est": strategy["premium_est"],
        "max_profit": strategy["max_profit"],
        "max_risk": strategy["max_risk"],
        "breakeven": strategy["breakeven"],
        "rationale": strategy["rationale"],
        "updated_at": now_iso,
    }


def fetch_watchlist_tickers(supabase_url: str, service_role_key: str) -> list[str]:
    """從 Supabase user_watchlist 讀取全體使用者追蹤的美股代號並去重。"""
    endpoint = f"{supabase_url.rstrip('/')}/rest/v1/user_watchlist"
    headers = {
        "apikey": service_role_key,
        "Authorization": f"Bearer {service_role_key}",
        "Accept": "application/json",
    }
    resp = requests.get(endpoint, headers=headers, params={"select": "ticker"}, timeout=20)
    resp.raise_for_status()
    rows = resp.json()
    tickers = sorted(
        {
            str(item.get("ticker", "")).strip().upper()
            for item in rows
            if item.get("ticker") and str(item.get("ticker")).strip()
        }
    )
    return tickers


def upsert_strategies(supabase_url: str, service_role_key: str, records: list[dict[str, Any]]) -> None:
    """將策略結果批次 upsert 寫入 Supabase option_strategies。"""
    if not records:
        print("[WARN] 無策略資料可寫入 Supabase。")
        return

    endpoint = f"{supabase_url.rstrip('/')}/rest/v1/option_strategies"
    headers = {
        "apikey": service_role_key,
        "Authorization": f"Bearer {service_role_key}",
        "Content-Type": "application/json",
        "Prefer": "resolution=merge-duplicates,return=minimal",
    }
    resp = requests.post(
        endpoint,
        headers=headers,
        params={"on_conflict": "ticker"},
        json=records,
        timeout=30,
    )
    resp.raise_for_status()
    print(f"[OK] 已成功寫入 {len(records)} 筆策略至 Supabase option_strategies。")


def save_backup_json(records: list[dict[str, Any]]) -> None:
    OUTPUT_JSON_PATH.parent.mkdir(parents=True, exist_ok=True)
    payload = {
        "updated_at": datetime.now(timezone.utc).isoformat(),
        "count": len(records),
        "strategies": records,
    }
    OUTPUT_JSON_PATH.write_text(json.dumps(payload, ensure_ascii=False, indent=2), encoding="utf-8")
    print(f"[OK] 已同步輸出備援 JSON：{OUTPUT_JSON_PATH}")


def main() -> int:
    parser = argparse.ArgumentParser(description="更新美股選擇權賣方收租策略並同步至 Supabase")
    parser.add_argument(
        "--dry-run",
        action="store_true",
        help="僅運算並輸出 public/data/strategies.json，不寫入 Supabase",
    )
    parser.add_argument(
        "--tickers",
        type=str,
        default="",
        help="手動指定以逗號分隔的代號清單（例如 NVDA,TSLA,AAPL），將覆蓋自動撈取清單",
    )
    args = parser.parse_args()

    supabase_url = os.getenv("SUPABASE_URL", "").strip()
    service_role_key = os.getenv("SUPABASE_SERVICE_ROLE_KEY", "").strip()
    has_supabase = bool(supabase_url and service_role_key)

    if args.tickers.strip():
        tickers = sorted({t.strip().upper() for t in args.tickers.split(",") if t.strip()})
        print(f"[INFO] 使用手動指定標的清單：{tickers}")
    elif has_supabase and not args.dry_run:
        try:
            tickers = fetch_watchlist_tickers(supabase_url, service_role_key)
            if tickers:
                print(f"[INFO] 從 Supabase user_watchlist 取得 {len(tickers)} 檔不重複標的：{tickers}")
            else:
                tickers = list(DEFAULT_TICKERS)
                print(f"[INFO] user_watchlist 目前為空，改用預設標的：{tickers}")
        except Exception as exc:
            print(f"[ERROR] 讀取 Supabase user_watchlist 失敗：{exc}", file=sys.stderr)
            return 1
    else:
        tickers = list(DEFAULT_TICKERS)
        print(f"[INFO] 使用預設標的清單（dry-run 或未設定 Supabase 環境變數）：{tickers}")

    results: list[dict[str, Any]] = []
    for idx, ticker in enumerate(tickers):
        try:
            record = analyze_ticker(ticker)
            if record:
                results.append(record)
                print(
                    f"[OK] {ticker}: ${record['spot_price']} ({record['change_pct']:+.2f}%) | "
                    f"IV/HV={record['iv_hv_ratio']} ({record['iv_status']}) -> "
                    f"{record['strategy_name']} ({record['strike_price']}, Credit +${record['premium_est']})"
                )
        except Exception as exc:
            print(f"[WARN] 分析 {ticker} 時發生例外錯誤：{exc}", file=sys.stderr)
        if idx < len(tickers) - 1:
            time.sleep(0.5)

    save_backup_json(results)

    if args.dry_run:
        print("[INFO] dry-run 模式完成，未寫入 Supabase。")
        return 0

    if not has_supabase:
        print(
            "[ERROR] 缺少 SUPABASE_URL 或 SUPABASE_SERVICE_ROLE_KEY 環境變數，無法寫入 Supabase。"
            "若僅需本機測試請加上 --dry-run。",
            file=sys.stderr,
        )
        return 1

    try:
        upsert_strategies(supabase_url, service_role_key, results)
    except Exception as exc:
        print(f"[ERROR] 寫入 Supabase 失敗：{exc}", file=sys.stderr)
        return 1

    return 0


if __name__ == "__main__":
    raise SystemExit(main())
