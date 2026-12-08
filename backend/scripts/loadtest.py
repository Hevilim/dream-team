#!/usr/bin/env python3
"""Load test for the DreamTeam API (NFR-01, NFR-03, NFR-04).

Simulates N concurrent logged-in users. Each virtual user repeats a realistic, weighted mix of
requests (project list, dashboard, Kanban board, search, "my tasks", notification counter,
moving a task, posting a chat message) with a short think time in between, and the script
reports p50 / p95 / p99 latency per endpoint, the error rate and the throughput. The run
PASSES when the overall p95 is below 2 s and fewer than 1 % of the requests failed.

Usage::

    python scripts/loadtest.py --base-url https://dreamteam.example/api/v1 --users 100 --duration 60

How the virtual users get their accounts (``--mode``):

* ``demo`` (default) — every user calls ``POST /auth/demo`` and works in its own sandbox with
  two projects and 14 tasks. Nothing to clean up: sandboxes are purged after 48 hours.
* ``register`` — users ``<prefix>0001…`` are registered (or logged in when they already exist
  from an earlier run) and each gets one project with a few tasks.

Both endpoints are rate-limited per client IP (demo: 10/hour, register: 20/hour by default), and
all virtual users share this machine's IP. Before a run with more users than that, raise
``DEMO_RATE_LIMIT_PER_HOUR`` (or ``REGISTER_RATE_LIMIT_PER_HOUR``) in the server's ``.env``,
restart the API, and restore the value afterwards. Account preparation is deliberately done a
few users at a time: Argon2id password hashing is slow by design and is not what is measured.
The measured phase starts only after all users are ready.

Requires ``httpx`` (see requirements-dev.txt).
"""

import argparse
import asyncio
import random
import statistics
import sys
import time
from collections import defaultdict
from dataclasses import dataclass, field
from datetime import UTC, datetime, timedelta

import httpx

P95_TARGET_SECONDS = 2.0
MAX_ERROR_RATE = 0.01
SEARCH_TERMS = [
    "report",
    "data",
    "design",
    "test",
    "SWOT",
    "survey",
    "prototype",
    "отчёт",
    "талдау",
]
LANGUAGES = ["en", "ru", "kk"]
STATUSES = ["not_done", "in_progress", "done"]

# (action name, weight) — reads dominate, as they do for real users.
ACTION_MIX = [
    ("list_projects", 14),
    ("dashboard", 16),
    ("board", 22),
    ("search", 10),
    ("my_tasks", 10),
    ("unread_count", 12),
    ("move_task", 10),
    ("post_message", 6),
]


@dataclass
class Stats:
    latencies: dict[str, list[float]] = field(default_factory=lambda: defaultdict(list))
    errors: dict[str, int] = field(default_factory=lambda: defaultdict(int))
    error_samples: dict[str, int] = field(default_factory=lambda: defaultdict(int))
    recording: bool = False

    def record(self, label: str, seconds: float, ok: bool, detail: str = "") -> None:
        if not self.recording:
            return
        self.latencies[label].append(seconds)
        if not ok:
            self.errors[label] += 1
            self.error_samples[f"{label}: {detail}"] += 1


