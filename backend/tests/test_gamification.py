"""Onboarding dismissal, achievements (hooks + catch-up) and personal statistics."""

import uuid
from datetime import UTC, datetime, timedelta

from sqlalchemy import text

from app.core.database import SessionLocal
from app.services import achievements, stats
from app.services.outbox import commit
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

KEYS = [
    "first_task_done",
    "ten_tasks_done",
    "fifty_tasks_done",
    "streak_3",
    "streak_7",
    "early_bird",
    "team_player",
    "planner",
    "on_time_10",
]
GOALS = dict(zip(KEYS, [1, 10, 50, 3, 7, 5, 50, 1, 10], strict=True))


async def get_achievements(client, account: Account) -> dict[str, dict]:
    response = await client.get(f"{API}/users/me/achievements", headers=account.headers)
    assert response.status_code == 200, response.text
    assert [item["key"] for item in response.json()] == KEYS
    return {item["key"]: item for item in response.json()}


async def unlocked_notifications(client, account: Account) -> list[str]:
    return sorted(
        n["data"]["key"]
        for n in await notifications(client, account)
        if n["type"] == "achievement_unlocked"
    )


async def workspace(client) -> tuple[Account, Account, str]:
    owner, member = await register(client), await register(client)
    project = await create_project(client, owner)
    await add_member(client, owner, project["id"], member.id)
    return owner, member, project["id"]


async def seed_done(
    project_id: str,
    owner: Account,
    assignee: Account,
    *,
    days_ago: int,
    count: int = 1,
    deadline_offset: int | None = None,
) -> None:
    """Completed tasks written straight to the table (history that predates achievements).

    ``deadline_offset`` is the deadline relative to the completion day (2 = finished two days
    early, -1 = finished a day late, ``None`` = no deadline).
    """
    completed = datetime.now(UTC).replace(hour=12, minute=0) - timedelta(days=days_ago)
    deadline = None if deadline_offset is None else completed.date() + timedelta(deadline_offset)
    for _ in range(count):
        await execute(
            "INSERT INTO tasks (id, project_id, title, description, status, priority, position, "
            "assignee_id, created_by_id, deadline, completed_at) VALUES (gen_random_uuid(), "
            ":project, 'Old task', '', 'done', 'medium', 1000, :assignee, :owner, :deadline, "
            ":completed)",
            project=project_id,
            assignee=assignee.id,
            owner=owner.id,
            deadline=deadline,
            completed=completed,
        )


async def complete(client, account: Account, task_id: str):
    response = await client.patch(
        f"{API}/tasks/{task_id}", json={"status": "done"}, headers=account.headers
    )
    assert response.status_code == 200, response.text
    return response


# --- Onboarding ---------------------------------------------------------------------------------


async def test_dismiss_onboarding(client):
    account = await register(client)
    assert account.user["onboarding"]["dismissed"] is False
    await create_project(client, account)

    response = await client.post(f"{API}/users/me/onboarding/dismiss", headers=account.headers)
    assert response.status_code == 200
    body = response.json()
    assert body["id"] == account.id and set(body) == set(account.user)
    assert body["onboarding"]["dismissed"] is True
    assert body["onboarding"]["created_project"] is True  # still computed from real data
    assert body["onboarding"]["created_task"] is False

    again = await client.post(f"{API}/users/me/onboarding/dismiss", headers=account.headers)
    assert again.status_code == 200 and again.json()["onboarding"]["dismissed"] is True
    me = (await client.get(f"{API}/users/me", headers=account.headers)).json()
    assert me["onboarding"]["dismissed"] is True

    other = await register(client)
    me = (await client.get(f"{API}/users/me", headers=other.headers)).json()
    assert me["onboarding"]["dismissed"] is False


async def test_gamification_requires_authentication(client):
    assert (await client.post(f"{API}/users/me/onboarding/dismiss")).status_code == 401
    assert (await client.get(f"{API}/users/me/achievements")).status_code == 401
    assert (await client.get(f"{API}/users/me/stats")).status_code == 401


# --- Achievements -------------------------------------------------------------------------------


async def test_new_user_has_every_achievement_locked(client):
    account = await register(client)
    items = await get_achievements(client, account)
    for key, item in items.items():
        assert item == {"key": key, "unlocked_at": None, "progress": 0, "goal": GOALS[key]}


