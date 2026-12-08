"""Request/response schemas of the v2 chat features: reactions, read marker, translation, polls."""

import uuid
from typing import Annotated

from pydantic import AfterValidator, Field, StringConstraints, field_validator
from pydantic_core import PydanticCustomError

from app.schemas.common import ApiModel, LanguageLiteral, RequestModel

# The fixed reaction set of the contract: 👍 ❤️ 😂 🎉 👀 ✅ 🔥 🙏
REACTION_EMOJIS = (
    "\U0001f44d",
    "❤️",
    "\U0001f602",
    "\U0001f389",
    "\U0001f440",
    "✅",
    "\U0001f525",
    "\U0001f64f",
)
_VARIATION_SELECTOR = "️"
_CANONICAL_EMOJI = {emoji.replace(_VARIATION_SELECTOR, ""): emoji for emoji in REACTION_EMOJIS}


def _validate_emoji(value: str) -> str:
    """Accept an emoji with or without the variation selector; store the canonical form."""
    canonical = _CANONICAL_EMOJI.get(value.replace(_VARIATION_SELECTOR, ""))
    if canonical is None:
        raise PydanticCustomError("invalid_value", "This reaction is not supported")
    return canonical


class ReactionIn(RequestModel):
    emoji: Annotated[str, AfterValidator(_validate_emoji)]


class ChatReadIn(RequestModel):
    last_message_id: uuid.UUID


class TranslateIn(RequestModel):
    target: LanguageLiteral


class TranslationOut(ApiModel):
    text: str
    source_lang: str
    target: LanguageLiteral


PollQuestion = Annotated[str, StringConstraints(min_length=1, max_length=300)]
PollOptionText = Annotated[str, StringConstraints(min_length=1, max_length=200)]
MIN_POLL_OPTIONS = 2
MAX_POLL_OPTIONS = 8


class PollIn(RequestModel):
    question: PollQuestion
    options: list[PollOptionText] = Field(min_length=MIN_POLL_OPTIONS, max_length=MAX_POLL_OPTIONS)
    multiple: bool = False

    @field_validator("options")
    @classmethod
    def _distinct_options(cls, options: list[str]) -> list[str]:
        if len({option.casefold() for option in options}) != len(options):
            raise PydanticCustomError("invalid_value", "Poll options must be different")
        return options


class PollVoteIn(RequestModel):
    """The caller's complete choice; an empty list retracts the vote."""

    option_ids: list[uuid.UUID] = Field(max_length=MAX_POLL_OPTIONS)
