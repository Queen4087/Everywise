# Database Design — Everwise

**Engine:** PostgreSQL 16  
**ORM:** Prisma ORM  
**Primary Keys:** `UUID` (`gen_random_uuid()` / `@default(uuid())`)  
**Monetary Precision:** `DECIMAL(18,4)` (`Numeric(18,4)`)  
**Quantity / Unit Cost Precision:** `DECIMAL(18,6)` (`Numeric(18,6)`)  

---

## 1. Schema Design Principles & Improvements Over Initial Proposal

1. **Added `user_sessions` & `password_reset_tokens`:** Essential for refresh-token rotation, family-based replay revocation, and active session listing (FR-02, NFR-02, NFR-03).
2. **Added `member_branch_access`:** Cleanly scopes non-owner members (Managers, Cashiers, Employees) to one or more authorized branches without duplicating user records.
3. **Added `inventory_cost_layers`:** Explicit FIFO lot tracking `(remainingQty, unitCost, receivedAt, sourceMovementId)` so COGS and stock valuation are 100% deterministic and auditable across purchases, sales, returns, and inter-branch transfers.
4. **Added `idempotency_keys`:** Prevents duplicate financial postings during network retries or double-clicks (NFR-29).
5. **Added `support_access_grants`:** Enforces time-bounded, owner-approved, fully audited Platform Administrator support access (Section 6).
6. **Immutability Enforcement:** `journal_entries` with `status = 'POSTED'` are protected both at the service layer and via a PostgreSQL `BEFORE UPDATE OR DELETE` trigger preventing edits to monetary/account fields (only `reversedByEntryId` / metadata link may be stamped upon reversal).
7. **Soft Delete Discipline:** Operational entities (`products`, `customers`, `suppliers`, `branches`, `users`) use `deletedAt DateTime?`. Posted `journal_entries`, `journal_entry_lines`, `inventory_movements`, and `audit_logs` are **never** deleted.

---

## 2. Domain Table Specifications

### 2.1 Identity & Access

| Table | Key Columns | Constraints & Indexes |
|---|---|---|
| `users` | `id (UUID PK)`, `email (unique)`, `phone`, `passwordHash`, `fullName`, `preferredLocale (en/am/om)`, `isPlatformAdmin (bool)`, `status`, `createdAt`, `updatedAt`, `deletedAt` | `UNIQUE(email)` |
| `user_sessions` | `id (UUID PK)`, `userId (FK)`, `tokenFamilyId (UUID)`, `refreshTokenHash`, `ipAddress`, `userAgent`, `expiresAt`, `revokedAt`, `createdAt` | `INDEX(userId, revokedAt)`, `INDEX(tokenFamilyId)` |
| `password_reset_tokens` | `id (UUID PK)`, `userId (FK)`, `tokenHash (unique)`, `expiresAt`, `usedAt`, `createdAt` | `INDEX(userId)` |
| `businesses` | `id (UUID PK)`, `name`, `businessType`, `registrationNo`, `tinNumber`, `countryCode (ET)`, `baseCurrency (ETB)`, `timezone (Africa/Addis_Ababa)`, `fiscalYearStartMonth (1-12)`, `isDemo (bool)`, `onboardingCompleted (bool)`, `createdAt`, `updatedAt`, `deletedAt` | `INDEX(isDemo)` |
| `branches` | `id (UUID PK)`, `businessId (FK)`, `code`, `name`, `city`, `region`, `address`, `phone`, `isHeadquarters (bool)`, `isActive (bool)`, `createdAt`, `updatedAt`, `deletedAt` | `UNIQUE(businessId, code)` |
| `roles` | `id (UUID PK)`, `businessId (UUID NULLABLE FK)`, `code`, `name`, `isSystem (bool)`, `createdAt` | `UNIQUE(businessId, code)` (NULL businessId = system role templates) |
| `permissions` | `id (UUID PK)`, `code (unique)`, `module`, `description` | `UNIQUE(code)` |
| `role_permissions` | `roleId (FK)`, `permissionId (FK)` | `PK(roleId, permissionId)` |
| `business_members` | `id (UUID PK)`, `businessId (FK)`, `userId (FK)`, `roleId (FK)`, `allBranches (bool)`, `status (ACTIVE/SUSPENDED)`, `joinedAt`, `updatedAt` | `UNIQUE(businessId, userId)` |
| `member_branch_access` | `memberId (FK)`, `branchId (FK)` | `PK(memberId, branchId)` |
| `invitations` | `id (UUID PK)`, `businessId (FK)`, `email`, `roleId (FK)`, `branchIds (UUID[])`, `tokenHash (unique)`, `invitedByUserId (FK)`, `expiresAt`, `acceptedAt`, `revokedAt`, `createdAt` | `INDEX(businessId, email)` |
| `support_access_grants` | `id (UUID PK)`, `businessId (FK)`, `adminUserId (FK)`, `grantedByUserId (FK)`, `reason`, `expiresAt`, `revokedAt`, `createdAt` | `INDEX(businessId, adminUserId, expiresAt)` |

