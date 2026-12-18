# AI & Machine Learning Architecture — Everwise AI

**Service:** `ai-service/` (Python 3.12 + FastAPI)  
**Core Rule:** The Python AI service **never** accesses PostgreSQL directly and **never** serves as the source of truth for financial balances. All business data enters the AI layer via authenticated NestJS endpoints or explicit job payloads.

---

## 1. System Boundary & Security Model

```mermaid
sequenceDiagram
    participant U as User (React)
    participant N as NestJS Core API
    participant P as Python AI Service (FastAPI)
    participant L as LLM Provider Abstraction

    U->>N: POST /ai/conversations/:id/messages ("How much profit did I make this month?")
    N->>N: Verify JWT, BusinessMembership, BranchPermissions, ai:assistant:query
    N->>P: POST /internal/chat (signed service token + scoped context + prompt)
    P->>L: Prompt + Tool Definitions (NO raw DB schema)
    L-->>P: Tool Call: get_profit_loss(period="2026-12", branchId=...)
    P->>N: GET /api/v1/ai/tools/profit-loss (service auth + forwarded user/business/branch scope)
    N->>N: Re-verify branch access + compute Decimal P&L from posted JournalEntryLines
    N-->>P: Authoritative JSON { revenue, cogs, grossProfit, operatingExpenses, netProfit, period, source }
    P->>L: Tool Result -> Generate clear explanation citing period & source
    L-->>P: Grounded explanation + chart spec + report link
    P-->>N: Response payload + tool audit metadata
    N->>N: Persist ai_messages & ai_analysis_logs
    N-->>U: Streamed / structured Everwise AI response
```

---

## 2. Controlled Everwise AI Assistant Tools

Every tool is implemented as a deterministic NestJS endpoint under `/api/v1/ai/tools/*`:

| Tool Name | Purpose | Authoritative Source |
|---|---|---|
| `get_revenue_summary` | Total revenue, breakdown by category/branch/payment type | Posted `4xxx` `JournalEntryLine`s |
| `get_expense_summary` | Operating & other expenses grouped by category & top vendors | Posted `5xxx/6xxx` `JournalEntryLine`s |
| `get_profit_loss` | Revenue, COGS, Gross Profit, Operating Expenses, Net Profit & margins | Income Statement engine |
| `get_product_profitability` | Top & bottom margin products using actual FIFO COGS | `sale_items` + `inventory_movements` |
| `get_cash_flow` | Cash/Bank/Mobile Money balances, inflows, outflows, net movement | `financial_accounts` + cash lines |
| `get_receivables` | Total AR, overdue balances, top owing customers, aging buckets | `invoices (RECEIVABLE)` |
| `get_payables` | Total AP, upcoming/overdue supplier obligations, aging buckets | `invoices (PAYABLE)` |
| `get_inventory_summary` | Valuation, low-stock items, slow/fast movers | `inventory_balances` + `products` |
| `compare_financial_periods` | Period-over-period delta (`ETB` and `%`) with driver breakdown | Income Statement comparator |
| `get_sales_trends` | Daily/weekly/monthly revenue & order volume series | Posted `sales` |

### Anti-Hallucination & Grounding Rules
- System prompt enforces: cite only tool-returned figures, state exact reporting period and branch scope, clearly label any forecast as *Predicted (with range)* vs *Actual*, and explicitly inform the user when data is missing or permissions restrict a metric.
- LLM calls run through an `LLMProvider` interface (`OpenAIProvider`, `GeminiProvider`, `AnthropicProvider`, `LocalStub/OllamaProvider`) configured via environment variables. If no LLM API key is configured, Everwise AI cleanly reports the configuration limitation rather than fabricating answers.

---

## 3. AI Receipt Scanner & Document Intelligence Pipeline

