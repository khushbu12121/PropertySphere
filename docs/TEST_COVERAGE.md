# PropertySphere — Test Coverage Report

**Project:** Property Listings, Rental Lifecycle & Facility Management Platform
**Repository:** khushbu12121/PropertySphere
**Branch:** main
**Report Date:** 3 December 2026

## 1. Executive Summary

PropertySphere has been verified using automated unit tests, API tests, browser-based E2E tests and GitHub Actions CI.

| Testing Layer | Result | Status |
|---|---:|---|
| Backend Jest | 54/54 passed | PASS |
| Frontend tests | 10/10 passed | PASS |
| Frontend lint | Passed | PASS |
| Frontend typecheck | Passed | PASS |
| Frontend production build | Passed | PASS |
| Analytics pytest | 27/27 passed | PASS |
| Local Playwright E2E | 7/7 passed | PASS |
| Postman/Newman requests | 43, zero failed | PASS |
| Postman assertions | 58, zero failed | PASS |
| GitHub Actions CI Run #20 | Successful | PASS |

## 2. Backend Testing

**Framework:** Jest
**Result:** 54 tests passed across 7 test suites.

Verified areas:
- Authentication
- Authorization
- Property listings
- Rental lifecycle
- Maintenance requests
- Payments
- Rent calculations

CI commands:
- npm run lint
- npm run test:coverage

## 3. Frontend Testing

**Technology:** Next.js, React, TypeScript and Vitest.

Verified:
- 10/10 frontend tests passed.
- ESLint passed.
- TypeScript typecheck passed.
- Production build passed.

## 4. Analytics Testing

**Technology:** Python, FastAPI and pytest.

**Result:** 27/27 tests passed.

The CI workflow additionally runs Ruff static checks and a geospatial benchmark.

## 5. Playwright End-to-End Testing

**File:** frontend/e2e/workflows.spec.ts

**Local result:** 7/7 passed.

Verified workflows:
1. Login validation and invalid credentials.
2. Public listing search and listing details.
3. Owner dashboard and analytics.
4. Tenant role-based UI restrictions.
5. Lease signature, deposit and broker activation.
6. Tenant rent payment.
7. Maintenance request creation.

The GitHub Actions Docker Compose and Playwright E2E job also passed in CI Run #20.

## 6. Postman API Testing

**Collection:** postman/PropertySphere.postman_collection.json

**Environment:** postman/PropertySphere.local.postman_environment.json

| Metric | Result |
|---|---:|
| Requests executed | 43 |
| Test scripts | 38 |
| Assertions passed | 58 |
| Failed requests | 0 |
| Failed assertions | 0 |
| Execution time | 7.8 seconds |
| Average response time | 94 ms |

API modules verified:
1. Authentication
2. Listings and geospatial search
3. Properties and units
4. Applications and leases
5. Rent and payments
6. Maintenance
7. Analytics and administration
8. Authorization

### Duplicate Application Verification

A repeated application for the same listing returned:
- HTTP 409 Conflict
- Error code: DUPLICATE_APPLICATION
- Postman assertion: 1/1 passed

## 7. GitHub Actions CI Verification

**Workflow:** .github/workflows/ci.yml
**Run:** #20
**Commit:** 4ab716d
**Branch:** main
**Result:** SUCCESS
**Duration:** 8 minutes 15 seconds

Verified successful jobs:
- API lint and tests
- Analytics pytest and benchmark
- Web lint, typecheck, tests and build
- Security scans
- Docker image builds
- Docker Compose and Playwright E2E

The PostgreSQL CI test configuration and Trivy action reference were corrected before this successful run.

## 8. Code Coverage Metrics

The test execution counts above are not code coverage percentages.

The backend CI runs npm run test:coverage and uploads an api-coverage artifact.

Exact statement, branch, function and line coverage percentages have not yet been extracted from that artifact. Frontend and Analytics percentage coverage has also not been established from the available evidence.

