"""OpenAPI documentation of the error responses shared by many routes."""

from app.schemas.common import ErrorResponse


def _error(description: str) -> dict:
    return {"model": ErrorResponse, "description": description}


UNAUTHORIZED = {401: _error("Missing, invalid or expired access token")}
FORBIDDEN = {403: _error("Authenticated, but not allowed to do this")}
NOT_FOUND = {404: _error("The resource does not exist or is not visible to the caller")}
CONFLICT = {409: _error("The request conflicts with the current state")}
VALIDATION = {422: _error("Validation failed; `fields` maps each field to an error code")}
RATE_LIMITED = {429: _error("Too many requests")}
AI_ERRORS = {
    429: _error("Daily AI limit reached (`ai_limit_reached`)"),
    503: _error("AI is not configured or the upstream call failed (`ai_unavailable`)"),
}

AUTHENTICATED = {**UNAUTHORIZED, **VALIDATION}
PROTECTED = {**UNAUTHORIZED, **FORBIDDEN, **NOT_FOUND, **VALIDATION}
