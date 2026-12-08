"""Web push: VAPID key, subscriptions, localized delivery, failure isolation, preferences.

Nothing here touches the network: the blocking sender (``push._send``) and the DNS lookup
(``push._resolve``) are replaced, everything around them is the real code.
"""

import base64
import json
import string
import threading
import time
from types import SimpleNamespace

import pytest
from py_vapid import Vapid
from pywebpush import WebPushException

from app.core.config import settings
from app.core.crypto import decrypt
from app.core.text import has_dashes
from app.services import push, push_texts
from app.services.achievements import GOALS
from app.services.notifications import NOTIFICATION_TYPES
from tests.utils import (
    API,
    Account,
    add_member,
    create_project,
    create_task,
    execute,
    notifications,
    register,
)

LANGUAGES = ("en", "ru", "kk")
KEYS = {
    "p256dh": "BNcRdreALRFXTkOOUHK1EtK2wtaz5Ry4YfYCA_0QTpQtUbVlUls0VJXg7A8u"
    "-Ts1XbjhazAkj7I99e8QcYP7DkM",
    "auth": "tBHItJI5svbpez7KI4CCXg",
}
PREFS = f"{API}/users/me/notification-preferences"


def endpoint(name: str = "one") -> str:
    return f"https://push.example.com/send/{name}"


class Sender:
    """Stands in for the blocking pywebpush call."""

    def __init__(self) -> None:
        self.sent: list[tuple[str, dict]] = []
        self.error: Exception | None = None
        self.hold: threading.Event | None = None

    def __call__(self, target, payload: str, keys) -> None:
        if self.hold is not None:
            self.hold.wait(5)
        if self.error is not None:
            raise self.error
        self.sent.append((target.endpoint, json.loads(payload)))

    def payloads(self, name: str = "one") -> list[dict]:
        return [payload for sent_to, payload in self.sent if sent_to == endpoint(name)]


@pytest.fixture(autouse=True)
def sender(monkeypatch) -> Sender:
    fake = Sender()

    async def resolve(host: str) -> list[str]:
        return ["93.184.216.34"]

    monkeypatch.setattr(push, "_send", fake)
    monkeypatch.setattr(push, "_resolve", resolve)
    push.reset_vapid_cache()
    return fake


async def subscribe(client, account: Account, name: str = "one", **overrides):
    payload = {"endpoint": endpoint(name), "keys": KEYS, **overrides}
    return await client.post(f"{API}/push/subscriptions", json=payload, headers=account.headers)


async def subscriptions() -> list:
    return await execute(
        "SELECT user_id::text AS user_id, endpoint, p256dh, auth FROM push_subscriptions "
        "ORDER BY endpoint"
    )


async def member_with_push(client, language: str = "en", name: str = "one") -> Account:
    account = await register(client, language=language)
    assert (await subscribe(client, account, name)).status_code == 201
    return account


# --- VAPID key ----------------------------------------------------------------------------------


async def test_public_key_is_a_p256_point_and_survives_a_restart(client):
    account = await register(client)
    response = await client.get(f"{API}/push/public-key", headers=account.headers)
    assert response.status_code == 200
    key = response.json()["key"]
    assert set(key) <= set(string.ascii_letters + string.digits + "-_")
    raw = base64.urlsafe_b64decode(key + "=" * (-len(key) % 4))
    assert len(raw) == 65 and raw[0] == 4  # uncompressed point

    push.reset_vapid_cache()  # "restart": the key must come back from the database
    again = await client.get(f"{API}/push/public-key", headers=account.headers)
    assert again.json()["key"] == key
    assert await execute("SELECT count(*) FROM app_settings") == [(1,)]


