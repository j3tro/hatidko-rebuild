---
draft: DRAFT-004
status: Pending publication
tracker: https://github.com/j3tro/haritdko-rebuild/issues
labels: [epic, driver, vendor, simulator, ui-prototype]
features: F-33 … F-46
bugs: BUG-007, BUG-008, BUG-009, BUG-010 (all fixed)
---
# Driver and vendor apps connected to customer bookings + simulator (UI prototype)

## Summary
Adds the HatidKo driver app and vendor (merchant) app to the HTML/CSS/JS prototype in
`tests/HTML_UI_REFERENCE`. All three apps share one codebase and one live demo: a booking made in
the customer app shows up for the online driver, and an order shows up for the store's vendor.
Every action updates the other apps immediately. When nobody is playing a role, the simulator
("bots") takes that step. UI only: no server, database or real accounts.

## How to try it
1. `python -m http.server 8080` in `tests/HTML_UI_REFERENCE`.
2. Open http://127.0.0.1:8080/simulator.html (customer, vendor and driver side by side), **or**
   open `index.html#/driver` and `index.html#/vendor` in separate tabs of the same browser.
3. Demo accounts: driver `driver@hatidko.test` (motorcycle) or `driver2@hatidko.test` (car),
   vendor `vendor@hatidko.test` (pick any store at sign-in). All use the passwords shown on the sign-in page.

## Scope
- **Driver:** go online/offline, service preferences, incoming requests matched by vehicle, accept and decline,
  ride/padala/pabili/delivery lifecycles, Pabili receipt, Padala proof of delivery, release a job,
  earnings with a 7-day chart, withdrawal request, trips, account.
- **Vendor:** store open/closed, accept with preparation time, start preparing, mark ready (dispatch),
  reject with a reason, menu availability and price edits shown live to customers, sales, store profile.
- **Customer:** live tracking showing the real driver, store rejection reason, one order per store at checkout,
  cart blocked when an item sells out or the store closes, and a "Skip ahead (simulator)" control.
- **Simulator:** bot driver/vendor toggles, legacy 90-second no-rider timeout (30 s / off options),
  presence list, active-bookings board, event log, and a phone layout with tabs.

## Legacy alignment (read-only audit)
Status flow and actions follow `HatidKo/app/Config/Routes.php` (driver group, merchant group,
merchant order accept/reject/preparing/prepared/dispatch) and `MerchantOrderController.php`.
See tracker sheet *Legacy Flow Audit*, rows L-16 to L-18. Commission, withdrawal minimum and fees are samples.

## Linked QA case IDs
TC-051 … TC-076 (all Pass, 2026-12-03). Regression TC-001 … TC-050 also pass.

## Out of scope / follow-ups
- Real-time transport in CodeIgniter 4 (legacy uses server endpoints and polling/SSE). The prototype syncs only
  between tabs of one browser through BroadcastChannel.
- GCash proof verification step for merchants, chat and calls (simulated toasts only).
