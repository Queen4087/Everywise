-- CreateEnum
CREATE TYPE "TransactionCategoryKind" AS ENUM ('INCOME', 'EXPENSE', 'TRANSFER', 'EQUITY', 'LOAN', 'ASSET', 'LIABILITY');

-- CreateEnum
CREATE TYPE "FinancialAccountType" AS ENUM ('CASH', 'BANK', 'MOBILE_MONEY');

-- CreateEnum
CREATE TYPE "PaymentMethodType" AS ENUM ('CASH', 'BANK_TRANSFER', 'TELEBIRR', 'CBE_BIRR', 'OTHER');

-- CreateEnum
CREATE TYPE "FinancialTransactionType" AS ENUM ('INCOME', 'EXPENSE', 'CAPITAL_CONTRIBUTION', 'OWNER_WITHDRAWAL', 'LOAN_RECEIVED', 'LOAN_REPAYMENT', 'TRANSFER', 'ASSET_PURCHASE', 'LIABILITY_SETTLEMENT');

-- CreateEnum
CREATE TYPE "TransactionApprovalStatus" AS ENUM ('DRAFT', 'PENDING_REVIEW', 'APPROVED', 'POSTED', 'REJECTED', 'REVERSED');

-- CreateEnum
CREATE TYPE "ReconciliationStatus" AS ENUM ('IN_PROGRESS', 'COMPLETED');

-- CreateTable
CREATE TABLE "transaction_categories" (
    "id" UUID NOT NULL,
    "business_id" UUID NOT NULL,
    "name" VARCHAR(100) NOT NULL,
    "kind" "TransactionCategoryKind" NOT NULL,
    "default_account_id" UUID NOT NULL,
    "is_system" BOOLEAN NOT NULL DEFAULT false,
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "transaction_categories_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "financial_accounts" (
    "id" UUID NOT NULL,
    "business_id" UUID NOT NULL,
    "branch_id" UUID,
    "name" VARCHAR(120) NOT NULL,
    "account_type" "FinancialAccountType" NOT NULL,
    "provider_name" VARCHAR(80),
    "account_number_masked" VARCHAR(40),
    "currency" VARCHAR(8) NOT NULL DEFAULT 'ETB',
    "gl_account_id" UUID NOT NULL,
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "financial_accounts_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "payment_methods" (
    "id" UUID NOT NULL,
    "business_id" UUID NOT NULL,
    "name" VARCHAR(80) NOT NULL,
    "method_type" "PaymentMethodType" NOT NULL,
    "default_financial_account_id" UUID,
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "payment_methods_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "financial_transactions" (
    "id" UUID NOT NULL,
    "business_id" UUID NOT NULL,
    "branch_id" UUID NOT NULL,
    "reference_no" VARCHAR(40) NOT NULL,
    "tx_type" "FinancialTransactionType" NOT NULL,
    "tx_date" DATE NOT NULL,
    "amount" DECIMAL(18,4) NOT NULL,
    "tax_amount" DECIMAL(18,4) NOT NULL DEFAULT 0,
    "interest_amount" DECIMAL(18,4) NOT NULL DEFAULT 0,
    "currency" VARCHAR(8) NOT NULL DEFAULT 'ETB',
    "description" VARCHAR(500) NOT NULL,
    "counterparty_name" VARCHAR(140),
    "category_id" UUID,
    "payment_method_id" UUID,
    "financial_account_id" UUID NOT NULL,
    "target_financial_account_id" UUID,
    "journal_entry_id" UUID,
    "approval_status" "TransactionApprovalStatus" NOT NULL DEFAULT 'DRAFT',
    "rejection_reason" VARCHAR(255),
    "created_by_user_id" UUID NOT NULL,
    "approved_by_user_id" UUID,
    "posted_by_user_id" UUID,
    "posted_at" TIMESTAMP(3),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "financial_transactions_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "financial_transactions_amount_check" CHECK ("amount" > 0),
    CONSTRAINT "financial_transactions_tax_check" CHECK ("tax_amount" >= 0 AND "tax_amount" < "amount"),
    CONSTRAINT "financial_transactions_interest_check" CHECK ("interest_amount" >= 0 AND "interest_amount" < "amount"),
    CONSTRAINT "financial_transactions_transfer_distinct_check" CHECK ("target_financial_account_id" IS NULL OR "target_financial_account_id" <> "financial_account_id")
);

