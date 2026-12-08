# DreamTeam backend — production server

Host: `92.242.190.5` (Ubuntu 24.04, 4 vCPU / 8 GB, KVM VPS). Public API base:
`https://dreamteam.92-242-190-5.sslip.io`.

The box is **shared** with an unrelated production service (`dilizhans-bot`:
`/srv/dilizhans`, `dilizhans-bot.service`, nginx site `dilizhans-bot`, 127.0.0.1:9013).
Never touch it. Never `systemctl restart nginx` — only `nginx -t && systemctl reload nginx`.

## Layout

| Path | Purpose | Owner / mode |
|---|---|---|
| `/srv/dreamteam/` | root of everything | `root:dreamteam` 750 |
| `/srv/dreamteam/app/backend/` | application code (rsync target) | `dreamteam` |
| `/srv/dreamteam/venv/` | Python 3.12 virtualenv | `dreamteam` |
| `/srv/dreamteam/uploads/` | user uploads (`UPLOAD_DIR`) | `dreamteam` 750 |
| `/srv/dreamteam/backups/` | encrypted backups, 14 days | `root` 700 |
| `/srv/dreamteam/.env` | all secrets and config | `root:dreamteam` 640 |
| `/etc/systemd/system/dreamteam-api.service` | uvicorn on `127.0.0.1:8100` | copy: `server/dreamteam-api.service` |
| `/etc/nginx/sites-available/dreamteam` | TLS reverse proxy (certbot-managed cert) | copy: `server/dreamteam.nginx` |
| `/etc/postgresql/16/main/conf.d/90-dreamteam.conf` | PostgreSQL tuning | copy: `server/90-dreamteam.conf` |
| `/usr/local/bin/dreamteam-backup`, `dreamteam-restore` | backup tooling | copies in `server/` |
| `/etc/cron.d/dreamteam-backup` | daily 03:30 UTC, log `/var/log/dreamteam-backup.log` | copy: `server/dreamteam-backup.cron` |

PostgreSQL 16 listens on localhost only. Database `dreamteam`, role `dreamteam`
(password is inside `DATABASE_URL` in `.env`), extension `pg_trgm` enabled.

nginx: everything proxies to `127.0.0.1:8100`; `/api/v1/ws` has WebSocket upgrade and
a 1 h read timeout; `/api/v1/projects/*/ai/chat` is unbuffered (SSE, 300 s); body limit
30 MB; HSTS and `X-Content-Type-Options` are set by nginx (the app's copies are hidden);
when the upstream is down nginx answers
`502 {"error":{"code":"unavailable","message":"Service is restarting"}}`.

## Deploy / operate

```sh
rsync -az --delete --exclude .venv --exclude __pycache__ backend/ root@92.242.190.5:/srv/dreamteam/app/backend/
ssh root@92.242.190.5 '
  chown -R dreamteam:dreamteam /srv/dreamteam/app &&
  runuser -u dreamteam -- /srv/dreamteam/venv/bin/pip install -r /srv/dreamteam/app/backend/requirements.txt &&
  systemctl restart dreamteam-api && sleep 2 && systemctl is-active dreamteam-api'
curl -s https://dreamteam.92-242-190-5.sslip.io/api/v1/health
journalctl -u dreamteam-api -f        # logs
```

Edit config with `nano /srv/dreamteam/.env`, then `systemctl restart dreamteam-api`.
The unit is hardened (`ProtectSystem=full`, `PrivateTmp`, ...): the app should write
only to `/srv/dreamteam/uploads`.

## Backups

`dreamteam-backup` (cron, 03:30 UTC daily) writes to `/srv/dreamteam/backups/`:

- `dreamteam-db-<UTC ts>.dump.gpg` — `pg_dump -Fc` of the database
- `dreamteam-uploads-<UTC ts>.tar.gz.gpg` — tar of the uploads directory

Both are encrypted with `gpg --symmetric --cipher-algo AES256`; the passphrase is
`BACKUP_PASSPHRASE` in `/srv/dreamteam/.env`. Each file is test-decrypted before it is
kept; files older than 14 days are pruned. Backups live on the same disk as the data:
copy them off the box (and keep `BACKUP_PASSPHRASE` somewhere else too) to survive
losing the server.

### Restore

```sh
ls -lt /srv/dreamteam/backups/

# Database (asks for confirmation; --yes skips it)
dreamteam-restore /srv/dreamteam/backups/dreamteam-db-<ts>.dump.gpg

# Dry run into a scratch database, leaving production untouched
dreamteam-restore --yes --target-db dreamteam_scratch /srv/dreamteam/backups/dreamteam-db-<ts>.dump.gpg
sudo -u postgres psql -d dreamteam_scratch -c '\dt'
sudo -u postgres dropdb dreamteam_scratch

# Uploads (previous directory is kept as uploads.pre-restore-<ts>)
dreamteam-restore /srv/dreamteam/backups/dreamteam-uploads-<ts>.tar.gz.gpg
```

The database is first restored into `<target>_restoring`; only if `pg_restore`
succeeds is the target dropped and replaced, and `dreamteam-api` is stopped/started
around the swap when the target is the live database. On a fresh server where `.env`
is gone, pass the passphrase explicitly: `BACKUP_PASSPHRASE=... dreamteam-restore ...`.

Manual decryption without the script:

```sh
gpg --decrypt dreamteam-db-<ts>.dump.gpg | pg_restore --no-owner --role=dreamteam -d dreamteam
```
