"""Web Push delivery (contract v2, E2).

:func:`dispatch` is called by the outbox right after a transaction commits, with one item per
(recipient, notification) whose push channel is enabled. It must return immediately: sending
happens in a background task and can never block or fail the request that caused it.

The VAPID key pair identifies this server to the push services. The private key comes from
``VAPID_PRIVATE_KEY`` or, when that is empty, is generated on first use and kept in the encrypted
``app_settings`` table, so browsers stay subscribed across restarts.

Subscription endpoints are URLs supplied by clients, so they are treated as hostile: only
``https`` is accepted and a host that is, or resolves to, a non-public address is refused
(checked when the subscription is stored and again before every delivery).
"""

import asyncio
import base64
import ipaddress
import json
import logging
import socket
import uuid
from dataclasses import dataclass
from urllib.parse import urlsplit

from cryptography.hazmat.primitives import serialization
from cryptography.hazmat.primitives.asymmetric import ec
from py_vapid import Vapid
from pywebpush import WebPushException, webpush
from sqlalchemy import delete, select
from sqlalchemy.dialects.postgresql import insert
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.config import settings
from app.core.database import SessionLocal
from app.models import AppSetting, PushSubscription, User
from app.services import push_texts

logger = logging.getLogger("dreamteam.push")

VAPID_SETTING_KEY = "vapid_private_key"
MAX_SUBSCRIPTIONS_PER_USER = 20
# How long a push service keeps a message for a device that is offline.
TTL_SECONDS = 24 * 3600
_CONCURRENCY = 8
_GONE = (404, 410)


@dataclass(frozen=True, slots=True)
class PushItem:
    user_id: uuid.UUID
    type: str
    data: dict


@dataclass(frozen=True, slots=True)
class Target:
    """What the sender needs to know about one subscription."""

    endpoint: str
    p256dh: str
    auth: str


class SubscriptionGoneError(Exception):
    """The push service says the subscription no longer exists (404 / 410)."""


# --- VAPID keys ---------------------------------------------------------------------------------


@dataclass(frozen=True, slots=True)
class VapidKeys:
    private_key: str  # base64url of the raw 32-byte P-256 scalar
    public_key: str  # base64url of the uncompressed point = the browser's applicationServerKey


_vapid: VapidKeys | None = None


def _b64url(raw: bytes) -> str:
    return base64.urlsafe_b64encode(raw).rstrip(b"=").decode("ascii")


def _b64url_decode(text: str) -> bytes:
    return base64.urlsafe_b64decode(text + "=" * (-len(text) % 4))


def _load_private_key(text: str) -> ec.EllipticCurvePrivateKey:
    """Accept a PEM, or base64url of the raw scalar / of a DER structure."""
    text = text.strip()
    if "BEGIN" in text:
        key = serialization.load_pem_private_key(text.encode("ascii"), password=None)
    else:
        raw = _b64url_decode("".join(text.split()))
        if len(raw) == 32:
            key = ec.derive_private_key(int.from_bytes(raw, "big"), ec.SECP256R1())
        else:
            key = serialization.load_der_private_key(raw, password=None)
    if not isinstance(key, ec.EllipticCurvePrivateKey) or key.curve.name != "secp256r1":
        raise ValueError("The VAPID key must be a P-256 private key")
    return key


def _keys_from(text: str) -> VapidKeys:
    key = _load_private_key(text)
    scalar = key.private_numbers().private_value.to_bytes(32, "big")
    point = key.public_key().public_bytes(
        serialization.Encoding.X962, serialization.PublicFormat.UncompressedPoint
    )
    return VapidKeys(private_key=_b64url(scalar), public_key=_b64url(point))


def _generate_private_key() -> str:
    key = ec.generate_private_key(ec.SECP256R1())
    return _b64url(key.private_numbers().private_value.to_bytes(32, "big"))


async def get_vapid_keys() -> VapidKeys:
    """The server's key pair: from the environment, else from the database (created once)."""
    global _vapid
    if _vapid is not None:
        return _vapid
    if settings.vapid_private_key.strip():
        _vapid = _keys_from(settings.vapid_private_key)
        return _vapid
    query = select(AppSetting.value).where(AppSetting.key == VAPID_SETTING_KEY)
    async with SessionLocal() as db:  # own short transaction, independent of any request
        stored = await db.scalar(query)
        if not stored:
            # Two first calls may race: the insert that loses is ignored and the winner is read.
            await db.execute(
                insert(AppSetting)
                .values(key=VAPID_SETTING_KEY, value=_generate_private_key())
                .on_conflict_do_nothing(index_elements=[AppSetting.key])
            )
            await db.commit()
            stored = await db.scalar(query)
    _vapid = _keys_from(stored)
    return _vapid


