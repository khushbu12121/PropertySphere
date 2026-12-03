# Changelog

## [1.0.0] — unreleased (local build, not tagged)
### Added
- Express API: auth (JWT + refresh rotation), RBAC + resource authorization, properties/units/ownership, listings & search, inquiries & site visits, applications, lease lifecycle with e-sign sandbox, rent schedules, idempotent sandbox payments, deposits, maintenance, documents, notifications, dashboard, admin (audit, jobs, integrations, incident diagnostics).
- PostgreSQL schema with exclusion constraint against overlapping active leases, partial unique indexes and checks; migrations and synthetic seed data.
- FastAPI analytics & geo service (occupancy, yield, arrears, maintenance, valuation, performance score, radius search, area analytics).
- Next.js web app with role-aware dashboards and 13 functional screens.
- Tests (API, Python, components, Playwright), Docker/Compose, CI and deploy workflows, OpenAPI, Postman, documentation.
