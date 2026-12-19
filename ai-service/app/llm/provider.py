"""LLM Provider abstraction layer.

Supports OpenAI, Anthropic, and Gemini via httpx with strict grounded-context prompting.
Ensures Everwise never fabricates LLM responses when credentials are missing.
"""

from __future__ import annotations

from abc import ABC, abstractmethod
from dataclasses import dataclass
import httpx


SYSTEM_GROUNDING_PROMPT = (
    "You are Everwise AI, a financial advisor for SMEs. "
    "Answer concisely and clearly using ONLY the authoritative General Ledger JSON context supplied below. "
    "Never invent numbers, dates, accounts, or transactions not present in the context. "
    "If a figure is unavailable in the context, state that explicitly."
)


@dataclass(frozen=True)
class LLMResponse:
    """Structured response returned by an LLM provider."""

    content: str
    model: str
    provider: str
    configured: bool


class LLMProvider(ABC):
    """Abstract interface for conversational & structured extraction LLMs."""

    @property
    @abstractmethod
    def is_configured(self) -> bool:
        """Whether real provider credentials are configured."""

    @abstractmethod
    async def complete(self, prompt: str) -> LLMResponse:
        """Generate a completion or raise/report unconfigured status."""


class UnconfiguredLLMProvider(LLMProvider):
    """Safe fallback boundary when LLM_PROVIDER=none or API key is absent."""

    def __init__(self, provider_name: str) -> None:
        self._provider_name = provider_name

    @property
    def is_configured(self) -> bool:
        return False

    async def complete(self, prompt: str) -> LLMResponse:  # noqa: ARG002
        return LLMResponse(
            content=(
                "Everwise AI conversational reasoning is not configured yet "
                f"(LLM_PROVIDER={self._provider_name}). Please configure valid provider "
                "credentials in the environment to enable live LLM generation."
            ),
            model="none",
            provider=self._provider_name,
            configured=False,
        )


class OpenAILLMProvider(LLMProvider):
    """OpenAI Chat Completions provider using httpx."""

    def __init__(self, api_key: str, model: str = "gpt-4o-mini") -> None:
        self._api_key = api_key
        self._model = model or "gpt-4o-mini"

    @property
    def is_configured(self) -> bool:
        return bool(self._api_key)

    async def complete(self, prompt: str) -> LLMResponse:
        async with httpx.AsyncClient(timeout=20.0) as client:
            resp = await client.post(
                "https://api.openai.com/v1/chat/completions",
                headers={
                    "Authorization": f"Bearer {self._api_key}",
                    "Content-Type": "application/json",
                },
                json={
                    "model": self._model,
                    "temperature": 0.1,
                    "messages": [
                        {"role": "system", "content": SYSTEM_GROUNDING_PROMPT},
                        {"role": "user", "content": prompt},
                    ],
                },
            )
            resp.raise_for_status()
            data = resp.json()
            text = data["choices"][0]["message"]["content"].strip()
            return LLMResponse(
                content=text,
                model=self._model,
                provider="openai",
                configured=True,
            )


class AnthropicLLMProvider(LLMProvider):
    """Anthropic Messages API provider using httpx."""

    def __init__(self, api_key: str, model: str = "claude-3-5-sonnet-latest") -> None:
        self._api_key = api_key
        self._model = model or "claude-3-5-sonnet-latest"

    @property
    def is_configured(self) -> bool:
        return bool(self._api_key)

    async def complete(self, prompt: str) -> LLMResponse:
        async with httpx.AsyncClient(timeout=20.0) as client:
            resp = await client.post(
                "https://api.anthropic.com/v1/messages",
                headers={
                    "x-api-key": self._api_key,
                    "anthropic-version": "2023-06-01",
                    "Content-Type": "application/json",
                },
                json={
                    "model": self._model,
                    "max_tokens": 600,
                    "temperature": 0.1,
                    "system": SYSTEM_GROUNDING_PROMPT,
                    "messages": [{"role": "user", "content": prompt}],
                },
            )
            resp.raise_for_status()
            data = resp.json()
            blocks = data.get("content", [])
            text = "\n".join(b.get("text", "") for b in blocks if b.get("type") == "text").strip()
            return LLMResponse(
                content=text,
                model=self._model,
                provider="anthropic",
                configured=True,
            )


class GeminiLLMProvider(LLMProvider):
    """Google Gemini generateContent API provider using httpx."""

    def __init__(self, api_key: str, model: str = "gemini-2.0-flash") -> None:
        self._api_key = api_key
        self._model = model or "gemini-2.0-flash"

    @property
    def is_configured(self) -> bool:
        return bool(self._api_key)

    async def complete(self, prompt: str) -> LLMResponse:
        url = f"https://generativelanguage.googleapis.com/v1beta/models/{self._model}:generateContent"
        async with httpx.AsyncClient(timeout=20.0) as client:
            resp = await client.post(
                url,
                headers={
                    "x-goog-api-key": self._api_key,
                    "Content-Type": "application/json",
                },
                json={
                    "system_instruction": {"parts": [{"text": SYSTEM_GROUNDING_PROMPT}]},
                    "contents": [{"parts": [{"text": prompt}]}],
                    "generationConfig": {"temperature": 0.1, "maxOutputTokens": 600},
                },
            )
            resp.raise_for_status()
            data = resp.json()
            parts = data["candidates"][0]["content"]["parts"]
            text = "\n".join(p.get("text", "") for p in parts).strip()
            return LLMResponse(
                content=text,
                model=self._model,
                provider="gemini",
                configured=True,
            )


def build_llm_provider(provider_name: str, api_key: str, model: str = "") -> LLMProvider:
    """Factory returning an LLMProvider based on environment configuration."""
    normalized = (provider_name or "none").strip().lower()
    key = (api_key or "").strip()
    if normalized == "none" or not key:
        return UnconfiguredLLMProvider(normalized)
    if normalized == "openai":
        return OpenAILLMProvider(key, model)
    if normalized == "anthropic":
        return AnthropicLLMProvider(key, model)
    if normalized in ("gemini", "google"):
        return GeminiLLMProvider(key, model)
    return UnconfiguredLLMProvider(normalized)