def reset_vapid_cache() -> None:
    """Forget the cached key pair (tests; the next call reads the environment/database again)."""
    global _vapid
    _vapid = None


# --- Endpoint safety (SSRF) ---------------------------------------------------------------------


def _is_public_ip(address: str) -> bool:
    try:
        ip = ipaddress.ip_address(address.split("%", 1)[0])
    except ValueError:
        return False
    if ip.version == 6 and ip.ipv4_mapped is not None:
        ip = ip.ipv4_mapped
    # ``is_global`` excludes loopback, private, link-local, CGNAT, reserved and documentation
    # ranges; multicast is excluded explicitly.
    return ip.is_global and not ip.is_multicast


def endpoint_host(endpoint: str) -> str | None:
    """Host of a syntactically acceptable endpoint (https, no credentials), else ``None``."""
    try:
        parts = urlsplit(endpoint)
        host = parts.hostname
        parts.port  # noqa: B018 - raises ValueError for a malformed port
    except ValueError:
        return None
    if parts.scheme != "https" or not host or parts.username or parts.password:
        return None
    return host.lower().rstrip(".")


def is_acceptable_endpoint(endpoint: str) -> bool:
    """Cheap, offline check used when a subscription is stored.

    Rejects everything but ``https`` and hosts that are literally local: IP literals outside the
    public ranges, ``localhost`` and single-label / ``.local`` / ``.internal`` names.
    """
    host = endpoint_host(endpoint)
    if host is None:
        return False
    try:
        ipaddress.ip_address(host)
    except ValueError:
        return (
            "." in host
            and host != "localhost"
            and not host.endswith((".localhost", ".local", ".internal", ".lan", ".home.arpa"))
        )
    return _is_public_ip(host)


async def _resolve(host: str) -> list[str]:
    """Every address the host name resolves to."""
    loop = asyncio.get_running_loop()
    infos = await loop.getaddrinfo(host, 443, type=socket.SOCK_STREAM)
    return [info[4][0] for info in infos]


async def is_deliverable_endpoint(endpoint: str) -> bool:
    """Full check before sending: additionally, *every* resolved address must be public."""
    if not is_acceptable_endpoint(endpoint):
        return False
    host = endpoint_host(endpoint)
    try:
        ipaddress.ip_address(host)
        return True  # a public IP literal, already checked
    except ValueError:
        pass
    try:
        addresses = await _resolve(host)
    except OSError:
        return False
    return bool(addresses) and all(_is_public_ip(address) for address in addresses)


# --- Subscriptions ------------------------------------------------------------------------------


async def subscribe(
    db: AsyncSession, user: User, endpoint: str, p256dh: str, auth: str
) -> tuple[PushSubscription, bool]:
    """Store a browser subscription for the user; returns ``(subscription, created)``.

    An endpoint identifies one browser profile, so a known endpoint is re-bound to the current
    user (somebody else logged in on that browser) and its keys are refreshed.
    """
    existing = await db.scalar(
        select(PushSubscription).where(PushSubscription.endpoint == endpoint).with_for_update()
    )
    if existing is not None:
        existing.user_id = user.id
        existing.p256dh = p256dh
        existing.auth = auth
        return existing, False

    inserted = await db.scalar(
        insert(PushSubscription)
        .values(id=uuid.uuid4(), user_id=user.id, endpoint=endpoint, p256dh=p256dh, auth=auth)
        .on_conflict_do_update(
            index_elements=[PushSubscription.endpoint],
            set_={"user_id": user.id, "p256dh": p256dh, "auth": auth},
        )
        .returning(PushSubscription.id)
    )
    subscription = await db.get(PushSubscription, inserted)
    # Keep the newest subscriptions only (a browser that re-subscribes leaves old rows behind).
    stale = list(
        await db.scalars(
            select(PushSubscription.id)
            .where(PushSubscription.user_id == user.id)
            .order_by(PushSubscription.created_at.desc(), PushSubscription.id)
            .offset(MAX_SUBSCRIPTIONS_PER_USER)
        )
    )
    if stale:
        await db.execute(delete(PushSubscription).where(PushSubscription.id.in_(stale)))
    return subscription, True


