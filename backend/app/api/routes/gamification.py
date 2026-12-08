"""Onboarding, achievements and personal statistics (v2, E3)."""

from fastapi import APIRouter

from app.api.deps import DB, CurrentUser
from app.api.responses import UNAUTHORIZED
from app.models import User
from app.schemas.platform import AchievementOut, UserStatsOut
from app.schemas.users import UserOut
from app.services import achievements, stats
from app.services import users as users_service
from app.services.outbox import commit

router = APIRouter(prefix="/users/me", tags=["Users"], responses=UNAUTHORIZED)


@router.post(
    "/onboarding/dismiss",
    response_model=UserOut,
    summary="Hide the first-steps checklist",
    description="Idempotent. The steps themselves keep being computed from real data.",
)
async def dismiss_onboarding(user: CurrentUser, db: DB) -> User:
    user.onboarding_dismissed = True
    await commit(db)
    await users_service.attach_onboarding(db, [user])
    return user


@router.get(
    "/achievements",
    response_model=list[AchievementOut],
    summary="My achievements with progress",
    description="Always lists every achievement. `progress` never exceeds `goal`; for the "
    "streak achievements it is the current run of days until they are unlocked.",
)
async def list_achievements(user: CurrentUser, db: DB) -> list[AchievementOut]:
    items = await achievements.list_achievements(db, user.id)
    await commit(db)
    return items


@router.get(
    "/stats",
    response_model=UserStatsOut,
    summary="My productivity statistics",
    description="Counts tasks that are done and assigned to me, by the UTC day they were "
    "completed. `by_day` covers the last 12 weeks and is ready for a heatmap.",
)
async def get_stats(user: CurrentUser, db: DB) -> UserStatsOut:
    return await stats.user_stats(db, user.id)