---

### 2.2 Accounting & Ledger

| Table | Key Columns | Constraints & Indexes |
|---|---|---|
| `accounts` | `id (UUID PK)`, `businessId (FK)`, `code`, `name`, `type (ASSET/LIABILITY/EQUITY/REVENUE/EXPENSE)`, `subType`, `normalBalance (DEBIT/CREDIT)`, `parentId (self FK)`, `isSystem (bool)`, `isControlAccount (bool)`, `isActive (bool)`, `createdAt`, `updatedAt` | `UNIQUE(businessId, code)`, `INDEX(businessId, type)` |
| `accounting_periods` | `id (UUID PK)`, `businessId (FK)`, `name`, `startDate`, `endDate`, `status (OPEN/CLOSED/LOCKED)`, `closedByUserId (FK)`, `closedAt` | `UNIQUE(businessId, startDate, endDate)` |
| `journal_entries` | `id (UUID PK)`, `businessId (FK)`, `branchId (FK)`, `periodId (FK)`, `entryNumber`, `entryDate`, `description`, `sourceType`, `sourceId`, `status (DRAFT/POSTED/REVERSED)`, `isAdjusting (bool)`, `reversesEntryId (self FK)`, `reversedByEntryId (self FK)`, `createdByUserId (FK)`, `postedByUserId (FK)`, `postedAt`, `createdAt` | `UNIQUE(businessId, entryNumber)`, `INDEX(businessId, entryDate)`, `INDEX(sourceType, sourceId)` |
| `journal_entry_lines` | `id (UUID PK)`, `journalEntryId (FK)`, `accountId (FK)`, `branchId (FK)`, `lineNumber (int)`, `debitAmount (DECIMAL(18,4))`, `creditAmount (DECIMAL(18,4))`, `description`, `partyType`, `partyId` | `CHECK(debitAmount >= 0 AND creditAmount >= 0)`, `CHECK((debitAmount > 0 AND creditAmount = 0) OR (creditAmount > 0 AND debitAmount = 0))`, `INDEX(accountId, journalEntryId)` |
| `transaction_categories` | `id (UUID PK)`, `businessId (FK)`, `name`, `kind (INCOME/EXPENSE/TRANSFER/EQUITY/LOAN/ASSET)`, `defaultAccountId (FK)`, `isSystem (bool)`, `isActive (bool)` | `UNIQUE(businessId, kind, name)` |
| `financial_accounts` | `id (UUID PK)`, `businessId (FK)`, `branchId (FK NULLABLE)`, `name`, `accountType (CASH/BANK/MOBILE_MONEY)`, `providerName`, `accountNumberMasked`, `currency (ETB)`, `glAccountId (FK -> accounts)`, `isActive (bool)`, `createdAt`, `updatedAt` | `INDEX(businessId, accountType)` |
| `payment_methods` | `id (UUID PK)`, `businessId (FK)`, `name`, `methodType (CASH/BANK_TRANSFER/TELEBIRR/CBE_BIRR/OTHER)`, `defaultFinancialAccountId (FK)`, `isActive (bool)` | `UNIQUE(businessId, name)` |
| `financial_transactions` | `id (UUID PK)`, `businessId (FK)`, `branchId (FK)`, `referenceNo`, `txType (INCOME/EXPENSE/CAPITAL_CONTRIBUTION/OWNER_WITHDRAWAL/LOAN_RECEIVED/LOAN_REPAYMENT/TRANSFER/ASSET_PURCHASE/LIABILITY_SETTLEMENT)`, `txDate`, `amount (DECIMAL(18,4))`, `taxAmount (DECIMAL(18,4))`, `currency`, `description`, `categoryId (FK)`, `paymentMethodId (FK)`, `financialAccountId (FK)`, `targetFinancialAccountId (FK NULLABLE)`, `customerId (FK NULLABLE)`, `supplierId (FK NULLABLE)`, `documentId (FK NULLABLE)`, `journalEntryId (FK NULLABLE)`, `approvalStatus (DRAFT/PENDING_REVIEW/APPROVED/POSTED/REJECTED/REVERSED)`, `createdByUserId (FK)`, `approvedByUserId (FK)`, `createdAt`, `updatedAt` | `UNIQUE(businessId, referenceNo)`, `INDEX(businessId, branchId, txDate)`, `INDEX(businessId, approvalStatus)` |
| `account_reconciliations` | `id (UUID PK)`, `businessId (FK)`, `financialAccountId (FK)`, `statementDate`, `statementClosingBalance (DECIMAL(18,4))`, `ledgerBalance (DECIMAL(18,4))`, `difference (DECIMAL(18,4))`, `status (IN_PROGRESS/COMPLETED)`, `reconciledByUserId (FK)`, `completedAt`, `createdAt` | `INDEX(financialAccountId, statementDate)` |