async def unsubscribe(db: AsyncSession, user: User, endpoint: str) -> None:
    """Remove the caller's subscription for this endpoint (other users' rows are not touched)."""
    await db.execute(
        delete(PushSubscription).where(
            PushSubscription.endpoint == endpoint, PushSubscription.user_id == user.id
        )
    )


# --- Delivery -----------------------------------------------------------------------------------

# Strong references: the event loop only keeps weak ones to running tasks.
_tasks: set[asyncio.Task] = set()


def dispatch(items: list[PushItem]) -> None:
    """Send the notifications as web pushes, fire-and-forget."""
    if not items:
        return
    try:
        loop = asyncio.get_running_loop()
    except RuntimeError:  # no event loop (a synchronous script): nothing can be sent
        logger.warning("No running event loop; %d web push(es) skipped", len(items))
        return
    task = loop.create_task(_deliver_all(list(items)))
    _tasks.add(task)
    task.add_done_callback(_tasks.discard)


async def drain() -> None:
    """Wait until every delivery started so far has finished (shutdown and tests)."""
    while _tasks:
        await asyncio.gather(*list(_tasks), return_exceptions=True)


def _send(target: Target, payload: str, keys: VapidKeys) -> None:
    """Blocking delivery of one push (runs in a worker thread)."""
    try:
        webpush(
            subscription_info={
                "endpoint": target.endpoint,
                "keys": {"p256dh": target.p256dh, "auth": target.auth},
            },
            data=payload,
            vapid_private_key=Vapid.from_string(keys.private_key),
            vapid_claims={"sub": settings.vapid_subject},
            ttl=TTL_SECONDS,
            timeout=settings.push_timeout_seconds,
        )
    except WebPushException as exc:
        if exc.status_code in _GONE:
            raise SubscriptionGoneError from exc
        raise


async def _deliver_one(
    target: Target, payload: str, keys: VapidKeys, limit: asyncio.Semaphore
) -> bool:
    """Send one push; ``True`` means the subscription is dead and should be deleted."""
    async with limit:
        try:
            if not await is_deliverable_endpoint(target.endpoint):
                logger.warning("Refusing to push to a non-public endpoint")
                return False
            await asyncio.wait_for(
                asyncio.to_thread(_send, target, payload, keys),
                timeout=settings.push_timeout_seconds,
            )
        except SubscriptionGoneError:
            return True
        except TimeoutError:
            logger.warning("Web push timed out after %.1f s", settings.push_timeout_seconds)
        except Exception as exc:
            # The endpoint is a capability URL: only its host is logged.
            logger.warning(
                "Web push to %s failed: %s",
                endpoint_host(target.endpoint),
                type(exc).__name__,
            )
        return False


async def _deliver_all(items: list[PushItem]) -> None:
    try:
        user_ids = {item.user_id for item in items}
        async with SessionLocal() as db:
            rows = (
                await db.execute(
                    select(
                        PushSubscription.user_id,
                        PushSubscription.endpoint,
                        PushSubscription.p256dh,
                        PushSubscription.auth,
                        User.language,
                    )
                    .join(User, User.id == PushSubscription.user_id)
                    .where(PushSubscription.user_id.in_(user_ids), User.is_active)
                )
            ).all()
        if not rows:
            return
        keys = await get_vapid_keys()

        limit = asyncio.Semaphore(_CONCURRENCY)
        jobs = []
        for item in items:
            payloads: dict[str, str] = {}  # one rendering per language
            for user_id, endpoint, p256dh, auth, language in rows:
                if user_id != item.user_id:
                    continue
                if language not in payloads:
                    text = push_texts.render(item.type, item.data, language)
                    payloads[language] = json.dumps(text.payload(), ensure_ascii=False)
                target = Target(endpoint, p256dh, auth)
                jobs.append((endpoint, _deliver_one(target, payloads[language], keys, limit)))

        results = await asyncio.gather(*(job for _, job in jobs))
        gone = {endpoint for (endpoint, _), dead in zip(jobs, results, strict=True) if dead}
        if gone:
            async with SessionLocal() as db:
                await db.execute(
                    delete(PushSubscription).where(PushSubscription.endpoint.in_(gone))
                )
                await db.commit()
    except Exception:
        logger.exception("Web push delivery failed")
