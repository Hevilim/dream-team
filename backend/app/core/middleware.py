"""Pure-ASGI middleware: request context and security response headers.

Written at the ASGI level (not ``BaseHTTPMiddleware``) so streaming responses (SSE, downloads)
pass through untouched.
"""

import logging

from starlette.datastructures import MutableHeaders
from starlette.requests import HTTPConnection
from starlette.responses import JSONResponse
from starlette.types import ASGIApp, Message, Receive, Scope, Send

from app.core.config import API_PREFIX, settings
from app.core.errors import error_body
from app.core.request_context import set_request_context

_DOCS_PATHS = (f"{API_PREFIX}/docs", f"{API_PREFIX}/redoc")
logger = logging.getLogger("dreamteam.errors")


class UnhandledErrorMiddleware:
    """Turn any unexpected exception into the standard 500 envelope (AC-44).

    It sits *inside* the CORS middleware, so even a crash produces a response the browser lets
    the frontend read; the traceback goes to the server log only.
    """

    def __init__(self, app: ASGIApp) -> None:
        self.app = app

    async def __call__(self, scope: Scope, receive: Receive, send: Send) -> None:
        if scope["type"] != "http":
            await self.app(scope, receive, send)
            return
        response_started = False

        async def tracking_send(message: Message) -> None:
            nonlocal response_started
            if message["type"] == "http.response.start":
                response_started = True
            await send(message)

        try:
            await self.app(scope, receive, tracking_send)
        except Exception:
            logger.exception("Unhandled error on %s %s", scope.get("method"), scope.get("path"))
            if response_started:
                raise
            response = JSONResponse(
                error_body("internal_error", "Something went wrong. Please try again later."),
                status_code=500,
            )
            await response(scope, receive, send)


class RequestContextMiddleware:
    """Expose client IP / user agent to the activity logger through a context variable."""

    def __init__(self, app: ASGIApp) -> None:
        self.app = app

    async def __call__(self, scope: Scope, receive: Receive, send: Send) -> None:
        if scope["type"] in ("http", "websocket"):
            set_request_context(HTTPConnection(scope))
        await self.app(scope, receive, send)


class SecurityHeadersMiddleware:
    """Attach defensive headers to every HTTP response."""

    def __init__(self, app: ASGIApp) -> None:
        self.app = app

    async def __call__(self, scope: Scope, receive: Receive, send: Send) -> None:
        if scope["type"] != "http":
            await self.app(scope, receive, send)
            return

        path: str = scope.get("path", "")

        async def send_with_headers(message: Message) -> None:
            if message["type"] == "http.response.start":
                headers = MutableHeaders(scope=message)
                headers.setdefault("X-Content-Type-Options", "nosniff")
                headers.setdefault("X-Frame-Options", "DENY")
                headers.setdefault("Referrer-Policy", "strict-origin-when-cross-origin")
                headers.setdefault("Permissions-Policy", "camera=(), microphone=(), geolocation=()")
                headers.setdefault("Cross-Origin-Resource-Policy", "cross-origin")
                if not path.startswith(_DOCS_PATHS):
                    # The API never serves HTML: forbid everything (Swagger UI needs its CDN).
                    headers.setdefault(
                        "Content-Security-Policy", "default-src 'none'; frame-ancestors 'none'"
                    )
                    headers.setdefault("Cache-Control", "no-store")
                if settings.is_production:
                    headers.setdefault(
                        "Strict-Transport-Security", "max-age=31536000; includeSubDomains"
                    )
            await send(message)

        await self.app(scope, receive, send_with_headers)
