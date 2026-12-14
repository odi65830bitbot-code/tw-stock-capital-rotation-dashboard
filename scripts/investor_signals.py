"""Attach aligned evidence to the existing Golden Exit snapshot. No new price model."""
from math import isfinite
import pandas as pd


def build_investor_signals(prices, institutional, current, last, saved):
    day = current.get("data_timestamp")
    out = dict(version="golden-context-v1", status="unavailable", data_timestamp=day,
               previous_date=None, previous=[], records=[])
    if current.get("status") != "ok" or not day or "trade_date" not in prices:
        return out
    dates = sorted(pd.to_datetime(prices.trade_date, errors="coerce").dropna()
                   .dt.strftime("%Y-%m-%d").unique())
    if not dates or day != dates[-1]:
        return out
    out["status"] = "ok"
    if len(dates) > 1:
        prior = dates[-2]
        rows = []
        if last.get("status") == "ok" and last.get("data_timestamp") == prior:
            rows = last.get("records")
        elif (saved.get("version") == out["version"] and saved.get("data_timestamp") == day
              and saved.get("previous_date") == prior):
            rows = saved.get("previous")
        if rows:
            out["previous_date"] = prior
            keys = ("stock_id", "close", "swing_defense", "chandelier_exit_short")
            out["previous"] = [{k: r.get(k) for k in keys} for r in rows]
    fields = ["foreign_net_shares", "trustee_net_shares", "dealer_net_shares"]
    if not {"stock_code", "trade_date", *fields}.issubset(institutional.columns):
        return out
    aligned = institutional[pd.to_datetime(institutional.trade_date, errors="coerce")
                            .dt.strftime("%Y-%m-%d") == day]
    for _, row in aligned.drop_duplicates("stock_code", keep=False).iterrows():
        values = pd.to_numeric(row[fields], errors="coerce")
        if values.notna().all() and all(isfinite(x) for x in values):
            out["records"].append(dict(stock_id=str(row.stock_code).strip(), **{
                key: int(values[key]) for key in fields}))
    return out
