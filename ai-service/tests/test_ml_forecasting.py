"""Unit tests for Everwise ML forecasting, WAPE backtest, and MAD anomaly detection."""

from app.ml.evaluate import evaluate_anomaly_detector, evaluate_forecast_backtest
from app.ml.forecasting import detect_expense_anomalies, generate_time_series_forecast


def test_sales_forecast_generates_horizon_with_bounds_and_wape() -> None:
    history = [
        {"date": f"2026-11-{day:02d}", "value": str(10000 + day * 150)}
        for day in range(1, 20)
    ]
    res = generate_time_series_forecast(history=history, horizon_days=14)
    assert len(res["points"]) == 14
    assert res["metrics"]["samplePoints"] == 19
    assert res["metrics"]["wape"] is not None
    assert float(res["points"][0]["lowerBound"]) <= float(res["points"][0]["predicted"])
    assert float(res["points"][0]["predicted"]) <= float(res["points"][0]["upperBound"])


def test_mad_anomaly_detector_flags_outlier_expense() -> None:
    records = [
        {"id": f"tx-{i}", "amount": "2000.0000"} for i in range(6)
    ] + [{"id": "tx-spike", "amount": "25000.0000"}]

    res = detect_expense_anomalies(records=records, z_threshold=3.0)
    assert res["metrics"]["evaluated"] == 7
    assert res["metrics"]["flagged"] == 1
    assert res["anomalies"][0]["entityId"] == "tx-spike"


def test_backtest_and_anomaly_evaluation_metrics() -> None:
    history = [{"date": f"2026-10-{d:02d}", "value": str(1000 + d * 15)} for d in range(1, 25)]
    bt = evaluate_forecast_backtest(history=history, horizon_days=7)
    assert bt["status"] == "ok"
    assert bt["wape"] is not None and bt["wape"] < 0.25
    assert bt["rmse"] >= bt["mae"]
    assert 0.0 <= bt["coverage"] <= 1.0

    records = [{"id": f"e-{i}", "amount": "500.00"} for i in range(10)] + [
        {"id": "e-anom", "amount": "9500.00"}
    ]
    eval_res = evaluate_anomaly_detector(records=records, known_anomaly_ids={"e-anom"})
    assert eval_res["precision"] == 1.0
    assert eval_res["recall"] == 1.0
    assert eval_res["falsePositiveRate"] == 0.0
