# Git collaboration (Assessment 10)

> Prepared as documentation and templates. **No commits, pushes or repository changes were made.** Apply these settings when you create the GitHub repository.

## Branching model

| Branch | Purpose | Protection |
|---|---|---|
| `main` | Production-ready, release tags only | Protected: PR required, ≥1 approving review (2 for migrations), CODEOWNERS review, status checks `API · lint + tests`, `Analytics · pytest`, `Web · lint + typecheck + tests + build`, `Security scans`, `Docker images build` must pass, linear history, no force-push, no deletion, conversation resolution required |
| `develop` | Integration branch (staging deploys) | Protected: PR + CI required |
| `feature/<issue>-<slug>` | New work, e.g. `feature/42-lease-renewal` | — |
| `fix/<issue>-<slug>` | Bug fixes | — |
| `hotfix/<slug>` | Urgent fix from `main`, merged back to `develop` | — |

Commit messages follow **Conventional Commits** (`feat(leases): add renewal escalation`, `fix(payments): lock instalment before replay check`, `db: add 002_listing_photos migration`). Squash-merge feature PRs to keep history readable.

## Pull requests

Template: `.github/pull_request_template.md` (summary, type, checklist incl. backend-enforced rules, tests, OpenAPI/Postman updates, migration notes, no secrets). Reviewers are assigned automatically from `.github/CODEOWNERS`.

## Migration governance

1. Migrations are numbered SQL files in `backend/src/db/migrations/` (`NNN_description.sql`), applied in order in a transaction and recorded in `schema_migrations`.
2. **Never edit an applied migration**; add a new one.
3. Every migration PR needs a DB code-owner review and must describe locking impact (e.g. `CREATE INDEX CONCURRENTLY` for large tables — run outside a transaction), backfill strategy and rollback/compensation plan.
4. CI runs the full migration chain from scratch on every PR (test global setup) so broken ordering is caught.
5. Production deploys take a backup before running the `migrate` service.

## Releases

- Semantic versioning; annotated tags `vMAJOR.MINOR.PATCH` on `main` (`git tag -a v1.0.0 -m "PropertySphere 1.0.0"`).
- `CHANGELOG.md` updated in the release PR.
- The manual **Deploy** workflow publishes images tagged with the release and rolls out to `staging`, then to `production` after environment approval.

## Issue tracking

- Templates: bug report (with severity S1–S4 and request ID) and feature request (user story + acceptance criteria).
- Labels: `bug`, `enhancement`, `security`, `db-migration`, `incident`, `triage`, `good first issue`.
- Suggested GitHub Project board columns: Backlog → Ready → In progress → In review → Done; incidents link to the runbook section and the regression-test PR.

## Suggested commit history for this codebase

If you initialise the repository yourself, a meaningful history could be:

```
chore: scaffold monorepo (backend, analytics, frontend)
db: initial schema with lease exclusion constraint and idempotency keys
feat(auth): JWT access + rotating refresh tokens, RBAC
feat(properties): properties, units, ownership, documents
feat(listings): search, status machine, geo search via analytics
feat(leasing): applications, leases, e-sign sandbox, activation gates
feat(payments): rent schedules, idempotent sandbox payments, deposits
feat(maintenance): requests, assignment, state machine
feat(analytics): FastAPI occupancy/yield/arrears/valuation + geo
feat(web): dashboards and workflow screens
test: API, analytics, component and e2e suites
ci: GitHub Actions CI and manual deploy workflow
docs: architecture, ER, runbook, deployment, checklist
```