async def test_generated_private_key_is_encrypted_at_rest_and_can_sign(client):
    account = await register(client)
    await client.get(f"{API}/push/public-key", headers=account.headers)
    rows = await execute("SELECT key, value FROM app_settings")
    assert [row.key for row in rows] == ["vapid_private_key"]
    keys = await push.get_vapid_keys()
    assert keys.private_key not in rows[0].value and rows[0].value.startswith("gAAAA")
    assert decrypt(rows[0].value) == keys.private_key

    headers = Vapid.from_string(keys.private_key).sign(
        {"sub": settings.vapid_subject, "aud": "https://push.example.com"}
    )
    assert headers["Authorization"].startswith("vapid ") and keys.public_key in str(headers)


async def test_private_key_from_the_environment_wins(client, monkeypatch):
    account = await register(client)
    monkeypatch.setattr(settings, "vapid_private_key", push._generate_private_key())
    expected = push._keys_from(settings.vapid_private_key).public_key
    response = await client.get(f"{API}/push/public-key", headers=account.headers)
    assert response.json()["key"] == expected
    assert await execute("SELECT count(*) FROM app_settings") == [(0,)]


async def test_push_endpoints_require_authentication(client):
    assert (await client.get(f"{API}/push/public-key")).status_code == 401
    body = {"endpoint": endpoint(), "keys": KEYS}
    assert (await client.post(f"{API}/push/subscriptions", json=body)).status_code == 401
    removed = await client.request("DELETE", f"{API}/push/subscriptions", json=body)
    assert removed.status_code == 401
    assert (await client.get(PREFS)).status_code == 401
    assert (await client.put(PREFS, json={})).status_code == 401


# --- Subscriptions ------------------------------------------------------------------------------


async def test_subscribe_is_an_upsert_by_endpoint(client):
    account = await register(client)
    created = await subscribe(client, account)
    assert created.status_code == 201
    assert created.json()["endpoint"] == endpoint()
    assert set(created.json()) == {"id", "endpoint", "created_at"}

    again = await subscribe(client, account, keys={"p256dh": "bmV3LWtleQ", "auth": "bmV3"})
    assert again.status_code == 204 and again.content == b""
    rows = await subscriptions()
    assert [(row.user_id, row.p256dh, row.auth) for row in rows] == [
        (account.id, "bmV3LWtleQ", "bmV3")
    ]


async def test_known_endpoint_is_rebound_to_the_user_who_subscribes(client, sender):
    """Two people sharing a browser: pushes go to whoever subscribed last."""
    alice, bob = await register(client), await register(client)
    assert (await subscribe(client, alice)).status_code == 201
    assert (await subscribe(client, bob)).status_code == 204
    assert [row.user_id for row in await subscriptions()] == [bob.id]

    owner = await register(client)
    project = await create_project(client, owner)
    await add_member(client, owner, project["id"], alice.id)
    await push.drain()
    assert sender.sent == []


@pytest.mark.parametrize(
    "bad",
    [
        "http://push.example.com/send/x",
        "ftp://push.example.com/x",
        "https://localhost/x",
        "https://127.0.0.1/x",
        "https://10.1.2.3/x",
        "https://192.168.1.10:8443/x",
        "https://172.16.0.1/x",
        "https://169.254.169.254/latest/meta-data",
        "https://[::1]/x",
        "https://[fd00::1]/x",
        "https://[::ffff:127.0.0.1]/x",
        "https://0.0.0.0/x",
        "https://intranet/x",
        "https://printer.local/x",
        "https://db.internal/x",
        "https://user:secret@push.example.com/x",
        "https:///x",
        "not a url",
        "https://push.example.com/" + "a" * 2000,
    ],
)
async def test_unsafe_endpoints_are_rejected(client, bad):
    account = await register(client)
    response = await client.post(
        f"{API}/push/subscriptions",
        json={"endpoint": bad, "keys": KEYS},
        headers=account.headers,
    )
    assert response.status_code == 422, bad
    assert "endpoint" in response.json()["error"]["fields"]
    assert await subscriptions() == []


