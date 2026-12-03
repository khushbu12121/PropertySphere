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
