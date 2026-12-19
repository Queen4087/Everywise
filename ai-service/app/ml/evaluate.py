"""Rolling out-of-time backtest & anomaly evaluation helpers per AI_MODEL_EVALUATION.md."""

from __future__ import annotations

from decimal import Decimal
import math
from typing import Any

from app.ml.forecasting import detect_expense_anomalies, generate_time_series_forecast


def evaluate_forecast_backtest(
    *,
    history: list[dict[str, Any]],
    horizon_days: int = 7,
    alpha: float = 0.35,
) -> dict[str, Any]:
    """Evaluate EWMA forecast against the last `horizon_days` holdout points."""
    ordered = sorted(history, key=lambda p: p["date"])
    if len(ordered) <= horizon_days + 3:
        return {
            "status": "insufficient_data",
            "requiredPoints": horizon_days + 4,
            "availablePoints": len(ordered),
        }

    train = ordered[:-horizon_days]
    holdout = ordered[-horizon_days:]

    result = generate_time_series_forecast(
        history=train,
        horizon_days=horizon_days,
        alpha=alpha,
    )
    preds = result["points"]

    abs_errors: list[float] = []
    sq_errors: list[float] = []
    actual_sum = 0.0
    covered = 0

    for actual_row, pred_row in zip(holdout, preds):
        actual = float(Decimal(str(actual_row["value"])))
        pred = float(Decimal(str(pred_row["predicted"])))
        low = float(Decimal(str(pred_row["lowerBound"])))
        high = float(Decimal(str(pred_row["upperBound"])))
        err = abs(actual - pred)
        abs_errors.append(err)
        sq_errors.append(err * err)
        actual_sum += abs(actual)
        if low <= actual <= high:
            covered += 1

    n = len(holdout)
    mae = sum(abs_errors) / n
    rmse = math.sqrt(sum(sq_errors) / n)
    wape = (sum(abs_errors) / actual_sum) if actual_sum > 0 else None
    coverage = covered / n

    return {
        "status": "ok",
        "algorithm": result["algorithm"],
        "version": result["version"],
        "horizonDays": horizon_days,
        "wape": round(wape, 4) if wape is not None else None,
        "mae": round(mae, 4),
        "rmse": round(rmse, 4),
        "coverage": round(coverage, 4),
    }


def evaluate_anomaly_detector(
    *,
    records: list[dict[str, Any]],
    known_anomaly_ids: set[str],
    z_threshold: float = 3.0,
) -> dict[str, Any]:
    """Compute Precision, Recall, and False Positive Rate on labeled records."""
    res = detect_expense_anomalies(records=records, z_threshold=z_threshold)
    flagged_ids = {a["entityId"] for a in res["anomalies"]}

    tp = len(flagged_ids & known_anomaly_ids)
    fp = len(flagged_ids - known_anomaly_ids)
    fn = len(known_anomaly_ids - flagged_ids)
    tn = max(0, len(records) - tp - fp - fn)

    precision = tp / (tp + fp) if (tp + fp) > 0 else 0.0
    recall = tp / (tp + fn) if (tp + fn) > 0 else 0.0
    fpr = fp / (fp + tn) if (fp + tn) > 0 else 0.0

    return {
        "algorithm": res["algorithm"],
        "version": res["version"],
        "precision": round(precision, 4),
        "recall": round(recall, 4),
        "falsePositiveRate": round(fpr, 4),
        "tp": tp,
        "fp": fp,
        "fn": fn,
        "tn": tn,
    }