---

### 2.3 Customers, Suppliers, Sales & Purchases

| Table | Key Columns | Constraints & Indexes |
|---|---|---|
| `customers` | `id (UUID PK)`, `businessId (FK)`, `branchId (FK NULLABLE)`, `code`, `name`, `phone`, `email`, `tinNumber`, `address`, `creditLimit (DECIMAL(18,4))`, `paymentTermsDays (int)`, `isActive`, `createdAt`, `updatedAt`, `deletedAt` | `UNIQUE(businessId, code)`, `INDEX(businessId, name)` |
| `suppliers` | `id (UUID PK)`, `businessId (FK)`, `code`, `name`, `phone`, `email`, `tinNumber`, `address`, `paymentTermsDays (int)`, `isActive`, `createdAt`, `updatedAt`, `deletedAt` | `UNIQUE(businessId, code)`, `INDEX(businessId, name)` |
| `sales` | `id (UUID PK)`, `businessId (FK)`, `branchId (FK)`, `saleNumber`, `saleDate`, `customerId (FK NULLABLE)`, `paymentType (CASH/CREDIT/MIXED)`, `paymentMethodId (FK NULLABLE)`, `financialAccountId (FK NULLABLE)`, `subtotal (DECIMAL(18,4))`, `discountAmount (DECIMAL(18,4))`, `taxAmount (DECIMAL(18,4))`, `totalAmount (DECIMAL(18,4))`, `paidAmount (DECIMAL(18,4))`, `dueDate`, `status (DRAFT/POSTED/VOIDED)`, `journalEntryId (FK NULLABLE)`, `createdByUserId`, `createdAt` | `UNIQUE(businessId, saleNumber)`, `INDEX(businessId, branchId, saleDate)` |
| `sale_items` | `id (UUID PK)`, `saleId (FK)`, `productId (FK)`, `description`, `quantity (DECIMAL(18,6))`, `unitPrice (DECIMAL(18,4))`, `taxRate (DECIMAL(8,4))`, `taxAmount (DECIMAL(18,4))`, `lineTotal (DECIMAL(18,4))`, `cogsAmount (DECIMAL(18,4))` | `INDEX(saleId)`, `INDEX(productId)` |
| `purchases` | `id (UUID PK)`, `businessId (FK)`, `branchId (FK)`, `purchaseNumber`, `purchaseDate`, `supplierId (FK NULLABLE)`, `paymentType (CASH/CREDIT/MIXED)`, `paymentMethodId (FK NULLABLE)`, `financialAccountId (FK NULLABLE)`, `subtotal (DECIMAL(18,4))`, `taxAmount (DECIMAL(18,4))`, `withholdingAmount (DECIMAL(18,4))`, `totalAmount (DECIMAL(18,4))`, `paidAmount (DECIMAL(18,4))`, `dueDate`, `status (DRAFT/POSTED/VOIDED)`, `documentId (FK NULLABLE)`, `journalEntryId (FK NULLABLE)`, `createdByUserId`, `createdAt` | `UNIQUE(businessId, purchaseNumber)`, `INDEX(businessId, branchId, purchaseDate)` |
| `purchase_items` | `id (UUID PK)`, `purchaseId (FK)`, `productId (FK)`, `description`, `quantity (DECIMAL(18,6))`, `unitCost (DECIMAL(18,6))`, `taxAmount (DECIMAL(18,4))`, `lineTotal (DECIMAL(18,4))` | `INDEX(purchaseId)`, `INDEX(productId)` |
| `invoices` | `id (UUID PK)`, `businessId (FK)`, `branchId (FK)`, `invoiceType (RECEIVABLE/PAYABLE)`, `invoiceNumber`, `customerId (FK NULLABLE)`, `supplierId (FK NULLABLE)`, `saleId (FK NULLABLE)`, `purchaseId (FK NULLABLE)`, `issueDate`, `dueDate`, `totalAmount (DECIMAL(18,4))`, `paidAmount (DECIMAL(18,4))`, `balanceDue (DECIMAL(18,4))`, `status (OPEN/PARTIAL/PAID/OVERDUE/VOID)` | `UNIQUE(businessId, invoiceType, invoiceNumber)`, `INDEX(businessId, status, dueDate)` |
| `customer_payments` | `id (UUID PK)`, `businessId (FK)`, `branchId (FK)`, `customerId (FK)`, `invoiceId (FK NULLABLE)`, `paymentDate`, `amount (DECIMAL(18,4))`, `paymentMethodId (FK)`, `financialAccountId (FK)`, `referenceNo`, `journalEntryId (FK)`, `createdByUserId`, `createdAt` | `INDEX(businessId, customerId, paymentDate)` |
| `supplier_payments` | `id (UUID PK)`, `businessId (FK)`, `branchId (FK)`, `supplierId (FK)`, `invoiceId (FK NULLABLE)`, `paymentDate`, `amount (DECIMAL(18,4))`, `paymentMethodId (FK)`, `financialAccountId (FK)`, `referenceNo`, `journalEntryId (FK)`, `createdByUserId`, `createdAt` | `INDEX(businessId, supplierId, paymentDate)` |

