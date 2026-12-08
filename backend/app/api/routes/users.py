"""The current user's profile and the user directory."""

import uuid

from fastapi import APIRouter, Query, Request, Response, status
from sqlalchemy import select

from app.api.deps import DB, CurrentSession, CurrentUser, demo_restricted
from app.api.responses import AUTHENTICATED, CONFLICT, NOT_FOUND, UNAUTHORIZED
from app.core.config import settings
from app.core.errors import invalid_field, not_found
from app.core.security import hash_password, verify_password
from app.core.uploads import MULTIPART_FILE_BODY, read_upload
from app.models import User
from app.schemas.users import PasswordChangeIn, UserOut, UserProfile, UserPublic, UserUpdateIn
from app.services import activity, auth, storage
from app.services import users as users_service
from app.services.outbox import commit, get_outbox
from app.services.text_search import contains, normalize_query

router = APIRouter(prefix="/users", tags=["Users"])


@router.get("/me", response_model=UserOut, summary="Get my account", responses=UNAUTHORIZED)
async def get_me(user: CurrentUser, db: DB) -> User:
    await users_service.attach_onboarding(db, [user])
    return user


@router.patch(
    "/me",
    response_model=UserOut,
    summary="Update my profile",
    description="Only the fields present in the body are changed. `phone` and `bio` are "
    "encrypted at rest.",
    responses={**AUTHENTICATED, **CONFLICT},
)
async def update_me(payload: UserUpdateIn, user: CurrentUser, db: DB) -> User:
    changes = payload.model_dump(exclude_unset=True)
    for required in ("username", "email", "language"):
        if required in changes and changes[required] is None:
            raise invalid_field(required, "required")
    if "email" in changes and changes["email"] != user.email:
        if user.is_demo:
            raise demo_restricted("Demo accounts cannot change their e-mail")
        await auth.ensure_unique_identity(db, email=changes["email"], exclude_user_id=user.id)
    if "username" in changes and changes["username"].lower() != user.username.lower():
        await auth.ensure_unique_identity(db, username=changes["username"], exclude_user_id=user.id)

    changed = [field for field, value in changes.items() if getattr(user, field) != value]
    for field in changed:
        setattr(user, field, changes[field])
    if changed:
        activity.log(
            db,
            "user.profile_updated",
            f"Profile updated: {', '.join(sorted(changed))}",
            user=user,
            entity_type="user",
            entity_id=user.id,
        )
        await commit(db)
    await users_service.attach_onboarding(db, [user])
    return user


@router.post(
    "/me/avatar",
    response_model=UserOut,
    summary="Upload my avatar",
    description="PNG, JPEG or WebP up to 2 MB. The image is verified, re-encoded and resized "
    "server-side.",
    responses={
        **UNAUTHORIZED,
        413: {"description": "`file_too_large`"},
        415: {"description": "`file_type_not_allowed`"},
    },
    openapi_extra=MULTIPART_FILE_BODY,
)
async def upload_avatar(request: Request, user: CurrentUser, db: DB) -> User:
    upload = await read_upload(request, max_bytes=settings.max_avatar_bytes)
    new_name = await storage.save_avatar(upload)
    if user.avatar_file:
        get_outbox(db).files_to_delete.append(storage.avatar_path(user.avatar_file))
    user.avatar_file = new_name
    await commit(db)
    await users_service.attach_onboarding(db, [user])
    return user


@router.delete(
    "/me/avatar", response_model=UserOut, summary="Remove my avatar", responses=UNAUTHORIZED
)
async def delete_avatar(user: CurrentUser, db: DB) -> User:
    if user.avatar_file:
        get_outbox(db).files_to_delete.append(storage.avatar_path(user.avatar_file))
        user.avatar_file = None
        await commit(db)
    await users_service.attach_onboarding(db, [user])
    return user


@router.post(
    "/me/password",
    status_code=status.HTTP_204_NO_CONTENT,
    summary="Change my password",
    description="Requires the current password. All other sessions are revoked.",
    responses=AUTHENTICATED,
)
async def change_password(payload: PasswordChangeIn, session: CurrentSession, db: DB) -> Response:
    user = session.user
    if user.is_demo:
        raise demo_restricted("Demo accounts cannot change their password")
    if not await verify_password(user.password_hash, payload.current_password):
        raise invalid_field("current_password", "invalid_value", "Current password is incorrect")
    user.password_hash = await hash_password(payload.new_password)
    await auth.revoke_user_sessions(db, user.id, except_session_id=session.id)
    activity.log(db, "auth.password_changed", "Password changed", user=user)
    await commit(db)
    return Response(status_code=status.HTTP_204_NO_CONTENT)


@router.get(
    "",
    response_model=list[UserPublic],
    summary="Find users to invite",
    description="Active users whose username or name contains `q` (at least 2 characters), "
    "at most 10, excluding the caller. Demo accounts only see the sample teammates.",
    responses=UNAUTHORIZED,
)
async def search_users(user: CurrentUser, db: DB, q: str = Query("", max_length=100)) -> list[User]:
    query = normalize_query(q)
    if not query:
        return []
    statement = (
        select(User)
        .where(
            User.is_active,
            User.id != user.id,
            User.is_demo.is_(False),
            User.is_sample.is_(user.is_demo),
            User.is_bot.is_(False),
            contains(query, User.username, User.full_name),
        )
        .order_by(User.username)
        .limit(10)
    )
    return list(await db.scalars(statement))


@router.get(
    "/{user_id}",
    response_model=UserProfile,
    summary="Get a user's public profile",
    responses={**UNAUTHORIZED, **NOT_FOUND},
)
async def get_user(user_id: uuid.UUID, _: CurrentUser, db: DB) -> User:
    user = await db.get(User, user_id)
    if user is None:
        raise not_found("User not found")
    return user