async def test_subscription_keys_are_validated(client):
    account = await register(client)
    for keys, field in (
        ({"p256dh": "", "auth": "abc"}, "keys.p256dh"),
        ({"p256dh": "abc"}, "keys.auth"),
        ({"p256dh": "abc", "auth": "x" * 256}, "keys.auth"),
        ({"p256dh": "has space", "auth": "abc"}, "keys.p256dh"),
    ):
        response = await subscribe(client, account, keys=keys)
        assert response.status_code == 422, keys
        assert field in response.json()["error"]["fields"]
    missing = await client.post(
        f"{API}/push/subscriptions", json={"endpoint": endpoint()}, headers=account.headers
    )
    assert missing.json()["error"]["fields"] == {"keys": "required"}


async def test_only_the_newest_subscriptions_of_a_user_are_kept(client, monkeypatch):
    monkeypatch.setattr(push, "MAX_SUBSCRIPTIONS_PER_USER", 3)
    account, other = await register(client), await register(client)
    await subscribe(client, other, "other")
    for index in range(5):
        assert (await subscribe(client, account, f"n{index}")).status_code == 201
    rows = await subscriptions()
    assert sorted(row.endpoint for row in rows if row.user_id == account.id) == [
        endpoint("n2"),
        endpoint("n3"),
        endpoint("n4"),
    ]
    assert [row.endpoint for row in rows if row.user_id == other.id] == [endpoint("other")]


async def test_unsubscribe_removes_only_my_own_subscription(client):
    alice, bob = await register(client), await register(client)
    await subscribe(client, alice, "alice")
    await subscribe(client, bob, "bob")

    foreign = await client.request(
        "DELETE",
        f"{API}/push/subscriptions",
        json={"endpoint": endpoint("alice")},
        headers=bob.headers,
    )
    assert foreign.status_code == 204
    assert len(await subscriptions()) == 2

    own = await client.request(
        "DELETE",
        f"{API}/push/subscriptions",
        json={"endpoint": endpoint("alice")},
        headers=alice.headers,
    )
    assert own.status_code == 204
    assert [row.user_id for row in await subscriptions()] == [bob.id]
    unknown = await client.request(
        "DELETE",
        f"{API}/push/subscriptions",
        json={"endpoint": endpoint("nobody")},
        headers=alice.headers,
    )
    assert unknown.status_code == 204


# --- Delivery -----------------------------------------------------------------------------------


@pytest.mark.parametrize(
    ("language", "title", "phrase"),
    [
        ("en", "New project", "added you to the project"),
        ("ru", "Новый проект", "добавляет вас в проект"),
        ("kk", "Жаңа жоба", "жобасына қосты"),
    ],
)
async def test_notification_is_pushed_in_the_recipients_language(
    client, sender, language, title, phrase
):
    owner = await register(client, full_name="Aliya Nurlanova", language="en")
    member = await member_with_push(client, language)
    project = await create_project(client, owner, name="Robotics")
    await add_member(client, owner, project["id"], member.id)
    await push.drain()

    assert len(sender.sent) == 1
    payload = sender.payloads()[0]
    assert set(payload) == {"title", "body", "url", "tag"}
    assert payload["title"] == title
    assert phrase in payload["body"]
    assert "Aliya Nurlanova" in payload["body"] and "Robotics" in payload["body"]
    assert payload["url"] == f"/app/projects/{project['id']}"
    assert payload["tag"] == f"project_added:{project['id']}"
    # The in-app notification is there as well.
    assert [n["type"] for n in await notifications(client, member)] == ["project_added"]