---

### 2.4 Inventory & FIFO Costing

| Table | Key Columns | Constraints & Indexes |
|---|---|---|
| `product_categories` | `id (UUID PK)`, `businessId (FK)`, `name`, `parentId (self FK)`, `createdAt` | `UNIQUE(businessId, name)` |
| `products` | `id (UUID PK)`, `businessId (FK)`, `categoryId (FK NULLABLE)`, `name`, `sku`, `barcode`, `description`, `unit (pcs/kg/L/box)`, `defaultPurchaseCost (DECIMAL(18,6))`, `sellingPrice (DECIMAL(18,4))`, `minStockLevel (DECIMAL(18,6))`, `defaultSupplierId (FK NULLABLE)`, `trackInventory (bool)`, `isTaxable (bool)`, `status (ACTIVE/INACTIVE)`, `createdAt`, `updatedAt`, `deletedAt` | `UNIQUE(businessId, sku)`, `INDEX(businessId, barcode)` |
| `inventory_balances` | `id (UUID PK)`, `businessId (FK)`, `branchId (FK)`, `productId (FK)`, `quantityOnHand (DECIMAL(18,6))`, `totalValue (DECIMAL(18,4))`, `updatedAt` | `UNIQUE(branchId, productId)` |
| `inventory_cost_layers` | `id (UUID PK)`, `businessId (FK)`, `branchId (FK)`, `productId (FK)`, `receivedAt`, `sourceType`, `sourceId`, `initialQty (DECIMAL(18,6))`, `remainingQty (DECIMAL(18,6))`, `unitCost (DECIMAL(18,6))`, `createdAt` | `INDEX(branchId, productId, receivedAt)` (FIFO consumption order) |
| `inventory_movements` | `id (UUID PK)`, `businessId (FK)`, `branchId (FK)`, `productId (FK)`, `movementType (PURCHASE_IN/SALE_OUT/ADJUSTMENT_IN/ADJUSTMENT_OUT/TRANSFER_OUT/TRANSFER_IN/RETURN_IN/RETURN_OUT/DAMAGE_OUT)`, `quantity (DECIMAL(18,6))`, `unitCost (DECIMAL(18,6))`, `totalCost (DECIMAL(18,4))`, `referenceType`, `referenceId`, `journalEntryId (FK NULLABLE)`, `movementDate`, `createdByUserId`, `createdAt` | `INDEX(businessId, branchId, productId, movementDate)` |
| `stock_adjustments` | `id (UUID PK)`, `businessId (FK)`, `branchId (FK)`, `productId (FK)`, `adjustmentType (COUNT_GAIN/COUNT_LOSS/DAMAGED/EXPIRED/OPENING)`, `quantityDelta (DECIMAL(18,6))`, `unitCost (DECIMAL(18,6))`, `reason`, `status (DRAFT/POSTED)`, `journalEntryId (FK NULLABLE)`, `createdByUserId`, `createdAt` | `INDEX(businessId, branchId)` |
| `stock_transfers` | `id (UUID PK)`, `businessId (FK)`, `fromBranchId (FK)`, `toBranchId (FK)`, `transferNumber`, `transferDate`, `status (DRAFT/IN_TRANSIT/COMPLETED/CANCELLED)`, `notes`, `journalEntryId (FK NULLABLE)`, `createdByUserId`, `createdAt` | `UNIQUE(businessId, transferNumber)` |
| `stock_transfer_items` | `id (UUID PK)`, `transferId (FK)`, `productId (FK)`, `quantity (DECIMAL(18,6))`, `totalCost (DECIMAL(18,4))` | `INDEX(transferId)` |

