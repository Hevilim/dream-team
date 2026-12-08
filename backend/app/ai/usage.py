"""Metering and limits: every Claude call is recorded, and two daily caps are enforced."""

import logging
import uuid
from datetime import UTC, datetime, time
from decimal import Decimal

from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.ai.pricing import TokenUsage, cost_usd
from app.core.config import settings
from app.core.database import SessionLocal
from app.core.errors import AppError
from app.models import AiUsage, User
from app.models.base import utcnow
from app.services import activity

logger = logging.getLogger("dreamteam.ai")


def ai_unavailable(message: str = "The AI assistant is temporarily unavailable") -> AppError:
    return AppError(503, "ai_unavailable", message)


def _today_start() -> datetime:
    return datetime.combine(utcnow().date(), time.min, tzinfo=UTC)


def daily_limit(user: User) -> int:
    return settings.ai_daily_demo_limit if user.is_demo else settings.ai_daily_user_limit


async def used_today(db: AsyncSession, user_id: uuid.UUID) -> int:
    count = await db.scalar(
        select(func.count())
        .select_from(AiUsage)
        .where(AiUsage.user_id == user_id, AiUsage.created_at >= _today_start())
    )
    return count or 0


async def spent_today(db: AsyncSession) -> Decimal:
    total = await db.scalar(
        select(func.coalesce(func.sum(AiUsage.cost_usd), 0)).where(
            AiUsage.created_at >= _today_start()
        )
    )
    return Decimal(total or 0)


async def ensure_available(db: AsyncSession, user: User) -> None:
    """Gate in front of every AI call: configured, within the user's cap and the global budget."""
    if not settings.ai_enabled:
        raise ai_unavailable("AI features are not configured on this server")
    if await used_today(db, user.id) >= daily_limit(user):
        raise AppError(429, "ai_limit_reached", "You have reached today's AI request limit")
    if await spent_today(db) >= Decimal(str(settings.ai_daily_budget_usd)):
        raise AppError(429, "ai_limit_reached", "The AI budget for today is used up")


async def record(
    user: User, project_id: uuid.UUID | None, feature: str, model: str, usage: TokenUsage
) -> None:
    """Store one call in ``ai_usage`` (own transaction) and add an ``ai.request`` audit record.

    Runs after the answer was produced, so it must never raise.
    """
    cost = cost_usd(model, usage)
    try:
        async with SessionLocal() as db:
            db.add(
                AiUsage(
                    user_id=user.id,
                    project_id=project_id,
                    feature=feature,
                    model=model,
                    input_tokens=usage.input_tokens,
                    output_tokens=usage.output_tokens,
                    cache_read_tokens=usage.cache_read_tokens,
                    cache_write_tokens=usage.cache_write_tokens,
                    cost_usd=cost,
                )
            )
            await db.commit()
    except Exception:
        logger.exception("Could not record AI usage")
    await activity.write(
        "ai.request",
        f"AI {feature}: {model}, {usage.total_input_tokens} in / {usage.output_tokens} out tokens, "
        f"${cost}",
        user=user,
        entity_type="project" if project_id else None,
        entity_id=project_id,
    )
