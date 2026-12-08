#!/usr/bin/env bash
# Deploy the DreamTeam backend to the production server.
#
#   ./deploy/deploy-backend.sh
#
# Steps: rsync the code -> install pinned dependencies into the server's virtualenv -> run the
# database migrations and the idempotent seed as the unprivileged `dreamteam` user with the
# environment from /srv/dreamteam/.env -> restart the systemd unit -> check the health endpoint.
#
# The server keeps its own .env, virtualenv and uploads; none of them is ever overwritten.
set -euo pipefail

SERVER="${DEPLOY_SERVER:-root@92.242.190.5}"
REMOTE_DIR="/srv/dreamteam/app/backend/"
REMOTE_VENV="/srv/dreamteam/venv"
REMOTE_ENV="/srv/dreamteam/.env"
SERVICE="dreamteam-api"
HEALTH_URL="http://127.0.0.1:8100/api/v1/health"

LOCAL_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/../backend" && pwd)/"

echo "==> Syncing ${LOCAL_DIR} -> ${SERVER}:${REMOTE_DIR}"
rsync -az --delete \
  --exclude '.venv/' \
  --exclude '.env' \
  --exclude '.env.*' \
  --exclude '__pycache__/' \
  --exclude '*.pyc' \
  --exclude '.pytest_cache/' \
  --exclude '.ruff_cache/' \
  --exclude 'uploads/' \
  --exclude '*.log' \
  "${LOCAL_DIR}" "${SERVER}:${REMOTE_DIR}"

echo "==> Installing dependencies, migrating, seeding, restarting"
ssh "${SERVER}" bash -s <<REMOTE
set -euo pipefail

chown -R dreamteam:dreamteam "${REMOTE_DIR}"
"${REMOTE_VENV}/bin/pip" install --quiet --disable-pip-version-check -r "${REMOTE_DIR}requirements.txt"

# Run as the service user with the production environment from ${REMOTE_ENV}. python-dotenv
# (a dependency of pydantic-settings) parses the file, so values with special characters are safe.
run_as_app() {
  sudo -u dreamteam bash -c "cd '${REMOTE_DIR}' && '${REMOTE_VENV}/bin/dotenv' -f '${REMOTE_ENV}' run -- \$1"
}
run_as_app "'${REMOTE_VENV}/bin/alembic' upgrade head"
run_as_app "'${REMOTE_VENV}/bin/python' -m app.seed"

systemctl restart "${SERVICE}"

echo "==> Waiting for the API"
for attempt in \$(seq 1 20); do
  if curl --silent --fail --max-time 3 "${HEALTH_URL}"; then
    echo
    echo "==> Deployed: ${SERVICE} is healthy"
    exit 0
  fi
  sleep 1
done
echo "!! Health check failed; last log lines:" >&2
journalctl -u "${SERVICE}" -n 40 --no-pager >&2
exit 1
REMOTE
