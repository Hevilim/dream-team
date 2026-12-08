"""Small factories shared by the tests (they talk to the API like a real client would)."""

import io
import uuid
from dataclasses import dataclass
from datetime import UTC, date, datetime, timedelta

import httpx
from PIL import Image
from sqlalchemy import text

from app.core.database import SessionLocal

API = "/api/v1"
PASSWORD = "Passw0rd123"


@dataclass
class Account:
    user: dict
    access_token: str
    refresh_token: str
    password: str = PASSWORD

    @property
    def id(self) -> str:
        return self.user["id"]

    @property
    def headers(self) -> dict[str, str]:
        return {"Authorization": f"Bearer {self.access_token}"}


def unique(prefix: str = "user") -> str:
    return f"{prefix}_{uuid.uuid4().hex[:10]}"


def _account(response: httpx.Response, password: str = PASSWORD) -> Account:
    assert response.status_code in (200, 201), response.text
    body = response.json()
    return Account(body["user"], body["access_token"], body["refresh_token"], password)


async def register(client: httpx.AsyncClient, username: str | None = None, **extra) -> Account:
    username = username or unique()
    payload = {"email": f"{username}@example.com", "username": username, "password": PASSWORD}
    payload.update(extra)
    response = await client.post(f"{API}/auth/register", json=payload)
    return _account(response, payload["password"])


async def login(client: httpx.AsyncClient, identifier: str, password: str = PASSWORD) -> Account:
    response = await client.post(
        f"{API}/auth/login", json={"identifier": identifier, "password": password}
    )
    return _account(response, password)


async def demo(client: httpx.AsyncClient, language: str = "en") -> Account:
    return _account(await client.post(f"{API}/auth/demo", json={"language": language}))


async def execute(sql: str, **params):
    """Run raw SQL in its own transaction and return all rows (if any)."""
    async with SessionLocal() as session:
        result = await session.execute(text(sql), params)
        rows = result.all() if result.returns_rows else []
        await session.commit()
        return rows


async def set_role(account: Account, role: str) -> Account:
    await execute("UPDATE users SET role = :role WHERE id = :id", role=role, id=account.id)
    account.user["role"] = role
    return account


async def make_admin(client: httpx.AsyncClient) -> Account:
    return await set_role(await register(client, unique("admin")), "admin")


def project_payload(**overrides) -> dict:
    today = utc_today()
    payload = {
        "name": "Course project",
        "description": "A project for tests",
        "start_date": (today - timedelta(days=10)).isoformat(),
        "deadline": (today + timedelta(days=10)).isoformat(),
    }
    payload.update(overrides)
    return payload


async def create_project(client: httpx.AsyncClient, account: Account, **overrides) -> dict:
    response = await client.post(
        f"{API}/projects", json=project_payload(**overrides), headers=account.headers
    )
    assert response.status_code == 201, response.text
    return response.json()


async def add_member(
    client: httpx.AsyncClient, manager: Account, project_id: str, user_id: str, role: str = "member"
) -> dict:
    response = await client.post(
        f"{API}/projects/{project_id}/members",
        json={"user_id": user_id, "role": role},
        headers=manager.headers,
    )
    assert response.status_code == 201, response.text
    return response.json()


async def create_task(
    client: httpx.AsyncClient, manager: Account, project_id: str, title: str = "Task", **fields
) -> dict:
    response = await client.post(
        f"{API}/projects/{project_id}/tasks",
        json={"title": title, **fields},
        headers=manager.headers,
    )
    assert response.status_code == 201, response.text
    return response.json()


async def create_team(client: httpx.AsyncClient, account: Account, name: str = "Team") -> dict:
    response = await client.post(
        f"{API}/teams", json={"name": name, "description": "d"}, headers=account.headers
    )
    assert response.status_code == 201, response.text
    return response.json()


async def join_team(
    client: httpx.AsyncClient, manager: Account, team_id: str, user: Account
) -> None:
    """Invite ``user`` to the team and accept on their behalf."""
    response = await client.post(
        f"{API}/teams/{team_id}/invitations", json={"user_id": user.id}, headers=manager.headers
    )
    assert response.status_code == 201, response.text
    accepted = await client.post(
        f"{API}/invitations/{response.json()['id']}/accept", headers=user.headers
    )
    assert accepted.status_code == 200, accepted.text


async def notifications(client: httpx.AsyncClient, account: Account) -> list[dict]:
    response = await client.get(f"{API}/notifications?limit=100", headers=account.headers)
    assert response.status_code == 200
    return response.json()


async def logs_for(user_id: str, action: str | None = None) -> list:
    sql = (
        "SELECT action, description, result, username, entity_id "
        "FROM activity_logs WHERE user_id = :uid"
    )
    if action:
        sql += " AND action = :action"
        return await execute(sql + " ORDER BY timestamp", uid=user_id, action=action)
    return await execute(sql + " ORDER BY timestamp", uid=user_id)


def png_bytes(size: int = 64, color: str = "red") -> bytes:
    buffer = io.BytesIO()
    Image.new("RGB", (size, size), color).save(buffer, format="PNG")
    return buffer.getvalue()


def error_code(response: httpx.Response) -> str:
    return response.json()["error"]["code"]


def utc_today() -> date:
    """The server counts days ("overdue", "days left") in UTC, so the tests must too."""
    return datetime.now(UTC).date()