async def test_every_browser_of_the_recipient_gets_the_push_and_nobody_else(client, sender):
    owner = await register(client)
    await subscribe(client, owner, "owner")
    member = await member_with_push(client, "ru", "phone")
    await subscribe(client, member, "laptop")
    bystander = await member_with_push(client, "en", "bystander")
    project = await create_project(client, owner)
    await add_member(client, owner, project["id"], member.id)
    await add_member(client, owner, project["id"], bystander.id)
    sender.sent.clear()
    await push.drain()
    sender.sent.clear()

    task = await create_task(client, owner, project["id"], "Собрать робота", assignee_id=member.id)
    await push.drain()
    assert sorted(sent_to for sent_to, _ in sender.sent) == [endpoint("laptop"), endpoint("phone")]
    payload = sender.payloads("phone")[0]
    assert payload["title"] == "Новая задача" and "«Собрать робота»" in payload["body"]
    assert payload["url"] == f"/app/projects/{project['id']}/board?task={task['id']}"


async def test_failing_sender_never_fails_the_request(client, sender):
    owner = await register(client)
    member = await member_with_push(client)
    project = await create_project(client, owner)
    sender.error = RuntimeError("push service exploded")

    added = await client.post(
        f"{API}/projects/{project['id']}/members",
        json={"user_id": member.id},
        headers=owner.headers,
    )
    assert added.status_code == 201
    await push.drain()
    assert sender.sent == []
    assert len(await subscriptions()) == 1  # an ordinary failure keeps the subscription
    assert len(await notifications(client, member)) == 1


async def test_slow_sender_does_not_delay_the_request_and_times_out(client, sender, monkeypatch):
    monkeypatch.setattr(settings, "push_timeout_seconds", 0.2)
    owner = await register(client)
    member = await member_with_push(client)
    project = await create_project(client, owner)
    sender.hold = threading.Event()  # the push service never answers
    try:
        added = await client.post(
            f"{API}/projects/{project['id']}/members",
            json={"user_id": member.id},
            headers=owner.headers,
        )
        # The request is answered while the sender is still stuck.
        assert added.status_code == 201
        assert not sender.hold.is_set() and sender.sent == []
        assert len(await notifications(client, member)) == 1

        started = time.monotonic()
        await push.drain()  # gives up after the timeout instead of waiting for the sender
        assert time.monotonic() - started < 3
        assert len(await subscriptions()) == 1
    finally:
        sender.hold.set()


async def test_dispatch_returns_immediately_and_survives_bad_input():
    import uuid

    started = time.monotonic()
    push.dispatch([])
    push.dispatch([push.PushItem(uuid.uuid4(), "no_such_type", {"x": object()})])
    assert time.monotonic() - started < 0.05
    await push.drain()


async def test_gone_subscription_is_deleted(client, sender):
    owner = await register(client)
    member = await member_with_push(client, name="dead")
    other = await member_with_push(client, name="alive")
    project = await create_project(client, owner)
    sender.error = push.SubscriptionGoneError()
    await add_member(client, owner, project["id"], member.id)
    await push.drain()
    assert [row.user_id for row in await subscriptions()] == [other.id]


@pytest.mark.parametrize(("status", "gone"), [(410, True), (404, True), (500, False), (429, False)])
async def test_only_404_and_410_from_the_push_service_mean_gone(monkeypatch, status, gone):
    """The real ``_send`` (un-mocked) around a mocked pywebpush call."""
    monkeypatch.undo()
    calls = []

    def webpush(**kwargs):
        calls.append(kwargs)
        raise WebPushException("Push failed", response=SimpleNamespace(status_code=status))

    monkeypatch.setattr(push, "webpush", webpush)
    target = push.Target(endpoint(), KEYS["p256dh"], KEYS["auth"])
    keys = push._keys_from(push._generate_private_key())
    with pytest.raises(push.SubscriptionGoneError if gone else WebPushException):
        push._send(target, "{}", keys)
    assert calls[0]["subscription_info"] == {"endpoint": endpoint(), "keys": KEYS}
    assert calls[0]["vapid_claims"] == {"sub": settings.vapid_subject}
    assert calls[0]["timeout"] == settings.push_timeout_seconds