---

### 2.5 Documents & AI Receipt Intelligence

| Table | Key Columns | Constraints & Indexes |
|---|---|---|
| `documents` | `id (UUID PK)`, `businessId (FK)`, `branchId (FK)`, `uploadedByUserId (FK)`, `originalFilename`, `mimeType`, `fileSizeBytes`, `sha256Hash`, `storageKey`, `documentType (RECEIPT/INVOICE/STATEMENT/OTHER)`, `ocrStatus (PENDING/PROCESSING/EXTRACTED/REVIEWED/POSTED/FAILED)`, `createdAt`, `updatedAt` | `INDEX(businessId, sha256Hash)`, `INDEX(businessId, ocrStatus)` |
| `document_extractions` | `id (UUID PK)`, `documentId (FK)`, `modelVersion`, `merchantName`, `receiptNumber`, `receiptDate`, `currency`, `subtotal (DECIMAL(18,4))`, `taxAmount (DECIMAL(18,4))`, `totalAmount (DECIMAL(18,4))`, `paymentMethodHint`, `suggestedCategoryId (FK NULLABLE)`, `overallConfidence (DECIMAL(5,4))`, `fieldConfidences (JSONB)`, `rawOcrText`, `rawStructuredJson (JSONB)`, `duplicateCandidateDocumentId (FK NULLABLE)`, `userCorrectionsJson (JSONB)`, `confirmedByUserId (FK NULLABLE)`, `confirmedAt`, `createdAt` | `INDEX(documentId)` |
| `receipt_items` | `id (UUID PK)`, `extractionId (FK)`, `lineNo (int)`, `description`, `quantity (DECIMAL(18,6))`, `unitPrice (DECIMAL(18,4))`, `lineTotal (DECIMAL(18,4))`, `confidence (DECIMAL(5,4))`, `matchedProductId (FK NULLABLE)` | `INDEX(extractionId)` |
| `document_processing_logs` | `id (UUID PK)`, `documentId (FK)`, `stage`, `status`, `durationMs`, `errorMessage`, `metadata (JSONB)`, `createdAt` | `INDEX(documentId, createdAt)` |

---

### 2.6 AI Assistant, Forecasting & BI