1. **Upload & Validation (NestJS):** Accepts `JPEG`, `PNG`, `PDF` (`<= 10 MB`), checks magic bytes, hashes file (`SHA-256`), checks exact hash duplicates, uploads to private S3/MinIO, creates `documents` (`ocrStatus = PENDING`), enqueues BullMQ job.
2. **OCR & Extraction (Python AI Service):**
   - Preprocesses image (deskew, contrast enhancement, PDF page rasterization via `pypdfium2`/`pdf2image`).
   - Runs **PaddleOCR** (primary, strong multilingual & noisy thermal receipt accuracy) with **Tesseract** fallback.
   - Extracts structured schema via layout heuristics + optional LLM structured extraction: `merchantName`, `receiptNumber`, `receiptDate`, `currency`, `lineItems[]`, `subtotal`, `taxAmount`, `totalAmount`, `paymentMethodHint`.
3. **Confidence Scoring & Uncertainty Flagging:**
   - Each field receives a `[0.00, 1.00]` confidence score (`fieldConfidences`).
   - Mathematical consistency check: `|subtotal + tax - total| <= 0.05` and `|sum(lineItems) - subtotal| <= 0.05`; mismatches lower confidence and flag warnings.
   - Fields below `0.80` confidence are highlighted in amber (`#F59E0B`) on the review screen.
4. **Category Suggestion & Duplicate Detection:**
   - Suggests `transaction_categories` using merchant history + keyword/embedding similarity within the business.
   - Duplicate check combines exact `sha256Hash` match and fuzzy match on `(normalizedMerchant, receiptNumber, receiptDate, totalAmount)`.
5. **Human-in-the-Loop Confirmation:**
   - **Never auto-posts.** User reviews side-by-side image and extracted fields, edits corrections (`userCorrectionsJson`), and clicks **Confirm & Save/Post** in NestJS.

---

## 4. Machine Learning & Business Intelligence Pipelines

### Tenant Privacy Rule
**Models are trained strictly per-business on that business's authorized historical data.** Cross-business training is disabled by default and prohibited unless an explicit, anonymized, consented data-governance framework is approved in the future.

### Pipeline Modules
1. **Sales Forecasting (`SALES_FORECAST`):**
   - *Minimum data gate:* `< 14` days -> returns insufficient-data notice; `14–60` days -> Seasonal Naive / Exponential Smoothing baseline; `> 60` days -> Ridge/XGBoost with calendar features (day-of-week, paydays, trend lags) + quantile prediction intervals (`p10`, `p50`, `p90`).
2. **Cash-Flow Forecasting (`CASHFLOW_FORECAST`):**
   - *Hybrid deterministic + ML:* Combines known upcoming AR collections (weighted by historical customer payment delay), known AP/recurring expenses (rent, salaries), and ML-predicted daily cash sales inflows.
   - Outputs baseline, optimistic (`upperBound`), and conservative (`lowerBound`) trajectories with explicit written assumptions.
3. **Expense Anomaly Detection (`ANOMALY_DETECTION`):**
   - *Stage 1 (Explainable Baseline):* Robust Z-score (`MAD`) per `(businessId, categoryId)` + vendor spike check.
   - *Stage 2 (Multivariate):* Scikit-learn `IsolationForest` on `[amount, dayOfMonth, categoryFreq, vendorDelta]` when `>= 50` historical transactions exist.
   - Emits `anomaly_alerts` with plain-language reason (e.g., *"Transport expense ETB 18,500 is 3.4× the 90-day category median of ETB 5,400"*).
4. **Product Demand & Replenishment:**
   - Computes rolling 30/60/90-day velocity, stockout days-remaining (`currentQty / dailyVelocity`), and suggested reorder quantities honoring `minStockLevel`.

---

## 5. Graceful Degradation

If `ai-service` or the external LLM provider is unreachable:
- All accounting, transactions, inventory, POS sales, and financial reports continue operating at 100% reliability.
- Receipt uploads remain safely stored and queued in BullMQ for automatic retry once OCR recovers.
- Dashboard insights fall back to deterministic rule-based NestJS financial checks (low stock, overdue AR, period-over-period variance).
