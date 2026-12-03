# Incident runbook & simulation (Assessment 15)

Tools available to responders:

- **Diagnostics:** `GET /api/v1/admin/incidents/diagnostics` (UI: Settings → Operations & incidents) — runs SQL integrity checks and shows samples.
- **Simulation (non-production only):** `POST /api/v1/admin/incidents/simulate {"scenario": "incorrect_availability" | "rent_payment_mismatch"}`.
- **Repair:** `POST /api/v1/admin/incidents/{key}/repair` (transactional, audited).
- **Evidence:** `x-request-id` header → JSON logs (`docker compose logs api | grep <id>`), `audit_logs` table (UI: Settings → Audit log), `listing_history`, `maintenance_updates`, `webhook_events`, `jobs`.

General procedure: **reproduce → inspect logs & data → identify root cause → fix → add regression test → explain prevention.**

---

## 1. Incorrect availability (occupied unit shown as available)

| Step | Details |
|---|---|
| Reproduce | Admin → *Simulate availability bug* (publishes a listing on an occupied unit, mimicking a bad manual DB edit) |
| Detect | Diagnostics `incorrect_availability` turns red with `listing_id`, `unit_status` |
| Inspect | `SELECT * FROM listing_history WHERE listing_id = …;` — a status change with no matching API audit entry points to an out-of-band write |
| Root cause | Listing status and unit status are separate facts; a direct edit bypassed the publish guard |
| Fix | *Repair* pauses every published listing whose unit is not vacant |
| Defence in depth | Public search requires **both** `listings.status='published'` **and** `units.status='vacant'`, so customers never saw the bad listing (asserted in `listings.test.js`). Publishing via API requires a vacant unit; approval pauses the listing; activation sets it to `leased` |
| Regression tests | `listings.test.js` → "incident drill…", "listing status machine and availability guard" |
| Prevention | No direct DB writes in production (least-privilege DB user for humans = read-only); diagnostics in monitoring |

## 2. Duplicate application

| Step | Details |
|---|---|
| Reproduce | Double-click "Submit application" or send 4 parallel `POST /applications` |
| Inspect | `SELECT listing_id, applicant_id, count(*) FROM applications WHERE status IN ('submitted','under_review','approved') GROUP BY 1,2 HAVING count(*)>1;` (diagnostic `duplicate_applications`) |
| Root cause (classic) | Check-then-insert race in application code |
| Fix in place | Partial unique index `applications_one_live_uq` makes the race impossible; the API maps `23505` to `409 DUPLICATE_APPLICATION` |
| Regression test | `lifecycle.test.js` → "concurrent duplicate applications: only one is stored" |
| Prevention | Constraint-first design for uniqueness rules; UI disables the button while submitting |

## 3. Rent payment mismatch

| Step | Details |
|---|---|
| Reproduce | Admin → *Simulate payment mismatch* (alters `amount_paid` of a paid instalment) |
| Detect | Diagnostic `rent_payment_mismatch`: `rent_schedules.amount_paid` ≠ Σ successful payments |
| Inspect | `SELECT * FROM payments WHERE rent_schedule_id = …;` and audit `payment.*` entries; compare `provider_ref` with the sandbox |
| Root causes covered | (a) retries creating double payments → prevented by `UNIQUE(payer_id, idempotency_key)` + row lock; (b) refunds not reflected → handled by the signed `payment.refunded` webhook; (c) manual edits |
| Fix | *Repair* recomputes `amount_paid` and status from the payments ledger (ledger is the source of truth) |
| Regression tests | `payments.test.js` (idempotent replay, 5 concurrent retries, refund webhook applied once); `listings.test.js` incident drill |
| Prevention | Payments table is append-only (status changes only); reconciliation check scheduled in monitoring |

## 4. Document exposure

| Step | Details |
|---|---|
| Reproduce | Log in as `tenant2` and request `GET /documents/<Karan's lease contract id>/download` |
| Observe | `404` (existence not revealed) and an `audit_logs` row `document.access_denied` with actor and request ID |
| Inspect | Diagnostic `document_exposure` lists denied attempts in the last 7 days → look for enumeration patterns by the same actor |
| Root cause class | Missing resource-level check / predictable public file URLs |
| Controls | Files are stored under random keys outside any static path; every download goes through `canRead()` (admin, uploader, property managers, lease parties for `lease_parties`, everyone only for `public`); `Cache-Control: private, no-store` |
| Regression tests | `authorization.test.js` → "private documents are protected…" (owner2, tenant2 denied; tenant & broker allowed; denials audited) |
| Response if a leak is confirmed | Revoke sessions (deactivate user), rotate affected documents (re-upload, delete old key), notify data owners, review audit trail by `request_id` |

## 5. Failed lease workflow

| Step | Details |
|---|---|
| Symptoms | Tenant signed but lease not active; or lease stuck in `pending_signature` |
| Detect | Diagnostic `failed_lease_workflow` (pending > 7 days, or signed with deposit still pending); `active_lease_integrity` (active without signature / unit not occupied) |
| Inspect | Lease detail page shows the stepper; `webhook_events` for the envelope; `payments` for the deposit (a `failed` payment explains a missing deposit); API logs for `SIGNATURE_REQUIRED`/`DEPOSIT_REQUIRED`/`LEASE_OVERLAP` responses by request ID |
| Typical root causes | Webhook signature/secret mismatch (401 in logs) · duplicate webhook (ignored safely) · declined deposit payment · overlapping lease on the unit |
| Fix | Correct the secret / ask tenant to retry payment with a new key / resolve the overlapping lease, then activate. Activation is atomic: any failure rolls back the whole transaction, so no half-activated state can exist |
| Regression tests | `lifecycle.test.js` (each gate), `payments.test.js` (declined payment), webhook tests |
| Prevention | Notifications at each step; diagnostics in monitoring; activation gates enforced in both API and DB |

---

### Example: tracing a request

```bash
curl -i -H "x-request-id: incident-42-trace" -H "Authorization: Bearer $T" -X POST localhost:4013/api/v1/leases/$LEASE/activate
docker compose logs api | grep incident-42-trace
psql "$DATABASE_URL" -c "select action, entity_id, details from audit_logs where request_id = 'incident-42-trace';"
```
