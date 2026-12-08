"""Error envelope and global exception handlers.

Every error leaves the API as ``{"error": {"code", "message", "fields"?}}`` with a stable machine
code that the frontend translates. Internal details never reach the client (AC-44).
"""

import logging

from fastapi import FastAPI, Request, status
from fastapi.exceptions import RequestValidationError
from fastapi.responses import JSONResponse
from starlette.exceptions import HTTPException as StarletteHTTPException

logger = logging.getLogger("dreamteam.errors")


class AppError(Exception):
    """An expected, client-visible failure."""

    def __init__(
        self,
        status_code: int,
        code: str,
        message: str,
        fields: dict[str, str] | None = None,
        headers: dict[str, str] | None = None,
    ) -> None:
        super().__init__(message)
        self.status_code = status_code
        self.code = code
        self.message = message
        self.fields = fields
        self.headers = headers


def not_found(message: str = "Not found") -> AppError:
    return AppError(status.HTTP_404_NOT_FOUND, "not_found", message)


def forbidden(message: str = "You are not allowed to do this", code: str = "forbidden") -> AppError:
    return AppError(status.HTTP_403_FORBIDDEN, code, message)


def conflict(code: str = "conflict", message: str = "Conflict") -> AppError:
    return AppError(status.HTTP_409_CONFLICT, code, message)


def invalid_field(field: str, code: str = "invalid_value", message: str | None = None) -> AppError:
    """A 422 for a single field that failed a check Pydantic cannot express."""
    return AppError(
        status.HTTP_422_UNPROCESSABLE_CONTENT,
        "validation_error",
        message or f"Invalid value for '{field}'",
        fields={field: code},
    )


def error_body(code: str, message: str, fields: dict[str, str] | None = None) -> dict:
    error: dict = {"code": code, "message": message}
    if fields:
        error["fields"] = fields
    return {"error": error}


FIELD_CODES = {
    "required",
    "invalid_email",
    "too_short",
    "too_long",
    "invalid_format",
    "weak_password",
    "deadline_before_start",
    "invalid_value",
}

# Pydantic error ``type`` -> contract field code.
_PYDANTIC_CODES = {
    "missing": "required",
    "string_too_short": "too_short",
    "too_short": "too_short",
    "string_too_long": "too_long",
    "too_long": "too_long",
    "string_pattern_mismatch": "invalid_format",
    "uuid_parsing": "invalid_format",
    "uuid_type": "invalid_format",
    "date_parsing": "invalid_format",
    "date_from_datetime_parsing": "invalid_format",
    "date_from_datetime_inexact": "invalid_format",
    "datetime_parsing": "invalid_format",
    "datetime_from_date_parsing": "invalid_format",
    "json_invalid": "invalid_format",
}

_HTTP_CODES = {
    400: "bad_request",
    401: "not_authenticated",
    403: "forbidden",
    404: "not_found",
    405: "method_not_allowed",
    409: "conflict",
    413: "file_too_large",
    415: "file_type_not_allowed",
    422: "validation_error",
    429: "rate_limited",
}


def _field_code(error: dict) -> str:
    error_type = error.get("type", "")
    if error_type in FIELD_CODES:  # raised by our own validators via PydanticCustomError
        return error_type
    if error_type in _PYDANTIC_CODES:
        return _PYDANTIC_CODES[error_type]
    if error_type in ("string_type", "none_required") and error.get("input") is None:
        return "required"
    return "invalid_value"


def _field_name(location: tuple) -> str:
    parts = [str(part) for part in location]
    if parts and parts[0] in ("body", "query", "path", "header", "cookie"):
        parts = parts[1:]
    return ".".join(parts) or "body"


def validation_fields(errors: list[dict]) -> dict[str, str]:
    """Collapse Pydantic's error list into ``{field: code}`` (first error per field wins)."""
    fields: dict[str, str] = {}
    for error in errors:
        fields.setdefault(_field_name(tuple(error.get("loc", ()))), _field_code(error))
    return fields


def register_exception_handlers(app: FastAPI) -> None:
    @app.exception_handler(AppError)
    async def handle_app_error(_: Request, exc: AppError) -> JSONResponse:
        return JSONResponse(
            error_body(exc.code, exc.message, exc.fields),
            status_code=exc.status_code,
            headers=exc.headers,
        )

    @app.exception_handler(RequestValidationError)
    async def handle_validation_error(_: Request, exc: RequestValidationError) -> JSONResponse:
        return JSONResponse(
            error_body("validation_error", "Validation failed", validation_fields(exc.errors())),
            status_code=status.HTTP_422_UNPROCESSABLE_CONTENT,
        )

    @app.exception_handler(StarletteHTTPException)
    async def handle_http_error(_: Request, exc: StarletteHTTPException) -> JSONResponse:
        code = _HTTP_CODES.get(
            exc.status_code, "internal_error" if exc.status_code >= 500 else "error"
        )
        message = exc.detail if isinstance(exc.detail, str) else "Request failed"
        return JSONResponse(
            error_body(code, message),
            status_code=exc.status_code,
            headers=getattr(exc, "headers", None),
        )

    @app.exception_handler(Exception)
    async def handle_unexpected_error(request: Request, exc: Exception) -> JSONResponse:
        logger.exception("Unhandled error on %s %s", request.method, request.url.path, exc_info=exc)
        return JSONResponse(
            error_body("internal_error", "Something went wrong. Please try again later."),
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
        )
