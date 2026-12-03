# Architecture

## 1. System overview

```mermaid
flowchart LR
  subgraph Client
    B[Browser<br/>Next.js App Router · React · TanStack Query]
  end
  subgraph App network
    W[web<br/>Next.js standalone :3013]
    A[api<br/>Express REST /api/v1 :4013]
    F[analytics<br/>FastAPI :8013<br/>stateless]
  end
  subgraph Data network
    P[(PostgreSQL 16<br/>system of record)]
    R[(Redis 7<br/>search cache)]
    WK[worker<br/>job queue + scheduled tasks]
    S[(storage volume<br/>documents · email outbox)]
  end
  subgraph Sandboxes / external
    PAY[Payment sandbox]
    ES[E-sign sandbox]
    OSM[OpenStreetMap tiles]
  end
  B -- HTML/JS --> W
  B -- JSON + Bearer JWT --> A
  B -. map iframe .-> OSM
  A -- SQL / transactions --> P
  A -- cache get/set --> R
  A -- POST data to analyse<br/>timeout + retries --> F
  A -- files --> S
  A -- adapter --> PAY
  A -- adapter --> ES
  ES -. signed webhook .-> A
  PAY -. signed webhook .-> A
  WK -- SKIP LOCKED jobs --> P
  WK -- outbox --> S
```

**Responsibilities and data ownership**

| Component | Owns | Notes |
|---|---|---|
| PostgreSQL | **All business data** (users, properties, units, listings, leads, applications, leases, schedules, payments, deposits, maintenance, documents metadata, notifications, audit, jobs, webhook events) | Constraints, exclusion constraint, transactions are the last line of defence |
| Express API | Business rules, authorization, workflows, integrations | Only writer to Postgres |
| FastAPI service | Nothing (stateless computation) | Receives data from the API, returns occupancy/yield/arrears/maintenance/valuation/geo results. No duplication of authoritative data. |
| Worker | Nothing of its own | Processes `jobs` rows (email), runs daily overdue + lease-expiry tasks |
| Redis | Disposable cache | 60 s cache of public search results; busted on any listing/unit/lease change. API works without Redis. |
| Storage volume | Document bytes | Keyed by random UUID paths, SHA-256 checksum in DB |

## 2. Main user journey (browser → database → back)

```mermaid
sequenceDiagram
  autonumber
  actor T as Prospect (Ishita)
  actor B as Broker (Neha)
  participant UI as Next.js
  participant API as Express API
  participant DB as PostgreSQL
  participant ES as E-sign sandbox
  participant PG as Payment sandbox
  T->>UI: Apply on listing
  UI->>API: POST /applications
  API->>DB: lock listing, check published+vacant, INSERT (partial unique index blocks duplicates)
  B->>API: POST /applications/:id/decision {approved}
  API->>DB: tx: unit→reserved, listing→paused, competing apps→rejected, notify
  B->>API: POST /leases {applicationId}
  API->>DB: tx: lease(draft) + deposit(pending) + occupants
  B->>API: POST /leases/:id/send-for-signature
  API->>ES: createEnvelope → envelopeId
  T->>API: POST /leases/:id/sign
  API->>DB: webhook_events (dedupe) + lease.signature_status=signed
  T->>API: POST /payments/deposit (Idempotency-Key)
  API->>DB: lock deposit, replay check
  API->>PG: charge
  API->>DB: payment + deposit=held
  B->>API: POST /leases/:id/activate
  API->>DB: tx: lock lease+unit, gates (approved, signed, deposit held, no overlap) → active, unit occupied, listing leased, rent schedule, prospect→tenant
  DB-->>API: exclusion constraint guarantees no overlapping active lease
  API-->>UI: 200 + lease → TanStack Query invalidates caches
```

## 3. Backend module layout

`src/modules/*` are thin route modules; workflow logic lives in two services:

- `lifecycle.service.js` – applications, lease creation, e-signature, activation, renewal, termination.
- `money.service.js` – rent/deposit payments with idempotency, deposit settlement, overdue marking, lease expiry.

Shared infrastructure in `src/lib`: `db.tx()` (transaction helper), `access.js` (ownership / brokerage / lease-party checks used by every sensitive route), `errors.js` (central error handler + Postgres constraint → API error mapping), `http.js` (envelope, pagination, validation), `rent.js` (pure, unit-tested calculations).

## 4. Authorization model

