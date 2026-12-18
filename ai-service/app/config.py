"""Typed configuration for the Everwise Python AI Service."""

from functools import lru_cache
from pydantic import Field
from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    """Application settings loaded strictly from environment variables."""

    model_config = SettingsConfigDict(
        env_file=".env",
        env_file_encoding="utf-8",
        extra="ignore",
    )

    app_name: str = Field(default="Everwise AI Service", alias="AI_APP_NAME")
    node_env: str = Field(default="development", alias="NODE_ENV")
    port: int = Field(default=8000, alias="AI_SERVICE_PORT")
    internal_service_token: str = Field(
        default="dev_only_internal_token_change_before_use",
        alias="AI_INTERNAL_SERVICE_TOKEN",
    )
    llm_provider: str = Field(default="none", alias="LLM_PROVIDER")
    llm_api_key: str = Field(default="", alias="LLM_API_KEY")
    llm_model: str = Field(default="", alias="LLM_MODEL")
    ocr_engine: str = Field(default="paddleocr", alias="OCR_ENGINE")


@lru_cache
def get_settings() -> Settings:
    """Return cached settings instance."""
    return Settings()