async def test_completing_a_task_unlocks_and_notifies_the_assignee(client):
    owner, member, project_id = await workspace(client)
    task = await create_task(client, owner, project_id, "Mine", assignee_id=member.id)
    await complete(client, owner, task["id"])  # completed by the manager, earned by the assignee

    assert await unlocked_notifications(client, member) == ["first_task_done"]
    assert await unlocked_notifications(client, owner) == []
    items = await get_achievements(client, member)
    assert items["first_task_done"]["unlocked_at"] is not None
    assert items["first_task_done"]["progress"] == 1
    assert items["ten_tasks_done"] == {
        "key": "ten_tasks_done",
        "unlocked_at": None,
        "progress": 1,
        "goal": 10,
    }
    assert items["streak_3"]["progress"] == 1 and items["streak_7"]["progress"] == 1
    assert (await get_achievements(client, owner))["first_task_done"]["unlocked_at"] is None


async def test_an_achievement_is_unlocked_and_announced_only_once(client):
    owner, member, project_id = await workspace(client)
    first = await create_task(client, owner, project_id, "One", assignee_id=member.id)
    second = await create_task(client, owner, project_id, "Two", assignee_id=member.id)
    await complete(client, member, first["id"])
    unlocked_at = (await get_achievements(client, member))["first_task_done"]["unlocked_at"]

    await complete(client, member, second["id"])
    await client.patch(
        f"{API}/tasks/{first['id']}", json={"status": "in_progress"}, headers=member.headers
    )
    await complete(client, member, first["id"])
    assert await unlocked_notifications(client, member) == ["first_task_done"]
    items = await get_achievements(client, member)
    assert items["first_task_done"]["unlocked_at"] == unlocked_at
    assert items["ten_tasks_done"]["progress"] == 2


async def test_unlocked_achievement_stays_when_the_task_is_reopened(client):
    owner, member, project_id = await workspace(client)
    task = await create_task(client, owner, project_id, "Mine", assignee_id=member.id)
    await complete(client, member, task["id"])
    await client.patch(
        f"{API}/tasks/{task['id']}", json={"status": "not_done"}, headers=member.headers
    )
    items = await get_achievements(client, member)
    assert items["first_task_done"]["unlocked_at"] is not None
    assert items["first_task_done"]["progress"] == 1  # an unlocked one always shows its goal
    assert items["ten_tasks_done"]["progress"] == 0


async def test_unassigned_task_earns_nothing(client):
    owner, _, project_id = await workspace(client)
    task = await create_task(client, owner, project_id, "Nobody's")
    await complete(client, owner, task["id"])
    assert await unlocked_notifications(client, owner) == []
    assert await execute("SELECT count(*) FROM user_achievements") == [(0,)]


async def test_existing_history_is_unlocked_silently_on_first_read(client):
    owner, member, project_id = await workspace(client)
    # 12 tasks over 7 consecutive days: 6 two days early, 5 on the deadline day, 1 late.
    for days_ago in range(1, 7):
        await seed_done(project_id, owner, member, days_ago=days_ago, deadline_offset=2)
    await seed_done(project_id, owner, member, days_ago=0, count=5, deadline_offset=0)
    await seed_done(project_id, owner, member, days_ago=0, deadline_offset=-1)

    items = await get_achievements(client, member)
    unlocked = {key for key, item in items.items() if item["unlocked_at"]}
    assert unlocked == {
        "first_task_done",
        "ten_tasks_done",
        "streak_3",
        "streak_7",
        "early_bird",
        "on_time_10",
    }
    assert items["fifty_tasks_done"]["progress"] == 12
    assert all(items[key]["progress"] == GOALS[key] for key in unlocked)
    # Catch-up is silent, and a second read changes nothing.
    assert await unlocked_notifications(client, member) == []
    assert await get_achievements(client, member) == items
    assert await execute("SELECT count(*) FROM user_achievements") == [(6,)]


async def test_streak_needs_consecutive_days_and_survives_later_gaps(client):
    owner, member, project_id = await workspace(client)
    # Done 9, 8 and 7 days ago (a finished 3-day run), then nothing, then yesterday.
    for days_ago in (9, 8, 7, 1):
        await seed_done(project_id, owner, member, days_ago=days_ago)
    items = await get_achievements(client, member)
    assert items["streak_3"]["unlocked_at"] is not None
    assert items["streak_7"]["unlocked_at"] is None
    assert items["streak_7"]["progress"] == 1  # the run that is alive now: yesterday


async def test_days_with_gaps_are_not_a_streak(client):
    owner, member, project_id = await workspace(client)
    for days_ago in (0, 2, 4, 6, 8):
        await seed_done(project_id, owner, member, days_ago=days_ago)
    items = await get_achievements(client, member)
    assert items["streak_3"]["unlocked_at"] is None and items["streak_3"]["progress"] == 1


