-- CreateEnum
CREATE TYPE "AccountType" AS ENUM ('ASSET', 'LIABILITY', 'EQUITY', 'REVENUE', 'EXPENSE');

-- CreateEnum
CREATE TYPE "NormalBalance" AS ENUM ('DEBIT', 'CREDIT');

-- CreateEnum
CREATE TYPE "AccountingPeriodStatus" AS ENUM ('OPEN', 'CLOSED', 'LOCKED');

-- CreateEnum
CREATE TYPE "JournalEntryStatus" AS ENUM ('DRAFT', 'POSTED', 'REVERSED');

-- CreateEnum
CREATE TYPE "JournalSourceType" AS ENUM ('MANUAL', 'OPENING_BALANCE', 'TRANSACTION', 'SALE', 'PURCHASE', 'PAYMENT', 'INVENTORY_ADJUSTMENT', 'STOCK_TRANSFER', 'REVERSAL', 'CLOSING');

-- CreateTable
CREATE TABLE "accounts" (
    "id" UUID NOT NULL,
    "business_id" UUID NOT NULL,
    "code" VARCHAR(24) NOT NULL,
    "name" VARCHAR(140) NOT NULL,
    "type" "AccountType" NOT NULL,
    "sub_type" VARCHAR(48),
    "normal_balance" "NormalBalance" NOT NULL,
    "parent_id" UUID,
    "description" VARCHAR(255),
    "is_system" BOOLEAN NOT NULL DEFAULT false,
    "is_control_account" BOOLEAN NOT NULL DEFAULT false,
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "accounts_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "accounting_periods" (
    "id" UUID NOT NULL,
    "business_id" UUID NOT NULL,
    "name" VARCHAR(80) NOT NULL,
    "start_date" DATE NOT NULL,
    "end_date" DATE NOT NULL,
    "status" "AccountingPeriodStatus" NOT NULL DEFAULT 'OPEN',
    "closed_by_user_id" UUID,
    "closed_at" TIMESTAMP(3),
    "reopened_by_user_id" UUID,
    "reopened_at" TIMESTAMP(3),
    "reopen_reason" VARCHAR(255),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "accounting_periods_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "accounting_periods_date_range_check" CHECK ("start_date" <= "end_date")
);

-- CreateTable
CREATE TABLE "journal_entries" (
    "id" UUID NOT NULL,
    "business_id" UUID NOT NULL,
    "branch_id" UUID NOT NULL,
    "period_id" UUID NOT NULL,
    "entry_number" VARCHAR(40) NOT NULL,
    "entry_date" DATE NOT NULL,
    "description" VARCHAR(500) NOT NULL,
    "source_type" "JournalSourceType" NOT NULL DEFAULT 'MANUAL',
    "source_id" VARCHAR(64),
    "status" "JournalEntryStatus" NOT NULL DEFAULT 'DRAFT',
    "is_adjusting" BOOLEAN NOT NULL DEFAULT false,
    "reverses_entry_id" UUID,
    "reversed_by_entry_id" UUID,
    "reversal_reason" VARCHAR(255),
    "created_by_user_id" UUID NOT NULL,
    "posted_by_user_id" UUID,
    "posted_at" TIMESTAMP(3),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "journal_entries_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "journal_entry_lines" (
    "id" UUID NOT NULL,
    "journal_entry_id" UUID NOT NULL,
    "account_id" UUID NOT NULL,
    "branch_id" UUID NOT NULL,
    "line_number" INTEGER NOT NULL,
    "debit_amount" DECIMAL(18,4) NOT NULL DEFAULT 0,
    "credit_amount" DECIMAL(18,4) NOT NULL DEFAULT 0,
    "description" VARCHAR(255),
    "party_type" VARCHAR(32),
    "party_id" UUID,

    CONSTRAINT "journal_entry_lines_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "journal_entry_lines_non_negative_check" CHECK ("debit_amount" >= 0 AND "credit_amount" >= 0),
    CONSTRAINT "journal_entry_lines_xor_polarity_check" CHECK (("debit_amount" > 0 AND "credit_amount" = 0) OR ("credit_amount" > 0 AND "debit_amount" = 0))
);

-- CreateIndex
CREATE INDEX "accounts_business_id_type_idx" ON "accounts"("business_id", "type");

-- CreateIndex
CREATE INDEX "accounts_business_id_is_active_idx" ON "accounts"("business_id", "is_active");

-- CreateIndex
CREATE UNIQUE INDEX "accounts_business_id_code_key" ON "accounts"("business_id", "code");

-- CreateIndex
CREATE INDEX "accounting_periods_business_id_status_start_date_end_date_idx" ON "accounting_periods"("business_id", "status", "start_date", "end_date");

-- CreateIndex
CREATE UNIQUE INDEX "accounting_periods_business_id_start_date_end_date_key" ON "accounting_periods"("business_id", "start_date", "end_date");

-- CreateIndex
CREATE UNIQUE INDEX "journal_entries_reverses_entry_id_key" ON "journal_entries"("reverses_entry_id");

-- CreateIndex
CREATE UNIQUE INDEX "journal_entries_reversed_by_entry_id_key" ON "journal_entries"("reversed_by_entry_id");

