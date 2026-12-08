"""Text rules for everything a user can see.

House style: no em dashes and no en dashes in user-visible text, in any language. Our own strings
are written without them; text produced by the AI model is passed through :func:`plain_dashes`
before it is stored or streamed.
"""

from typing import Any

from pydantic import BaseModel

DASHES = ("—", "–")  # em dash, en dash
_TABLE = str.maketrans(dict.fromkeys(DASHES, "-"))


def plain_dashes(text: str) -> str:
    """Replace em/en dashes with a plain hyphen (safe to apply to each streamed delta)."""
    return text.translate(_TABLE)


def plain_dashes_deep[T: Any](value: T) -> T:
    """Apply :func:`plain_dashes` to every string inside a model, dict, list or tuple."""
    if isinstance(value, str):
        return plain_dashes(value)
    if isinstance(value, BaseModel):
        return value.model_copy(
            update={
                name: plain_dashes_deep(getattr(value, name)) for name in type(value).model_fields
            }
        )
    if isinstance(value, dict):
        return {key: plain_dashes_deep(item) for key, item in value.items()}
    if isinstance(value, list):
        return [plain_dashes_deep(item) for item in value]
    if isinstance(value, tuple):
        return tuple(plain_dashes_deep(item) for item in value)
    return value


def has_dashes(text: str) -> bool:
    return any(dash in text for dash in DASHES)