async def test_early_bird_and_on_time_need_a_deadline(client):
    owner, member, project_id = await workspace(client)
    await seed_done(project_id, owner, member, days_ago=0, count=12)  # no deadline at all
    await seed_done(project_id, owner, member, days_ago=0, count=4, deadline_offset=3)
    await seed_done(project_id, owner, member, days_ago=0, count=3, deadline_offset=1)
    items = await get_achievements(client, member)
    assert items["early_bird"]["progress"] == 4 and items["early_bird"]["unlocked_at"] is None
    assert items["on_time_10"]["progress"] == 7 and items["on_time_10"]["unlocked_at"] is None
    assert items["ten_tasks_done"]["unlocked_at"] is not None


async def test_only_tasks_currently_done_and_assigned_to_me_count(client):
    owner, member, project_id = await workspace(client)
    await seed_done(project_id, owner, owner, days_ago=0, count=3)  # somebody else's
    await seed_done(project_id, owner, member, days_ago=0, count=2)
    await execute(
        "UPDATE tasks SET status = 'in_progress' WHERE id = "
        "(SELECT id FROM tasks WHERE assignee_id = :id LIMIT 1)",
        id=member.id,
    )
    assert (await get_achievements(client, member))["ten_tasks_done"]["progress"] == 1


async def test_fiftieth_chat_message_unlocks_team_player(client):
    owner, member, project_id = await workspace(client)
    await execute(
        "INSERT INTO messages (id, project_id, sender_id, body, kind) "
        "SELECT gen_random_uuid(), :project, :sender, 'x', 'user' FROM generate_series(1, 48)",
        project=project_id,
        sender=member.id,
    )
    url = f"{API}/projects/{project_id}/messages"
    assert (await client.post(url, json={"body": "49"}, headers=member.headers)).status_code == 201
    assert await unlocked_notifications(client, member) == []
    assert (await get_achievements(client, member))["team_player"]["progress"] == 49

    assert (await client.post(url, json={"body": "50"}, headers=member.headers)).status_code == 201
    assert await unlocked_notifications(client, member) == ["team_player"]
    assert (await client.post(url, json={"body": "51"}, headers=member.headers)).status_code == 201
    assert await unlocked_notifications(client, member) == ["team_player"]
    item = (await get_achievements(client, member))["team_player"]
    assert item["progress"] == 50 and item["unlocked_at"] is not None
    assert (await get_achievements(client, owner))["team_player"]["progress"] == 0


async def test_planner_hook_unlocks_once_and_notifies(client):
    account = await register(client)
    for _ in range(2):
        async with SessionLocal() as session:
            await achievements.on_planner_used(session, uuid.UUID(account.id))
            await commit(session)
    assert await unlocked_notifications(client, account) == ["planner"]
    item = (await get_achievements(client, account))["planner"]
    assert item["progress"] == 1 and item["unlocked_at"] is not None


async def test_planner_is_recognised_from_the_usage_history(client):
    account, other = await register(client), await register(client)
    for feature, user in (("plan", account), ("report", other)):
        await execute(
            "INSERT INTO ai_usage (id, user_id, feature, model, input_tokens, output_tokens, "
            "cache_read_tokens, cache_write_tokens, cost_usd) "
            "VALUES (gen_random_uuid(), :user, :feature, 'm', 1, 1, 0, 0, 0.01)",
            user=user.id,
            feature=feature,
        )
    assert (await get_achievements(client, account))["planner"]["unlocked_at"] is not None
    assert (await get_achievements(client, other))["planner"]["unlocked_at"] is None
    assert await unlocked_notifications(client, account) == []


async def test_a_broken_hook_never_breaks_the_action(client, monkeypatch):
    owner, member, project_id = await workspace(client)
    task = await create_task(client, owner, project_id, "Mine", assignee_id=member.id)

    async def explode(*args, **kwargs):
        raise RuntimeError("statistics are down")

    monkeypatch.setattr(stats, "task_numbers", explode)
    monkeypatch.setattr(stats, "message_count", explode)
    done = await complete(client, member, task["id"])
    assert done.json()["status"] == "done"
    sent = await client.post(
        f"{API}/projects/{project_id}/messages", json={"body": "hello"}, headers=member.headers
    )
    assert sent.status_code == 201
    assert await execute("SELECT count(*) FROM user_achievements") == [(0,)]


async def test_a_failing_statement_in_a_hook_leaves_the_transaction_usable(client, monkeypatch):
    """A database error inside the hook is rolled back to a savepoint, not the whole request."""
    owner, member, project_id = await workspace(client)
    task = await create_task(client, owner, project_id, "Mine", assignee_id=member.id)

    async def bad_sql(db, user_id):
        await db.execute(text("SELECT * FROM table_that_does_not_exist"))

    monkeypatch.setattr(stats, "task_numbers", bad_sql)
    await complete(client, member, task["id"])
    fetched = await client.get(f"{API}/tasks/{task['id']}", headers=member.headers)
    assert fetched.json()["status"] == "done"  # the status change itself was committed


