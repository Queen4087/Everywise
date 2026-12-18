"""FastAPI entry point for the Everwise Python AI Service."""

from datetime import datetime, timezone
from fastapi import Depends, FastAPI
import structlog

from app.config import get_settings
from app.llm.provider import build_llm_provider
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
    llm = build_llm_provider(settings.llm_provider, settings.llm_api_key)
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
    llm = build_llm_provider(settings.llm_provider, settings.llm_api_key)
    logger.info("internal_capabilities_checked", llm_configured=llm.is_configured)
    return {
        "service": "everwise-ai-service",
        "llmConfigured": llm.is_configured,
        "ocrEngine": settings.ocr_engine,
        "phasesReady": ["foundation"],
    }
