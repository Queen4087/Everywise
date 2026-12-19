"""FastAPI entry point for the Everwise Python AI Service."""

from datetime import datetime, timezone
from fastapi import Depends, FastAPI
from pydantic import BaseModel
import structlog

from app.config import get_settings
from app.llm.provider import build_llm_provider
from app.ml.forecasting import detect_expense_anomalies, generate_time_series_forecast
from app.ocr.engine import run_ocr_extraction
from app.security import verify_internal_token

structlog.configure(
    processors=[
        structlog.processors.TimeStamper(fmt="iso"),
        structlog.processors.JSONRenderer(),
    ]
)
logger = structlog.get_logger("everwise.ai")

settings = get_settings()

app = FastAPI(
    title="Everwise AI Service",
    description="Isolated OCR, ML Forecasting, Anomaly Detection, and LLM Orchestration sidecar.",
    version="0.1.0",
    docs_url="/docs" if settings.node_env != "production" else None,
    redoc_url=None,
)


@app.get("/health/live", tags=["Health"])
async def health_live() -> dict[str, str]:
    """Liveness probe."""
    return {
        "status": "ok",
        "service": "everwise-ai-service",
        "timestamp": datetime.now(timezone.utc).isoformat(),
    }


@app.get("/health/ready", tags=["Health"])
async def health_ready() -> dict[str, object]:
    """Readiness probe reporting AI capabilities and configuration boundaries."""
    llm = build_llm_provider(settings.llm_provider, settings.llm_api_key, settings.llm_model)
    return {
        "status": "ok",
        "service": "everwise-ai-service",
        "version": "0.1.0",
        "capabilities": {
            "llmConfigured": llm.is_configured,
            "llmProvider": settings.llm_provider,
            "ocrEngine": settings.ocr_engine,
            "directDatabaseAccess": False,
        },
        "timestamp": datetime.now(timezone.utc).isoformat(),
    }


@app.get("/internal/capabilities", tags=["Internal"], dependencies=[Depends(verify_internal_token)])
async def internal_capabilities() -> dict[str, object]:
    """Authenticated capability check for the NestJS core backend."""
    llm = build_llm_provider(settings.llm_provider, settings.llm_api_key, settings.llm_model)
    logger.info("internal_capabilities_checked", llm_configured=llm.is_configured)
    return {
        "service": "everwise-ai-service",
        "llmConfigured": llm.is_configured,
        "ocrEngine": settings.ocr_engine,
        "phasesReady": ["foundation", "ocr"],
    }


class OcrExtractRequest(BaseModel):
    """Internal OCR extraction payload from NestJS worker."""

    contentBase64: str | None = None
    mimeType: str = "image/jpeg"
    filename: str = "receipt.jpg"
    rawTextOverride: str | None = None


@app.post("/internal/ocr/extract", tags=["Internal OCR"], dependencies=[Depends(verify_internal_token)])
async def internal_ocr_extract(body: OcrExtractRequest) -> dict[str, object]:
    """Extract structured receipt/invoice fields with per-field confidence indicators."""
    result = run_ocr_extraction(
        content_base64=body.contentBase64,
        mime_type=body.mimeType,
        engine_name=settings.ocr_engine,
        raw_text_override=body.rawTextOverride,
    )
    logger.info(
        "ocr_extraction_completed",
        filename=body.filename,
        model_version=result["modelVersion"],
        duration_ms=result["durationMs"],
        math_consistent=result["mathConsistent"],
    )
    return result


class ForecastRequest(BaseModel):
    """Time-series forecast request payload."""

    history: list[dict[str, object]]
    horizonDays: int = 30


class AnomalyRequest(BaseModel):
    """Expense anomaly detection request payload."""

    records: list[dict[str, object]]
    zThreshold: float = 3.0


@app.post("/internal/ml/forecast", tags=["Internal ML"], dependencies=[Depends(verify_internal_token)])
async def internal_ml_forecast(body: ForecastRequest) -> dict[str, object]:
    """Generate exponentially smoothed forecast with uncertainty bands and WAPE backtest."""
    return generate_time_series_forecast(history=body.history, horizon_days=body.horizonDays)


@app.post("/internal/ml/anomalies", tags=["Internal ML"], dependencies=[Depends(verify_internal_token)])
async def internal_ml_anomalies(body: AnomalyRequest) -> dict[str, object]:
    """Detect expense spikes using robust MAD Z-scores."""
    return detect_expense_anomalies(records=body.records, z_threshold=body.zThreshold)


class LlmExplainRequest(BaseModel):
    """Grounded explanation request payload from NestJS core backend."""

    question: str
    contextJson: dict[str, object]


@app.post("/internal/llm/explain", tags=["Internal LLM"], dependencies=[Depends(verify_internal_token)])
async def internal_llm_explain(body: LlmExplainRequest) -> dict[str, object]:
    """Synthesize a grounded financial answer strictly over supplied GL context JSON."""
    import json

    llm = build_llm_provider(settings.llm_provider, settings.llm_api_key, settings.llm_model)
    if not llm.is_configured:
        return {
            "configured": False,
            "provider": settings.llm_provider,
            "model": "none",
            "content": None,
        }

    prompt = (
        f"Authoritative General Ledger Context (JSON):\n{json.dumps(body.contextJson, indent=2)}\n\n"
        f"User Question: {body.question}\n\n"
        "Respond directly with accurate numbers from the context above."
    )
    resp = await llm.complete(prompt)
    logger.info(
        "internal_llm_explain_completed",
        provider=resp.provider,
        model=resp.model,
        configured=resp.configured,
    )
    return {
        "configured": resp.configured,
        "provider": resp.provider,
        "model": resp.model,
        "content": resp.content,
    }
