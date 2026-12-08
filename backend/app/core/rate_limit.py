"""In-memory sliding-window rate limiting.

Good enough for a single-process deployment. All state lives in :class:`RateLimiter`, so moving
to Redis later means re-implementing that one class.
"""

import time
from collections import defaultdict, deque

from fastapi import Request

from app.core.config import settings
from app.core.errors import AppError
from app.core.request_context import client_ip


class RateLimiter:
    def __init__(self) -> None:
        self._hits: dict[str, deque[float]] = defaultdict(deque)

    def _prune(self, key: str, window_seconds: float, now: float) -> deque[float]:
        hits = self._hits[key]
        while hits and hits[0] <= now - window_seconds:
            hits.popleft()
        return hits

    def count(self, key: str, window_seconds: float) -> int:
        """Number of hits recorded for ``key`` inside the window."""
        hits = self._prune(key, window_seconds, time.monotonic())
        if not hits:
            self._hits.pop(key, None)
        return len(hits)

    def hit(self, key: str) -> None:
        self._hits[key].append(time.monotonic())

    def allow(self, key: str, limit: int, window_seconds: float) -> bool:
        """Record a hit and report whether it is still within ``limit``."""
        now = time.monotonic()
        hits = self._prune(key, window_seconds, now)
        if len(hits) >= limit:
            return False
        hits.append(now)
        return True

    def reset(self, key: str | None = None) -> None:
        if key is None:
            self._hits.clear()
        else:
            self._hits.pop(key, None)

    def sweep(self, max_window_seconds: float = 3600) -> None:
        """Drop keys with no recent hits (called periodically so the map cannot grow forever)."""
        now = time.monotonic()
        for key in list(self._hits):
            if not self._prune(key, max_window_seconds, now):
                self._hits.pop(key, None)


limiter = RateLimiter()


def rate_limit(scope: str, limit_setting: str, window_seconds: int = 3600):
    """Build a dependency that limits requests per client IP.

    ``limit_setting`` names the :class:`Settings` attribute holding the limit, so it is read at
    request time and can be tuned per environment.
    """

    async def dependency(request: Request) -> None:
        if not settings.rate_limit_enabled:
            return
        limit = getattr(settings, limit_setting)
        if not limiter.allow(f"{scope}:{client_ip(request)}", limit, window_seconds):
            raise AppError(
                429,
                "rate_limited",
                "Too many requests. Please try again later.",
                headers={"Retry-After": str(window_seconds)},
            )

    return dependency
