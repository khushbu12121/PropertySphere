# PropertySphere

**Property Listings, Rental Lifecycle & Facility Management Platform** — Project 13 technical assessment.

Owners, brokers, prospective tenants, active tenants, facility managers and administrators work in one platform: listings and search (including geospatial), inquiries and site visits, applications, leases with e-signature, rent schedules, deposits, payments, maintenance, documents, notifications and portfolio analytics.

> **Domain rule (capstone):** a unit can never have overlapping **active** leases, and an application or reservation never becomes a tenancy until it is **approved, the lease is signed, the deposit is received and the lease is explicitly activated**. Both rules are enforced in the API *and* in PostgreSQL.

| | |
|---|---|
| Frontend | Next.js 15 (App Router), React 19, TypeScript, Tailwind CSS, TanStack Query, React Hook Form + Zod, Recharts |
| Core API | Node.js 22, Express, REST (`/api/v1`), modular services, JWT + rotating refresh tokens, RBAC + resource-level authorization, Zod validation |
| Analytics / geo | Python 3, FastAPI, Pydantic, pytest (stateless service) |
| Data | PostgreSQL 16 (system of record, raw SQL via `pg`, SQL migrations), Redis 7 (search cache) |
| Ops | Docker, Docker Compose, GitHub Actions (CI + manual deploy workflow), OpenAPI/Swagger, Postman |

---

## 1. Quick start

### Option A — Docker Compose (recommended)

```bash
cp .env.example .env              # then replace every CHANGE_ME value
docker compose up -d --build      # postgres, redis, migrate(+seed), analytics, api, worker, web
```

| Service | URL |
|---|---|
| Web app | http://localhost:3013 |
| API | http://localhost:4013/api/v1 |
| Swagger UI | http://localhost:4013/api/docs |
| Analytics service docs | http://localhost:8013/docs |
| PostgreSQL / Redis | 127.0.0.1:5433 / 127.0.0.1:6380 (bound to localhost only) |

The `migrate` container applies migrations and seeds synthetic demo data **only if the database is empty** (`SEED_DEMO_DATA=true`).

### Option B — run locally without Docker

Prerequisites: Node 20+, Python 3.11+, PostgreSQL 14+ (with `btree_gist` and `pgcrypto`, both bundled with PostgreSQL), Redis optional.

```bash
# 1) Database
createdb propertysphere            # or use any Postgres URL
# 2) API
cd backend && npm install
export DATABASE_URL=postgres://postgres:postgres@localhost:5433/propertysphere
npm run db:reset                   # drop schema → migrate → seed demo data
npm run dev                        # http://localhost:4013   (REDIS_URL=redis://localhost:6380 to enable caching)
npm run worker                     # separate terminal: email outbox + daily rent/lease jobs
# 3) Analytics service
cd ../analytics && pip install -r requirements-dev.txt
uvicorn app.main:app --port 8013
# 4) Web
cd ../frontend && npm install && cp .env.example .env.local
npm run dev                        # http://localhost:3013
```

Database commands (in `backend/`): `npm run migrate` (apply pending migrations), `npm run seed` (seed a freshly migrated, empty DB), `npm run db:reset` (drop + migrate + seed).

## 2. Demo accounts

All passwords: **`Password@123`** (synthetic data only).

| Role | Email | Try this |
|---|---|---|
| Administrator | `admin@propertysphere.dev` | Users, Settings → Operations & incidents, audit log |
| Property Owner | `owner@propertysphere.dev` (Priya) · `owner2@…` (Rohan) | Dashboard, properties, analytics, deposits |
| Broker | `broker@propertysphere.dev` | Applications → approve → create lease → activate |
| Prospective Tenant | `prospect@propertysphere.dev` (Ishita) | Dashboard → *Review lease* → sign → pay deposit |
| Active Tenant | `tenant@propertysphere.dev` (Karan) | Pay overdue rent, raise maintenance, lease documents |
| Facility Manager | `fm@propertysphere.dev` · `fm2@…` | Maintenance board, assign, resolve with cost |

Also seeded: `prospect2`, `prospect3`, `tenant2`…`tenant11`, `broker2`.

