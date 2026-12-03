---
draft: DRAFT-001
status: Pending publication
tracker: https://github.com/j3tro/haritdko-rebuild/issues
labels: [rebuild, frontend, qa]
---
# Customer UI prototype (HTML/CSS/JS) – acceptance and QA tracking

## Summary
UI-only HatidKo customer prototype under `tests/HTML_UI_REFERENCE/` (entry `index.html`).
Covers navigation, auth (simulated), Ride, Pabili, Padala, Other Services, History,
and a marketplace with 50 demo vendors / 500 demo products.

## Acceptance criteria
- Features F-01 … F-32 in `qa/HatidKo_Rebuild_QA_Tracker.xlsx` (sheet "Feature Checklist") are Done.
- All QA cases TC-001 … TC-050 pass (`python qa/e2e/run_e2e.py`).
- `node tools/verify-catalog.mjs` passes (50 / 500 / 300 food / 200 items, unique IDs, valid vendors, images exist).

## Linked QA case IDs
TC-001, TC-002, TC-003, TC-004, TC-005, TC-006, TC-007, TC-008, TC-009, TC-010, TC-011, TC-012, TC-013,
TC-014, TC-015, TC-016, TC-017, TC-018, TC-019, TC-020, TC-021, TC-022, TC-023, TC-024, TC-025, TC-026,
TC-027, TC-028, TC-029, TC-030, TC-031, TC-032, TC-033, TC-034, TC-035, TC-036, TC-037, TC-038, TC-039,
TC-040, TC-041, TC-042, TC-043, TC-044, TC-045, TC-046, TC-047, TC-048, TC-049, TC-050

## Notes
No credentials, customer data or configuration secrets are included. Demo data only.
