# Deployment preparation (Assessment 14)

> **Status: prepared, not executed.** Nothing has been deployed, pushed or published. This guide and the files in `deploy/` and `.github/workflows/deploy.yml` are ready for when you decide to deploy.

## Target topology

```mermaid
flowchart LR
  U[Users] -- HTTPS 443 --> N[nginx reverse proxy<br/>TLS · HSTS · rate limits]
  N --> W[web :3013]
  N --> A[api :4013]
  subgraph PN["private network (internal)"]
    A --> P[(PostgreSQL)]
    A --> R[(Redis)]
    A --> F[analytics]
    K[worker] --> P
  end
  B[backup.sh cron] --> P
  B --> O[(off-site backup bucket)]
```

- One Linux VM (2 vCPU / 4 GB is enough for a demo) with Docker Engine + Compose plugin.
- Only ports 80/443 open in the cloud firewall (SSH restricted to your IP). PostgreSQL, Redis and the analytics service have **no published ports** in `deploy/docker-compose.prod.yml` and sit on an internal network.
- Domains: `propertysphere.example.com` (web) and `api.propertysphere.example.com` (API) → A records to the VM.

## Environments

| | Local | Staging | Production |
|---|---|---|---|
| Compose files | `docker-compose.yml` | + `deploy/docker-compose.prod.yml` | + `deploy/docker-compose.prod.yml` |
| Env file | `.env` | `.env.staging` | `.env.production` (template: `deploy/.env.production.example`) |
| Demo seed | yes | optional | **no** (`SEED_DEMO_DATA=false`) |
| Images | built locally | `ghcr.io/<org>/propertysphere-*:<sha>` | `…:<vX.Y.Z>` (release tag) |
| Secrets | `.env` (git-ignored) | GitHub Environment secrets / VM file with `chmod 600` | same, rotated |

Generate secrets: `openssl rand -base64 48` (JWT), `openssl rand -hex 32` (webhook), strong DB password. The API refuses to start in production without `DATABASE_URL`, `JWT_SECRET` and `WEBHOOK_SECRET`.

## Steps (when you choose to deploy)

1. Provision the VM, install Docker, clone the repository to `/opt/propertysphere`.
2. `cp deploy/.env.production.example .env.production` and fill in real values (`chmod 600`).
3. DNS → VM. Issue certificates: `certbot certonly --webroot -w /var/www/certbot -d propertysphere.example.com -d api.propertysphere.example.com` (start nginx on port 80 first, or use `--standalone` before starting the stack).
4. Edit `deploy/nginx/propertysphere.conf` with your domain.
5. Start: `docker compose -f docker-compose.yml -f deploy/docker-compose.prod.yml --env-file .env.production up -d --wait`.
6. Verify: `deploy/scripts/smoke-test.sh https://api.propertysphere.example.com https://propertysphere.example.com`.
7. Backups: add the cron line from `deploy/scripts/backup.sh`; copy `deploy/backups/` to object storage (e.g. `rclone`/`aws s3 sync`). **Test a restore** on staging with `deploy/scripts/restore.sh` and record the evidence.
8. CI/CD: configure GitHub Environments `staging` and `production` (required reviewers on production), secrets `DEPLOY_HOST`, `DEPLOY_USER`, `DEPLOY_SSH_KEY`, variables `NEXT_PUBLIC_API_URL`, `API_BASE_URL`, `WEB_BASE_URL`. Releases are triggered manually via **Actions → Deploy** with an image tag; the job backs up the DB, pulls images, runs migrations (the `migrate` service) and restarts with health checks, then runs the smoke test.

## Monitoring & operations

- Health: `/health` (liveness) and `/ready` (DB + Redis) for uptime checks (e.g. UptimeRobot/Better Stack on `https://api…/health`).
- Metrics: `/metrics` (blocked at nginx; scrape from the private network).
- Logs: JSON lines via `docker compose logs`; rotation configured (10 MB × 5). Ship to Loki/CloudWatch if desired. Correlate with `x-request-id` (nginx forwards `$request_id`).
- Alerts to set up: health check failures, 5xx rate (`errors5xx` in metrics), failed jobs (`GET /api/v1/admin/jobs?status=failed`), incident diagnostics not healthy, disk usage of the Postgres volume, certificate expiry.
- Rollback: redeploy the previous image tag via the Deploy workflow; database restore via `restore.sh` if a migration must be reverted (migrations are forward-only, so write a compensating migration where possible).

## Security checklist

- [ ] HTTPS only, HSTS enabled, HTTP→HTTPS redirect
- [ ] DB/Redis not reachable from the internet (`internal: true`, no published ports)
- [ ] Unique strong secrets; `.env.production` not in git
- [ ] `CORS_ORIGINS` set to the real web origin
- [ ] Demo seed disabled; demo accounts absent
- [ ] Incident simulation endpoint disabled (it refuses when `NODE_ENV=production`)
- [ ] Backups encrypted at rest and restore tested
- [ ] Payment/e-sign adapters replaced with provider sandboxes/production keys only after legal & compliance review
