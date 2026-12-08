# DreamTeam — backend

REST + WebSocket API of DreamTeam, a collaborative project-management platform for student
teams. The API contract shared with the frontend lives in [`../docs/api-contract.md`](../docs/api-contract.md);
interactive documentation is served at `/api/v1/docs`.

**Stack:** Python 3.12+, FastAPI, Pydantic v2, SQLAlchemy 2 (async) + asyncpg, Alembic,
PostgreSQL 16 (`pg_trgm`), Argon2id (argon2-cffi), PyJWT, Fernet field encryption
(`cryptography`), Anthropic SDK (Claude), pytest.

## Quick start

```bash
cd backend
python3 -m venv .venv
.venv/bin/pip install -r requirements-dev.txt

cp .env.example .env          # fill in JWT_SECRET and ENCRYPTION_KEY (commands are in the file)
.venv/bin/alembic upgrade head
.venv/bin/python -m app.seed  # admin, sample teammates, showcase accounts and projects
.venv/bin/uvicorn app.main:app --reload --port 8000
```

Open <http://localhost:8000/api/v1/docs>. A local PostgreSQL 16 is expected at the
`DATABASE_URL` from `.env` (the project's Docker container listens on port 55432).

Production start command (behind nginx, single worker):

```bash
alembic upgrade head
uvicorn app.main:app --host 127.0.0.1 --port 8100 --proxy-headers --forwarded-allow-ips 127.0.0.1
```

`../deploy/deploy-backend.sh` syncs the code to the server, installs dependencies, migrates,
seeds, restarts the service and checks `/api/v1/health`.

## Tests, lint, load test

```bash
.venv/bin/pytest                      # needs the dreamteam_test database
.venv/bin/ruff check . && .venv/bin/ruff format --check .
.venv/bin/python scripts/loadtest.py --base-url http://localhost:8000/api/v1 --users 100 --duration 60
```

The tests rebuild the `dreamteam_test` schema with the real Alembic migration, talk to the app
through HTTP/WebSocket like a client, and mock the Anthropic SDK (no tokens are spent). Create
the database once with
`docker exec dreamteam-pg psql -U dreamteam -c "create database dreamteam_test"`.

`scripts/loadtest.py` simulates N logged-in users doing a realistic mix of requests and prints
p50/p95/p99 per endpoint and the error rate (NFR-01, NFR-03, NFR-04).

## Configuration

All settings come from environment variables (or `.env` in this directory).

| Variable | Meaning |
|---|---|
| `ENV` | `development` or `production` (production adds HSTS and refuses a wildcard CORS list) |
| `DATABASE_URL` | `postgresql+asyncpg://user:pass@host:port/db` |
| `JWT_SECRET` | Signing key of access tokens, at least 32 random characters |
| `ENCRYPTION_KEY` | Fernet key for encrypted columns (phone, bio, chat messages, reset tokens) |
| `ANTHROPIC_API_KEY` | Claude API key; empty disables AI (`503 ai_unavailable`, `/ai/usage` → `enabled: false`) |
| `AI_DAILY_USER_LIMIT` | AI requests per user per day (default 40; demo accounts 15) |
| `AI_DAILY_BUDGET_USD` | Global AI spend cap per day (default 8) |
| `FRONTEND_URL` | Used to build password-reset links |
| `CORS_ORIGINS` | Comma-separated allow-list of browser origins |
| `PUBLIC_BASE_URL` | Public origin of the API, used for absolute avatar URLs |
| `UPLOAD_DIR` | Where uploaded files and avatars are stored (outside any web root) |
| `ADMIN_EMAIL`, `ADMIN_USERNAME`, `ADMIN_PASSWORD` | Administrator created/updated by the seed |
| `SHOWCASE_PASSWORD` | Password of the showcase accounts (`aliya`, `daniyar`, `timur`, `kamila`, `ruslan`, `emma`). Required in production; development falls back to a default |
| `SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASSWORD`, `SMTP_FROM` | Optional; without SMTP, reset links appear in the admin panel |

Tuning knobs with safe defaults (rate limits, token lifetimes, Argon2 cost, model ids) are
listed in [`app/core/config.py`](app/core/config.py).

## Architecture

```
app/
  main.py            application factory: middleware, routers, lifespan (background jobs)
  core/              config, database, security (Argon2id, JWT), crypto (Fernet), errors,
                     rate limiting, upload parsing, ASGI middleware
  models/            SQLAlchemy models (one module per aggregate) and enums
  schemas/           Pydantic request/response models = the API contract in code
  api/
    deps.py          authentication and permission dependencies (the only place access is decided)
    routes/          thin HTTP handlers, one module per resource
  services/          business logic: access rules, projects/dashboards, tasks, teams,
                     notifications, activity log, storage, demo sandbox, background jobs, outbox
  realtime/          WebSocket hub (interface + in-memory implementation) and event helpers
  ai/                Claude features: client, prompts, structured-output schemas, context
                     builder, metering/limits, pricing
  demo/              sample workspace content in en / ru / kk
  seed.py            idempotent seed
alembic/             migrations (schema, pg_trgm indexes, append-only audit trigger)
tests/               pytest suite
scripts/loadtest.py  load test
```

**Request flow.** A route declares what it needs through dependencies: `CurrentUser`,
`ProjectView` (any project access) or `ProjectManage` (project manager). The dependency resolves
the caller's effective role in one query — direct member, member of an assigned team, or global
admin — and answers `404` for anything the caller may not see and `403` (plus an `access.denied`
audit record) for actions they may not perform. Handlers then call a service and finish with
`commit(db)`.

**Transactions and side effects.** Each request uses one database transaction. WebSocket events,
audit records and file deletions are collected in an *outbox* on the session and released only
after the commit succeeds (`services/outbox.py`), so multi-row operations are atomic (NFR-24)
and clients never hear about changes that were rolled back.

**Security.**
- Passwords: Argon2id with per-password salt; verification is constant-time, also for unknown users.
- Sessions: 15-minute JWT access tokens bound to a server-side session (`sid`), checked on every
  request; opaque 256-bit refresh tokens stored as SHA-256 hashes, rotated on every use, with
  reuse detection that revokes the session.
- Encryption at rest: phone, bio, chat messages and reset tokens are Fernet-encrypted columns
  (`core/crypto.py`); TLS is terminated by nginx.
- Audit trail: `activity_logs` is append-only — a PostgreSQL trigger rejects `UPDATE`, `DELETE`
  and `TRUNCATE`. Records are written in their own transaction, so failures (wrong password,
  denied access) are kept and logging can never break a request.
- Input: Pydantic validation everywhere, bound SQL parameters only, LIKE wildcards escaped.
- Uploads: size limit enforced while the body streams in, extension allow-list, random storage
  names, downloads always `Content-Disposition: attachment` + `nosniff`; avatars are verified
  and re-encoded with Pillow and served from unguessable names.
- Rate limits (in-memory): login failures per identifier+IP, registration, demo, forgot-password;
  AI has per-user and global daily caps.
- Response headers: `X-Content-Type-Options`, `X-Frame-Options`, `Referrer-Policy`, CSP, HSTS
  (production); strict CORS allow-list.

**Performance.** Progress, dashboards and the portfolio are computed with SQL aggregates
(`GROUP BY`), never by loading tasks into Python; list endpoints use a fixed number of queries
regardless of size. Indexes cover the board (`project_id, status, position`), "my tasks",
open deadlines, chat paging, notifications, the audit log, and trigram (GIN) indexes back the
substring search.

**Realtime.** `realtime/hub.py` defines the `RealtimeHub` interface; the in-memory implementation
suits the single-worker deployment and could be replaced by Redis pub/sub without touching
callers. Each connection has its own bounded send queue, so a slow client cannot delay requests.

**Background jobs** (asyncio tasks started in the lifespan, `services/jobs.py`): deadline
scanner (`deadline_soon`, `task_overdue`, once per task), demo-sandbox purge after 48 h, cleanup
of expired sessions and tokens.

**AI.** `claude-haiku-5-5` drafts tasks and summarises chats; `claude-sonnet-5-5` plans, reports
and powers the streaming assistant. JSON features use structured outputs (`messages.parse` with
Pydantic schemas); the assistant's project snapshot sits in a cached system block; every call
has a `max_tokens` cap and is recorded in `ai_usage` with tokens and cost. Project content is
wrapped in `<project_data>` and treated as data, not instructions. Requests to the Sonnet model
opt into server-side refusal fallback (`fallbacks: "default"`).

## Seed data

`python -m app.seed` is idempotent and creates:

- the admin from `ADMIN_*`;
- five sample teammates shared by all demo sandboxes (they cannot log in);
- showcase accounts `aliya` (global manager), `daniyar`, `timur`, `kamila`, `ruslan`, `emma`
  with two teams and three projects: *BIS final exam — DreamTeam platform*, *Marketing research
  coursework* and *Database course project* — tasks in all states, some overdue, chat history,
  files and pending invitations, dated relative to the day the seed runs.

`POST /auth/demo` clones a smaller sample workspace (en / ru / kk) for a throw-away guest.
