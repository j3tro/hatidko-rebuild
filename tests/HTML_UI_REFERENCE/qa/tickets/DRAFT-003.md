---
draft: DRAFT-003
status: Pending publication
tracker: https://github.com/j3tro/haritdko-rebuild/issues
labels: [rebuild, backend, codeigniter4]
---
# Wire the UI prototype into CodeIgniter 4 and verify legacy runtime parity

## Summary
The prototype simulates auth, bookings, pricing, tracking and checkout. Legacy behaviour
was verified from source only (see "Legacy Flow Audit"); runtime behaviour is unverified.

## Acceptance criteria
- Views in `app/views/*` map to CI4 views; controllers in `app/controllers/*` map to CI4 controllers/JS.
- Replace simulated models with real endpoints (AuthController, CustomerRideController, CustomerPabiliController, MarketplaceController).
- Re-run QA cases against the integrated app and record runtime results separately from source findings.
- Confirm pricing rules (prototype fares are samples, not legacy rates).

## Linked QA case IDs
TC-003, TC-005, TC-006, TC-012, TC-017, TC-019, TC-040
