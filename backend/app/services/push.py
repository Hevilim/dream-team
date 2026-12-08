"""Web Push delivery (contract v2, E2).

:func:`dispatch` is called by the outbox right after a transaction commits, with one item per
(recipient, notification) whose push channel is enabled. It must return immediately: sending
happens in a background task and can never block or fail the request that caused it.
"""

import uuid
from dataclasses import dataclass


@dataclass(frozen=True, slots=True)
class PushItem:
    user_id: uuid.UUID
    type: str
    data: dict


def dispatch(items: list[PushItem]) -> None:
    """Send the notifications as web pushes, fire-and-forget."""
    # Implemented by the platform track (VAPID keys, localized texts, subscription clean-up).