### 5-minute demo script
1. **Ishita (prospect)** → Dashboard shows *Action needed* → open the lease → **Sign lease (sandbox)** → **Pay deposit**.
2. **Neha (broker)** → Leases → *Awaiting signature* → open Skyline B-405 → **Activate lease**. Rent schedule appears; Ishita becomes an Active Tenant.
3. **Karan (tenant)** → Rent & Payments → **Pay now** on the overdue instalment (idempotent sandbox payment) → Maintenance → **New request**.
4. **Vikram (FM)** → Maintenance → open the request → assign → *In Progress* → *Resolved* (requires actual cost).
5. **Priya (owner)** → Analytics (computed by FastAPI) → Properties → upload a document.
6. **Aarav (admin)** → Settings → Operations → *Simulate availability bug* → diagnostics turn red → **Repair**.

## 3. Features by module

- **Auth & users** – register/login, JWT access tokens (15 min) + rotating, revocable refresh tokens, rate-limited auth, 6 roles, deactivation revokes sessions, admin user management.
- **Properties** – CRUD (soft delete blocked while leases are live), units, ownership history/transfer, broker assignment, city geocoding fallback, documents.
- **Listings & search** – draft → published → paused → leased → archived state machine with history; public search (city, type, rent range, bedrooms, availability date, text, sort, pagination) only shows *published listings on vacant units*; Redis-cached; **geospatial "near" search** with radius.
- **Inquiries & site visits** – inquiries with responses; visit booking with slot rules (business hours, lead time, one booking per slot enforced by a unique index) and confirm/complete/no-show flow.
- **Applications** – duplicate prevention (partial unique index + friendly pre-check), screening (income : rent ratio), review/approve/reject/withdraw; approval reserves the unit, pauses the listing and declines competing applicants.
- **Leases** – draft from an approved application → e-sign sandbox envelope → tenant signature (or signed webhook) → deposit → activation (generates rent schedule, marks unit occupied & listing leased, upgrades prospect→tenant) → renewal (non-overlapping successor, rent escalation, deposit carry-over) → termination/cancellation (waives future instalments, frees unit/reservation).
- **Rent, deposits, payments** – monthly schedule with proration, pending/partially paid/paid/overdue/waived, late fee after grace period (daily job), arrears, payment history, idempotent sandbox payments (`Idempotency-Key`), signed refund webhook, deposit payment & settlement with deductions.
- **Maintenance** – tenants raise requests for their leased unit; FMs assign/progress/resolve with costs; explicit state machine; full history; notifications.
- **Analytics (FastAPI)** – occupancy (physical + economic), gross/net yield, arrears aging + collection rate, maintenance cost analysis, income-approach valuation indicator, performance score, area analytics; all assumptions returned with results.
- **Notifications** – in-app (bell + unread count) written transactionally; email via a queued job to a mock outbox.
- **Operations** – request IDs, structured JSON logs, `/health`, `/ready`, `/metrics`, audit log, job queue with retry/failed state and admin recovery, incident diagnostics + simulation + repair.

## 4. Project structure

```
propertysphere/
├── backend/                 Express API + worker
│   ├── src/app.js           app factory (middleware, routing, Swagger)
│   ├── src/server.js        HTTP server + graceful shutdown
│   ├── src/worker.js        job queue + scheduled rent/lease maintenance
│   ├── src/config.js
│   ├── src/db/              migrate.js, seed.js, seed-if-empty.js, migrations/001_init.sql
│   ├── src/lib/             db (tx), auth, access (resource authz), errors, http, rent (pure calcs), jobs, notify, audit, cache, logger
│   ├── src/integrations/    payments (sandbox), esign (sandbox), storage (local FS), email (outbox), maps, webhookSig, analyticsClient
│   ├── src/modules/         auth, users, properties, listings, leads, rentals, lifecycle.service, money.service, maintenance, documents, misc, admin, integrations
│   ├── tests/               Jest + Supertest suites (54 tests)
│   └── openapi.yaml
├── analytics/               FastAPI service: app/{main,schemas,analytics,geo}.py, tests/, benchmarks/, samples/
├── frontend/                Next.js app: src/app/(auth|app)/…, src/components, src/lib, tests/ (Vitest), e2e/ (Playwright)
├── postman/                 collection + environment (+ generator script)
├── deploy/                  docker-compose.prod.yml, nginx/, scripts/ (backup, restore, smoke-test), .env.production.example
├── docs/                    architecture, ER diagram, analytics, testing, deployment, incident runbook, git workflow, assessment checklist
├── .github/                 workflows (ci.yml, deploy.yml), PR/issue templates, CODEOWNERS, dependabot
├── docker-compose.yml
└── .env.example
```

