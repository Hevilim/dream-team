"""Per-request context (client IP, user agent) available to services without threading a Request.

The client IP comes from ``request.client``. In production uvicorn runs with
``--proxy-headers --forwarded-allow-ips 127.0.0.1``, so it has already replaced the peer address
with ``X-Forwarded-For`` *only* when the peer is the trusted nginx proxy; a header sent directly
by a client is ignored.
"""

from contextvars import ContextVar
from dataclasses import dataclass

from starlette.requests import HTTPConnection


@dataclass(frozen=True, slots=True)
class RequestContext:  # immutable, so sharing one default instance is safe
    ip: str | None = None
    user_agent: str | None = None


_EMPTY = RequestContext()
_context: ContextVar[RequestContext] = ContextVar("request_context", default=_EMPTY)


def client_ip(connection: HTTPConnection) -> str:
    return connection.client.host if connection.client else "unknown"


def set_request_context(connection: HTTPConnection) -> None:
    user_agent = connection.headers.get("user-agent")
    _context.set(
        RequestContext(
            ip=client_ip(connection),
            user_agent=user_agent[:300] if user_agent else None,
        )
    )


def get_request_context() -> RequestContext:
    return _context.get()
