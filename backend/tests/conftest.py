"""Test configuration.

The environment is prepared *before* the application is imported, so the app under test runs
against the dedicated ``dreamteam_test`` database with cheap password hashing, no background
jobs and no AI key. The schema is created by the real Alembic migration, so the migration
(including the append-only trigger) is part of what is tested.
"""

import os
import shutil
import subprocess
import sys
import tempfile
from pathlib import Path

from cryptography.fernet import Fernet

BACKEND_DIR = Path(__file__).resolve().parent.parent
_UPLOADS = tempfile.mkdtemp(prefix="dreamteam-test-uploads-")


def _test_database_url() -> str:
    """``TEST_DATABASE_URL`` from the environment or ``.env``; ``dreamteam_test`` by default."""
    from dotenv import dotenv_values

    return (
        os.environ.get("TEST_DATABASE_URL")
        or dotenv_values(BACKEND_DIR / ".env").get("TEST_DATABASE_URL")
        or "postgresql+asyncpg://dreamteam:dreamteam@localhost:55432/dreamteam_test"
    )


os.environ.update(
    {
        "ENV": "test",
        "DATABASE_URL": _test_database_url(),
        "DB_NULL_POOL": "true",
        "JOBS_ENABLED": "false",
        "ARGON2_TIME_COST": "1",
        "ARGON2_MEMORY_KIB": "8",
        "ARGON2_PARALLELISM": "1",
        "ANTHROPIC_API_KEY": "",
        "VAPID_PRIVATE_KEY": "",
        "JWT_SECRET": "test-secret-test-secret-test-secret-test-secret",
        "ENCRYPTION_KEY": Fernet.generate_key().decode(),
        "UPLOAD_DIR": _UPLOADS,
        "SMTP_HOST": "",
        "PUBLIC_BASE_URL": "http://test",
        "FRONTEND_URL": "http://localhost:5173",
        "CORS_ORIGINS": "http://localhost:5173",
        "RATE_LIMIT_ENABLED": "true",
        "REGISTER_RATE_LIMIT_PER_HOUR": "100000",
        "DEMO_RATE_LIMIT_PER_HOUR": "100000",
        "FORGOT_RATE_LIMIT_PER_HOUR": "100000",
        "LOG_LEVEL": "WARNING",
    }
)

import httpx  # noqa: E402
import pytest  # noqa: E402
import pytest_asyncio  # noqa: E402
from sqlalchemy import text  # noqa: E402

from app.core.database import Base, SessionLocal, engine  # noqa: E402
from app.core.rate_limit import limiter  # noqa: E402
from app.main import app  # noqa: E402
from tests.fakes import FakeMessages  # noqa: E402

_TRUNCATE = "TRUNCATE {} RESTART IDENTITY CASCADE".format(
    ", ".join(t.name for t in Base.metadata.sorted_tables if t.name != "activity_logs")
)


@pytest_asyncio.fixture(scope="session", autouse=True)
async def _database():
    """Fresh schema built by ``alembic upgrade head``."""
    async with engine.begin() as connection:
        await connection.execute(text("DROP SCHEMA IF EXISTS public CASCADE"))
        await connection.execute(text("CREATE SCHEMA public"))
    subprocess.run(  # noqa: ASYNC221 - one-off, before any test runs
        [sys.executable, "-m", "alembic", "upgrade", "head"],
        cwd=BACKEND_DIR,
        env=os.environ.copy(),
        check=True,
        capture_output=True,
    )
    yield
    await engine.dispose()


@pytest_asyncio.fixture(autouse=True)
async def _clean_state(_database):
    """Each test starts with empty tables (except the append-only log), no uploads, fresh limits."""
    async with engine.begin() as connection:
        await connection.execute(text(_TRUNCATE))
    limiter.reset()
    for folder in ("files", "avatars"):
        shutil.rmtree(Path(_UPLOADS) / folder, ignore_errors=True)
    yield


@pytest_asyncio.fixture
async def client():
    transport = httpx.ASGITransport(app=app)
    async with httpx.AsyncClient(transport=transport, base_url="http://test") as http:
        yield http


@pytest_asyncio.fixture
async def db():
    async with SessionLocal() as session:
        yield session


@pytest.fixture
def upload_dir() -> Path:
    return Path(_UPLOADS)


@pytest.fixture
def ai(monkeypatch) -> FakeMessages:
    """Enable AI and route every SDK call to a fake."""
    from types import SimpleNamespace

    from app.ai import client as ai_client
    from app.ai import service
    from app.core.config import settings

    fake = FakeMessages()
    client = SimpleNamespace(messages=fake, beta=SimpleNamespace(messages=fake))
    monkeypatch.setattr(settings, "anthropic_api_key", "test-key")
    monkeypatch.setattr(service, "get_client", lambda: client)
    monkeypatch.setattr(ai_client, "get_client", lambda: client)
    return fake
