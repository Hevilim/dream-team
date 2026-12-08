"""Application settings, loaded once from environment variables / ``.env``."""

from functools import lru_cache
from pathlib import Path
from typing import Literal

from pydantic import Field, model_validator
from pydantic_settings import BaseSettings, SettingsConfigDict

API_PREFIX = "/api/v1"
APP_VERSION = "2.0.0"


class Settings(BaseSettings):
    """Typed view of the process environment.

    The names of the documented variables are fixed by the deployment (see ``.env.example``);
    everything else has a sensible default and exists mainly so tests can tune behaviour.
    """

    model_config = SettingsConfigDict(env_file=".env", env_file_encoding="utf-8", extra="ignore")

    env: Literal["development", "production", "test"] = "development"
    database_url: str = "postgresql+asyncpg://dreamteam:dreamteam@localhost:55432/dreamteam"
    db_pool_size: int = 20
    db_max_overflow: int = 20
    db_null_pool: bool = False

    jwt_secret: str = ""
    encryption_key: str = ""
    access_token_minutes: int = 15
    refresh_token_days: int = 30
    refresh_reuse_grace_seconds: int = 10
    password_reset_minutes: int = 60

    # Argon2id cost parameters (argon2-cffi defaults = RFC 9106 "low memory" profile).
    argon2_time_cost: int = 3
    argon2_memory_kib: int = 65536
    argon2_parallelism: int = 4

    anthropic_api_key: str = ""
    ai_daily_user_limit: int = 40
    ai_daily_demo_limit: int = 15
    ai_daily_budget_usd: float = 8.0
    ai_model_fast: str = "claude-haiku-5-5"
    ai_model_smart: str = "claude-sonnet-5-5"
    ai_timeout_seconds: float = 90.0
    # Let the API re-run a request on a fallback model if a safety classifier declines it.
    ai_refusal_fallback: bool = True

    frontend_url: str = "http://localhost:5173"
    cors_origins: str = "http://localhost:5173"
    public_base_url: str = "http://localhost:8000"
    upload_dir: Path = Path("./uploads")
    max_file_bytes: int = 25 * 1024 * 1024
    max_avatar_bytes: int = 2 * 1024 * 1024

    admin_email: str = ""
    admin_username: str = "admin"
    admin_password: str = ""
    showcase_password: str = ""

    # Web push (VAPID). Without a private key one is generated on first use and kept in the DB.
    vapid_private_key: str = ""
    vapid_subject: str = "mailto:admin@dreamteam.local"
    push_timeout_seconds: float = 5.0

    # Directory with the nightly database backups (only read, for GET /admin/health).
    backup_dir: str = ""

    public_rate_limit_per_minute: int = 60

    smtp_host: str = ""
    smtp_port: int = 587
    smtp_user: str = ""
    smtp_password: str = ""
    smtp_from: str = ""

    # Rate limits (in-memory, per client IP unless noted).
    rate_limit_enabled: bool = True
    login_max_failures: int = 5
    login_failure_window_minutes: int = 15
    register_rate_limit_per_hour: int = 20
    demo_rate_limit_per_hour: int = 10
    forgot_rate_limit_per_hour: int = 5

    demo_ttl_hours: int = 48
    jobs_enabled: bool = True
    deadline_job_interval_seconds: int = 60
    ws_ping_seconds: int = 25

    log_level: str = Field(default="INFO")

    @property
    def is_production(self) -> bool:
        return self.env == "production"

    @property
    def cors_origin_list(self) -> list[str]:
        return [
            origin.strip().rstrip("/") for origin in self.cors_origins.split(",") if origin.strip()
        ]

    @property
    def public_origin(self) -> str:
        """Public origin of the API without a trailing slash or API prefix."""
        return self.public_base_url.rstrip("/").removesuffix(API_PREFIX)

    @property
    def ai_enabled(self) -> bool:
        return bool(self.anthropic_api_key.strip())

    @property
    def smtp_enabled(self) -> bool:
        return bool(self.smtp_host.strip())

    @model_validator(mode="after")
    def _require_secrets(self) -> "Settings":
        """Refuse to boot with missing or weak secrets."""
        if len(self.jwt_secret) < 32:
            raise ValueError("JWT_SECRET must be set to at least 32 random characters")
        if not self.encryption_key:
            raise ValueError("ENCRYPTION_KEY must be set to a Fernet key")
        if self.is_production and "*" in self.cors_origins:
            raise ValueError("CORS_ORIGINS must be an explicit allow-list in production")
        return self


@lru_cache
def get_settings() -> Settings:
    return Settings()


settings = get_settings()
