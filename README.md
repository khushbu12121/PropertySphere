# PropertySphere
### Property Listings, Rental Lifecycle & Facility Management Platform

A full-stack real estate and property management platform built as **Project 13 – Technical Skills Evaluation Assessment**.

PropertySphere provides a centralized workspace for property owners, brokers, prospective tenants, active tenants, facility managers, and administrators. It connects property discovery, rental applications, lease management, rent collection, maintenance operations, and portfolio analytics through a modular web application and API architecture.

[![CI](https://github.com/khushbu12121/PropertySphere/actions/workflows/ci.yml/badge.svg)](https://github.com/khushbu12121/PropertySphere/actions/workflows/ci.yml)

---

## Table of Contents

1. [Project Overview](#1-project-overview)
2. [Core Features](#2-core-features)
3. [Technology Stack](#3-technology-stack)
4. [Architecture](#4-architecture)
5. [Quick Start](#5-quick-start)
6. [Application URLs](#6-application-urls)
7. [Demo Accounts](#7-demo-accounts)
8. [Rental Lifecycle](#8-rental-lifecycle)
9. [Analytics and Geospatial Search](#9-analytics-and-geospatial-search)
10. [API Documentation](#10-api-documentation)
11. [Postman Collection](#11-postman-collection)
12. [Testing and Verification](#12-testing-and-verification)
13. [Project Structure](#13-project-structure)
14. [Background Jobs and Operations](#14-background-jobs-and-operations)
15. [Integrations: Real vs Simulated](#15-integrations-real-vs-simulated)
16. [Security](#16-security)
17. [Environment Configuration](#17-environment-configuration)
18. [Documentation](#18-documentation)
19. [Known Limitations](#19-known-limitations)
20. [Future Improvements](#20-future-improvements)

---

## 1. Project Overview

PropertySphere is designed to manage the complete property rental lifecycle through a role-based, multi-module platform.

The application brings together:

- Property and unit management
- Public property listings and advanced search
- Geospatial and nearby-property discovery
- Inquiries and site visit scheduling
- Rental applications and screening
- Lease preparation, e-signature workflow, and activation
- Rent schedules, payments, and deposits
- Maintenance requests and facility operations
- Document management
- Notifications and audit history
- Portfolio analytics and operational monitoring

### Domain Rules

The rental domain is designed around two important business rules:

**Application and tenancy separation:** An application or reservation must not automatically become an active tenancy. Approval, lease signature, deposit receipt, and explicit lease activation are separate lifecycle steps.

**Lease overlap prevention:** A unit must not have overlapping active leases. This is a critical domain-specific capstone requirement.

Duplicate application rejection has been separately verified through the API. The dedicated overlapping-active-lease scenario remains pending explicit verification and is documented as a known testing gap.

---

## 2. Core Features

### Authentication and User Management

- User registration and login
- JWT-based authentication
- Refresh-token rotation and revocation
- Role-based access control
- Resource-level authorization
- Rate-limited authentication endpoints
- Administrator user management
- Session revocation for deactivated users

### Property and Unit Management

- Property creation and management
- Multiple units under a property
- Ownership and broker assignment
- Property and unit status management
- Ownership history
- Property documents
- Protection against deleting properties with active leases

### Listings and Search

- Draft, published, paused, leased, and archived listing states
- Public listing search
- Filters for city, property type, rent, bedrooms, and availability
- Sorting and pagination
- Text-based search
- Listing details
- Redis-backed search caching
- Nearby-property search and radius-based geospatial filtering

### Inquiries and Site Visits

- Property inquiry creation
- Inquiry responses
- Site visit scheduling
- Booking rules and time-slot restrictions
- Visit confirmation and completion
- Cancellation and no-show handling

### Applications

- Rental application submission
- Duplicate application prevention
- Income-to-rent screening
- Broker review and approval
- Application rejection and withdrawal
- Unit reservation after approval
- Competing application handling

### Lease Management

- Lease creation from approved applications
- E-signature sandbox workflow
- Tenant signature tracking
- Security deposit collection
- Explicit lease activation
- Rent schedule generation
- Lease renewal
- Lease termination and cancellation
- Lease history and lifecycle status

### Rent, Deposits, and Payments

- Monthly rent schedules
- Pending, partially paid, paid, overdue, and waived instalments
- Rent collection
- Grace-period and late-fee calculation
- Arrears tracking
- Payment history
- Idempotent sandbox payment processing
- Deposit collection and settlement
- Deposit deductions and refunds

### Maintenance and Facility Management

- Tenant maintenance requests
- Request categorization
- Facility manager assignment
- Status transitions
- Resolution and maintenance-cost recording
- Maintenance history
- Notifications

### Administration and Operations

- Dashboard summaries
- Portfolio analytics
- Audit logs
- Incident diagnostics
- Operational health and readiness endpoints
- Structured logs
- Request identification
- Background job processing
- Failed-job visibility and recovery

---

## 3. Technology Stack

| Layer | Technologies |
|---|---|
| Frontend | Next.js 15, React 19, TypeScript |
| Styling | Tailwind CSS |
| State and data | TanStack Query |
| Forms and validation | React Hook Form, Zod |
| Visualizations | Recharts |
| Backend API | Node.js 22, Express.js |
| API validation | Zod |
| Authentication | JWT, refresh tokens, RBAC |
| Analytics | Python 3.12, FastAPI, Pydantic |
| Database | PostgreSQL 16 |
| Database access | PostgreSQL driver (`pg`), SQL migrations |
| Caching and jobs | Redis 7 |
| Testing | Jest, Supertest, Vitest, React Testing Library, pytest, Playwright |
| API testing | Postman, Newman |
| API documentation | OpenAPI, Swagger UI |
| DevOps | Docker, Docker Compose, GitHub Actions |

---

## 4. Architecture

PropertySphere follows a modular, service-oriented architecture with clearly defined responsibilities.

```text
                   PROPERTYSPHERE
                          |
             +------------+------------+
             |                         |
       Next.js Frontend          User Browser
             |
             | REST API
             v
        Express API
             |
      +------+------+----------------+
      |             |                |
 Authentication  Business Modules   Integrations
      |             |                |
      |       +-----+------+          |
      |       |     |      |          |
      |    Listings Leases Payments   |
      |       |     |      |          |
      +-------+-----+------+----------+
                    |
            +-------+-------+
            |               |
       PostgreSQL          Redis
       System of Record    Cache / Jobs

            Express API
                 |
                 v
           FastAPI Service
          Analytics / Geo
```

### Service Responsibilities

**Next.js frontend**

Provides responsive interfaces for all six user roles and communicates with the backend through REST APIs.

**Express backend**

Owns core business workflows, authentication, authorization, rental lifecycle, payment records, maintenance, documents, and administrative operations.

**FastAPI analytics**

Provides portfolio calculations, valuation indicators, rental analytics, and geospatial search.

**PostgreSQL**

Stores authoritative property, unit, application, lease, payment, and maintenance records.

**Redis**

Supports caching and asynchronous job processing.

---

## 5. Quick Start

### Recommended: Docker Compose

#### Prerequisites

- Docker Desktop
- Docker Compose
- Git

#### Step 1: Clone the repository

```bash
git clone https://github.com/khushbu12121/PropertySphere.git
cd PropertySphere
```

#### Step 2: Configure environment

Copy the example environment file:

**Windows PowerShell**

```powershell
Copy-Item .env.example .env
```

**macOS / Linux**

```bash
cp .env.example .env
```

Update the placeholder values in `.env`, especially database passwords and application secrets.

Never use production secrets in a public repository.

#### Step 3: Build and start the application

```bash
docker compose up -d --build
```

This starts the configured application services:

- PostgreSQL
- Redis
- Database migration and seed process
- FastAPI analytics service
- Express API
- Background worker
- Next.js web application

#### Step 4: Verify running containers

```bash
docker compose ps
```

#### Step 5: Check application logs

```bash
docker compose logs --tail=50
```

#### Step 6: Open the application

Visit the web application:

http://localhost:3013

The migration service applies the database schema and initializes synthetic demo data according to the configured seed settings.

### Stop the local application

```bash
docker compose down
```

This stops containers without removing the persistent database volume.

---

## 6. Application URLs

The following URLs correspond to the verified local development configuration.

| Service | Local URL |
|---|---|
| Web application | http://localhost:3013 |
| Express API | http://localhost:4013/api/v1 |
| Swagger UI | http://localhost:4013/api/docs |
| Analytics API | http://localhost:8013 |
| FastAPI documentation | http://localhost:8013/docs |
| PostgreSQL | localhost:5444 |
| Redis | localhost:6390 |

Host ports can be changed through environment configuration. Check `.env.example` for the corresponding variables.

---

## 7. Demo Accounts

The application uses synthetic demonstration accounts.

**Demo password:** `Password@123`

| Role | Email | Main functionality |
|---|---|---|
| Administrator | admin@propertysphere.dev | User management, operations, audit logs |
| Property Owner | owner@propertysphere.dev | Properties, dashboard, analytics |
| Broker | broker@propertysphere.dev | Applications and lease management |
| Prospective Tenant | prospect@propertysphere.dev | Applications and lease review |
| Active Tenant | tenant@propertysphere.dev | Rent, payments, maintenance |
| Facility Manager | fm@propertysphere.dev | Maintenance assignment and resolution |

Additional seeded accounts include secondary owners, brokers, prospects, tenants, and facility managers.

**Security note:** These are synthetic demonstration credentials and must never be reused for real accounts.

---

## 8. Rental Lifecycle

The rental lifecycle connects the prospective tenant, broker, property owner, and facility manager workflows.

```text
Published Listing
       |
       v
Property Inquiry
       |
       v
Rental Application
       |
       v
Broker Review
       |
       +------ Rejected / Withdrawn
       |
       v
Application Approved
       |
       v
Lease Created
       |
       v
E-Signature Sandbox
       |
       v
Tenant Signature
       |
       v
Deposit Payment
       |
       v
Explicit Lease Activation
       |
       v
Rent Schedule Generated
       |
       v
Active Tenancy
       |
       v
Renewal / Termination
```

The workflow separates application approval, signing, deposit collection, and lease activation.

This prevents the interface from treating an unapproved application as a confirmed tenancy.

---

## 9. Analytics and Geospatial Search

The FastAPI service provides independent analytics and location-processing capabilities.

### Portfolio Analytics

- Occupancy analysis
- Gross and net rental yield
- Rent arrears and aging
- Collection-rate indicators
- Maintenance-cost analysis
- Income-approach valuation indicators
- Property performance scoring
- Area-level analytics

### Geospatial Search

- Nearby-property lookup
- Radius-based filtering
- Distance calculation
- Location-based property discovery
- Area analytics

Analytics calculations return their assumptions with the results so that the outputs can be interpreted appropriately.

---

## 10. API Documentation

The Express REST API is versioned under:

```text
/api/v1
```

### Swagger UI

http://localhost:4013/api/docs

### OpenAPI specification

Source file:

```text
backend/openapi.yaml
```

The specification documents authentication and business API operations.

### Analytics documentation

http://localhost:8013/docs

Source code and request/response examples are located in:

```text
analytics/
analytics/samples/
```

---

## 11. Postman Collection

A ready-to-import Postman collection is included.

**Collection:**

```text
postman/PropertySphere.postman_collection.json
```

**Local environment:**

```text
postman/PropertySphere.local.postman_environment.json
```

### Import instructions

1. Open Postman.
2. Import the collection JSON file.
3. Import the local environment JSON file.
4. Select the PropertySphere local environment.
5. Start the local application services.
6. Execute the requests.

### Tested API groups

1. Authentication
2. Listings and geospatial search
3. Owner properties and units
4. Applications and leases
5. Rent and payments
6. Maintenance
7. Analytics and administration
8. Authorization checks

### Newman Execution

```powershell
npx --yes newman run ".\postman\PropertySphere.postman_collection.json" --environment ".\postman\PropertySphere.local.postman_environment.json" --reporters cli
```

The raw Newman JSON report is excluded from version control because API responses may contain sensitive information.

---

## 12. Testing and Verification

PropertySphere uses multiple layers of automated verification.

| Test Area | Framework | Recorded Result |
|---|---|---:|
| Backend | Jest | 54/54 passed |
| Frontend | Vitest | 10/10 passed |
| Analytics | pytest | 27/27 passed |
| Browser E2E | Playwright | 7/7 passed |
| API execution | Newman | 43 requests |
| API assertions | Postman | 58 passed |

### Playwright End-to-End Tests

File:

```text
frontend/e2e/workflows.spec.ts
```

Covered scenarios:

- Login validation
- Public listing search
- Owner dashboard
- Role-based UI restrictions
- Lease signature and deposit journey
- Tenant rent payment
- Maintenance request creation

Run:

```powershell
cd frontend
npx playwright test
```

### Backend Tests

```powershell
cd backend
npm test
npm run test:coverage
```

The backend test environment requires a dedicated test database URL:

```powershell
$env:TEST_DATABASE_URL = "postgres://<test-user>:<test-password>@localhost:5444/propertysphere_test"
npm test
```

Replace the placeholders with credentials configured for the dedicated test database. Do not use the production database for automated tests.

### Frontend Tests

```powershell
cd frontend
npm test
npm run lint
npm run typecheck
npm run build
```

### Analytics Tests

```powershell
cd analytics
pytest -q
python -m benchmarks.bench_geo
```

### GitHub Actions

CI workflow:

```text
.github/workflows/ci.yml
```

The workflow includes:
- API lint and automated tests
- Analytics static checks and pytest
- Frontend lint, typecheck, tests and production build
- Security scans
- Docker image builds
- Docker Compose and Playwright E2E on pushes

**Recorded verification:** GitHub Actions CI Run #20 completed successfully on the main branch.

### Recorded Postman Results

- 43 requests executed
- 38 test scripts
- 58 assertions passed
- 0 failed requests
- 0 failed assertions

A separate duplicate-application test also returned HTTP 409 Conflict with `DUPLICATE_APPLICATION`.

**Coverage clarification:** Test execution counts are not code coverage percentages. Exact statement, branch, function, and line coverage figures must be taken from the generated coverage report rather than estimated.

For detailed evidence, see:

```text
docs/TESTING.md
docs/TEST_COVERAGE.md
```

---

## 13. Project Structure

```text
PropertySphere/
│
├── frontend/
│   ├── src/
│   │   ├── app/
│   │   │   ├── (app)/
│   │   │   └── (auth)/
│   │   ├── components/
│   │   └── lib/
│   ├── tests/
│   ├── e2e/
│   ├── Dockerfile
│   └── playwright.config.ts
│
├── backend/
│   ├── src/
│   │   ├── db/
│   │   │   └── migrations/
│   │   ├── integrations/
│   │   ├── lib/
│   │   └── modules/
│   ├── tests/
│   ├── Dockerfile
│   └── openapi.yaml
│
├── analytics/
│   ├── app/
│   ├── tests/
│   ├── benchmarks/
│   ├── samples/
│   └── Dockerfile
│
├── postman/
│   ├── PropertySphere.postman_collection.json
│   ├── PropertySphere.local.postman_environment.json
│   └── build-collection.js
│
├── deploy/
│   ├── docker-compose.prod.yml
│   ├── nginx/
│   └── scripts/
│
├── docs/
│   ├── ARCHITECTURE.md
│   ├── ER_DIAGRAM.md
│   ├── ANALYTICS.md
│   ├── TESTING.md
│   ├── TEST_COVERAGE.md
│   ├── DEPLOYMENT.md
│   ├── INCIDENT_RUNBOOK.md
│   ├── GIT_WORKFLOW.md
│   └── ASSESSMENT_CHECKLIST.md
│
├── .github/
│   └── workflows/
│       ├── ci.yml
│       └── deploy.yml
│
├── docker-compose.yml
├── .env.example
├── .gitignore
├── README.md
├── CHANGELOG.md
└── CONTRIBUTING.md
```

---

## 14. Background Jobs and Operations

The backend worker supports asynchronous and scheduled operational tasks.

Key capabilities include:

- Email outbox processing
- Rent and lease maintenance jobs
- Job retries and failed-job tracking
- Controlled recovery
- Audit history
- Structured JSON logs
- Request identifiers
- Health and readiness endpoints
- Basic metrics

Operational endpoints include:

```text
/health
/ready
/metrics
```

The exact paths depend on the API routing configuration.

---

## 15. Integrations: Real vs Simulated

The project distinguishes local implementations and sandbox integrations from actual production services.

| Integration | Implementation |
|---|---|
| Maps | OpenStreetMap links/embeds and an offline city-centroid geocoding approximation |
| Object storage | Local filesystem storage with generated file keys and checksums |
| E-signature | Simulated sandbox envelope and signature workflow |
| Payments | Simulated sandbox payment processing |
| Email | Mock email outbox through background jobs |
| In-app notifications | Application-managed notifications |
| Analytics | Internal FastAPI service |

No real payment processing or legally binding e-signature integration is claimed.

---

## 16. Security

Security measures implemented in the application include:

- Server-side input validation
- Password hashing
- JWT authentication
- Role-based authorization
- Resource-level access restrictions
- Rate-limited authentication endpoints
- Parameterized database queries
- Security headers
- CORS allow-list
- HMAC-based webhook verification
- Audit logging
- Safe API error responses
- Environment-based secrets

Actual `.env` files, credentials, and tokens must never be committed to the repository.

Use only the supplied example environment files with placeholder values.

---

## 17. Environment Configuration

The repository supplies environment templates:

```text
.env.example
backend/.env.example
frontend/.env.example
deploy/.env.production.example
```

The root `.env.example` contains the primary Docker Compose settings.

Typical configuration categories include:

- PostgreSQL credentials and host port
- Redis host port
- API and web host ports
- JWT and webhook secrets
- Token expiry
- CORS configuration
- Rent grace period
- Late-fee settings
- Analytics service port
- Demo seed configuration

Create a local `.env` from the example and replace every placeholder with appropriate local values.

Never commit `.env` or real credentials.

---

## 18. Documentation

Additional engineering documentation is available under `docs/`.

| Document | Description |
|---|---|
| ARCHITECTURE.md | Architecture and service/data-flow design |
| ER_DIAGRAM.md | Database relationships and constraints |
| ANALYTICS.md | Analytics formulas and assumptions |
| TESTING.md | Testing strategy and recorded results |
| TEST_COVERAGE.md | Test execution and verification report |
| DEPLOYMENT.md | Deployment preparation and operational notes |
| INCIDENT_RUNBOOK.md | Incident investigation and recovery |
| GIT_WORKFLOW.md | Branch and collaboration guidance |
| ASSESSMENT_CHECKLIST.md | Assessment requirements and progress |

---

## 19. Known Limitations

The following limitations and verification gaps are acknowledged:

1. Production deployment has not been performed.
2. E-signature and payment integrations are sandbox simulations.
3. Email delivery uses a mock outbox rather than a production email provider.
4. Geocoding uses a city-level approximation rather than a full PostGIS implementation.
5. The application currently uses INR and a monthly rental billing cycle.
6. The dedicated overlapping-active-lease capstone scenario remains pending explicit verification.
7. Exact numeric code coverage percentages have not yet been extracted from the generated coverage artifact.
8. A test-only database credential was present in the initial public Git history. Credential rotation and any required history cleanup must be verified separately.

These limitations are not presented as completed production integrations.

---

## 20. Future Improvements

Potential improvements include:

- Complete dedicated overlapping-lease regression and concurrency tests
- Extract and publish exact backend coverage metrics
- Add broader frontend and analytics coverage reporting
- Integrate a real object-storage provider
- Integrate a production email provider
- Add production payment and e-signature integrations after appropriate security and compliance review
- Introduce PostGIS for advanced geospatial queries
- Expand load and resilience testing

---

## Project Status

PropertySphere has been verified through local automated tests, Playwright browser-based E2E tests, Postman/Newman API execution, Docker Compose, and GitHub Actions CI.

The application is available as a locally running Docker Compose stack.

**Repository:** https://github.com/khushbu12121/PropertySphere

**Deployment status:** Not deployed.

## Latest Workflow and Incident Verification — 2026-12-05

The latest full backend regression run completed successfully:

- **8/8 test suites passed**
- **58/58 tests passed**
- **0 failed tests**
- Execution time: 51.237 seconds

Assessment 12 workflow coverage includes overlapping and concurrent lease activation, ownership and authorization, duplicate applications, rent calculations, renewal, deposit handling and maintenance status.

Assessment 15 covers five incident categories: incorrect availability, rent-payment mismatch, duplicate applications, unauthorized document-access attempts and failed lease workflows. Two scenarios have controlled simulation-and-repair drills; the remaining three have diagnostic and regression/recovery tests.

See [`docs/TEST_COVERAGE.md`](docs/TEST_COVERAGE.md) for the detailed test mapping and implementation boundaries.
