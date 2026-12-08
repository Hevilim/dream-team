"""User schemas."""

import uuid
from datetime import datetime
from typing import Annotated

from pydantic import Field, StringConstraints

from app.schemas.common import (
    ApiModel,
    Email,
    LanguageLiteral,
    OptionalText,
    Password,
    RequestModel,
    RoleLiteral,
    Username,
)

FullName = Annotated[str, StringConstraints(max_length=120)]


class UserPublic(ApiModel):
    """What any authenticated user may know about another user."""

    id: uuid.UUID
    username: str
    full_name: str | None
    avatar_url: str | None


class Onboarding(ApiModel):
    """First-steps checklist, computed from what the user has actually done."""

    created_project: bool = False
    created_task: bool = False
    invited_member: bool = False
    moved_task: bool = False
    used_ai: bool = False
    dismissed: bool = False


class UserOut(UserPublic):
    """The full account, shown to its owner and to administrators."""

    email: str
    phone: str | None
    bio: str | None
    role: RoleLiteral
    language: LanguageLiteral
    is_active: bool
    is_demo: bool
    created_at: datetime
    last_login_at: datetime | None
    # v2
    two_factor_enabled: bool = False
    onboarding: Onboarding = Onboarding()


class UserProfile(UserPublic):
    bio: str | None
    role: RoleLiteral
    created_at: datetime


class UserUpdateIn(RequestModel):
    full_name: OptionalText = Field(default=None, max_length=120)
    username: Username | None = None
    email: Email | None = None
    phone: OptionalText = Field(default=None, max_length=32, pattern=r"^\+?[0-9 ()\-]{5,31}$")
    bio: OptionalText = Field(default=None, max_length=1000)
    language: LanguageLiteral | None = None


class PasswordChangeIn(RequestModel):
    current_password: Annotated[str, StringConstraints(strip_whitespace=False, min_length=1)]
    new_password: Password
