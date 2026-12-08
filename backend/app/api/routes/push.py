"""Web push subscriptions and notification preferences (v2, E2)."""

from typing import Annotated

from fastapi import APIRouter, Body, Response, status

from app.api.deps import DB, CurrentUser
from app.api.responses import AUTHENTICATED, UNAUTHORIZED
from app.core.errors import invalid_field
from app.models import User
from app.schemas.platform import (
    NotificationChannels,
    NotificationChannelsIn,
    PushPublicKey,
    PushSubscriptionIn,
    PushSubscriptionOut,
    PushUnsubscribeIn,
)
from app.services import push
from app.services.notifications import NOTIFICATION_TYPES, channel_enabled
from app.services.outbox import commit

router = APIRouter(tags=["Push"])

CHANNELS = ("in_app", "push")


@router.get(
    "/push/public-key",
    response_model=PushPublicKey,
    summary="VAPID public key for PushManager.subscribe",
    description="Pass it as `applicationServerKey`. The key is stable across restarts.",
    responses=UNAUTHORIZED,
)
async def get_public_key(_: CurrentUser) -> PushPublicKey:
    keys = await push.get_vapid_keys()
    return PushPublicKey(key=keys.public_key)


@router.post(
    "/push/subscriptions",
    response_model=PushSubscriptionOut,
    status_code=status.HTTP_201_CREATED,
    summary="Register this browser for web push",
    description="Idempotent per endpoint: a known endpoint is bound to the caller, its keys are "
    "refreshed and the answer is 204. The endpoint must be a public `https` URL.",
    responses={204: {"description": "The endpoint was already registered"}, **AUTHENTICATED},
)
async def subscribe(payload: PushSubscriptionIn, user: CurrentUser, db: DB):
    if not push.is_acceptable_endpoint(payload.endpoint):
        raise invalid_field("endpoint", "invalid_value", "The endpoint must be a public https URL")
    subscription, created = await push.subscribe(
        db, user, payload.endpoint, payload.keys.p256dh, payload.keys.auth
    )
    await commit(db)
    if not created:
        return Response(status_code=status.HTTP_204_NO_CONTENT)
    return subscription


@router.delete(
    "/push/subscriptions",
    status_code=status.HTTP_204_NO_CONTENT,
    summary="Remove this browser's push subscription",
    description="Answers 204 whether or not the caller had such a subscription.",
    responses=AUTHENTICATED,
)
async def unsubscribe(payload: PushUnsubscribeIn, user: CurrentUser, db: DB) -> Response:
    await push.unsubscribe(db, user, payload.endpoint)
    await commit(db)
    return Response(status_code=status.HTTP_204_NO_CONTENT)


def _preferences(user: User) -> dict[str, NotificationChannels]:
    return {
        notification_type: NotificationChannels(
            **{
                channel: channel_enabled(user.notification_prefs, notification_type, channel)
                for channel in CHANNELS
            }
        )
        for notification_type in NOTIFICATION_TYPES
    }


@router.get(
    "/users/me/notification-preferences",
    response_model=dict[str, NotificationChannels],
    tags=["Users"],
    summary="My notification preferences",
    description="One entry per notification type; everything is on by default.",
    responses=UNAUTHORIZED,
)
async def get_notification_preferences(user: CurrentUser) -> dict[str, NotificationChannels]:
    return _preferences(user)


@router.patch(  # alias with the same partial-update semantics, kept out of the docs
    "/users/me/notification-preferences",
    response_model=dict[str, NotificationChannels],
    include_in_schema=False,
)
@router.put(
    "/users/me/notification-preferences",
    response_model=dict[str, NotificationChannels],
    tags=["Users"],
    summary="Change my notification preferences",
    description="Accepts a partial map `{ type: { in_app?, push? } }`: types and channels that "
    "are left out keep their setting. Unknown types are rejected. Answers with the full map.",
    responses=AUTHENTICATED,
)
async def update_notification_preferences(
    payload: Annotated[dict[str, NotificationChannelsIn], Body()], user: CurrentUser, db: DB
) -> dict[str, NotificationChannels]:
    for notification_type in payload:
        if notification_type not in NOTIFICATION_TYPES:
            raise invalid_field(
                notification_type[:60], "invalid_value", "Unknown notification type"
            )
    prefs = dict(user.notification_prefs or {})
    for notification_type, change in payload.items():
        entry = {
            channel: channel_enabled(prefs, notification_type, channel) for channel in CHANNELS
        }
        entry.update(change.model_dump(exclude_none=True))
        prefs[notification_type] = entry
    user.notification_prefs = prefs  # a new dict, so the JSONB column is written
    await commit(db)
    return _preferences(user)