-- CreateIndex
CREATE INDEX "journal_entries_business_id_entry_date_idx" ON "journal_entries"("business_id", "entry_date");

-- CreateIndex
CREATE INDEX "journal_entries_business_id_status_entry_date_idx" ON "journal_entries"("business_id", "status", "entry_date");

-- CreateIndex
CREATE INDEX "journal_entries_source_type_source_id_idx" ON "journal_entries"("source_type", "source_id");

-- CreateIndex
CREATE UNIQUE INDEX "journal_entries_business_id_entry_number_key" ON "journal_entries"("business_id", "entry_number");

-- CreateIndex
CREATE INDEX "journal_entry_lines_account_id_journal_entry_id_idx" ON "journal_entry_lines"("account_id", "journal_entry_id");

-- CreateIndex
CREATE INDEX "journal_entry_lines_branch_id_account_id_idx" ON "journal_entry_lines"("branch_id", "account_id");

-- CreateIndex
CREATE UNIQUE INDEX "journal_entry_lines_journal_entry_id_line_number_key" ON "journal_entry_lines"("journal_entry_id", "line_number");

-- AddForeignKey
ALTER TABLE "accounts" ADD CONSTRAINT "accounts_business_id_fkey" FOREIGN KEY ("business_id") REFERENCES "businesses"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "accounts" ADD CONSTRAINT "accounts_parent_id_fkey" FOREIGN KEY ("parent_id") REFERENCES "accounts"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "accounting_periods" ADD CONSTRAINT "accounting_periods_business_id_fkey" FOREIGN KEY ("business_id") REFERENCES "businesses"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "accounting_periods" ADD CONSTRAINT "accounting_periods_closed_by_user_id_fkey" FOREIGN KEY ("closed_by_user_id") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "accounting_periods" ADD CONSTRAINT "accounting_periods_reopened_by_user_id_fkey" FOREIGN KEY ("reopened_by_user_id") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "journal_entries" ADD CONSTRAINT "journal_entries_business_id_fkey" FOREIGN KEY ("business_id") REFERENCES "businesses"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "journal_entries" ADD CONSTRAINT "journal_entries_branch_id_fkey" FOREIGN KEY ("branch_id") REFERENCES "branches"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "journal_entries" ADD CONSTRAINT "journal_entries_period_id_fkey" FOREIGN KEY ("period_id") REFERENCES "accounting_periods"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "journal_entries" ADD CONSTRAINT "journal_entries_reverses_entry_id_fkey" FOREIGN KEY ("reverses_entry_id") REFERENCES "journal_entries"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "journal_entries" ADD CONSTRAINT "journal_entries_reversed_by_entry_id_fkey" FOREIGN KEY ("reversed_by_entry_id") REFERENCES "journal_entries"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "journal_entries" ADD CONSTRAINT "journal_entries_created_by_user_id_fkey" FOREIGN KEY ("created_by_user_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "journal_entries" ADD CONSTRAINT "journal_entries_posted_by_user_id_fkey" FOREIGN KEY ("posted_by_user_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "journal_entry_lines" ADD CONSTRAINT "journal_entry_lines_journal_entry_id_fkey" FOREIGN KEY ("journal_entry_id") REFERENCES "journal_entries"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "journal_entry_lines" ADD CONSTRAINT "journal_entry_lines_account_id_fkey" FOREIGN KEY ("account_id") REFERENCES "accounts"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "journal_entry_lines" ADD CONSTRAINT "journal_entry_lines_branch_id_fkey" FOREIGN KEY ("branch_id") REFERENCES "branches"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- =====================================================================
-- Double-Entry Immutability & Balance Integrity Triggers (PostgreSQL)
-- =====================================================================

-- 1. Prevent mutation or deletion of POSTED / REVERSED journal entries.
--    Only transition allowed on a POSTED entry is stamping reversal metadata
--    (status: POSTED -> REVERSED, reversed_by_entry_id, reversal_reason, updated_at).
CREATE OR REPLACE FUNCTION everwise_prevent_posted_journal_mutation()
RETURNS TRIGGER AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    IF OLD.status IN ('POSTED', 'REVERSED') THEN
      RAISE EXCEPTION 'Immutable journal entry % (%) cannot be deleted. Use reversal instead.', OLD.entry_number, OLD.status
        USING ERRCODE = '23514';
    END IF;
    RETURN OLD;
  END IF;

  IF TG_OP = 'UPDATE' THEN
    IF OLD.status = 'REVERSED' THEN
      RAISE EXCEPTION 'Reversed journal entry % is permanently immutable.', OLD.entry_number
        USING ERRCODE = '23514';
    END IF;

    IF OLD.status = 'POSTED' THEN
      -- Reject any change to core accounting fields
      IF NEW.business_id IS DISTINCT FROM OLD.business_id
         OR NEW.branch_id IS DISTINCT FROM OLD.branch_id
         OR NEW.period_id IS DISTINCT FROM OLD.period_id
         OR NEW.entry_number IS DISTINCT FROM OLD.entry_number
         OR NEW.entry_date IS DISTINCT FROM OLD.entry_date
         OR NEW.description IS DISTINCT FROM OLD.description
         OR NEW.source_type IS DISTINCT FROM OLD.source_type
         OR NEW.source_id IS DISTINCT FROM OLD.source_id
         OR NEW.is_adjusting IS DISTINCT FROM OLD.is_adjusting
         OR NEW.reverses_entry_id IS DISTINCT FROM OLD.reverses_entry_id
         OR NEW.created_by_user_id IS DISTINCT FROM OLD.created_by_user_id
         OR NEW.posted_by_user_id IS DISTINCT FROM OLD.posted_by_user_id
         OR NEW.posted_at IS DISTINCT FROM OLD.posted_at THEN
        RAISE EXCEPTION 'Posted journal entry % cannot be modified. Create a reversal entry instead.', OLD.entry_number
          USING ERRCODE = '23514';
      END IF;

      -- Only permit one-time transition from POSTED to REVERSED with reversal link
      IF NOT (OLD.reversed_by_entry_id IS NULL AND NEW.status = 'REVERSED' AND NEW.reversed_by_entry_id IS NOT NULL) THEN
        RAISE EXCEPTION 'Posted journal entry % only allows a one-time reversal link update.', OLD.entry_number
          USING ERRCODE = '23514';
      END IF;
    END IF;

    RETURN NEW;
  END IF;

  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER trg_journal_entries_immutability
BEFORE UPDATE OR DELETE ON "journal_entries"
FOR EACH ROW
EXECUTE FUNCTION everwise_prevent_posted_journal_mutation();

-- 2. Prevent INSERT, UPDATE, or DELETE of lines belonging to POSTED / REVERSED entries.
CREATE OR REPLACE FUNCTION everwise_prevent_posted_journal_line_mutation()
RETURNS TRIGGER AS $$
DECLARE
  target_entry_id UUID;
  parent_status "JournalEntryStatus";
  parent_number VARCHAR(40);
BEGIN
  IF TG_OP = 'DELETE' THEN
    target_entry_id := OLD.journal_entry_id;
  ELSE
    target_entry_id := NEW.journal_entry_id;
  END IF;

  SELECT status, entry_number INTO parent_status, parent_number
  FROM "journal_entries"
  WHERE id = target_entry_id;

  IF parent_status IN ('POSTED', 'REVERSED') THEN
    RAISE EXCEPTION 'Lines of % journal entry % are immutable.', parent_status, parent_number
      USING ERRCODE = '23514';
  END IF;

  -- Also prevent reassigning a line out of a posted/reversed entry on UPDATE
  IF TG_OP = 'UPDATE' AND OLD.journal_entry_id IS DISTINCT FROM NEW.journal_entry_id THEN
    SELECT status, entry_number INTO parent_status, parent_number
    FROM "journal_entries"
    WHERE id = OLD.journal_entry_id;

    IF parent_status IN ('POSTED', 'REVERSED') THEN
      RAISE EXCEPTION 'Lines of % journal entry % cannot be moved.', parent_status, parent_number
        USING ERRCODE = '23514';
    END IF;
  END IF;

  IF TG_OP = 'DELETE' THEN
    RETURN OLD;
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER trg_journal_entry_lines_immutability
BEFORE INSERT OR UPDATE OR DELETE ON "journal_entry_lines"
FOR EACH ROW
EXECUTE FUNCTION everwise_prevent_posted_journal_line_mutation();

-- 3. Deferred constraint trigger guaranteeing every POSTED journal entry committed
--    to PostgreSQL has >= 2 lines and exact SUM(debit_amount) = SUM(credit_amount) > 0.
CREATE OR REPLACE FUNCTION everwise_enforce_balanced_journal_on_post()
RETURNS TRIGGER AS $$
DECLARE
  line_count INTEGER;
  total_debit NUMERIC(18,4);
  total_credit NUMERIC(18,4);
BEGIN
  IF NEW.status = 'POSTED' THEN
    SELECT COUNT(*), COALESCE(SUM(debit_amount), 0), COALESCE(SUM(credit_amount), 0)
    INTO line_count, total_debit, total_credit
    FROM "journal_entry_lines"
    WHERE journal_entry_id = NEW.id;

    IF line_count < 2 THEN
      RAISE EXCEPTION 'Posted journal entry % must have at least 2 lines (found %).', NEW.entry_number, line_count
        USING ERRCODE = '23514';
    END IF;

    IF total_debit <= 0 OR total_debit <> total_credit THEN
      RAISE EXCEPTION 'Posted journal entry % is unbalanced: debits (%) <> credits (%).', NEW.entry_number, total_debit, total_credit
        USING ERRCODE = '23514';
    END IF;
  END IF;

  RETURN NULL;
END;
$$ LANGUAGE plpgsql;

CREATE CONSTRAINT TRIGGER trg_journal_entries_balanced_post
AFTER INSERT OR UPDATE OF status ON "journal_entries"
DEFERRABLE INITIALLY DEFERRED
FOR EACH ROW
EXECUTE FUNCTION everwise_enforce_balanced_journal_on_post();
