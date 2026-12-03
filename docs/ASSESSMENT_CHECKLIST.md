# Assessment completion checklist (Project 13 — 15 assessments)

Legend: ✅ **Implemented** (working code + tests) · 🟡 **Partial** (working, with stated gaps) · 📄 **Prepared** (configuration/documentation only, by request not executed)

| # | Assessment | Status | Where | Evidence |
|---|---|---|---|---|
| 01 | Property frontend | ✅ | `frontend/src/app` | Search + geo search, listing details (map, apply/inquiry/visit), owner portal (properties, units, listings, documents, analytics), broker CRM (inquiries, visits, applications, lease creation/activation), tenant portal (lease, rent payment, deposit, maintenance), lease dashboard, maintenance board, users, settings. Loading/empty/error/success states, responsive layout. 10 component tests + 7 Playwright E2E |
| 02 | Property backend APIs | ✅ | `backend/src/modules` | 64 documented paths: properties, units, listings, inquiries, site visits, applications, leases, rent schedules, payments, deposits, maintenance, documents, notifications, analytics, admin. Envelope, pagination, filtering, request IDs, versioning `/api/v1`. 54 API tests |
| 03 | Property relational database | ✅ | `backend/src/db/migrations/001_init.sql`, `docs/ER_DIAGRAM.md` | Ownership history, units, listing history, applications, leases (+renewal chain), occupants, rent schedules, deposits, payments, maintenance + updates, documents, notifications, audit, jobs, webhook events. Exclusion constraint, partial unique indexes, CHECKs, FKs, indexes, transactions + row locks, reproducible migrations and seed |
| 04 | Property authorization | ✅ | `backend/src/lib/auth.js`, `lib/access.js`, `documents.routes.js` | 6 roles, RBAC per route, owner/broker/lease-party checks on every sensitive API and in list SQL, document visibility matrix with audited 404 denials, refresh rotation/revocation, deactivation. `authorization.test.js`, `auth.test.js` |
| 05 | Python property analytics | ✅ | `analytics/app/analytics.py`, `docs/ANALYTICS.md` | Occupancy (physical/economic), gross/net yield, arrears aging + collection rate, maintenance cost analysis, valuation indicator, performance score; assumptions returned; Pydantic validation; sample I/O in `analytics/samples`; 27 pytest tests |
| 06 | FastAPI geospatial search | ✅ | `analytics/app/geo.py`, `GET /api/v1/listings/nearby`, `/analytics/areas` | Haversine distance, radius search with filters/sort, bounding-box SQL pre-filter, city/grid area analytics, documented approximation, benchmark (`benchmarks/bench_geo.py`, correctness vs brute force) |
| 07 | Rental lifecycle engine | ✅ | `backend/src/modules/lifecycle.service.js`, `money.service.js`, `worker.js` | Inquiry → visit → application → approval (reserve) → lease → e-sign → deposit → activation → rent schedule → overdue + late fee job → renewal → termination/expiry; maintenance assignment. Capstone rules enforced in API + DB; concurrency tests |
| 08 | Property integrations | 🟡 | `backend/src/integrations` | Adapters with timeouts/retries, HMAC webhooks, idempotency and de-duplication. **Real:** OSM maps, local object storage, in-app notifications, analytics service. **Sandbox/mock (clearly labelled):** payments, e-signature (not legally binding), email outbox, city-level geocoding. No real provider credentials used |
| 09 | Docker property stack | 🟡 | `*/Dockerfile`, `docker-compose.yml` | UI, API, worker, analytics, PostgreSQL, Redis, one-shot migrate/seed; health checks, non-root images, persistent volumes, localhost-bound data ports, env-driven secrets. Compose config validated (`docker compose config`). **Images not built in the authoring sandbox (Docker Hub unreachable)** — built by CI |
| 10 | Git collaboration | 📄 | `docs/GIT_WORKFLOW.md`, `.github/*`, `CONTRIBUTING.md`, `CHANGELOG.md` | Branch protection settings, PR template, CODEOWNERS, issue templates, migration governance, release tagging, suggested commit history. No commits/pushes made (by request) |
| 11 | Property CI/CD | 📄 | `.github/workflows/ci.yml`, `deploy.yml`, `dependabot.yml` | CI: lint, tests (with Postgres service), coverage, ruff, pytest, benchmark, typecheck, build, gitleaks, npm audit, pip-audit, Trivy, Docker builds, compose-based Playwright E2E. Deploy: manual, environment-gated (staging/production), image publish, backup, rollout, smoke test. Not executed |
| 12 | Property workflow testing | ✅ | `backend/tests`, `analytics/tests`, `frontend/tests`, `frontend/e2e`, `docs/TESTING.md` | Overlapping leases (incl. concurrent + DB constraint), ownership checks, duplicate applications (incl. concurrent), rent calculations, renewal, deposit handling, maintenance status, payment idempotency, failure paths. Results: 54 + 27 + 10 + 7 passing |
| 13 | Property API documentation | ✅ | `backend/openapi.yaml` (Swagger UI at `/api/docs`), `postman/`, FastAPI `/docs` | Search, listings, inquiries, applications, leases, rent, payments, maintenance and more, with error codes, idempotency and auth notes; Postman collection with test scripts |
| 14 | Property deployment | 📄 | `deploy/`, `docs/DEPLOYMENT.md` | Prod compose override (private DB/Redis network, no published data ports), nginx HTTPS reverse proxy with HSTS + rate limits, backup/restore/smoke-test scripts, environment separation, monitoring plan, security checklist. **Not deployed** (by request) |
| 15 | Property incident simulation | ✅ | `admin.routes.js` (diagnostics/simulate/repair), `docs/INCIDENT_RUNBOOK.md`, Settings → Operations UI | Incorrect availability, duplicate application, rent payment mismatch, document exposure, failed lease workflow: reproduce → inspect → root cause → fix → regression test → prevention. Simulation + repair covered by tests |

## Domain-specific capstone challenge

| Requirement | Enforcement |
|---|---|
| A unit cannot have overlapping active leases | PostgreSQL `EXCLUDE USING gist` constraint on `(unit_id, daterange)` for active leases + locked pre-check in `activateLease`; tested sequentially, concurrently and with direct SQL |
| Reservation/application is not a tenancy until approval + contract steps complete | Approval only reserves the unit; activation requires approved application (or renewal), tenant signature, held deposit, valid dates; DB CHECK forbids active leases without signature; prospect role upgraded only on activation |

## Cross-cutting NFRs

| Area | Implemented |
|---|---|
| Security | Server-side validation, parameterised SQL, bcrypt, helmet, CORS allow-list, auth rate limiting, least-privilege roles, secrets only via env, safe errors, no sensitive data in logs |
| Reliability | Timeouts + bounded retries for idempotent calls only, idempotent payments & webhooks, job retries with backoff and failed-job recovery, graceful shutdown, Redis optional |
| Performance | Pagination everywhere, indexes for measured patterns, bounding-box geo pre-filter, Redis search cache, aggregate queries instead of N+1 for lists |
| Accessibility/usability | Semantic labels, keyboard-closable modals (Esc), visible validation messages, focus rings, loading/empty/error states, responsive (mobile drawer) |
| Maintainability | Modular routes/services, typed contracts (Zod/Pydantic/TypeScript), ESLint/ruff, documented configuration |
| Observability | Request IDs end-to-end, JSON logs, `/health` `/ready` `/metrics`, audit history |
| Data integrity | Constraints, transactions, explicit state machines, audit log, backup/restore scripts |
