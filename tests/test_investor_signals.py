import pandas as pd
from scripts.investor_signals import build_investor_signals

prices = pd.DataFrame({"trade_date": ["2026-06-26","2026-06-29"]})
current = {"status":"ok","data_timestamp":"2026-06-29"}
last = {"status":"ok","data_timestamp":"2026-06-26","records":[{"stock_id":"0050","close":10}]}


def test_weekend_and_repeat_run_preserve_previous_etf():
    first = build_investor_signals(prices, pd.DataFrame(), current, last, {})
    assert first["previous"][0]["stock_id"] == "0050"
    assert build_investor_signals(prices, pd.DataFrame(), current, current, first) == first


def test_no_gap_or_stale_batch():
    assert not build_investor_signals(prices, pd.DataFrame(), current, {}, {})["previous"]
    assert build_investor_signals(prices, pd.DataFrame(), last, {}, {})["status"] == "unavailable"


def test_only_unique_complete_same_day_flows():
    rows = pd.DataFrame([["0050","2026-06-29",2,1,-2],["1101","2026-06-26",2,1,-2],
                         ["1102","2026-06-29",1,None,1]] + [["1103","2026-06-29",2,1,-2]]*2,
                        columns=["stock_code","trade_date","foreign_net_shares","trustee_net_shares","dealer_net_shares"])
    out = build_investor_signals(prices, rows, current, last, {})
    assert [r["stock_id"] for r in out["records"]] == ["0050"]