## 5. Tests

```bash
cd backend   && npm test            # needs Postgres; uses DB propertysphere_test (override TEST_DATABASE_URL)
cd analytics && pytest -q && python -m benchmarks.bench_geo
cd frontend  && npm test            # Vitest + React Testing Library
cd frontend  && npm run test:e2e    # Playwright; full stack running on freshly seeded data (npm run db:reset)
                                    # if Playwright browsers can't be downloaded: CHROME_PATH=/usr/bin/google-chrome npm run test:e2e
```

Results from the last local run are recorded in [docs/TESTING.md](docs/TESTING.md): **54/54 API**, **27/27 Python**, **10/10 frontend component**, **7/7 Playwright E2E**, Postman/newman **58/58 assertions**.

## 6. API documentation

- Swagger UI: `http://localhost:4013/api/docs` · raw spec: `/api/openapi.json` (source: `backend/openapi.yaml`, 64 paths)
- Postman: import `postman/PropertySphere.postman_collection.json` + `postman/PropertySphere.local.postman_environment.json`
- Analytics service: `http://localhost:8013/docs`, sample requests/responses in `analytics/samples/`

## 7. Documentation index

| Doc | Contents |
|---|---|
| [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) | Architecture & service/data-flow diagrams, data ownership, design decisions, concurrency control, integrations |
| [docs/ER_DIAGRAM.md](docs/ER_DIAGRAM.md) | Database ER diagram, constraints and indexes |
| [docs/ANALYTICS.md](docs/ANALYTICS.md) | Formulas, assumptions, geospatial approach, sample I/O, benchmark |
| [docs/TESTING.md](docs/TESTING.md) | Test strategy and actual results |
| [docs/DEPLOYMENT.md](docs/DEPLOYMENT.md) | Deployment preparation (not executed): VM, HTTPS, private DB, backups, monitoring, environments |
| [docs/INCIDENT_RUNBOOK.md](docs/INCIDENT_RUNBOOK.md) | Five incident scenarios: reproduce → inspect → root cause → fix → regression test → prevention |
| [docs/GIT_WORKFLOW.md](docs/GIT_WORKFLOW.md) | Branch protection, PR reviews, migration governance, release tags |
| [docs/ASSESSMENT_CHECKLIST.md](docs/ASSESSMENT_CHECKLIST.md) | Status of all 15 assessments |

## 8. Simulated vs real integrations

| Integration | Status |
|---|---|
| Maps | **Partly real**: OpenStreetMap embeds/links are real public maps; geocoding is an offline city-centroid gazetteer (approximation). |
| Object storage | **Real, local**: files stored on disk/volume under random keys with SHA-256 checksums, served only through the authorised API. S3 would be a drop-in adapter (not implemented). |
| E-signature | **Simulated sandbox** – envelopes are not legally binding; completion via HMAC-signed, de-duplicated webhook. |
| Payments | **Simulated sandbox** – no real money or card data; idempotency keys, deterministic decline (`card` amount ending `.13`), signed refund webhook. |
| Email | **Mock** – queued job writes to `storage/outbox/emails.log`. In-app notifications are real. |

No mock is presented as a production integration.

## 9. Known limitations

- Not deployed (by request). Docker images were not built in the authoring sandbox because Docker Hub was unreachable there; Compose files were validated with `docker compose config`. CI builds the images.
- Geocoding is city-level only; distances use haversine on a sphere (< 0.5 % error), no PostGIS.
- Single currency (INR) and a single monthly rent cycle; rent is due on the first day of each lease period.
- Access tokens live in `localStorage` (simple for a demo; httpOnly cookies would be preferable in production).
- The worker runs scheduled tasks via a daily de-duplicated job instead of a cron/BullMQ scheduler.
- Demo images are loaded from Unsplash; without internet the UI shows styled placeholders.

## 10. Security notes

Server-side validation everywhere (Zod / Pydantic); parameterised SQL only; bcrypt password hashing; helmet headers; CORS allow-list; rate-limited auth; no stack traces in responses; private documents return 404 to unauthorised users and every denial is audited; webhooks are HMAC-verified with replay window and event de-duplication; only `.env.example` files with placeholders are included.
