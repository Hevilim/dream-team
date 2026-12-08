"""String enumerations shared by models and schemas (stored as plain text + CHECK constraints)."""

from enum import StrEnum


class Role(StrEnum):
    MEMBER = "member"
    MANAGER = "manager"
    ADMIN = "admin"


class MemberRole(StrEnum):
    """Role inside a project or a team."""

    MANAGER = "manager"
    MEMBER = "member"


class Language(StrEnum):
    EN = "en"
    RU = "ru"
    KK = "kk"


class TaskStatus(StrEnum):
    NOT_DONE = "not_done"
    IN_PROGRESS = "in_progress"
    DONE = "done"


class Priority(StrEnum):
    LOW = "low"
    MEDIUM = "medium"
    HIGH = "high"


class ProjectStatus(StrEnum):
    ACTIVE = "active"
    ARCHIVED = "archived"


class InvitationStatus(StrEnum):
    PENDING = "pending"
    ACCEPTED = "accepted"
    REJECTED = "rejected"
    CANCELLED = "cancelled"


class LogResult(StrEnum):
    SUCCESS = "success"
    FAILURE = "failure"


class Health(StrEnum):
    ON_TRACK = "on_track"
    AT_RISK = "at_risk"
    OFF_TRACK = "off_track"


class MessageKind(StrEnum):
    USER = "user"
    AI = "ai"
    SYSTEM = "system"


class ProposalStatus(StrEnum):
    PENDING = "pending"
    APPLIED = "applied"
    DISMISSED = "dismissed"


class MeetingAnswer(StrEnum):
    YES = "yes"
    MAYBE = "maybe"
    NO = "no"


class AnnouncementLevel(StrEnum):
    INFO = "info"
    WARNING = "warning"


def values(enum: type[StrEnum]) -> tuple[str, ...]:
    return tuple(member.value for member in enum)
