# Testing

## How to run

| Suite | Command | Needs |
|---|---|---|
| API (Jest + Supertest) | `cd backend && npm test` (`npm run test:coverage` for coverage) | PostgreSQL; uses `propertysphere_test` (`TEST_DATABASE_URL` to override). Global setup drops/migrates/seeds it. |
| Analytics (pytest + HTTPX TestClient) | `cd analytics && pytest -q` | Python deps |
| Geo benchmark | `cd analytics && python -m benchmarks.bench_geo` | |
| Frontend components (Vitest + RTL) | `cd frontend && npm test` | |
| E2E (Playwright) | `cd backend && npm run db:reset` then `cd frontend && npm run test:e2e` | Full stack on ports 3013/4013/8013. Use `CHROME_PATH=/path/to/chrome` if Playwright cannot download browsers |
| Lint / types | `backend: npm run lint` · `frontend: npm run lint && npm run typecheck` · `analytics: ruff check app tests` | |

## Results of the last local run (2026-12-03)

| Suite | Result |
|---|---|
| API — 7 suites | **54 passed, 0 failed** · statement coverage 77.4 %, lines 84.1 % (lifecycle service 99.4 % lines) |
| Analytics — 3 files | **27 passed, 0 failed** |
| Frontend components | **10 passed, 0 failed** |
| Playwright E2E | **7 passed, 0 failed** (system Chrome) |
| ESLint (API + web), `tsc --noEmit`, ruff | clean |
| `npm audit --omit=dev --audit-level=high` (API, web) | 0 vulnerabilities |
| `next build` | success |
| Postman collection via newman | **43 requests, 58 assertions, 0 failures** |

Docker image builds and the GitHub Actions workflows were **not** executed (no registry access in the authoring environment; nothing was pushed).

## What is covered

**Business rules (assessment 12)**

| Rule | Test |
|---|---|
| Overlapping active leases rejected | `lifecycle.test.js` – API returns `LEASE_OVERLAP`; direct SQL update fails with exclusion violation `23P01`; **two concurrent activations → exactly one 200, one 409** |
| Lease activation requires approval + contract | lease before approval → `APPLICATION_NOT_APPROVED`; activate draft → 409; unsigned → `SIGNATURE_REQUIRED`; unpaid deposit → `DEPOSIT_REQUIRED`; only the named tenant can sign |
| Approval ≠ tenancy | after approval unit is `reserved`, listing `paused`, applicant still `prospect`; becomes `tenant` only on activation |
| Duplicate applications | sequential duplicate → `DUPLICATE_APPLICATION`; 4 concurrent submits → 1 stored; re-apply allowed after rejection |
| Rent calculations | `rent.unit.test.js` – 12 equal instalments, prorated final period (17/31), month-end clamping, totals, late fee %, grace period, status after payment |
| Deposit handling | settlement blocked during tenancy (`TENANCY_ONGOING`), deductions > held rejected, reason required, partial refund 52 500 of 60 000, no double settlement, double deposit payment blocked |
| Payment idempotency | missing key → 400; same key replay → 200 `replayed:true`, single DB row; same key different body → 409; **5 concurrent retries → 1 payment**; overpayment 422; already paid 409; declined sandbox payment recorded with balance unchanged |
| Maintenance status | invalid jumps 409 with allowed list; requester/assignee/staff permissions; resolve requires cost; full history order |
| Renewal | successor starts the day after the current end, 10 % escalation, duplicate renewal 409, deposit carried over, both active without overlap |
| Termination | future instalments waived, unit vacant, tenant cannot terminate; cancelling a draft releases the reservation and republishes the listing |

**Security / authorization (assessment 4):** cross-owner property access (404/403), broker financial-field restriction, tenant cannot read another tenant's lease, document access matrix (private / lease parties / uploader / broker) with audited denials, upload type + magic-byte validation, FM cannot approve or create leases, refresh token rotation & replay rejection, deactivated user locked out immediately, self-registration cannot pick admin, same error for unknown email vs wrong password.

**Failure paths:** analytics outage → safe 503 (no stack trace), malformed JSON → 400, malformed UUID → 400, validation 422 details, webhook bad signature 401, duplicate webhook ignored, overdue job idempotent.

**Frontend:** status badge mapping, error state with request ID, pagination, listing card, payment modal (client-side overpayment guard, `Idempotency-Key` header sent, server error surfaced), API client error/network mapping, role-based navigation.

**E2E:** login validation + bad credentials, public search & detail, owner dashboard + analytics, tenant blocked from user management, **full activation journey across two browsers (prospect signs & pays deposit → broker activates)**, tenant rent payment, maintenance request creation.
