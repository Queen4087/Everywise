"""Unit tests for LLM provider abstraction and /internal/llm/explain grounding."""

import asyncio
from unittest.mock import AsyncMock, MagicMock, patch
from fastapi.testclient import TestClient

from app.llm.provider import (
    AnthropicLLMProvider,
    GeminiLLMProvider,
    OpenAILLMProvider,
    UnconfiguredLLMProvider,
    build_llm_provider,
)
from app.main import app


def test_build_llm_provider_factory() -> None:
    assert isinstance(build_llm_provider("none", ""), UnconfiguredLLMProvider)
    assert isinstance(build_llm_provider("openai", ""), UnconfiguredLLMProvider)
    assert isinstance(build_llm_provider("openai", "sk-test"), OpenAILLMProvider)
    assert isinstance(build_llm_provider("anthropic", "sk-ant-test"), AnthropicLLMProvider)
    assert isinstance(build_llm_provider("gemini", "AIza-test"), GeminiLLMProvider)
    assert isinstance(build_llm_provider("unknown", "key"), UnconfiguredLLMProvider)


def test_openai_provider_calls_chat_completions() -> None:
    mock_resp = MagicMock()
    mock_resp.raise_for_status = MagicMock()
    mock_resp.json.return_value = {
        "choices": [{"message": {"content": "Net profit is ETB 12,000.00."}}]
    }

    with patch("app.llm.provider.httpx.AsyncClient") as mock_client_cls:
        mock_client = AsyncMock()
        mock_client.post.return_value = mock_resp
        mock_client_cls.return_value.__aenter__.return_value = mock_client

        provider = OpenAILLMProvider("sk-test", "gpt-4o-mini")
        res = asyncio.run(provider.complete("What is my profit?"))
        assert res.configured is True
        assert res.provider == "openai"
        assert "12,000.00" in res.content


def test_internal_llm_explain_unconfigured_graceful() -> None:
    client = TestClient(app)
    resp = client.post(
        "/internal/llm/explain",
        headers={"X-Internal-Service-Token": "dev_only_internal_token_change_before_use"},
        json={"question": "How is cash?", "contextJson": {"cash": "342035.0000"}},
    )
    assert resp.status_code == 200
    body = resp.json()
    assert body["configured"] is False
    assert body["content"] is None
