#!/usr/bin/env python3
"""
美股選擇權策略每日自動更新腳本
- 從 Supabase user_watchlist 讀取所有使用者追蹤之美股代號（去重，若空則用預設清單）
- 使用 yfinance 抓取收盤價、MA20/MA60、20 日歷史波動率（HV20）與 30~45 天選擇權鏈
- 依趨勢與 IV/HV 狀態計算推薦 Option Strategy，upsert 寫入 Supabase option_strategies
- 同時輸出 public/data/strategies.json 供本機測試或備援檢視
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
    計算單腳選擇權估計權利金：
    優先取 (bid + ask) / 2；若盤後 bid/ask 為 0 或異常，改以 lastPrice 防呆估算。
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

    if _is_valid_num(ask) and float(ask) > 0:
        return round(float(ask) * 0.9, 4), True

    if _is_valid_num(bid) and float(bid) > 0:
        return round(float(bid), 4), True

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


def pick_closest_contract(
    df: pd.DataFrame,
    target_strike: float,
    min_strike: float | None = None,
    max_strike: float | None = None,
) -> tuple[pd.Series, float, bool] | None:
    """在指定區間內選出最接近目標履約價且具備有效報價的合約。"""
    if df is None or df.empty:
        return None

    sub = df.copy()
    if min_strike is not None:
        sub = sub[sub["strike"] > min_strike]
    if max_strike is not None:
        sub = sub[sub["strike"] < max_strike]

    if sub.empty:
        return None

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
    trend_note: str,
    iv_note: str,
) -> dict[str, Any] | None:
    picked = pick_closest_contract(puts, target_strike=spot * 0.94, max_strike=spot * 0.995)
    if not picked:
        return None
    row, prem, used_fb = picked
    strike = float(row["strike"])
    max_profit = round(prem * 100, 2)
    max_risk = round(max(strike - prem, 0.01) * 100, 2)
    breakeven = f"${strike - prem:.2f}"
    fb_tip = "（盤後參考成交價估算）" if used_fb else ""
    return {
        "strategy_name": "Sell Put",
        "action_type": "偏多收租",
        "strike_price": f"Sell {format_strike_num(strike)} Put",
        "premium_est": round(prem, 2),
        "max_profit": max_profit,
        "max_risk": max_risk,
        "breakeven": breakeven,
        "rationale": (
            f"{trend_note}，{iv_note}，適合賣出價外 Put 收取時間價值{fb_tip}。"
            f"風險提示：若股價跌破 {breakeven} 需承接現股並承擔下行風險，建議備妥足額保證金或現金。"
        ),
    }


def build_bull_put_spread(
    puts: pd.DataFrame,
    spot: float,
    trend_note: str,
    iv_note: str,
) -> dict[str, Any] | None:
    short_pick = pick_closest_contract(puts, target_strike=spot * 0.95, max_strike=spot * 0.995)
    if not short_pick:
        return None
    s_row, s_price, s_fb = short_pick
    k_short = float(s_row["strike"])

    long_pick = pick_closest_contract(puts, target_strike=spot * 0.90, max_strike=k_short - 0.01)
    if not long_pick:
        return None
    l_row, l_price, l_fb = long_pick
    k_long = float(l_row["strike"])

    width = k_short - k_long
    credit = s_price - l_price
    if credit <= 0.05 or credit >= width:
        return None

    max_profit = round(credit * 100, 2)
    max_risk = round((width - credit) * 100, 2)
    breakeven = f"${k_short - credit:.2f}"
    fb_tip = "（盤後參考成交價估算）" if (s_fb or l_fb) else ""
    return {
        "strategy_name": "Bull Put Spread",
        "action_type": "偏多價差",
        "strike_price": f"Sell {format_strike_num(k_short)} / Buy {format_strike_num(k_long)} Put",
        "premium_est": round(credit, 2),
        "max_profit": max_profit,
        "max_risk": max_risk,
        "breakeven": breakeven,
        "rationale": (
            f"{trend_note}，{iv_note}，以賣權多頭價差收租並透過下方買權鎖定最大虧損{fb_tip}。"
            f"風險提示：若到期跌破 {format_strike_num(k_long)} 將面臨最大風險 ${max_risk:,.0f}，須留意財報與系統性急跌。"
        ),
    }


def build_covered_call(
    calls: pd.DataFrame,
    spot: float,
    trend_note: str,
    iv_note: str,
) -> dict[str, Any] | None:
    picked = pick_closest_contract(calls, target_strike=spot * 1.06, min_strike=spot * 1.005)
    if not picked:
        return None
    row, prem, used_fb = picked
    strike = float(row["strike"])
    max_profit = round(((strike - spot) + prem) * 100, 2)
    max_risk = round(max(spot - prem, 0.01) * 100, 2)
    breakeven = f"${spot - prem:.2f}"
    fb_tip = "（盤後參考成交價估算）" if used_fb else ""
    return {
        "strategy_name": "Covered Call",
        "action_type": "持股增收",
        "strike_price": f"Sell {format_strike_num(strike)} Call",
        "premium_est": round(prem, 2),
        "max_profit": max_profit,
        "max_risk": max_risk,
        "breakeven": breakeven,
        "rationale": (
            f"{trend_note}，{iv_note}，適合搭配 100 股現股賣出價外 Call 強化現金流{fb_tip}。"
            f"風險提示：若股價大漲突破 {format_strike_num(strike)} 上檔獲利將受限，且仍需承擔現股下跌風險。"
        ),
    }


def build_bull_call_spread(
    calls: pd.DataFrame,
    spot: float,
    trend_note: str,
    iv_note: str,
) -> dict[str, Any] | None:
    long_pick = pick_closest_contract(calls, target_strike=spot * 1.00)
    if not long_pick:
        return None
    l_row, l_price, l_fb = long_pick
    k_long = float(l_row["strike"])

    short_pick = pick_closest_contract(calls, target_strike=spot * 1.07, min_strike=k_long + 0.01)
    if not short_pick:
        return None
    s_row, s_price, s_fb = short_pick
    k_short = float(s_row["strike"])

    width = k_short - k_long
    debit = l_price - s_price
    if debit <= 0.05 or debit >= width:
        return None

    max_profit = round((width - debit) * 100, 2)
    max_risk = round(debit * 100, 2)
    breakeven = f"${k_long + debit:.2f}"
    fb_tip = "（盤後參考成交價估算）" if (s_fb or l_fb) else ""
    return {
        "strategy_name": "Bull Call Spread",
        "action_type": "偏多買方價差",
        "strike_price": f"Buy {format_strike_num(k_long)} / Sell {format_strike_num(k_short)} Call",
        "premium_est": round(-debit, 2),
        "max_profit": max_profit,
        "max_risk": max_risk,
        "breakeven": breakeven,
        "rationale": (
            f"{trend_note}，{iv_note}，以買權多頭價差降低權利金成本與時間損耗{fb_tip}。"
            f"風險提示：若到期股價未站上 {breakeven} 可能損失全部投入成本 ${max_risk:,.0f}。"
        ),
    }


def build_bear_call_spread(
    calls: pd.DataFrame,
    spot: float,
    trend_note: str,
    iv_note: str,
    low_iv_warning: bool = False,
) -> dict[str, Any] | None:
    short_pick = pick_closest_contract(calls, target_strike=spot * 1.05, min_strike=spot * 1.005)
    if not short_pick:
        return None
    s_row, s_price, s_fb = short_pick
    k_short = float(s_row["strike"])

    long_pick = pick_closest_contract(calls, target_strike=spot * 1.10, min_strike=k_short + 0.01)
    if not long_pick:
        return None
    l_row, l_price, l_fb = long_pick
    k_long = float(l_row["strike"])

    width = k_long - k_short
    credit = s_price - l_price
    if credit <= 0.05 or credit >= width:
        return None

    max_profit = round(credit * 100, 2)
    max_risk = round((width - credit) * 100, 2)
    breakeven = f"${k_short + credit:.2f}"
    fb_tip = "（盤後參考成交價估算）" if (s_fb or l_fb) else ""
    extra = "目前 IV 偏低、權利金較薄，建議嚴格控管部位規模並防範反彈嘎空。" if low_iv_warning else f"若股價反彈突破 {breakeven} 將轉虧，建議設好停損紀律。"
    return {
        "strategy_name": "Bear Call Spread",
        "action_type": "偏空價差",
        "strike_price": f"Sell {format_strike_num(k_short)} / Buy {format_strike_num(k_long)} Call",
        "premium_est": round(credit, 2),
        "max_profit": max_profit,
        "max_risk": max_risk,
        "breakeven": breakeven,
        "rationale": (
            f"{trend_note}，{iv_note}，於上方壓力區佈局買權空頭價差限制上檔風險{fb_tip}。"
            f"風險提示：{extra}"
        ),
    }


def build_iron_condor(
    calls: pd.DataFrame,
    puts: pd.DataFrame,
    spot: float,
    trend_note: str,
    iv_note: str,
) -> dict[str, Any] | None:
    sp_pick = pick_closest_contract(puts, target_strike=spot * 0.93, max_strike=spot * 0.985)
    sc_pick = pick_closest_contract(calls, target_strike=spot * 1.07, min_strike=spot * 1.015)
    if not sp_pick or not sc_pick:
        return None

    sp_row, sp_price, sp_fb = sp_pick
    sc_row, sc_price, sc_fb = sc_pick
    k_sp = float(sp_row["strike"])
    k_sc = float(sc_row["strike"])

    lp_pick = pick_closest_contract(puts, target_strike=spot * 0.88, max_strike=k_sp - 0.01)
    lc_pick = pick_closest_contract(calls, target_strike=spot * 1.12, min_strike=k_sc + 0.01)
    if not lp_pick or not lc_pick:
        return None

    lp_row, lp_price, lp_fb = lp_pick
    lc_row, lc_price, lc_fb = lc_pick
    k_lp = float(lp_row["strike"])
    k_lc = float(lc_row["strike"])

    put_credit = sp_price - lp_price
    call_credit = sc_price - lc_price
    total_credit = put_credit + call_credit
    max_width = max(k_sp - k_lp, k_lc - k_sc)

    if put_credit <= 0 or call_credit <= 0 or total_credit <= 0.10 or total_credit >= max_width:
        return None

    max_profit = round(total_credit * 100, 2)
    max_risk = round((max_width - total_credit) * 100, 2)
    be_low = k_sp - total_credit
    be_high = k_sc + total_credit
    breakeven = f"${be_low:.2f} / ${be_high:.2f}"
    fb_tip = "（盤後參考成交價估算）" if (sp_fb or sc_fb or lp_fb or lc_fb) else ""

    return {
        "strategy_name": "Iron Condor",
        "action_type": "中性區間",
        "strike_price": (
            f"Put {format_strike_num(k_lp)}/{format_strike_num(k_sp)} · "
            f"Call {format_strike_num(k_sc)}/{format_strike_num(k_lc)}"
        ),
        "premium_est": round(total_credit, 2),
        "max_profit": max_profit,
        "max_risk": max_risk,
        "breakeven": breakeven,
        "rationale": (
            f"{trend_note}，{iv_note}，透過鐵禿鷹雙邊收租賺取區間震盪與波動率收斂{fb_tip}。"
            f"風險提示：若股價單邊突破 {breakeven} 區間將快速逼近最大風險 ${max_risk:,.0f}，宜避開重大財報日。"
        ),
    }


def analyze_ticker(ticker: str) -> dict[str, Any] | None:
    """抓取單一美股行情與選擇權鏈，產出策略紀錄。"""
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
    ma60 = float(close.tail(min(60, len(close))).mean())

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
        iv_note = f"IV/HV 為 {iv_hv_ratio:.2f}（波動率偏高、有利賣方收租）"
    elif iv_hv_ratio <= 0.85:
        iv_status = "偏低"
        iv_note = f"IV/HV 為 {iv_hv_ratio:.2f}（波動率偏低、權利金相對便宜）"
    else:
        iv_status = "中性"
        iv_note = f"IV/HV 為 {iv_hv_ratio:.2f}（波動率處於合理區間）"

    # 趨勢判定
    if spot > ma20 and ma20 >= ma60:
        trend = "bullish"
        trend_note = f"均線多頭排列（現價高於 MA20 ${ma20:.2f} 與 MA60 ${ma60:.2f}）"
    elif spot > ma60 and spot <= ma20:
        trend = "pullback_bull"
        trend_note = f"中期偏多震盪（守穩 MA60 ${ma60:.2f}、短線整理於 MA20 ${ma20:.2f} 附近）"
    elif spot < ma20 and ma20 < ma60:
        trend = "bearish"
        trend_note = f"均線空頭格局（現價低於 MA20 ${ma20:.2f} 與 MA60 ${ma60:.2f}）"
    else:
        trend = "neutral"
        trend_note = f"盤整震盪格局（均線 MA20 ${ma20:.2f} 與 MA60 ${ma60:.2f} 交錯）"

    # 策略派發與防呆備案順序
    strategy: dict[str, Any] | None = None
    if trend == "bullish":
        if iv_hv_ratio >= 1.25:
            strategy = build_bull_put_spread(puts, spot, trend_note, iv_note) or build_sell_put(
                puts, spot, trend_note, iv_note
            )
        elif iv_hv_ratio > 0.85:
            strategy = build_sell_put(puts, spot, trend_note, iv_note) or build_bull_put_spread(
                puts, spot, trend_note, iv_note
            )
        else:
            strategy = build_bull_call_spread(calls, spot, trend_note, iv_note) or build_sell_put(
                puts, spot, trend_note, iv_note
            )
    elif trend == "pullback_bull":
        if iv_status in ("偏高", "中性"):
            strategy = build_covered_call(calls, spot, trend_note, iv_note) or build_sell_put(
                puts, spot, trend_note, iv_note
            )
        else:
            strategy = build_bull_call_spread(calls, spot, trend_note, iv_note) or build_covered_call(
                calls, spot, trend_note, iv_note
            )
    elif trend == "bearish":
        strategy = build_bear_call_spread(
            calls, spot, trend_note, iv_note, low_iv_warning=(iv_status == "偏低")
        ) or build_covered_call(calls, spot, trend_note, iv_note)
    else:
        if iv_status in ("偏高", "中性"):
            strategy = (
                build_iron_condor(calls, puts, spot, trend_note, iv_note)
                or build_covered_call(calls, spot, trend_note, iv_note)
                or build_sell_put(puts, spot, trend_note, iv_note)
            )
        else:
            strategy = build_bull_call_spread(calls, spot, trend_note, iv_note) or build_covered_call(
                calls, spot, trend_note, iv_note
            )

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
    parser = argparse.ArgumentParser(description="更新美股選擇權策略並同步至 Supabase")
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
                    f"{record['strategy_name']} ({record['strike_price']})"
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