async def test_endpoint_resolving_to_a_private_address_is_never_contacted(
    client, sender, monkeypatch
):
    owner = await register(client)
    member = await member_with_push(client)
    project = await create_project(client, owner)

    async def resolve(host: str) -> list[str]:
        return ["93.184.216.34", "10.0.0.5"]  # one private address is enough to refuse

    monkeypatch.setattr(push, "_resolve", resolve)
    await add_member(client, owner, project["id"], member.id)
    await push.drain()
    assert sender.sent == []


async def test_endpoint_checks():
    assert push.is_acceptable_endpoint("https://fcm.googleapis.com/fcm/send/abc")
    assert push.is_acceptable_endpoint("https://8.8.8.8/x")
    assert await push.is_deliverable_endpoint("https://8.8.8.8/x")
    assert not await push.is_deliverable_endpoint("https://127.0.0.1/x")
    assert not push._is_public_ip("100.64.0.1")  # carrier-grade NAT
    assert not push._is_public_ip("224.0.0.1")  # multicast
    assert not push._is_public_ip("fe80::1%eth0")
    assert not push._is_public_ip("garbage")


# --- Preferences --------------------------------------------------------------------------------


async def test_preferences_default_to_everything_on(client):
    account = await register(client)
    response = await client.get(PREFS, headers=account.headers)
    assert response.status_code == 200
    assert response.json() == {kind: {"in_app": True, "push": True} for kind in NOTIFICATION_TYPES}


async def test_preferences_accept_a_partial_map(client):
    account = await register(client)
    response = await client.put(
        PREFS,
        json={"task_assigned": {"push": False}, "mention": {"in_app": False, "push": False}},
        headers=account.headers,
    )
    assert response.status_code == 200
    body = response.json()
    assert set(body) == set(NOTIFICATION_TYPES)
    assert body["task_assigned"] == {"in_app": True, "push": False}
    assert body["mention"] == {"in_app": False, "push": False}
    assert body["task_updated"] == {"in_app": True, "push": True}

    # A later partial update keeps what was set before; PATCH is an alias of PUT.
    patched = await client.patch(
        PREFS, json={"task_assigned": {"in_app": False}}, headers=account.headers
    )
    assert patched.status_code == 200
    assert patched.json()["task_assigned"] == {"in_app": False, "push": False}
    assert patched.json()["mention"] == {"in_app": False, "push": False}
    assert (await client.get(PREFS, headers=account.headers)).json() == patched.json()

    back = await client.put(
        PREFS, json={"task_assigned": {"in_app": True, "push": True}}, headers=account.headers
    )
    assert back.json()["task_assigned"] == {"in_app": True, "push": True}


async def test_preferences_reject_unknown_types_and_bad_values(client):
    account = await register(client)
    unknown = await client.put(
        PREFS,
        json={"task_assigned": {"push": False}, "weather": {"push": False}},
        headers=account.headers,
    )
    assert unknown.status_code == 422
    assert unknown.json()["error"]["fields"] == {"weather": "invalid_value"}
    # Nothing of the rejected request was stored.
    assert (await client.get(PREFS, headers=account.headers)).json()["task_assigned"] == {
        "in_app": True,
        "push": True,
    }
    for bad in ({"task_assigned": {"push": "sometimes"}}, {"task_assigned": True}, ["x"]):
        response = await client.put(PREFS, json=bad, headers=account.headers)
        assert response.status_code == 422, bad


async def test_preferences_are_honoured_per_channel(client, sender):
    owner = await register(client)
    quiet = await member_with_push(client, name="quiet")
    push_only = await member_with_push(client, name="push-only")
    silent = await member_with_push(client, name="silent")
    await client.put(PREFS, json={"project_added": {"push": False}}, headers=quiet.headers)
    await client.put(PREFS, json={"project_added": {"in_app": False}}, headers=push_only.headers)
    await client.put(
        PREFS, json={"project_added": {"in_app": False, "push": False}}, headers=silent.headers
    )

    project = await create_project(client, owner)
    for member in (quiet, push_only, silent):
        await add_member(client, owner, project["id"], member.id)
    await push.drain()

    assert [sent_to for sent_to, _ in sender.sent] == [endpoint("push-only")]
    assert len(await notifications(client, quiet)) == 1
    assert await notifications(client, push_only) == []
    assert await notifications(client, silent) == []

    # Other types are not affected by the switch.
    sender.sent.clear()
    await create_task(client, owner, project["id"], "Task", assignee_id=silent.id)
    await push.drain()
    assert [sent_to for sent_to, _ in sender.sent] == [endpoint("silent")]
    assert [n["type"] for n in await notifications(client, silent)] == ["task_assigned"]


