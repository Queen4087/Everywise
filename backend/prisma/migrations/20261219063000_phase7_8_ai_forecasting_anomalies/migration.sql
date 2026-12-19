-- CreateEnum
CREATE TYPE "AiMessageRole" AS ENUM ('USER', 'ASSISTANT', 'TOOL');
CREATE TYPE "AiFeedbackType" AS ENUM ('UP', 'DOWN');
CREATE TYPE "InsightSeverity" AS ENUM ('INFO', 'POSITIVE', 'WARNING', 'CRITICAL');
CREATE TYPE "ForecastType" AS ENUM ('SALES', 'CASH_FLOW', 'PRODUCT_DEMAND');
CREATE TYPE "AnomalyStatus" AS ENUM ('OPEN', 'ACKNOWLEDGED', 'RESOLVED', 'FALSE_POSITIVE');
CREATE TYPE "AiTaskType" AS ENUM ('SALES_FORECAST', 'CASHFLOW_FORECAST', 'ANOMALY_DETECTION', 'OCR_EXTRACTOR');

-- CreateTable
CREATE TABLE "ai_conversations" (
    "id" UUID NOT NULL,
    "business_id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "branch_id" UUID,
    "title" VARCHAR(180) NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,
    "deleted_at" TIMESTAMP(3),
    CONSTRAINT "ai_conversations_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "ai_messages" (
    "id" UUID NOT NULL,
    "conversation_id" UUID NOT NULL,
    "role" "AiMessageRole" NOT NULL,
    "content" TEXT NOT NULL,
    "tool_calls_json" JSONB,
    "citations_json" JSONB,
    "feedback" "AiFeedbackType",
    "feedback_note" VARCHAR(500),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "ai_messages_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "ai_analysis_logs" (
    "id" UUID NOT NULL,
    "business_id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "conversation_id" UUID,
    "tool_name" VARCHAR(80) NOT NULL,
    "tool_args_json" JSONB,
    "execution_ms" INTEGER NOT NULL DEFAULT 0,
    "status" VARCHAR(24) NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "ai_analysis_logs_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "ai_model_versions" (
    "id" UUID NOT NULL,
    "model_name" VARCHAR(80) NOT NULL,
    "task_type" "AiTaskType" NOT NULL,
    "version" VARCHAR(32) NOT NULL,
    "algorithm" VARCHAR(80) NOT NULL,
    "metrics_json" JSONB NOT NULL,
    "trained_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    CONSTRAINT "ai_model_versions_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "forecasts" (
    "id" UUID NOT NULL,
    "business_id" UUID NOT NULL,
    "branch_id" UUID,
    "model_version_id" UUID NOT NULL,
    "forecast_type" "ForecastType" NOT NULL,
    "target_entity_id" UUID,
    "horizon_days" INTEGER NOT NULL,
    "generated_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "points_json" JSONB NOT NULL,
    "assumptions_text" TEXT NOT NULL,
    CONSTRAINT "forecasts_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "business_insights" (
    "id" UUID NOT NULL,
    "business_id" UUID NOT NULL,
    "branch_id" UUID,
    "insight_type" VARCHAR(64) NOT NULL,
    "severity" "InsightSeverity" NOT NULL DEFAULT 'INFO',
    "title" VARCHAR(160) NOT NULL,
    "summary" TEXT NOT NULL,
    "supporting_route" VARCHAR(120),
    "supporting_params_json" JSONB,
    "metric_value" VARCHAR(64),
    "generated_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "dismissed_at" TIMESTAMP(3),
    CONSTRAINT "business_insights_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "anomaly_alerts" (
    "id" UUID NOT NULL,
    "business_id" UUID NOT NULL,
    "branch_id" UUID,
    "model_version_id" UUID NOT NULL,
    "entity_type" VARCHAR(48) NOT NULL,
    "entity_id" VARCHAR(64) NOT NULL,
    "anomaly_score" DECIMAL(6,4) NOT NULL,
    "expected_range_json" JSONB NOT NULL,
    "actual_value" DECIMAL(18,4) NOT NULL,
    "explanation" TEXT NOT NULL,
    "status" "AnomalyStatus" NOT NULL DEFAULT 'OPEN',
    "detected_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "anomaly_alerts_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "ai_conversations_business_id_user_id_updated_at_idx" ON "ai_conversations"("business_id", "user_id", "updated_at");
CREATE INDEX "ai_messages_conversation_id_created_at_idx" ON "ai_messages"("conversation_id", "created_at");
CREATE INDEX "ai_analysis_logs_business_id_created_at_idx" ON "ai_analysis_logs"("business_id", "created_at");
CREATE UNIQUE INDEX "ai_model_versions_model_name_version_key" ON "ai_model_versions"("model_name", "version");
CREATE INDEX "forecasts_business_id_forecast_type_generated_at_idx" ON "forecasts"("business_id", "forecast_type", "generated_at");
CREATE INDEX "business_insights_business_id_severity_generated_at_idx" ON "business_insights"("business_id", "severity", "generated_at");
CREATE INDEX "anomaly_alerts_business_id_status_detected_at_idx" ON "anomaly_alerts"("business_id", "status", "detected_at");

-- AddForeignKey
ALTER TABLE "ai_conversations" ADD CONSTRAINT "ai_conversations_business_id_fkey" FOREIGN KEY ("business_id") REFERENCES "businesses"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "ai_conversations" ADD CONSTRAINT "ai_conversations_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "ai_conversations" ADD CONSTRAINT "ai_conversations_branch_id_fkey" FOREIGN KEY ("branch_id") REFERENCES "branches"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "ai_messages" ADD CONSTRAINT "ai_messages_conversation_id_fkey" FOREIGN KEY ("conversation_id") REFERENCES "ai_conversations"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "ai_analysis_logs" ADD CONSTRAINT "ai_analysis_logs_business_id_fkey" FOREIGN KEY ("business_id") REFERENCES "businesses"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "ai_analysis_logs" ADD CONSTRAINT "ai_analysis_logs_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "ai_analysis_logs" ADD CONSTRAINT "ai_analysis_logs_conversation_id_fkey" FOREIGN KEY ("conversation_id") REFERENCES "ai_conversations"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "forecasts" ADD CONSTRAINT "forecasts_business_id_fkey" FOREIGN KEY ("business_id") REFERENCES "businesses"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "forecasts" ADD CONSTRAINT "forecasts_branch_id_fkey" FOREIGN KEY ("branch_id") REFERENCES "branches"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "forecasts" ADD CONSTRAINT "forecasts_model_version_id_fkey" FOREIGN KEY ("model_version_id") REFERENCES "ai_model_versions"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "business_insights" ADD CONSTRAINT "business_insights_business_id_fkey" FOREIGN KEY ("business_id") REFERENCES "businesses"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "business_insights" ADD CONSTRAINT "business_insights_branch_id_fkey" FOREIGN KEY ("branch_id") REFERENCES "branches"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "anomaly_alerts" ADD CONSTRAINT "anomaly_alerts_business_id_fkey" FOREIGN KEY ("business_id") REFERENCES "businesses"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "anomaly_alerts" ADD CONSTRAINT "anomaly_alerts_branch_id_fkey" FOREIGN KEY ("branch_id") REFERENCES "branches"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "anomaly_alerts" ADD CONSTRAINT "anomaly_alerts_model_version_id_fkey" FOREIGN KEY ("model_version_id") REFERENCES "ai_model_versions"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
