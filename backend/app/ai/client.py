"""Lazy singleton for the Anthropic async client. The API key never leaves the server."""

from anthropic import AsyncAnthropic

from app.core.config import settings

_client: AsyncAnthropic | None = None


def get_client() -> AsyncAnthropic:
    """Return the shared client (tests replace this function with a fake)."""
    global _client
    if _client is None:
        _client = AsyncAnthropic(
            api_key=settings.anthropic_api_key,
            timeout=settings.ai_timeout_seconds,
            max_retries=2,  # the SDK retries 429 / 5xx / connection errors with backoff
        )
    return _client
