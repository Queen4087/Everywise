# Accounting Rules & Policy — Everwise

**Accounting Basis:** Accrual-basis double-entry bookkeeping (with cash-flow statement tracking actual cash movements)  
**Primary Currency:** Ethiopian Birr (`ETB`), extensible to additional currencies  
**Numeric Standard:** Fixed-precision `DECIMAL(18,4)` for monetary amounts; `DECIMAL(18,6)` for quantities and unit costs (`decimal.js` in NestJS, `decimal.Decimal` in Python). **Floating-point types (`number`/`float`) are strictly prohibited for financial calculations.**

---

## 1. Fundamental Accounting Invariants

1. **Balanced Journal Rule:** For every posted `JournalEntry`, `SUM(debitAmount) === SUM(creditAmount)` and `COUNT(lines) >= 2`. Enforced in application logic and verified inside the PostgreSQL ACID transaction before commit.
2. **Line Polarity Rule:** Every `JournalEntryLine` must have either `debitAmount > 0 AND creditAmount = 0`, or `creditAmount > 0 AND debitAmount = 0`. Zero or negative lines are rejected.
3. **Atomic Posting:** No partial commits. Inventory FIFO lot consumption, AR/AP invoice balance updates, and GL journal creation execute inside a single database transaction.
4. **Immutability of Posted Entries:** Once `status = 'POSTED'`, a `JournalEntry` and its `JournalEntryLine` rows **cannot** be edited or deleted (enforced in NestJS services and via PostgreSQL trigger).
5. **Reversal & Replacement Pattern:** Corrections to posted entries must generate a counter-entry (`reversesEntryId = original.id`) with debits and credits swapped, link `original.reversedByEntryId = reversal.id`, and optionally post a new corrected entry.
6. **Period Lock Enforcement:** Entries cannot be posted into `CLOSED` or `LOCKED` `AccountingPeriod` ranges.
7. **Profit vs. Cash Separation:**
   - **Loans received** increase Cash/Bank (`Asset`) and Loans Payable (`Liability`) — **never Revenue**.
   - **Owner capital contributions** increase Cash/Asset and Owner's Capital (`Equity`) — **never Revenue**.
   - **Owner withdrawals / drawings** decrease Cash and increase Owner's Drawings (`Contra-Equity`) — **never Operating Expenses**.
   - **Internal transfers** between Cash, Bank, and Mobile Money (Telebirr/CBE Birr) move balances between Asset accounts — **never Revenue or Expenses**.
   - **Credit sales** recognize Revenue and `Accounts Receivable` (`Asset`) at sale date; collecting payment later converts `Accounts Receivable` into `Cash/Bank` without double-counting Revenue.

---

## 2. Default Ethiopian SME Chart of Accounts Template

Seeded automatically during business onboarding (customizable by Owner/Accountant):

