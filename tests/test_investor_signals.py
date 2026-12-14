import pandas as pd
from scripts.investor_signals import build_investor_signals


def test_missing_input_is_not_zero_signals():
    result = build_investor_signals(pd.DataFrame(), pd.DataFrame())
    assert result["status"] == "unavailable"
    assert result["records"] == []


def test_reversal_and_missing_fundamental():
    prices = pd.DataFrame({"stock_code": ["2330"]*22, "trade_date": pd.bdate_range("2026-01-01", periods=22),
                           "close": [100]*19+[90, 90, 120], "trade_volume": [100]*21+[200]})
    result = build_investor_signals(prices, pd.DataFrame())
    assert result["status"] == "ok"
    row = result["records"][0]
    assert row["event"] == "首賣轉首買"
    assert row["direction"] == 1
    assert next(f for f in row["factors"] if f["name"] == "基本面")["side"] is None
    assert next(f for f in row["factors"] if f["name"] == "籌碼")["side"] is None


def test_no_repeat_when_direction_unchanged():
    prices = pd.DataFrame({"stock_code": ["0050"]*23, "trade_date": pd.bdate_range("2026-01-01", periods=23),
                           "close": list(range(100,123))})
    result = build_investor_signals(prices, pd.DataFrame())
    assert result["records"][0]["stock_code"] == "0050"
    assert result["records"][0]["event"] is None
