"""The built-in assistant account that signs AI answers and system messages in project chats."""

import uuid

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.models import User

BOT_USERNAME = "dreamteam_ai"
BOT_FULL_NAME = "DreamTeam AI"
BOT_EMAIL = "ai@bot.dreamteam.local"


async def ensure_bot_user(db: AsyncSession) -> User:
    """Get the bot account, creating it on first use (it has no password and cannot log in)."""
    bot = await db.scalar(select(User).where(User.is_bot).limit(1))
    if bot is None:
        bot = User(
            id=uuid.uuid4(),
            email=BOT_EMAIL,
            username=BOT_USERNAME,
            full_name=BOT_FULL_NAME,
            password_hash=None,
            is_bot=True,
        )
        db.add(bot)
        await db.flush()
    return bot