1. **Authentication** – JWT access token (15 min, HS256, issuer-checked) + opaque refresh token (SHA-256 hashed in DB, rotated on every use, revoked on logout/password change/deactivation). Each request re-checks that the user is still active.
2. **RBAC** – `requireRole(...)` per route.
3. **Resource-level** – `lib/access.js`:
   - Owner → properties where `owner_id = me`; Broker → `broker_id = me`; Tenant → leases where `tenant_id = me`; FM → maintenance across portfolio; Admin → all.
   - List endpoints apply the same predicates in SQL (`propertyVisibility`, `leaseVisibility`), so data never leaks via filtering.
   - Documents: admin, uploader, property managers; `lease_parties` documents also to the lease's tenant; `public` to everyone authenticated. Unauthorised downloads return **404** (no existence leak) and are written to the audit log.

## 5. Concurrency control & data integrity

| Risk | Control |
|---|---|
| Two active leases overlap on a unit | `EXCLUDE USING gist (unit_id WITH =, daterange(start,end,'[]') WITH &&) WHERE status='active'` + `SELECT … FOR UPDATE` on lease and unit + explicit pre-check (friendly error). Concurrency test: two simultaneous activations → exactly one succeeds. |
| Tenancy without approval/contract | Activation gates in code + `CHECK (status NOT IN ('active','renewed','expired') OR signature_status='signed')` |
| Duplicate applications | Partial unique index `(listing_id, applicant_id) WHERE status IN (submitted, under_review, approved)`; concurrent test (4 parallel → 1 stored) |
| Double payment on retry | `UNIQUE (payer_id, idempotency_key)` + request hash; instalment row locked first so retries serialise; replay returns original result |
| Overpayment / inconsistent balances | `CHECK (amount_paid <= amount_due + late_fee)`, `CHECK (deductions + refunded <= amount_paid)`; incident check reconciles schedules vs payments |
| Duplicate webhooks | `webhook_events (provider, event_id)` unique; HMAC + 5-min timestamp window |
| Double-booked visits | Partial unique index on `(listing_id, scheduled_at)` for live visits |
| Background job duplicates | `jobs.dedupe_key` unique; claims with `FOR UPDATE SKIP LOCKED`; scheduled tasks are idempotent (late fee applied once) |

Transactions use PostgreSQL's default READ COMMITTED with explicit row locks — simpler to reason about than SERIALIZABLE retries, and the exclusion constraint covers anything the locks miss.

## 6. Integration boundaries

All external providers sit behind small adapters in `src/integrations/` with the interface a real provider would need:

| Adapter | Real-world replacement | Safety measures implemented |
|---|---|---|
| `payments.js` (sandbox) | Razorpay/Stripe test mode | Idempotency key forwarded, deterministic failures, failed attempts recorded, refunds via signed webhook |
| `esign.js` (sandbox) | DocuSign/Leegality sandbox | Not legally binding (flag returned), completion only via verified event, de-duplicated |
| `storage.js` (local FS) | S3/MinIO | Random keys, path-traversal guard, MIME allow-list + magic-byte check, 5 MB limit, checksums |
| `email.js` (outbox) | SES/SendGrid/SMTP | Sent from the worker with retries/backoff; failures recorded; admin retry |
| `maps.js` | Google/Mapbox geocoding | Offline gazetteer; OSM tiles in UI |
| `analyticsClient.js` | — | 3 s timeout, 2 retries with exponential backoff (safe: pure computations), 503 with safe message on outage |

## 7. Observability

- `x-request-id` on every request (accepted from callers, propagated to the analytics service and stored in audit rows).
- One-line JSON logs (`http_request`, `job_failed`, `analytics_call_failed`, `unhandled_error` …) — no bodies, tokens or passwords.
- `/health` (liveness), `/ready` (DB + Redis status), `/metrics` (request counts by route, 5xx count, DB pool stats). FastAPI exposes `/health` and `/metrics`.
- Graceful shutdown: server stops accepting connections, drains, closes the pool and Redis; worker finishes its loop.

## 8. Key decisions and trade-offs

| Decision | Why | Alternative |
|---|---|---|
| Raw SQL with `pg` + SQL migrations | Full control of constraints (exclusion, partial unique indexes), transparent queries, zero ORM magic for reviewers | Prisma/Knex – less expressive for exclusion constraints |
| Stateless FastAPI service | Clear ownership; no data duplication; easy to scale and test | Python reading the DB directly – couples schemas |
| Bounding box in SQL + haversine in Python | Indexed pre-filter keeps payload small; exact ranking where the math lives | PostGIS – more infra than needed for city-level data |
| Postgres job table instead of BullMQ | One less moving part, transactional enqueue (outbox), easy inspection | BullMQ on Redis – better throughput for large volumes |
| Rent due on period start; prorate only the final partial period | Matches typical Indian 11-month leases; simple, testable | Calendar-month billing with first-month proration |
