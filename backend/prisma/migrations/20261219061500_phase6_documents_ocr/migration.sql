-- CreateEnum
CREATE TYPE "DocumentType" AS ENUM ('RECEIPT', 'INVOICE', 'STATEMENT', 'OTHER');

-- CreateEnum
CREATE TYPE "DocumentOcrStatus" AS ENUM ('PENDING', 'PROCESSING', 'EXTRACTED', 'REVIEWED', 'POSTED', 'FAILED');

-- CreateTable
CREATE TABLE "documents" (
    "id" UUID NOT NULL,
    "business_id" UUID NOT NULL,
    "branch_id" UUID NOT NULL,
    "uploaded_by_user_id" UUID NOT NULL,
    "original_filename" VARCHAR(255) NOT NULL,
    "mime_type" VARCHAR(64) NOT NULL,
    "file_size_bytes" INTEGER NOT NULL,
    "sha256_hash" VARCHAR(64) NOT NULL,
    "storage_key" VARCHAR(255) NOT NULL,
    "document_type" "DocumentType" NOT NULL DEFAULT 'RECEIPT',
    "ocr_status" "DocumentOcrStatus" NOT NULL DEFAULT 'PENDING',
    "linked_transaction_id" UUID,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "documents_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "documents_file_size_check" CHECK ("file_size_bytes" > 0 AND "file_size_bytes" <= 10485760)
);

-- CreateTable
CREATE TABLE "document_extractions" (
    "id" UUID NOT NULL,
    "document_id" UUID NOT NULL,
    "model_version" VARCHAR(64) NOT NULL,
    "merchant_name" VARCHAR(180),
    "receipt_number" VARCHAR(80),
    "receipt_date" DATE,
    "currency" VARCHAR(8) NOT NULL DEFAULT 'ETB',
    "subtotal" DECIMAL(18,4),
    "tax_amount" DECIMAL(18,4),
    "total_amount" DECIMAL(18,4),
    "payment_method_hint" VARCHAR(40),
    "suggested_category_id" UUID,
    "overall_confidence" DECIMAL(5,4) NOT NULL DEFAULT 0,
    "field_confidences" JSONB NOT NULL,
    "math_consistent" BOOLEAN NOT NULL DEFAULT true,
    "consistency_note" VARCHAR(500),
    "raw_ocr_text" TEXT,
    "raw_structured_json" JSONB,
    "duplicate_candidate_document_id" UUID,
    "user_corrections_json" JSONB,
    "confirmed_by_user_id" UUID,
    "confirmed_at" TIMESTAMP(3),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "document_extractions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "receipt_items" (
    "id" UUID NOT NULL,
    "extraction_id" UUID NOT NULL,
    "line_no" INTEGER NOT NULL,
    "description" VARCHAR(255) NOT NULL,
    "quantity" DECIMAL(18,6) NOT NULL DEFAULT 1,
    "unit_price" DECIMAL(18,4),
    "line_total" DECIMAL(18,4) NOT NULL,
    "confidence" DECIMAL(5,4) NOT NULL DEFAULT 0,

    CONSTRAINT "receipt_items_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "document_processing_logs" (
    "id" UUID NOT NULL,
    "document_id" UUID NOT NULL,
    "stage" VARCHAR(48) NOT NULL,
    "status" VARCHAR(32) NOT NULL,
    "duration_ms" INTEGER NOT NULL DEFAULT 0,
    "error_message" VARCHAR(500),
    "metadata" JSONB,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "document_processing_logs_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "documents_business_id_sha256_hash_idx" ON "documents"("business_id", "sha256_hash");
CREATE INDEX "documents_business_id_ocr_status_idx" ON "documents"("business_id", "ocr_status");
CREATE UNIQUE INDEX "document_extractions_document_id_key" ON "document_extractions"("document_id");
CREATE INDEX "receipt_items_extraction_id_idx" ON "receipt_items"("extraction_id");
CREATE INDEX "document_processing_logs_document_id_created_at_idx" ON "document_processing_logs"("document_id", "created_at");

-- AddForeignKey
ALTER TABLE "documents" ADD CONSTRAINT "documents_business_id_fkey" FOREIGN KEY ("business_id") REFERENCES "businesses"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "documents" ADD CONSTRAINT "documents_branch_id_fkey" FOREIGN KEY ("branch_id") REFERENCES "branches"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "documents" ADD CONSTRAINT "documents_uploaded_by_user_id_fkey" FOREIGN KEY ("uploaded_by_user_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "document_extractions" ADD CONSTRAINT "document_extractions_document_id_fkey" FOREIGN KEY ("document_id") REFERENCES "documents"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "document_extractions" ADD CONSTRAINT "document_extractions_confirmed_by_user_id_fkey" FOREIGN KEY ("confirmed_by_user_id") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "receipt_items" ADD CONSTRAINT "receipt_items_extraction_id_fkey" FOREIGN KEY ("extraction_id") REFERENCES "document_extractions"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "document_processing_logs" ADD CONSTRAINT "document_processing_logs_document_id_fkey" FOREIGN KEY ("document_id") REFERENCES "documents"("id") ON DELETE CASCADE ON UPDATE CASCADE;