| Code | Account Name | Type | Normal Balance | Control / System |
|---|---|---|---|---|
| `1010` | Cash on Hand | ASSET | DEBIT | Control (Cash accounts) |
| `1020` | Bank Accounts | ASSET | DEBIT | Control (Bank accounts) |
| `1030` | Mobile Money (Telebirr / CBE Birr) | ASSET | DEBIT | Control (Mobile Money) |
| `1100` | Accounts Receivable | ASSET | DEBIT | System Control |
| `1200` | Inventory Asset | ASSET | DEBIT | System Control (FIFO) |
| `1300` | Input VAT Receivable | ASSET | DEBIT | Tax |
| `1310` | Withholding Tax Receivable | ASSET | DEBIT | Tax |
| `1400` | Inter-Branch Clearing | ASSET | DEBIT | Consolidation (must net to 0) |
| `1500` | Property, Equipment & Fixed Assets | ASSET | DEBIT | Fixed Asset |
| `2010` | Accounts Payable | LIABILITY | CREDIT | System Control |
| `2100` | Output VAT Payable | LIABILITY | CREDIT | Tax |
| `2110` | Withholding Tax Payable | LIABILITY | CREDIT | Tax |
| `2200` | Accrued Expenses & Salaries Payable | LIABILITY | CREDIT | Liability |
| `2300` | Short-Term & Bank Loans Payable | LIABILITY | CREDIT | Liability |
| `3010` | Owner's Capital / Equity | EQUITY | CREDIT | Equity |
| `3020` | Owner's Drawings | EQUITY | DEBIT | Contra-Equity |
| `3030` | Retained Earnings | EQUITY | CREDIT | System Closing |
| `3040` | Opening Balance Equity | EQUITY | CREDIT | Onboarding Offset |
| `4010` | Sales Revenue | REVENUE | CREDIT | Operating Revenue |
| `4020` | Service Revenue | REVENUE | CREDIT | Operating Revenue |
| `4090` | Sales Returns & Discounts | REVENUE | DEBIT | Contra-Revenue |
| `4100` | Other Income | REVENUE | CREDIT | Non-Operating |
| `5010` | Cost of Goods Sold (COGS) | EXPENSE | DEBIT | Direct Cost (FIFO) |
| `5020` | Inventory Shrinkage & Damage | EXPENSE | DEBIT | Direct Cost |
| `6010` | Rent Expense | EXPENSE | DEBIT | Operating Expense |
| `6020` | Salaries & Wages Expense | EXPENSE | DEBIT | Operating Expense |
| `6030` | Utilities (Electricity, Water, Telecom) | EXPENSE | DEBIT | Operating Expense |
| `6040` | Transport & Delivery Expense | EXPENSE | DEBIT | Operating Expense |
| `6050` | Marketing & Supplies Expense | EXPENSE | DEBIT | Operating Expense |
| `6900` | Interest & Other Expenses | EXPENSE | DEBIT | Non-Operating Expense |

---

## 3. Standard Journal Posting Matrix (Worked Examples)

### Example A: Cash Sale of Goods (`ETB 10,000.00`, non-VAT or tax-exempt, FIFO COGS = `ETB 6,200.00`)
- **Sale Recognition:**
  - `Dr 1010 Cash on Hand` — `ETB 10,000.00`
  - `Cr 4010 Sales Revenue` — `ETB 10,000.00`
- **Inventory & COGS Recognition (same atomic entry or linked lines):**
  - `Dr 5010 Cost of Goods Sold` — `ETB 6,200.00`
  - `Cr 1200 Inventory Asset` — `ETB 6,200.00`

### Example B: Credit Sale with 15% VAT (`ETB 10,000.00` excl. VAT -> Total `ETB 11,500.00`)
- `Dr 1100 Accounts Receivable` — `ETB 11,500.00`
- `Cr 4010 Sales Revenue` — `ETB 10,000.00`
- `Cr 2100 Output VAT Payable` — `ETB 1,500.00`
- *(Plus `Dr 5010 COGS / Cr 1200 Inventory Asset` for FIFO cost)*
- **Later, Customer Pays via Telebirr (`ETB 11,500.00`):**
  - `Dr 1030 Mobile Money (Telebirr)` — `ETB 11,500.00`
  - `Cr 1100 Accounts Receivable` — `ETB 11,500.00`

### Example C: Paying Rent (`ETB 2,000.00` Cash)
- `Dr 6010 Rent Expense` — `ETB 2,000.00`
- `Cr 1010 Cash on Hand` — `ETB 2,000.00`

### Example D: Inventory Purchase on Credit with 15% VAT (`ETB 50,000.00` net + `ETB 7,500.00` Input VAT)
- `Dr 1200 Inventory Asset` — `ETB 50,000.00` *(creates FIFO cost layer at `net unitCost`)*
- `Dr 1300 Input VAT Receivable` — `ETB 7,500.00` *(if VAT-registered recoverable; otherwise capitalized into inventory cost)*
- `Cr 2010 Accounts Payable` — `ETB 57,500.00`

### Example E: Non-Profit/Cash Events (Loans, Capital, Transfers)
1. **Bank Loan Received (`ETB 100,000.00`):**
   - `Dr 1020 Bank Accounts` — `100,000.00` / `Cr 2300 Loans Payable` — `100,000.00`
