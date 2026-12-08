"""Hardened multipart upload parsing.

FastAPI's ``UploadFile`` parameter would spool the complete request body to disk before the
handler runs. Routes that accept files call :func:`read_upload` instead, which parses the body
as it arrives and aborts with 413 as soon as the size limit is crossed.
"""

from collections.abc import AsyncIterator

from starlette.datastructures import UploadFile
from starlette.formparsers import MultiPartException, MultiPartParser
from starlette.requests import ClientDisconnect, Request

from app.core.errors import AppError, invalid_field

# Room for multipart boundaries and part headers on top of the file itself.
_MULTIPART_OVERHEAD = 16 * 1024


def file_too_large(max_bytes: int) -> AppError:
    megabytes = max_bytes // (1024 * 1024)
    return AppError(413, "file_too_large", f"The file is larger than {megabytes} MB")


async def _limited_stream(request: Request, limit: int) -> AsyncIterator[bytes]:
    received = 0
    async for chunk in request.stream():
        received += len(chunk)
        if received > limit:
            raise file_too_large(limit - _MULTIPART_OVERHEAD)
        yield chunk


async def read_upload(request: Request, *, max_bytes: int, field: str = "file") -> UploadFile:
    """Return the uploaded file from a ``multipart/form-data`` request, enforcing ``max_bytes``."""
    content_type = request.headers.get("content-type", "")
    if not content_type.lower().startswith("multipart/form-data"):
        raise invalid_field(field, "required", "Send the file as multipart/form-data")

    limit = max_bytes + _MULTIPART_OVERHEAD
    declared = request.headers.get("content-length")
    if declared and declared.isdigit() and int(declared) > limit:
        raise file_too_large(max_bytes)  # rejected before reading a single byte

    try:
        form = await MultiPartParser(
            request.headers, _limited_stream(request, limit), max_files=1, max_fields=4
        ).parse()
    except MultiPartException as exc:
        raise invalid_field(field, "invalid_format", "Malformed multipart body") from exc
    except ClientDisconnect as exc:
        raise AppError(400, "bad_request", "Upload was interrupted") from exc

    upload = form.get(field)
    if not isinstance(upload, UploadFile) or not upload.filename:
        raise invalid_field(field, "required", "No file was uploaded")
    if (upload.size or 0) > max_bytes:
        raise file_too_large(max_bytes)
    if not upload.size:
        raise invalid_field(field, "invalid_value", "The file is empty")
    return upload


MULTIPART_FILE_BODY = {
    "requestBody": {
        "required": True,
        "content": {
            "multipart/form-data": {
                "schema": {
                    "type": "object",
                    "required": ["file"],
                    "properties": {"file": {"type": "string", "format": "binary"}},
                }
            }
        },
    }
}
