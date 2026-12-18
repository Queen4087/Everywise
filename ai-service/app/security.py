"""Service-to-service authentication for NestJS <-> FastAPI communication."""

import hmac
from fastapi import Header, HTTPException, status
from app.config import get_settings


def verify_internal_token(
    x_internal_service_token: str | None = Header(default=None, alias="X-Internal-Service-Token"),
) -> str:
    """Validate constant-time shared internal token from the NestJS backend."""
    settings = get_settings()
    if not x_internal_service_token or not hmac.compare_digest(
        x_internal_service_token.encode("utf-8"),
        settings.internal_service_token.encode("utf-8"),
    ):
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Invalid or missing internal service token.",
        )
    return x_internal_service_token
