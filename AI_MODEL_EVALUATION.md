# AI & ML Model Evaluation Framework — Everwise

All production ML models and OCR extractors must be registered in `ai_model_versions` with reproducible training metadata, backtest metrics, and drift thresholds.

---

## 1. Evaluation Metrics by Task

| Task | Primary Metrics | Baseline Comparison | Acceptance Gate (Promotion) |
|---|---|---|---|
| **Sales Forecasting** | `MAPE`, `RMSE`, `WAPE` (Weighted Absolute % Error), `Coverage@80%` (prediction interval calibration) | 7-day Moving Average & Seasonal Naive | Must beat Seasonal Naive `WAPE` on rolling 4-week out-of-time backtest |
| **Cash-Flow Forecasting** | `MAE` (ETB), `Pinball Loss` (`q=0.10, 0.50, 0.90`), Directional Accuracy | Historical Net Cash Moving Average | Must achieve `75–85%` empirical coverage inside `[p10, p90]` interval |
| **Expense Anomaly Detection** | `Precision@K`, `Recall` (on synthetic + user-reviewed anomalies), False Positive Rate | Robust MAD Z-Score (`|z| > 3.5`) | False positive / dismissal rate `< 20%` on reviewed alerts |
| **Receipt OCR & Extraction** | Field Exact-Match (`total`, `date`, `receiptNo`), Character Error Rate (`CER`), Line-Item F1 | Regex-only parser over raw OCR | `>= 92%` exact match on `totalAmount` on clean Ethiopian printed receipts; uncertain fields `< 0.80` flagged |
| **Category Suggestion** | `Top-1 Accuracy`, `Top-3 Accuracy`, Macro-F1 | Vendor-history exact lookup | `Top-3 >= 85%` after 20+ labeled transactions per business |

---

## 2. Model Versioning & Metadata Schema

Every `ai_model_versions` record tracks:
- `modelName` (e.g., `everwise-sales-xgb-et`)
- `version` (semantic, e.g., `1.2.0`)
- `algorithm` (e.g., `HoltWintersBaseline`, `XGBoostQuantile`, `IsolationForest`)
- `metricsJson` (e.g., `{"wape": 0.142, "rmse": 4210.5, "coverage80": 0.81, "backtestWindows": 4}`)
- `trainedAt` & `isActive`

Every `forecasts` and `document_extractions` record references the exact `modelVersionId` / `modelVersion` that produced it so predictions can always be audited retroactively against actual outcomes.

---

## 3. Monitoring & Retraining Policy

1. **Forecast Accuracy Drift:** Weekly job compares past 30-day predicted `p50` vs. actual posted ledger revenue/cash flow and logs `WAPE` per business.
2. **OCR Correction Feedback Loop:** Track `userCorrectionsJson` edits per field (`merchantName`, `totalAmount`, `taxAmount`) to identify systematic receipt layout failures without leaking tenant receipt text across businesses.
3. **Human Feedback Tracking:** Track `ai_messages.feedback` (`UP`/`DOWN`) and `anomaly_alerts.status` (`FALSE_POSITIVE`) to tune thresholds.
