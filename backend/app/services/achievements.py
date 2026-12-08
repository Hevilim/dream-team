"""Achievements (contract v2, E3).

The hooks below are called from the places where progress towards an achievement can change.
They run inside the caller's transaction and must never raise.
"""

import uuid

from sqlalchemy.ext.asyncio import AsyncSession


async def on_task_done(db: AsyncSession, user_id: uuid.UUID | None) -> None:
    """A task assigned to ``user_id`` was just completed."""


async def on_message_sent(db: AsyncSession, user_id: uuid.UUID) -> None:
    """``user_id`` sent a chat message."""


async def on_planner_used(db: AsyncSession, user_id: uuid.UUID) -> None:
    """``user_id`` generated a plan with the AI planner."""
