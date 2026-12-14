"""Experimental EOD signal model. Not a replacement for an external first-buy strategy."""
from __future__ import annotations

import re
import pandas as pd


def build_investor_signals(prices: pd.DataFrame, institutional: pd.DataFrame) -> dict:
    source = ["daily_price.parquet", "institutional_flow.parquet"]
    base = {"version": "ma20-cross-observation-v1", "source": source,
            "data_timestamp": None, "records": [], "status": "unavailable",
            "model_note": "暫定觀察模型：收盤價相對20日均線的方向變化；非既有策略，未回測。未調整除權息可能造成誤訊。"}
    if prices.empty or not {"stock_code", "trade_date", "close"}.issubset(prices.columns):
        return {**base, "message": "缺少日線資料"}
    p = prices.copy()
    p["stock_code"] = p["stock_code"].astype(str).str.strip()
    p = p[p.stock_code.map(lambda x: bool(re.fullmatch(r"(?:[1-9]\d{3}|00[0-9A-Z]{2,4})", x)))]
    p["trade_date"] = pd.to_datetime(p.trade_date, errors="coerce").dt.normalize()
    p["close"] = pd.to_numeric(p.close, errors="coerce")
    p = p.dropna(subset=["trade_date"]).sort_values(["stock_code", "trade_date"]).drop_duplicates(["stock_code", "trade_date"], keep="last")
    if p.empty:
        return {**base, "message": "缺少有效交易日期"}
    date = p.trade_date.max()
    base["data_timestamp"] = date.strftime("%Y-%m-%d")
    calendar = sorted(p.trade_date.unique())
    if len(calendar) < 21:
        return {**base, "message": "未滿21個交易日"}
    previous = calendar[-2]
    p["close"] = p.close.where(p.close > 0)
    p["trade_volume"] = pd.to_numeric(p["trade_volume"], errors="coerce") if "trade_volume" in p else float("nan")
    p["trade_volume"] = p.trade_volume.where(p.trade_volume > 0)
    group = p.groupby("stock_code", sort=False)
    p["ma20"] = group.close.transform(lambda x: x.rolling(20, min_periods=20).mean())
    p["ret5"] = group.close.transform(lambda x: x / x.shift(5) - 1)
    p["vol20"] = group.trade_volume.transform(lambda x: x.shift(1).rolling(20, min_periods=20).mean())
    p["relative"] = p.ret5 - p.groupby("trade_date").ret5.transform("median")
    flows = {}
    cols = ["foreign_net_shares", "trustee_net_shares", "dealer_net_shares"]
    if not institutional.empty and {"stock_code", "trade_date", *cols}.issubset(institutional.columns):
        f = institutional.copy()
        f["trade_date"] = pd.to_datetime(f.trade_date, errors="coerce").dt.normalize()
        f = f[f.trade_date == date].copy()
        f["stock_code"] = f.stock_code.astype(str).str.strip()
        f = f.drop_duplicates("stock_code", keep="last")
        f["net"] = f[cols].apply(pd.to_numeric, errors="coerce").sum(axis=1, min_count=3)
        flows = f.set_index("stock_code").net.dropna().to_dict()
    records = []
    total = 0
    for code, g in p.groupby("stock_code", sort=False):
        if g.trade_date.iloc[-1] != date:
            continue
        total += 1
        r = g.iloc[-1]
        if len(g) < 21 or g.trade_date.iloc[-2] != previous or list(g.trade_date.iloc[-21:]) != list(calendar[-21:]) or pd.isna(r.ma20) or pd.isna(g.ma20.iloc[-2]):
            continue
        directions = (g.close - g.ma20).dropna()
        sides = directions.map(lambda v: 1 if v > 0 else -1 if v < 0 else 0)
        current = int(sides.iloc[-1])
        prior = sides.iloc[:-1]
        prior = prior[prior != 0]
        last = int(prior.iloc[-1]) if len(prior) else 0
        # An initial observed state is not a reversal or first trade.
        event = None
        if current and last and current != last:
            event = "首賣轉首買" if current > 0 else "首買轉首賣"
        elif current and not last and len(sides) > 1:
            event = "首買" if current > 0 else "首賣"
        def factor(name, value, detail):
            side = None if pd.isna(value) else 1 if value > 0 else -1 if value < 0 else 0
            return {"name": name, "side": side, "detail": detail}
        net = flows.get(code, float("nan"))
        volume = r.trade_volume / r.vol20 if pd.notna(r.vol20) and r.vol20 > 0 else float("nan")
        daily_change = r.close - g.close.iloc[-2]
        factors = [
            factor("趨勢", r.close-r.ma20, f"收盤 {r.close:.2f}／MA20 {r.ma20:.2f}"),
            factor("動能", r.ret5, f"5日報酬 {r.ret5*100:.2f}%" if pd.notna(r.ret5) else "資料不足"),
            factor("量價", (1 if daily_change>0 else -1 if daily_change<0 else 0) if volume>=1.5 else 0 if pd.notna(volume) else float("nan"), f"成交量為前20日均量 {volume:.2f} 倍（門檻1.5）" if pd.notna(volume) else "資料不足"),
            factor("籌碼", net, f"三大法人合計 {net:+,.0f} 股" if pd.notna(net) else "當日法人資料不足"),
            factor("相對強度", r.relative, f"5日報酬相對樣本中位數 {r.relative*100:+.2f} 個百分點" if pd.notna(r.relative) else "資料不足"),
            {"name": "基本面", "side": None, "detail": "尚未接入同日可用的基本面資料"},
        ]
        reason = f"收盤 {r.close:.2f} {'高於' if current>0 else '低於' if current<0 else '等於'} MA20 {r.ma20:.2f}；上一有效方向 {'多' if last>0 else '空' if last<0 else '中性或未建立'}"
        name = r.get("stock_name", "")
        records.append({"stock_code": code, "stock_name": str(name) if pd.notna(name) else "", "event": event,
                        "direction": current, "reason": reason, "factors": factors,
                        "trade_date": base["data_timestamp"]})
    return {**base, "status": "ok" if records else "unavailable", "records": records, "total_records": total,
            "evaluated_records": len(records), "message": "僅涵蓋具連續21個交易日資料的股票與ETF；方向初始樣本不視為首次交易。"}
