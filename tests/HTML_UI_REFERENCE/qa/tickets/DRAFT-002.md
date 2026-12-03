---
draft: DRAFT-002
status: Pending publication
tracker: https://github.com/j3tro/haritdko-rebuild/issues
labels: [bug, ux, marketplace, low]
bug: BUG-006
---
# Marketplace: open search dropdown covers the All/Food/Items tabs

## Steps to reproduce
1. `python -m http.server 8080` in `tests/HTML_UI_REFERENCE`, open http://127.0.0.1:8080/index.html#/market (390×844).
2. Tap the search box (dropdown opens).
3. Try to tap the **Items** tab.

## Expected
Customer can switch tabs with one tap, or the dropdown makes it obvious how to dismiss it.

## Actual
The dropdown overlays the tabs; the first tap lands on the dropdown. Customer must press Escape or tap elsewhere first.
(Found while automating TC-031.)

## Linked QA case IDs
TC-031, TC-036

## Suggested fix
Render the tabs above the search field, or add an explicit "Close" row / close on outside tap that passes the tap through.