## 9. Known Gaps and Limitations

- The dedicated overlapping-active-lease capstone scenario remains unverified.
- Exhaustive concurrency and failure-path coverage has not been established.
- Exact numeric code coverage percentages remain to be extracted from actual coverage reports.
- Sandbox payment and signature integrations must not be represented as production integrations.

## 10. Test Execution Commands

**Backend**
- cd backend
- npm test
- npm run test:coverage

**Frontend**
- cd frontend
- npm test
- npm run lint
- npm run typecheck
- npm run build
- npx playwright test

**Analytics**
- cd analytics
- pytest -q

**Postman**
- npx --yes newman run ".\postman\PropertySphere.postman_collection.json" --environment ".\postman\PropertySphere.local.postman_environment.json" --reporters cli

## 11. Security Notes

- Actual .env files are excluded from Git.
- Safe environment example templates are supplied.
- Raw Newman reports are excluded because API responses may contain authentication tokens.
- A test-only database credential was included in the initial public Git history. Credential rotation and any required Git history cleanup must be verified separately.

## 12. Conclusion

PropertySphere has passed the recorded local backend, frontend and analytics tests, local Playwright E2E tests, Postman/Newman execution and GitHub Actions CI Run #20.

The overlapping-active-lease capstone scenario and exact numeric code coverage percentages remain unverified.

The project runs locally using Docker Compose. Production deployment has not been performed.

## Assessment 12 and 15 — Latest Verification (2026-12-05)

### Full Backend Regression Result

Command: `npm test`

- Test suites passed: **8 / 8**
- Tests passed: **58 / 58**
- Failed tests: **0**
- Execution time: **51.237 seconds**
- Test database: dedicated `propertysphere_test`

### Assessment 12 — Property Workflow Testing

The following required workflows are covered by automated backend tests:

| Requirement | Test file | Coverage |
|---|---|---|
| Overlapping active leases | `tests/lifecycle.test.js` | API rejection and PostgreSQL exclusion constraint |
| Concurrent lease activation | `tests/lifecycle.test.js` | Exactly one overlapping activation succeeds |
| Ownership and authorization | `tests/authorization.test.js` | Cross-owner and cross-tenant access restrictions |
| Duplicate applications | `tests/lifecycle.test.js` | Duplicate requests rejected |
| Rent calculations | `tests/rent.unit.test.js` | Instalments, proration, month-end dates and totals |
| Lease renewal | `tests/lifecycle.test.js` | Non-overlapping successor and duplicate renewal rejection |
| Deposit handling | `tests/payments.test.js` | Deposit payment and settlement rules |
| Maintenance status | `tests/maintenance.test.js` | Status transitions and access controls |

Result: the complete backend regression suite passed, including these workflow tests.

### Assessment 15 — Incident Simulation

Incident test coverage:

| Incident scenario | Verification |
|---|---|
| Incorrect property availability | Controlled simulation, diagnostic detection, repair and healthy re-check |
| Rent-payment mismatch | Controlled simulation, diagnostic detection, repair and healthy re-check |
| Duplicate applications | Duplicate request rejected and diagnostic count remains unchanged |
| Unauthorized document access | Denied download recorded by the security diagnostic |
| Failed lease workflow | Signed lease with pending deposit detected; payment and activation clear the diagnostic |

Additional coverage:
- Incident diagnostics are restricted to administrators.
- Incident simulation is disabled in production.
- Regression tests cover the affected application, document authorization and lease workflows.

Important implementation boundary:
- The controlled simulation endpoint currently supports `incorrect_availability` and `rent_payment_mismatch`.
- The other three scenarios are exercised through diagnostic and regression/recovery tests, not through artificial failure injection.
- The `document_exposure` diagnostic records unauthorized access attempts. Such an event is a security signal and does not by itself prove that a document was exposed.

Result: all 4 tests in `tests/incidents.test.js` and the complete backend suite passed.