async def test_preferences_are_personal(client):
    alice, bob = await register(client), await register(client)
    await client.put(PREFS, json={"mention": {"push": False}}, headers=alice.headers)
    assert (await client.get(PREFS, headers=bob.headers)).json()["mention"]["push"] is True


# --- Texts --------------------------------------------------------------------------------------

SAMPLE = {
    "actor": {"id": "1", "username": "aliya", "full_name": "Aliya Nurlanova", "avatar_url": None},
    "task_id": "11111111-1111-1111-1111-111111111111",
    "task_title": "Build the robot",
    "project_id": "22222222-2222-2222-2222-222222222222",
    "project_name": "Robotics",
    "team_id": "33333333-3333-3333-3333-333333333333",
    "team_name": "Makers",
    "invitation_id": "44444444-4444-4444-4444-444444444444",
    "meeting_id": "55555555-5555-5555-5555-555555555555",
    "poll_id": "66666666-6666-6666-6666-666666666666",
    "title": "Sprint review",
    "starts_at": "2026-12-11T14:30:00Z",
    "deadline": "2026-12-11",
    "hours_left": 5,
    "status": "in_progress",
    "changes": ["title"],
    "excerpt": "Looks good to me",
    "question": "When do we meet?",
    "where": "chat",
    "key": "first_task_done",
}


def all_template_strings() -> list[str]:
    found = []
    for by_language in push_texts.TEMPLATES.values():
        for title, body in by_language.values():
            found += [title, body]
    for by_language in push_texts.MENTION_BODIES.values():
        found += list(by_language.values())
    for title, body in push_texts.FALLBACK.values():
        found += [title, body]
    for table in (push_texts.STATUSES, push_texts.ACHIEVEMENTS):
        for by_language in table.values():
            found += list(by_language.values())
    found += [*push_texts.SOMEONE.values(), *push_texts.UNNAMED.values()]
    return found


def test_every_notification_type_has_a_text_in_every_language():
    assert set(push_texts.TEMPLATES) == set(NOTIFICATION_TYPES)
    for kind in NOTIFICATION_TYPES:
        assert set(push_texts.TEMPLATES[kind]) == set(LANGUAGES), kind
        for language in LANGUAGES:
            title, body = push_texts.TEMPLATES[kind][language]
            assert title.strip() and body.strip(), (kind, language)
    for where in ("chat", "task_comment"):
        assert set(push_texts.MENTION_BODIES[where]) == set(LANGUAGES)
    assert set(push_texts.ACHIEVEMENTS) == set(GOALS)
    for table in (push_texts.ACHIEVEMENTS, push_texts.STATUSES):
        assert all(set(by_language) == set(LANGUAGES) for by_language in table.values())


def test_no_push_text_contains_an_em_or_en_dash():
    strings = all_template_strings()
    assert len(strings) > 6 * len(NOTIFICATION_TYPES)
    assert [text for text in strings if has_dashes(text)] == []


