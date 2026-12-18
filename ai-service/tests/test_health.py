"""Phase 1 tests for Everwise Python AI Service."""

from fastapi.testclient import TestClient
from app.main import app
from app.config import get_settings

client = TestClient(app)


def test_health_live() -> None:
    response = client.get("/health/live")
    assert response.status_code == 200
    body = response.json()
    assert body["status"] == "ok"
    assert body["service"] == "everwise-ai-service"


def test_health_ready_reports_no_direct_db() -> None:
    response = client.get("/health/ready")
    assert response.status_code == 200
    body = response.json()
    assert body["status"] == "ok"
    assert body["capabilities"]["directDatabaseAccess"] is False


def test_internal_capabilities_requires_token() -> None:
    unauthorized = client.get("/internal/capabilities")
    assert unauthorized.status_code == 401

    token = get_settings().internal_service_token
    authorized = client.get(
        "/internal/capabilities",
        headers={"X-Internal-Service-Token": token},
    )
    assert authorized.status_code == 200
    assert authorized.json()["service"] == "everwise-ai-service"
