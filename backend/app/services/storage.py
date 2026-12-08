"""On-disk storage for project files and avatars.

Files are stored under random names inside ``UPLOAD_DIR`` (outside any web root); the original
file name exists only in the database. Nothing here trusts a client-supplied name or type.
"""

import asyncio
import io
import mimetypes
import re
import secrets
import shutil
from pathlib import Path

from PIL import Image, UnidentifiedImageError
from starlette.datastructures import UploadFile

from app.core.config import settings
from app.core.errors import AppError

ALLOWED_EXTENSIONS = frozenset(
    {
        *("pdf", "doc", "docx", "xls", "xlsx", "ppt", "pptx", "txt", "md", "csv"),
        *("png", "jpg", "jpeg", "gif", "webp", "svg", "fig", "mp4", "mp3"),
        *("zip", "rar", "7z"),
        *("json", "py", "js", "ts", "html", "css", "java", "c", "cpp", "ipynb"),
    }
)
# Types a browser could execute if they were ever rendered; always downloaded as opaque bytes.
_ACTIVE_CONTENT = frozenset({"html", "svg", "js", "ts", "css", "json", "py", "java", "c", "cpp"})

AVATAR_FORMATS = {"PNG", "JPEG", "WEBP"}
AVATAR_SIZE = 512
AVATAR_NAME_RE = re.compile(r"^[A-Za-z0-9_-]{32}\.webp$")
_MAX_IMAGE_PIXELS = 40_000_000


def files_dir() -> Path:
    return settings.upload_dir / "files"


def avatars_dir() -> Path:
    return settings.upload_dir / "avatars"


def ensure_directories() -> None:
    for directory in (files_dir(), avatars_dir()):
        directory.mkdir(parents=True, exist_ok=True)


def file_path(storage_name: str) -> Path:
    return files_dir() / storage_name


def avatar_path(name: str) -> Path:
    return avatars_dir() / name


def clean_filename(raw: str) -> str:
    """Display name for the database: no directories, no control characters, bounded length."""
    name = Path(raw.replace("\\", "/")).name
    name = "".join(ch for ch in name if ch.isprintable()).strip() or "file"
    if len(name) > 255:
        stem, dot, extension = name.rpartition(".")
        name = f"{stem[: 255 - len(extension) - 1]}{dot}{extension}" if dot else name[:255]
    return name


def extension_of(filename: str) -> str:
    return filename.rsplit(".", 1)[-1].lower() if "." in filename else ""


def check_extension(filename: str) -> str:
    extension = extension_of(filename)
    if extension not in ALLOWED_EXTENSIONS:
        raise AppError(415, "file_type_not_allowed", "This file type is not allowed")
    return extension


def content_type_for(filename: str) -> str:
    """Content type derived from the extension only (the client's claim is ignored)."""
    extension = extension_of(filename)
    if extension in _ACTIVE_CONTENT:
        return "application/octet-stream" if extension in {"html", "svg", "js"} else "text/plain"
    return mimetypes.guess_type(filename)[0] or "application/octet-stream"


def _copy_to(upload: UploadFile, destination: Path) -> None:
    upload.file.seek(0)
    with destination.open("wb") as target:
        shutil.copyfileobj(upload.file, target, length=1024 * 1024)


async def save_project_file(upload: UploadFile) -> str:
    """Persist an upload under a random name and return that name."""
    ensure_directories()
    storage_name = secrets.token_hex(24)
    await asyncio.to_thread(_copy_to, upload, file_path(storage_name))
    return storage_name


def write_project_file(content: bytes) -> str:
    """Store in-memory content (seed / demo data) and return its storage name."""
    ensure_directories()
    storage_name = secrets.token_hex(24)
    file_path(storage_name).write_bytes(content)
    return storage_name


def _process_avatar(raw: bytes) -> bytes:
    try:
        with Image.open(io.BytesIO(raw)) as probe:
            if probe.format not in AVATAR_FORMATS:
                raise ValueError("unsupported format")
            if probe.width * probe.height > _MAX_IMAGE_PIXELS:
                raise ValueError("image too large")
            probe.verify()
        # ``verify`` leaves the image unusable; reopen for the actual decode.
        with Image.open(io.BytesIO(raw)) as image:
            image = image.convert("RGBA" if image.mode in ("RGBA", "LA", "P") else "RGB")
            image.thumbnail((AVATAR_SIZE, AVATAR_SIZE))
            output = io.BytesIO()
            # Re-encoding drops metadata (EXIF/GPS) and anything smuggled inside the file.
            image.save(output, format="WEBP", quality=85)
            return output.getvalue()
    except (UnidentifiedImageError, ValueError, OSError, Image.DecompressionBombError) as exc:
        raise AppError(415, "file_type_not_allowed", "Upload a PNG, JPEG or WebP image") from exc


async def save_avatar(upload: UploadFile) -> str:
    """Validate that the upload really is an image, normalise it and return its public name."""
    ensure_directories()
    raw = await upload.read()
    processed = await asyncio.to_thread(_process_avatar, raw)
    name = f"{secrets.token_urlsafe(24)}.webp"
    await asyncio.to_thread(avatar_path(name).write_bytes, processed)
    return name