2. **Loan Repayment (`ETB 10,000.00` principal + `ETB 1,200.00` interest):**
   - `Dr 2300 Loans Payable` — `10,000.00`
   - `Dr 6900 Interest Expense` — `1,200.00`
   - `Cr 1020 Bank Accounts` — `11,200.00`
3. **Owner Capital Injection (`ETB 200,000.00`):**
   - `Dr 1020 Bank Accounts` — `200,000.00` / `Cr 3010 Owner's Capital` — `200,000.00`
4. **Owner Cash Withdrawal (`ETB 15,000.00`):**
   - `Dr 3020 Owner's Drawings` — `15,000.00` / `Cr 1010 Cash on Hand` — `15,000.00`
5. **Telebirr to Bank Settlement (`ETB 25,000.00`):**
   - `Dr 1020 Bank Accounts` — `25,000.00` / `Cr 1030 Mobile Money` — `25,000.00`

---

## 4. Illustrative Income Statement Example (Section 3 Alignment)

For a retail business over a reporting period:
```text
Sales Revenue (4010)                 ETB 450,000.00
Less: Cost of Goods Sold (5010)     (ETB 280,000.00)
-----------------------------------------------------
Gross Profit                         ETB 170,000.00  (37.78%)
Less: Operating Expenses (6010-6050) (ETB  65,000.00)
-----------------------------------------------------
Operating Profit (EBIT)              ETB 105,000.00  (23.33%)
Less: Other Expenses (6900)          (ETB  20,000.00)
-----------------------------------------------------
Net Profit                           ETB  85,000.00  (18.89%)
```
All figures are aggregated deterministically by summing posted `journal_entry_lines` filtered by `businessId`, `branchId` (optional), and `entryDate` within the reporting period.

---

## 5. FIFO Inventory Costing Policy

1. **Receipt of Goods:** Purchases or positive opening/count adjustments create an `inventory_cost_layers` row with `remainingQty = qty` and `unitCost = netPurchaseUnitCost` (excluding recoverable VAT).
2. **Sale / Outflow Consumption:** Outflows lock the product's branch layers (`SELECT ... FOR UPDATE`) ordered by `receivedAt ASC, createdAt ASC`, consuming oldest layers first until `qty` is fulfilled.
3. **Exact COGS:** `COGS = SUM(consumedQty_i * layerUnitCost_i)` rounded to `4` decimal places using **HALF_UP** (`ROUND_HALF_UP`).
4. **Negative Stock Policy:** By default, Everwise blocks sales exceeding available `quantityOnHand` in the selected branch to preserve FIFO lot integrity.
5. **Inter-Branch Stock Transfer:** Consumes FIFO layers from `fromBranchId` and recreates corresponding cost layers at the exact transferred `unitCost` in `toBranchId`. Consolidated GL value of `1200 Inventory Asset` remains unchanged; branch-level sub-ledger balances update accurately.

---

## 6. Tax Configuration & Compliance Policy (Ethiopia)

- Tax rules are **never hardcoded as universal constants**. They live in `tax_configurations` with `taxType` (`VAT`, `WITHHOLDING`, `TOT`, `CUSTOM`), `ratePercent`, `isInclusiveDefault`, `effectiveFrom`, and `effectiveTo`.
- **Tax-Inclusive Calculation:** `tax = total * (rate / (100 + rate))`, `net = total - tax` (rounded HALF_UP to `0.01`, or `4` decimals internally with line-sum reconciliation).
- **Tax-Exclusive Calculation:** `tax = net * (rate / 100)`, `total = net + tax`.
- **Compliance Disclaimer:** Everwise provides configurable tax tracking and summaries for operational clarity. It does **not** certify statutory Ethiopian Ministry of Revenues / ERCA filing compliance; businesses must have tax configurations and reports reviewed by a qualified Ethiopian accountant or tax advisor.

---

## 7. Multi-Branch Consolidation Rules

- Every `JournalEntryLine` carries `branchId`.
- Single-branch reports filter by `branchId`.
- Consolidated business reports aggregate all branches of the business and **automatically net out `1400 Inter-Branch Clearing`** (and exclude internal `TRANSFER` movements between branches) so revenue, expenses, and assets are never double-counted.
