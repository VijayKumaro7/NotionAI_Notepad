"""Application settings, loaded from environment variables (and backend/.env).

The API key is held as a SecretStr so it never appears in repr(), logs or
tracebacks. Nothing here is ever sent to the frontend.
"""

from functools import lru_cache
from pathlib import Path
from typing import Literal

from pydantic import Field, SecretStr
from pydantic_settings import BaseSettings, SettingsConfigDict

BACKEND_DIR = Path(__file__).resolve().parent.parent

# What the provider accepts for `reasoning_effort` (it answers 400 to anything else).
# "none" skips the model's thinking altogether.
Effort = Literal["none", "minimal", "low", "medium", "high"]


class Settings(BaseSettings):
    model_config = SettingsConfigDict(
        env_file=BACKEND_DIR / ".env",
        env_file_encoding="utf-8",
        extra="ignore",
    )

    # Required: startup fails loudly if it is missing.
    nvidia_api_key: SecretStr = Field(min_length=1)

    nvidia_api_url: str = "https://integrate.api.nvidia.com/v1/chat/completions"
    ai_model: str = "thinkingmachines/inkling-2-small"
    ai_reasoning_effort: Effort = "high"
    ai_temperature: float = Field(default=1.0, ge=0, le=2)
    ai_top_p: float = Field(default=1.0, gt=0, le=1)
    ai_max_tokens: int = Field(default=1024, ge=1, le=8192)

    # Seconds. The connect timeout is short; the read timeout covers reasoning.
    ai_connect_timeout: float = Field(default=10.0, gt=0)
    ai_request_timeout: float = Field(default=60.0, gt=0)
    # A streamed reply may run longer than one read, but not for ever.
    ai_stream_max_seconds: float = Field(default=120.0, gt=0)

    # Input limits enforced before anything is sent to the provider.
    chat_max_messages: int = Field(default=20, ge=1)
    chat_max_message_chars: int = Field(default=4000, ge=1)
    chat_max_note_chars: int = Field(default=20000, ge=1)
    chat_max_total_chars: int = Field(
        default=24000, ge=1
    )  # messages + note, as the app's own limit

    # The Node app that owns sign-in. Sessions are checked by asking it.
    auth_api_url: str = "http://localhost:5000"
    auth_timeout: float = Field(default=5.0, gt=0)
    session_cookie_name: str = "app_session_id"

    # Shared with the Node app (CHAT_SERVICE_SECRET): lets this service hand it
    # finished exchanges to save. Unset, or under 32 characters: nothing is saved.
    chat_service_secret: SecretStr | None = None

    # Per signed-in user, on POST /api/chat. This is the limit that matters.
    chat_rate_limit_requests: int = Field(default=10, ge=1)
    chat_rate_limit_window_seconds: float = Field(default=60.0, gt=0)

    # Per client address, checked before sign-in. Only a flood guard for the auth
    # backend, so it is much looser: a shared address (office, school) is many users.
    chat_ip_rate_limit_requests: int = Field(default=120, ge=1)

    # Comma-separated origins allowed to call this API from a browser.
    cors_origins: str = "http://localhost:5173,http://localhost:5000"

    log_level: str = "INFO"

    @property
    def cors_origin_list(self) -> list[str]:
        return [o.strip() for o in self.cors_origins.split(",") if o.strip()]


@lru_cache
def get_settings() -> Settings:
    return Settings()  # type: ignore[call-arg]  # values come from the environment