@pytest.mark.parametrize("language", LANGUAGES)
@pytest.mark.parametrize("kind", NOTIFICATION_TYPES)
def test_rendered_push_is_complete_and_dash_free(kind, language):
    variants = [SAMPLE]
    if kind == "mention":
        variants.append({**SAMPLE, "where": "task_comment"})
    if kind == "task_status_changed":
        variants += [{**SAMPLE, "status": status} for status in ("not_done", "done")]
    if kind == "achievement_unlocked":
        variants += [{"key": key} for key in GOALS]
    for data in variants:
        text = push_texts.render(kind, data, language)
        for part in (text.title, text.body):
            assert part and "{" not in part and "}" not in part, (kind, language, part)
            assert not has_dashes(part), (kind, language, part)
            assert "None" not in part
        assert text.url.startswith("/app") and text.tag.startswith(kind)
        assert len(json.dumps(text.payload(), ensure_ascii=False).encode()) < 2000


@pytest.mark.parametrize("language", LANGUAGES)
def test_kazakh_and_russian_texts_are_cyrillic_and_english_is_not(language):
    cyrillic = sum(
        any("Ѐ" <= char <= "ӿ" for char in body)
        for kind in NOTIFICATION_TYPES
        for body in push_texts.TEMPLATES[kind][language]
    )
    assert cyrillic == (0 if language == "en" else 2 * len(NOTIFICATION_TYPES))


def test_kazakh_texts_use_kazakh_letters():
    kazakh = "".join(
        part for kind in NOTIFICATION_TYPES for part in push_texts.TEMPLATES[kind]["kk"]
    ).lower()
    missing = [letter for letter in "ғқңөі" if letter not in kazakh]
    assert missing == []


@pytest.mark.parametrize("language", LANGUAGES)
def test_dashes_in_user_content_are_normalised_and_long_content_is_cut(language):
    data = {
        **SAMPLE,
        "task_title": "Plan — phase 1–2",
        "project_name": "Alpha — Beta",
        "excerpt": "wait — what? " * 50,
        "actor": {"username": "x", "full_name": "Anna–Maria"},
    }
    for kind in NOTIFICATION_TYPES:
        text = push_texts.render(kind, data, language)
        assert not has_dashes(text.title + text.body), kind
        assert len(text.body) <= 240
    assert "Plan - phase 1-2" in push_texts.render("task_assigned", data, language).body


def test_missing_data_and_unknown_types_still_give_a_sentence():
    for language in LANGUAGES:
        for kind in NOTIFICATION_TYPES:
            text = push_texts.render(kind, {}, language)
            assert text.title and text.body and "{" not in text.body
            assert text.url.startswith("/app")
        unknown = push_texts.render("brand_new_type", {"project_id": "p1"}, language)
        assert unknown.title == "DreamTeam" and unknown.body
        assert unknown.url == "/app/projects/p1"
    assert push_texts.render("project_added", SAMPLE, "de").title == "New project"
    assert push_texts.render("project_added", SAMPLE, None).title == "New project"


def test_urls_and_tags_point_at_the_right_place():
    project = f"/app/projects/{SAMPLE['project_id']}"
    task = f"{project}/board?task={SAMPLE['task_id']}"
    expected = {
        "task_assigned": task,
        "task_comment": task,
        "deadline_soon": task,
        "team_invitation": "/app/invitations",
        "invitation_accepted": f"/app/teams/{SAMPLE['team_id']}",
        "team_removed": "/app/teams",
        "project_added": project,
        "poll_created": f"{project}/chat",
        "meeting_scheduled": project,
        "achievement_unlocked": "/app",
    }
    for kind, url in expected.items():
        assert push_texts.render(kind, SAMPLE, "en").url == url, kind
    assert push_texts.render("mention", SAMPLE, "en").url == f"{project}/chat"
    in_comment = push_texts.render("mention", {**SAMPLE, "where": "task_comment"}, "en")
    assert in_comment.url == task and "comment" in in_comment.body
    assert push_texts.render("achievement_unlocked", {"key": "planner"}, "ru").tag == (
        "achievement_unlocked:planner"
    )
    meeting = push_texts.render("meeting_scheduled", SAMPLE, "ru")
    assert "11.12.2026, 14:30 UTC" in meeting.body
    assert "Dec 11" in push_texts.render("deadline_soon", SAMPLE, "en").body