-- CreateTable
CREATE TABLE "account_reconciliations" (
    "id" UUID NOT NULL,
    "business_id" UUID NOT NULL,
    "financial_account_id" UUID NOT NULL,
    "statement_date" DATE NOT NULL,
    "statement_closing_balance" DECIMAL(18,4) NOT NULL,
    "ledger_balance" DECIMAL(18,4) NOT NULL,
    "difference" DECIMAL(18,4) NOT NULL,
    "notes" VARCHAR(500),
    "status" "ReconciliationStatus" NOT NULL DEFAULT 'IN_PROGRESS',
    "reconciled_by_user_id" UUID NOT NULL,
    "completed_at" TIMESTAMP(3),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "account_reconciliations_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "transaction_categories_business_id_kind_is_active_idx" ON "transaction_categories"("business_id", "kind", "is_active");
CREATE UNIQUE INDEX "transaction_categories_business_id_kind_name_key" ON "transaction_categories"("business_id", "kind", "name");

CREATE INDEX "financial_accounts_business_id_account_type_is_active_idx" ON "financial_accounts"("business_id", "account_type", "is_active");

CREATE UNIQUE INDEX "payment_methods_business_id_name_key" ON "payment_methods"("business_id", "name");

CREATE UNIQUE INDEX "financial_transactions_journal_entry_id_key" ON "financial_transactions"("journal_entry_id");
CREATE INDEX "financial_transactions_business_id_branch_id_tx_date_idx" ON "financial_transactions"("business_id", "branch_id", "tx_date");
CREATE INDEX "financial_transactions_business_id_approval_status_idx" ON "financial_transactions"("business_id", "approval_status");
CREATE INDEX "financial_transactions_business_id_tx_type_tx_date_idx" ON "financial_transactions"("business_id", "tx_type", "tx_date");
CREATE UNIQUE INDEX "financial_transactions_business_id_reference_no_key" ON "financial_transactions"("business_id", "reference_no");

CREATE INDEX "account_reconciliations_financial_account_id_statement_date_idx" ON "account_reconciliations"("financial_account_id", "statement_date");
CREATE INDEX "account_reconciliations_business_id_status_idx" ON "account_reconciliations"("business_id", "status");

-- AddForeignKey
ALTER TABLE "transaction_categories" ADD CONSTRAINT "transaction_categories_business_id_fkey" FOREIGN KEY ("business_id") REFERENCES "businesses"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "transaction_categories" ADD CONSTRAINT "transaction_categories_default_account_id_fkey" FOREIGN KEY ("default_account_id") REFERENCES "accounts"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "financial_accounts" ADD CONSTRAINT "financial_accounts_business_id_fkey" FOREIGN KEY ("business_id") REFERENCES "businesses"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "financial_accounts" ADD CONSTRAINT "financial_accounts_branch_id_fkey" FOREIGN KEY ("branch_id") REFERENCES "branches"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "financial_accounts" ADD CONSTRAINT "financial_accounts_gl_account_id_fkey" FOREIGN KEY ("gl_account_id") REFERENCES "accounts"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "payment_methods" ADD CONSTRAINT "payment_methods_business_id_fkey" FOREIGN KEY ("business_id") REFERENCES "businesses"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "payment_methods" ADD CONSTRAINT "payment_methods_default_financial_account_id_fkey" FOREIGN KEY ("default_financial_account_id") REFERENCES "financial_accounts"("id") ON DELETE SET NULL ON UPDATE CASCADE;

ALTER TABLE "financial_transactions" ADD CONSTRAINT "financial_transactions_business_id_fkey" FOREIGN KEY ("business_id") REFERENCES "businesses"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "financial_transactions" ADD CONSTRAINT "financial_transactions_branch_id_fkey" FOREIGN KEY ("branch_id") REFERENCES "branches"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "financial_transactions" ADD CONSTRAINT "financial_transactions_category_id_fkey" FOREIGN KEY ("category_id") REFERENCES "transaction_categories"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "financial_transactions" ADD CONSTRAINT "financial_transactions_payment_method_id_fkey" FOREIGN KEY ("payment_method_id") REFERENCES "payment_methods"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "financial_transactions" ADD CONSTRAINT "financial_transactions_financial_account_id_fkey" FOREIGN KEY ("financial_account_id") REFERENCES "financial_accounts"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "financial_transactions" ADD CONSTRAINT "financial_transactions_target_financial_account_id_fkey" FOREIGN KEY ("target_financial_account_id") REFERENCES "financial_accounts"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "financial_transactions" ADD CONSTRAINT "financial_transactions_journal_entry_id_fkey" FOREIGN KEY ("journal_entry_id") REFERENCES "journal_entries"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "financial_transactions" ADD CONSTRAINT "financial_transactions_created_by_user_id_fkey" FOREIGN KEY ("created_by_user_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "financial_transactions" ADD CONSTRAINT "financial_transactions_approved_by_user_id_fkey" FOREIGN KEY ("approved_by_user_id") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "financial_transactions" ADD CONSTRAINT "financial_transactions_posted_by_user_id_fkey" FOREIGN KEY ("posted_by_user_id") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

ALTER TABLE "account_reconciliations" ADD CONSTRAINT "account_reconciliations_business_id_fkey" FOREIGN KEY ("business_id") REFERENCES "businesses"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "account_reconciliations" ADD CONSTRAINT "account_reconciliations_financial_account_id_fkey" FOREIGN KEY ("financial_account_id") REFERENCES "financial_accounts"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "account_reconciliations" ADD CONSTRAINT "account_reconciliations_reconciled_by_user_id_fkey" FOREIGN KEY ("reconciled_by_user_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