| Table | Key Columns | Constraints & Indexes |
|---|---|---|
| `ai_conversations` | `id (UUID PK)`, `businessId (FK)`, `userId (FK)`, `branchId (FK NULLABLE)`, `title`, `createdAt`, `updatedAt`, `deletedAt` | `INDEX(businessId, userId, updatedAt)` |
| `ai_messages` | `id (UUID PK)`, `conversationId (FK)`, `role (USER/ASSISTANT/TOOL)`, `content`, `toolCallsJson (JSONB)`, `citationsJson (JSONB)`, `feedback (UP/DOWN/NULL)`, `feedbackNote`, `createdAt` | `INDEX(conversationId, createdAt)` |
| `ai_analysis_logs` | `id (UUID PK)`, `businessId (FK)`, `userId (FK)`, `conversationId (FK NULLABLE)`, `toolName`, `toolArgsJson (JSONB)`, `executionMs`, `status`, `createdAt` | `INDEX(businessId, createdAt)` |
| `ai_model_versions` | `id (UUID PK)`, `modelName`, `taskType (SALES_FORECAST/CASHFLOW_FORECAST/ANOMALY_DETECTION/OCR_EXTRACTOR)`, `version`, `algorithm`, `metricsJson (JSONB)`, `trainedAt`, `isActive (bool)` | `UNIQUE(modelName, version)` |
| `forecasts` | `id (UUID PK)`, `businessId (FK)`, `branchId (FK NULLABLE)`, `modelVersionId (FK)`, `forecastType (SALES/CASH_FLOW/PRODUCT_DEMAND)`, `targetEntityId (UUID NULLABLE)`, `horizonDays (int)`, `generatedAt`, `pointsJson (JSONB — date, predicted, lowerBound, upperBound)`, `assumptionsText` | `INDEX(businessId, forecastType, generatedAt)` |
| `business_insights` | `id (UUID PK)`, `businessId (FK)`, `branchId (FK NULLABLE)`, `insightType`, `severity (INFO/POSITIVE/WARNING/CRITICAL)`, `title`, `summary`, `supportingRoute`, `supportingParamsJson (JSONB)`, `metricValue`, `generatedAt`, `dismissedAt` | `INDEX(businessId, severity, generatedAt)` |
| `anomaly_alerts` | `id (UUID PK)`, `businessId (FK)`, `branchId (FK NULLABLE)`, `modelVersionId (FK)`, `entityType`, `entityId`, `anomalyScore (DECIMAL(6,4))`, `expectedRangeJson (JSONB)`, `actualValue (DECIMAL(18,4))`, `explanation`, `status (OPEN/ACKNOWLEDGED/RESOLVED/FALSE_POSITIVE)`, `detectedAt` | `INDEX(businessId, status, detectedAt)` |

---

### 2.7 Platform, Tax, Settings & Audit

| Table | Key Columns | Constraints & Indexes |
|---|---|---|
| `tax_configurations` | `id (UUID PK)`, `businessId (FK)`, `name`, `taxType (VAT/WITHHOLDING/TOT/CUSTOM)`, `ratePercent (DECIMAL(6,4))`, `isInclusiveDefault (bool)`, `effectiveFrom`, `effectiveTo`, `appliesToBusinessType`, `glPayableAccountId (FK)`, `glReceivableAccountId (FK NULLABLE)`, `isActive (bool)` | `INDEX(businessId, taxType, effectiveFrom)` |
| `business_settings` | `businessId (PK/FK)`, `defaultLocale (en/am/om)`, `dateFormat`, `calendarDisplay (GREGORIAN/ETHIOPIAN_DUAL)`, `inventoryCostingMethod (FIFO)`, `requireTxApproval (bool)`, `approvalThreshold (DECIMAL(18,4))`, `lowStockDefaultThreshold (DECIMAL(18,6))`, `updatedAt` | `PK(businessId)` |
| `subscriptions` | `id (UUID PK)`, `businessId (FK)`, `planCode (FREE/STARTER/GROWTH/ENTERPRISE)`, `status (TRIAL/ACTIVE/PAST_DUE/CANCELLED)`, `currentPeriodStart`, `currentPeriodEnd`, `maxBranches`, `maxUsers`, `updatedAt` | `UNIQUE(businessId)` |
| `notifications` | `id (UUID PK)`, `businessId (FK)`, `userId (FK)`, `category`, `title`, `message`, `linkUrl`, `isRead (bool)`, `readAt`, `createdAt` | `INDEX(userId, isRead, createdAt)` |
| `notification_preferences` | `userId (PK/FK)`, `inAppEnabled`, `emailEnabled`, `smsEnabled`, `lowStockAlert`, `overdueInvoiceAlert`, `anomalyAlert` | `PK(userId)` |
| `audit_logs` | `id (UUID PK)`, `businessId (FK NULLABLE)`, `actorUserId (FK NULLABLE)`, `supportGrantId (FK NULLABLE)`, `action`, `entityType`, `entityId`, `beforeJson (JSONB)`, `afterJson (JSONB)`, `ipAddress`, `userAgent`, `createdAt` | `INDEX(businessId, createdAt)`, `INDEX(entityType, entityId)` |
| `idempotency_keys` | `id (UUID PK)`, `businessId (FK)`, `key`, `endpoint`, `requestHash`, `responseStatus`, `responseBody (JSONB)`, `expiresAt`, `createdAt` | `UNIQUE(businessId, endpoint, key)` |
