"""Deterministic ML forecasting, backtesting, and MAD anomaly detection using pure stdlib + Decimal."""

from __future__ import annotations

from datetime import date, timedelta
from decimal import Decimal, ROUND_HALF_UP
import math
import statistics
from typing import Any


def _q4(val: float) -> str:
    return str(Decimal(str(val)).quantize(Decimal("0.0001"), rounding=ROUND_HALF_UP))


def generate_time_series_forecast(
    *,
    history: list[dict[str, Any]],
    horizon_days: int = 30,
    alpha: float = 0.35,
) -> dict[str, Any]:
    """Generate an exponentially smoothed forecast with uncertainty bands and WAPE backtest."""
    horizon = max(7, min(horizon_days, 180))
    if not history:
        return {
            "algorithm": "ewma_trend_v1",
            "version": "1.0.0",
            "points": [],
            "metrics": {"wape": None, "mae": None, "samplePoints": 0},
            "assumptions": "Insufficient historical data to generate forecast. Record sales or cash movements first.",
        }

    ordered = sorted(history, key=lambda p: p["date"])
    values = [float(Decimal(str(p["value"]))) for p in ordered]
    last_date = date.fromisoformat(ordered[-1]["date"][:10])

    # Single exponential smoothing + backtest errors
    level = values[0]
    abs_errors: list[float] = []
    actuals_eval: list[float] = []
    for i in range(1, len(values)):
        pred = level
        actual = values[i]
        abs_errors.append(abs(actual - pred))
        actuals_eval.append(abs(actual))
        level = alpha * actual + (1.0 - alpha) * level

    # Simple bounded trend slope over recent half
    if len(values) >= 4:
        mid = len(values) // 2
        early_avg = sum(values[:mid]) / max(1, mid)
        late_avg = sum(values[mid:]) / max(1, len(values) - mid)
        trend_per_step = (late_avg - early_avg) / max(1, len(values) - mid)
        # Dampen slope conservatively so long horizons stay realistic
        trend_per_step *= 0.35
    else:
        trend_per_step = 0.0

    mae = sum(abs_errors) / len(abs_errors) if abs_errors else max(0.05 * abs(level), 1.0)
    total_actual = sum(actuals_eval)
    wape = (sum(abs_errors) / total_actual) if total_actual > 0 else None
    std_err = statistics.pstdev(abs_errors) if len(abs_errors) >= 2 else mae * 0.5

    points: list[dict[str, str]] = []
    for step in range(1, horizon + 1):
        target_date = (last_date + timedelta(days=step)).isoformat()
        predicted = max(0.0, level + trend_per_step * step)
        band = (mae + std_err) * (1.0 + 0.02 * step)
        lower = max(0.0, predicted - band)
        upper = predicted + band
        points.append(
            {
                "date": target_date,
                "predicted": _q4(predicted),
                "lowerBound": _q4(lower),
                "upperBound": _q4(upper),
            }
        )

    return {
        "algorithm": "ewma_trend_v1",
        "version": "1.0.0",
        "points": points,
        "metrics": {
            "wape": round(wape, 4) if wape is not None else None,
            "mae": _q4(mae),
            "samplePoints": len(values),
        },
        "assumptions": (
            f"Exponential smoothing (alpha={alpha}) with dampened trend trained on {len(values)} "
            f"historical period(s). Uncertainty widens with horizon distance."
        ),
    }


def detect_expense_anomalies(
    *,
    records: list[dict[str, Any]],
    z_threshold: float = 3.0,
) -> dict[str, Any]:
    """Detect unusual expense spikes using robust Median Absolute Deviation (MAD) Z-scores."""
    if len(records) < 4:
        return {
            "algorithm": "mad_robust_z_v1",
            "version": "1.0.0",
            "anomalies": [],
            "metrics": {"evaluated": len(records), "flagged": 0},
        }

    amounts = [float(Decimal(str(r["amount"]))) for r in records]
    med = statistics.median(amounts)
    abs_devs = [abs(a - med) for a in amounts]
    mad = statistics.median(abs_devs)

    # Fallback when MAD is zero (many identical recurring expenses like rent):
    # use 10% of median so a 10x spike is never masked by its own variance.
    if mad > 0:
        scale = 1.4826 * mad
    else:
        scale = max(abs(med) * 0.1, 1.0)

    anomalies: list[dict[str, Any]] = []
    expected_low = max(0.0, med - z_threshold * scale)
    expected_high = med + z_threshold * scale

    for rec, amt in zip(records, amounts):
        z = abs(amt - med) / scale if scale > 0 else 0.0
        if z >= z_threshold and amt > expected_high:
            # Map Z-score smoothly into (0, 1]
            score = min(1.0, z / (z_threshold * 2.5))
            anomalies.append(
                {
                    "entityId": rec["id"],
                    "entityType": rec.get("entityType", "financial_transaction"),
                    "actualValue": _q4(amt),
                    "anomalyScore": f"{Decimal(str(score)).quantize(Decimal('0.0001'))}",
                    "expectedRange": {
                        "low": _q4(expected_low),
                        "median": _q4(med),
                        "high": _q4(expected_high),
                    },
                    "explanation": (
                        f"Amount {_q4(amt)} is significantly above the typical median ({_q4(med)}) "
                        f"with robust Z-score {math.floor(z * 100) / 100:.2f}."
                    ),
                }
            )

    return {
        "algorithm": "mad_robust_z_v1",
        "version": "1.0.0",
        "anomalies": anomalies,
        "metrics": {"evaluated": len(records), "flagged": len(anomalies)},
    }
