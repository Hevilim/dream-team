"""ORM models. Importing this package registers every table on ``Base.metadata``."""

from app.models.activity import ActivityLog
from app.models.ai import (
    AiBriefing,
    AiConversation,
    AiConversationMessage,
    AiProposal,
    AiReport,
    AiUsage,
)
from app.models.collab import (
    Meeting,
    MeetingResponse,
    MeetingSlot,
    Note,
    ProjectEvent,
    ShareLink,
)
from app.models.content import (
    ChatRead,
    Message,
    MessageMention,
    MessageReaction,
    MessageTranslation,
    Notification,
    Poll,
    PollOption,
    PollVote,
    ProjectFile,
)
from app.models.platform import Announcement, AppSetting, PushSubscription, UserAchievement
from app.models.project import Project, ProjectMember, ProjectStar, ProjectTeam
from app.models.task import CommentMention, Label, Subtask, Task, TaskComment, TaskEvent, TaskLabel
from app.models.team import Team, TeamInvitation, TeamMember
from app.models.user import PasswordResetToken, RefreshToken, Session, User

__all__ = [
    "ActivityLog",
    "AiBriefing",
    "AiConversation",
    "AiConversationMessage",
    "AiProposal",
    "AiReport",
    "AiUsage",
    "Announcement",
    "AppSetting",
    "ChatRead",
    "CommentMention",
    "Label",
    "Meeting",
    "MeetingResponse",
    "MeetingSlot",
    "Message",
    "MessageMention",
    "MessageReaction",
    "MessageTranslation",
    "Note",
    "Notification",
    "PasswordResetToken",
    "Poll",
    "PollOption",
    "PollVote",
    "Project",
    "ProjectEvent",
    "ProjectFile",
    "ProjectMember",
    "ProjectStar",
    "ProjectTeam",
    "PushSubscription",
    "RefreshToken",
    "Session",
    "ShareLink",
    "Subtask",
    "Task",
    "TaskComment",
    "TaskEvent",
    "TaskLabel",
    "Team",
    "TeamInvitation",
    "TeamMember",
    "User",
    "UserAchievement",
]