class VirtualUser:
    def __init__(
        self, index: int, client: httpx.AsyncClient, stats: Stats, args: argparse.Namespace
    ) -> None:
        self.index = index
        self.client = client
        self.stats = stats
        self.args = args
        self.access_token = ""
        self.refresh_token = ""
        self.project_ids: list[str] = []
        self.task_ids: dict[str, list[str]] = {}

    # --- HTTP plumbing ---------------------------------------------------------------------

    def _headers(self) -> dict[str, str]:
        return {"Authorization": f"Bearer {self.access_token}"}

    def _store_tokens(self, body: dict) -> None:
        self.access_token = body["access_token"]
        self.refresh_token = body["refresh_token"]

    async def _refresh(self) -> bool:
        response = await self.client.post(
            "/auth/refresh", json={"refresh_token": self.refresh_token}
        )
        if response.status_code != 200:
            return False
        self._store_tokens(response.json())
        return True

    async def request(self, label: str, method: str, path: str, **kwargs) -> httpx.Response | None:
        """Timed request; a 401 triggers one token refresh and a retry (not counted twice)."""
        started = time.perf_counter()
        try:
            response = await self.client.request(method, path, headers=self._headers(), **kwargs)
            if response.status_code == 401 and await self._refresh():
                started = time.perf_counter()
                response = await self.client.request(
                    method, path, headers=self._headers(), **kwargs
                )
        except httpx.HTTPError as exc:
            self.stats.record(label, time.perf_counter() - started, False, type(exc).__name__)
            return None
        ok = response.status_code < 400
        self.stats.record(label, time.perf_counter() - started, ok, f"HTTP {response.status_code}")
        return response if ok else None

    # --- Preparation (not measured) ----------------------------------------------------------

    async def prepare(self) -> None:
        if self.args.mode == "demo":
            response = await self.client.post(
                "/auth/demo", json={"language": LANGUAGES[self.index % 3]}
            )
            if response.status_code != 201:
                raise RuntimeError(
                    f"POST /auth/demo → {response.status_code} {response.text[:200]}"
                )
            self._store_tokens(response.json())
        else:
            await self._register_or_login()
        await self._load_workspace()
        if not self.project_ids:
            await self._create_workspace()

    async def _register_or_login(self) -> None:
        username = f"{self.args.prefix}{self.index:04d}"
        response = await self.client.post(
            "/auth/register",
            json={
                "email": f"{username}@loadtest.example.com",
                "username": username,
                "password": self.args.password,
                "full_name": f"Load Tester {self.index}",
            },
        )
        if response.status_code != 201:  # already exists from an earlier run (or rate limited)
            response = await self.client.post(
                "/auth/login", json={"identifier": username, "password": self.args.password}
            )
            if response.status_code != 200:
                raise RuntimeError(f"cannot register or log in {username}: {response.text[:200]}")
        self._store_tokens(response.json())

    async def _load_workspace(self) -> None:
        response = await self.client.get("/projects", headers=self._headers())
        response.raise_for_status()
        self.project_ids = [project["id"] for project in response.json()]
        for project_id in self.project_ids:
            tasks = await self.client.get(f"/projects/{project_id}/tasks", headers=self._headers())
            tasks.raise_for_status()
            self.task_ids[project_id] = [task["id"] for task in tasks.json()]

    async def _create_workspace(self) -> None:
        today = datetime.now(UTC).date()
        response = await self.client.post(
            "/projects",
            json={
                "name": f"Load test project {self.index}",
                "description": "Created by loadtest.py",
                "start_date": (today - timedelta(days=7)).isoformat(),
                "deadline": (today + timedelta(days=21)).isoformat(),
            },
            headers=self._headers(),
        )
        response.raise_for_status()
        project_id = response.json()["id"]
        tasks = await self.client.post(
            f"/projects/{project_id}/tasks/bulk",
            json={
                "tasks": [
                    {
                        "title": f"Load test task {n}",
                        "status": STATUSES[n % 3],
                        "priority": ["low", "medium", "high"][n % 3],
                    }
                    for n in range(9)
                ]
            },
            headers=self._headers(),
        )
        tasks.raise_for_status()
        self.project_ids = [project_id]
        self.task_ids[project_id] = [task["id"] for task in tasks.json()]

    # --- The measured loop -------------------------------------------------------------------

    async def run(self, start_delay: float, deadline: float) -> None:
        await asyncio.sleep(start_delay)
        names = [name for name, _ in ACTION_MIX]
        weights = [weight for _, weight in ACTION_MIX]
        while time.monotonic() < deadline:
            action = random.choices(names, weights)[0]
            await getattr(self, action)()
            await asyncio.sleep(random.uniform(self.args.think_min, self.args.think_max))

    async def list_projects(self) -> None:
        await self.request("GET /projects", "GET", "/projects")

    async def dashboard(self) -> None:
        project_id = random.choice(self.project_ids)
        await self.request(
            "GET /projects/{id}/dashboard", "GET", f"/projects/{project_id}/dashboard"
        )

    async def board(self) -> None:
        project_id = random.choice(self.project_ids)
        response = await self.request(
            "GET /projects/{id}/tasks", "GET", f"/projects/{project_id}/tasks"
        )
        if response is not None:
            self.task_ids[project_id] = [task["id"] for task in response.json()]

    async def search(self) -> None:
        await self.request(
            "GET /search", "GET", "/search", params={"q": random.choice(SEARCH_TERMS)}
        )

    async def my_tasks(self) -> None:
        await self.request("GET /tasks/mine", "GET", "/tasks/mine")

    async def unread_count(self) -> None:
        await self.request("GET /notifications/unread-count", "GET", "/notifications/unread-count")

    async def move_task(self) -> None:
        project_id = random.choice(self.project_ids)
        if not self.task_ids.get(project_id):
            return await self.board()
        task_id = random.choice(self.task_ids[project_id])
        await self.request(
            "POST /tasks/{id}/move",
            "POST",
            f"/tasks/{task_id}/move",
            json={"status": random.choice(STATUSES), "position": random.randint(0, 3)},
        )

    async def post_message(self) -> None:
        project_id = random.choice(self.project_ids)
        await self.request(
            "POST /projects/{id}/messages",
            "POST",
            f"/projects/{project_id}/messages",
            json={"body": f"Load test message from user {self.index} at {time.time():.0f}"},
        )


def percentile(sorted_values: list[float], fraction: float) -> float:
    if not sorted_values:
        return 0.0
    index = min(len(sorted_values) - 1, max(0, round(fraction * (len(sorted_values) - 1))))
    return sorted_values[index]


