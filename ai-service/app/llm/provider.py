"""LLM Provider abstraction layer.

Ensures Everwise never fabricates LLM responses when credentials are missing.
"""

from abc import ABC, abstractmethod
from dataclasses import dataclass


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


def build_llm_provider(provider_name: str, api_key: str) -> LLMProvider:
    """Factory returning an LLMProvider based on environment configuration."""
    normalized = (provider_name or "none").strip().lower()
    if normalized == "none" or not api_key.strip():
        return UnconfiguredLLMProvider(normalized)
    # Concrete external providers (Gemini/OpenAI/Anthropic/Ollama) will be wired in Phase 7.
    return UnconfiguredLLMProvider(normalized)
