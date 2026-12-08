"""Building blocks shared by all request/response schemas."""

import re
from typing import Annotated, Literal

from pydantic import AfterValidator, BaseModel, BeforeValidator, ConfigDict, StringConstraints
from pydantic_core import PydanticCustomError

from app.models.enums import Language, MemberRole, Priority, Role, TaskStatus

_EMAIL_RE = re.compile(
    r"^[^@\s]{1,64}@[A-Za-z0-9](?:[A-Za-z0-9.-]{0,251}[A-Za-z0-9])?\.[A-Za-z]{2,24}$"
)
_USERNAME_RE = re.compile(r"^[a-zA-Z0-9_.]+$")


class ApiModel(BaseModel):
    """Base for response models: can be built straight from ORM objects."""

    model_config = ConfigDict(from_attributes=True)


class RequestModel(BaseModel):
    """Base for request bodies: unknown keys are ignored, strings are trimmed."""

    model_config = ConfigDict(str_strip_whitespace=True, extra="ignore")


def _validate_email(value: str) -> str:
    value = value.strip().lower()
    if len(value) > 254 or not _EMAIL_RE.match(value) or ".." in value:
        raise PydanticCustomError("invalid_email", "Enter a valid e-mail address")
    return value


def _validate_username(value: str) -> str:
    if len(value) < 3:
        raise PydanticCustomError("too_short", "Username must be at least 3 characters")
    if len(value) > 30:
        raise PydanticCustomError("too_long", "Username must be at most 30 characters")
    if not _USERNAME_RE.match(value):
        raise PydanticCustomError(
            "invalid_format", "Username may contain only letters, digits, '_' and '.'"
        )
    return value


def _validate_password(value: str) -> str:
    if len(value) < 8:
        raise PydanticCustomError("too_short", "Password must be at least 8 characters")
    if len(value) > 128:
        raise PydanticCustomError("too_long", "Password must be at most 128 characters")
    if not (any(ch.isalpha() for ch in value) and any(ch.isdigit() for ch in value)):
        raise PydanticCustomError(
            "weak_password", "Password must contain at least one letter and one digit"
        )
    return value


def _blank_to_none(value):
    """Treat an empty string from a form as "no value"."""
    if isinstance(value, str) and not value.strip():
        return None
    return value


Email = Annotated[str, AfterValidator(_validate_email)]
Username = Annotated[str, AfterValidator(_validate_username)]
# Passwords are never trimmed or otherwise normalised.
Password = Annotated[
    str, StringConstraints(strip_whitespace=False), AfterValidator(_validate_password)
]
OptionalText = Annotated[str | None, BeforeValidator(_blank_to_none)]

RoleLiteral = Literal[Role.MEMBER, Role.MANAGER, Role.ADMIN]
MemberRoleLiteral = Literal[MemberRole.MANAGER, MemberRole.MEMBER]
LanguageLiteral = Literal[Language.EN, Language.RU, Language.KK]
TaskStatusLiteral = Literal[TaskStatus.NOT_DONE, TaskStatus.IN_PROGRESS, TaskStatus.DONE]
PriorityLiteral = Literal[Priority.LOW, Priority.MEDIUM, Priority.HIGH]


class Page[T](ApiModel):
    """Paginated list (admin endpoints only)."""

    items: list[T]
    total: int
    page: int
    page_size: int


class ErrorDetail(BaseModel):
    code: str
    message: str
    fields: dict[str, str] | None = None


class ErrorResponse(BaseModel):
    """Envelope of every error response."""

    error: ErrorDetail