def report(stats: Stats, users: int, elapsed: float) -> bool:
    def row(label: str, values: list[float], errors: int) -> str:
        ordered = sorted(values)
        return (
            f"{label:<36}{len(ordered):>7}{errors:>7}"
            f"{statistics.fmean(ordered) * 1000:>9.0f}{percentile(ordered, 0.50) * 1000:>9.0f}"
            f"{percentile(ordered, 0.95) * 1000:>9.0f}{percentile(ordered, 0.99) * 1000:>9.0f}"
            f"{ordered[-1] * 1000:>9.0f}"
        )

    columns = ("avg ms", "p50 ms", "p95 ms", "p99 ms", "max ms")
    header = f"{'endpoint':<36}{'count':>7}{'errors':>7}" + "".join(f"{c:>9}" for c in columns)
    print("\n" + header)
    print("-" * len(header))
    for label in sorted(stats.latencies):
        print(row(label, stats.latencies[label], stats.errors[label]))
    everything = [value for values in stats.latencies.values() for value in values]
    total_errors = sum(stats.errors.values())
    if not everything:
        print("No requests were recorded.")
        return False
    print("-" * len(header))
    print(row("ALL REQUESTS", everything, total_errors))

    error_rate = total_errors / len(everything)
    p95 = percentile(sorted(everything), 0.95)
    print(f"\nconcurrent users : {users}")
    print(f"measured time    : {elapsed:.1f} s")
    print(f"throughput       : {len(everything) / elapsed:.1f} requests/s")
    print(f"error rate       : {error_rate * 100:.2f} %  ({total_errors} of {len(everything)})")
    if stats.error_samples:
        print("errors by kind   :")
        for kind, count in sorted(stats.error_samples.items(), key=lambda item: -item[1])[:8]:
            print(f"    {count:>6} × {kind}")
    passed = p95 < P95_TARGET_SECONDS and error_rate < MAX_ERROR_RATE
    print(
        f"\n{'PASS' if passed else 'FAIL'}: overall p95 = {p95 * 1000:.0f} ms "
        f"(target < {P95_TARGET_SECONDS * 1000:.0f} ms), error rate = {error_rate * 100:.2f} % "
        f"(target < {MAX_ERROR_RATE * 100:.0f} %)"
    )
    return passed


async def main(args: argparse.Namespace) -> bool:
    stats = Stats()
    limits = httpx.Limits(
        max_connections=args.users + 10, max_keepalive_connections=args.users + 10
    )
    async with httpx.AsyncClient(
        base_url=args.base_url.rstrip("/"), timeout=30, limits=limits
    ) as client:
        health = await client.get("/health")
        health.raise_for_status()
        print(f"Target {args.base_url} is up (version {health.json().get('version')}).")

        users = [VirtualUser(index, client, stats, args) for index in range(1, args.users + 1)]
        print(
            f"Preparing {len(users)} users (mode: {args.mode}, "
            f"{args.prep_concurrency} at a time)..."
        )
        gate = asyncio.Semaphore(args.prep_concurrency)

        async def prepare(user: VirtualUser) -> VirtualUser | None:
            async with gate:
                try:
                    await user.prepare()
                    return user
                except Exception as exc:
                    print(f"  user {user.index}: preparation failed: {exc}", file=sys.stderr)
                    return None

        ready = [user for user in await asyncio.gather(*map(prepare, users)) if user is not None]
        if len(ready) < len(users):
            print(
                f"Only {len(ready)} of {len(users)} users are ready — see the note on rate limits "
                "in this script's docstring.",
                file=sys.stderr,
            )
        if not ready:
            return False

        print(
            f"Running {len(ready)} concurrent users for {args.duration} s "
            f"(ramp-up {args.ramp_up} s, think time {args.think_min}-{args.think_max} s)..."
        )
        stats.recording = True
        started = time.monotonic()
        deadline = started + args.ramp_up + args.duration
        await asyncio.gather(
            *(
                user.run(args.ramp_up * position / len(ready), deadline)
                for position, user in enumerate(ready)
            )
        )
        elapsed = time.monotonic() - started
    return report(stats, len(ready), elapsed)


def parse_args() -> argparse.Namespace:
    parser = argparse.ArgumentParser(description="DreamTeam API load test (NFR-01/03/04).")
    parser.add_argument(
        "--base-url", default="http://localhost:8000/api/v1", help="API root incl. /api/v1"
    )
    parser.add_argument("--users", type=int, default=100, help="number of concurrent virtual users")
    parser.add_argument("--duration", type=float, default=30, help="measured seconds at full load")
    parser.add_argument("--ramp-up", type=float, default=5, help="seconds over which users start")
    parser.add_argument(
        "--mode",
        choices=["demo", "register"],
        default="demo",
        help="how accounts are obtained (see module docstring)",
    )
    parser.add_argument("--prefix", default="loadtest_", help="username prefix in register mode")
    parser.add_argument("--password", default="LoadTest2026!", help="password in register mode")
    parser.add_argument(
        "--prep-concurrency", type=int, default=4, help="parallel account preparations"
    )
    parser.add_argument(
        "--think-min", type=float, default=0.5, help="minimum pause between requests, s"
    )
    parser.add_argument(
        "--think-max", type=float, default=2.0, help="maximum pause between requests, s"
    )
    return parser.parse_args()


if __name__ == "__main__":
    sys.exit(0 if asyncio.run(main(parse_args())) else 1)
