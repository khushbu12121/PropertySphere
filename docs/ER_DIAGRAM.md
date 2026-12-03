# Database ER diagram

Schema: `backend/src/db/migrations/001_init.sql` (applied by `npm run migrate`, tracked in `schema_migrations`).

```mermaid
erDiagram
  ROLES ||--o{ USERS : has
  USERS ||--o{ REFRESH_TOKENS : owns
  USERS ||--o{ PROPERTIES : "owns (owner_id)"
  USERS ||--o{ PROPERTIES : "brokers (broker_id)"
  PROPERTIES ||--o{ OWNERSHIP_RECORDS : "ownership history"
  USERS ||--o{ OWNERSHIP_RECORDS : owner
  PROPERTIES ||--o{ UNITS : contains
  UNITS ||--o{ LISTINGS : "marketed by"
  LISTINGS ||--o{ LISTING_HISTORY : "status changes"
  LISTINGS ||--o{ INQUIRIES : receives
  LISTINGS ||--o{ SITE_VISITS : schedules
  INQUIRIES |o--o{ SITE_VISITS : "may lead to"
  LISTINGS ||--o{ APPLICATIONS : receives
  USERS ||--o{ APPLICATIONS : applies
  APPLICATIONS |o--o| LEASES : "converted to"
  UNITS ||--o{ LEASES : "leased via"
  USERS ||--o{ LEASES : tenant
  LEASES |o--o| LEASES : "renewal of (previous_lease_id)"
  LEASES ||--o{ OCCUPANTS : houses
  LEASES ||--o{ RENT_SCHEDULES : bills
  LEASES ||--|| DEPOSITS : secures
  LEASES ||--o{ PAYMENTS : "paid through"
  RENT_SCHEDULES |o--o{ PAYMENTS : settles
  DEPOSITS |o--o{ PAYMENTS : funds
  PROPERTIES ||--o{ MAINTENANCE_REQUESTS : needs
  UNITS |o--o{ MAINTENANCE_REQUESTS : "for unit"
  LEASES |o--o{ MAINTENANCE_REQUESTS : "raised under"
  MAINTENANCE_REQUESTS ||--o{ MAINTENANCE_UPDATES : history
  PROPERTIES |o--o{ DOCUMENTS : stores
  LEASES |o--o{ DOCUMENTS : stores
  USERS ||--o{ NOTIFICATIONS : receives
  USERS |o--o{ AUDIT_LOGS : performs

  USERS {
    uuid id PK
    text email UK "lower()"
    text password_hash
    smallint role_id FK
    bool is_active
  }
  PROPERTIES {
    uuid id PK
    uuid owner_id FK
    uuid broker_id FK
    text property_type
    numeric latitude
    numeric longitude
    numeric purchase_price
    timestamptz deleted_at
  }
  UNITS {
    uuid id PK
    uuid property_id FK
    text unit_number "UK per property"
    numeric monthly_rent
    numeric security_deposit
    text status
  }
  LISTINGS {
    uuid id PK
    uuid unit_id FK
    numeric asking_rent
    date available_from
    text status
  }
  APPLICATIONS {
    uuid id PK
    uuid listing_id FK
    uuid applicant_id FK
    text status
    numeric monthly_income
    date move_in_date
  }
  LEASES {
    uuid id PK
    uuid unit_id FK
    uuid tenant_id FK
    uuid application_id FK "UK"
    uuid previous_lease_id FK
    date start_date
    date end_date
    text status
    text signature_status
  }
  RENT_SCHEDULES {
    uuid id PK
    uuid lease_id FK
    date period_start
    date due_date
    numeric amount_due
    numeric amount_paid
    numeric late_fee
    text status
  }
  DEPOSITS {
    uuid id PK
    uuid lease_id FK "UK"
    numeric amount
    numeric amount_paid
    numeric deductions
    numeric refunded_amount
    text status
  }
  PAYMENTS {
    uuid id PK
    uuid lease_id FK
    text kind
    numeric amount
    text status
    text idempotency_key "UK with payer"
    text request_hash
  }
  MAINTENANCE_REQUESTS {
    uuid id PK
    uuid property_id FK
    uuid assigned_to FK
    text priority
    text status
    numeric estimated_cost
    numeric actual_cost
  }
  DOCUMENTS {
    uuid id PK
    uuid property_id FK
    uuid lease_id FK
    text storage_key UK
    text checksum
    text visibility
  }
```

Supporting tables not drawn: `site_visits`, `listing_history`, `maintenance_updates`, `notifications`, `audit_logs`, `webhook_events` (provider+event_id unique), `jobs` (outbox queue), `schema_migrations`.

## Key constraints

| Table | Constraint | Purpose |
|---|---|---|
| leases | `EXCLUDE USING gist (unit_id =, daterange(start_date,end_date,'[]') &&) WHERE status='active'` | **No overlapping active leases** |
| leases | `CHECK (status NOT IN ('active','renewed','expired') OR signature_status='signed')` | No tenancy without contract completion |
| leases | `CHECK (end_date > start_date)`, `UNIQUE(application_id)`, partial unique `(previous_lease_id)` for live renewals | Valid dates, one lease per application, one renewal per lease |
| applications | partial unique `(listing_id, applicant_id) WHERE status IN (submitted, under_review, approved)` | Duplicate-application guard |
| listings | partial unique `(unit_id) WHERE status IN (published, paused)` | One live listing per unit |
| site_visits | partial unique `(listing_id, scheduled_at) WHERE status IN (requested, confirmed)` | No double-booked slots |
| payments | `UNIQUE (payer_id, idempotency_key)`; kind ↔ FK check | Idempotent payments |
| rent_schedules | `UNIQUE (lease_id, period_start)`, `CHECK (amount_paid <= amount_due + late_fee)` | No duplicate periods, no overpayment |
| deposits | `UNIQUE (lease_id)`, `CHECK (amount_paid <= amount)`, `CHECK (deductions + refunded_amount <= amount_paid)` | Consistent settlement |
| units | `UNIQUE (property_id, unit_number)`, status enum | |
| users | unique index on `lower(email)` | Case-insensitive login |

## Indexes (matching query patterns)

`properties(owner_id)`, `properties(broker_id)` (partial, not deleted), `properties(lower(city))`, `properties(latitude, longitude)` (bounding-box geo pre-filter), `units(status)`, `listings(status, asking_rent)` (search + sort), `applications(applicant_id)`, `leases(tenant_id)`, `leases(unit_id, status)`, `rent_schedules(status, due_date)` (overdue job, arrears), `payments(lease_id, created_at DESC)`, `maintenance_requests(property_id, status)`, `maintenance_requests(assigned_to)`, `notifications(user_id, read_at, created_at DESC)`, `audit_logs(entity_type, entity_id)`, `jobs(status, run_at)`.

## Migration governance

Migrations are append-only numbered SQL files applied in order inside a transaction and recorded in `schema_migrations`. An applied migration is never edited; changes go in a new file reviewed by the DB code owners (see `.github/CODEOWNERS`, `docs/GIT_WORKFLOW.md`).
