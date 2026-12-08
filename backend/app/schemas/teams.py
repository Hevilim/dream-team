"""Team and invitation schemas."""

import uuid
from datetime import datetime
from typing import Annotated, Literal

from pydantic import Field, StringConstraints

from app.schemas.common import ApiModel, MemberRoleLiteral, RequestModel
from app.schemas.users import UserPublic

TeamName = Annotated[str, StringConstraints(min_length=2, max_length=80)]


class TeamIn(RequestModel):
    name: TeamName
    description: str = Field(default="", max_length=2000)


class TeamUpdateIn(RequestModel):
    name: TeamName | None = None
    description: str | None = Field(default=None, max_length=2000)


class TeamOut(ApiModel):
    id: uuid.UUID
    name: str
    description: str
    my_role: MemberRoleLiteral
    member_count: int
    created_at: datetime


class TeamMemberOut(ApiModel):
    user: UserPublic
    role: MemberRoleLiteral
    joined_at: datetime


class ProjectRef(ApiModel):
    id: uuid.UUID
    name: str
    color: str


class TeamDetailOut(TeamOut):
    members: list[TeamMemberOut]
    projects: list[ProjectRef]


class TeamRef(ApiModel):
    id: uuid.UUID
    name: str


class InvitationOut(ApiModel):
    id: uuid.UUID
    team: TeamRef
    inviter: UserPublic
    invitee: UserPublic
    status: Literal["pending", "accepted", "rejected", "cancelled"]
    created_at: datetime


class InviteIn(RequestModel):
    user_id: uuid.UUID


class MemberRoleIn(RequestModel):
    role: MemberRoleLiteral