# --- Statistics ---------------------------------------------------------------------------------


async def test_stats_of_a_new_user(client):
    account = await register(client)
    response = await client.get(f"{API}/users/me/stats", headers=account.headers)
    assert response.status_code == 200
    body = response.json()
    assert set(body) == {"done_total", "done_this_week", "streak_days", "on_time_rate", "by_day"}
    assert (body["done_total"], body["done_this_week"], body["streak_days"]) == (0, 0, 0)
    assert body["on_time_rate"] == 0

    today = datetime.now(UTC).date()
    assert len(body["by_day"]) == 84
    assert [day["date"] for day in body["by_day"]] == [
        (today - timedelta(days=offset)).isoformat() for offset in range(83, -1, -1)
    ]
    assert all(day["count"] == 0 for day in body["by_day"])


async def test_stats_numbers(client):
    owner, member, project_id = await workspace(client)
    today = datetime.now(UTC).date()
    await seed_done(project_id, owner, member, days_ago=0, count=2, deadline_offset=0)
    await seed_done(project_id, owner, member, days_ago=1, deadline_offset=-3)  # late
    await seed_done(project_id, owner, member, days_ago=2)  # no deadline: not in the rate
    await seed_done(project_id, owner, member, days_ago=5, deadline_offset=4)
    await seed_done(project_id, owner, member, days_ago=83)
    await seed_done(project_id, owner, member, days_ago=120)  # older than the heatmap
    await seed_done(project_id, owner, owner, days_ago=0, count=9)  # not mine

    body = (await client.get(f"{API}/users/me/stats", headers=member.headers)).json()
    assert body["done_total"] == 7
    assert body["streak_days"] == 3
    assert body["on_time_rate"] == 75  # 3 of the 4 tasks with a deadline
    in_week = sum(
        count for days_ago, count in ((0, 2), (1, 1), (2, 1), (5, 1)) if days_ago <= today.weekday()
    )
    assert body["done_this_week"] == in_week

    counts = {day["date"]: day["count"] for day in body["by_day"]}
    assert sum(counts.values()) == 6
    assert counts[today.isoformat()] == 2
    assert counts[(today - timedelta(days=5)).isoformat()] == 1
    assert body["by_day"][0] == {"date": (today - timedelta(days=83)).isoformat(), "count": 1}
    assert body["by_day"][-1] == {"date": today.isoformat(), "count": 2}


async def test_streak_counts_from_yesterday_when_nothing_is_done_today(client):
    owner, member, project_id = await workspace(client)
    for days_ago in (1, 2, 3, 4):
        await seed_done(project_id, owner, member, days_ago=days_ago)
    stats_body = (await client.get(f"{API}/users/me/stats", headers=member.headers)).json()
    assert stats_body["streak_days"] == 4

    lapsed = await register(client)
    await add_member(client, owner, project_id, lapsed.id)
    for days_ago in (2, 3, 4):
        await seed_done(project_id, owner, lapsed, days_ago=days_ago)
    body = (await client.get(f"{API}/users/me/stats", headers=lapsed.headers)).json()
    assert body["streak_days"] == 0 and body["done_total"] == 3


async def test_stats_follow_the_task_board(client):
    owner, member, project_id = await workspace(client)
    task = await create_task(client, owner, project_id, "Mine", assignee_id=member.id)
    await complete(client, member, task["id"])
    body = (await client.get(f"{API}/users/me/stats", headers=member.headers)).json()
    assert (body["done_total"], body["done_this_week"], body["streak_days"]) == (1, 1, 1)
    assert body["by_day"][-1]["count"] == 1

    await client.patch(
        f"{API}/tasks/{task['id']}", json={"status": "in_progress"}, headers=member.headers
    )
    body = (await client.get(f"{API}/users/me/stats", headers=member.headers)).json()
    assert (body["done_total"], body["streak_days"]) == (0, 0)


def test_week_starts_on_monday_utc():
    wednesday = datetime(2026, 12, 9, 15, 30, tzinfo=UTC)
    assert stats.week_start(wednesday) == datetime(2026, 12, 7, tzinfo=UTC)
    monday = datetime(2026, 12, 7, 0, 0, tzinfo=UTC)
    assert stats.week_start(monday) == monday
    sunday = datetime(2026, 12, 13, 23, 59, tzinfo=UTC)
    assert stats.week_start(sunday) == monday
