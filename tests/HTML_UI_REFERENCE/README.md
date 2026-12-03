# HatidKo customer UI prototype

A UI-only, mobile-first prototype of the HatidKo customer app, built with native HTML, CSS and
JavaScript modules. Sign-in, bookings, tracking and checkout are simulated in the browser, and
there is no server or database. All vendors and products are fictional demo data.

## Run it

```bash
cd tests/HTML_UI_REFERENCE
python -m http.server 8080
# open http://127.0.0.1:8080/index.html
```

You need a local web server because ES modules don't load from `file://`. Laragon's Apache
won't serve this folder, because `tests/.htaccess` denies all requests.

**Demo account:** `demo@hatidko.test` / `Demo1234`. The Sign In page also has a **Use demo account** button.

## Demo flows

| Flow | Where | What to try |
|---|---|---|
| Sign up / sign in / sign out | Top right | Sign up with a mobile number (09XXXXXXXXX), then sign in with it |
| Return after sign-in | Ride → Review → *Sign in to confirm* | You come back to the review with your trip intact |
| Ride | Bottom nav → Ride | Fares update live; Motorcycle allows 1 passenger only |
| Pabili | Bottom nav → Pabili | Up to 10 items; GCash needs a budget; max ₱2,000; ₱30 fee |
| Padala | Bottom nav → Padala | Parcel size, weight, fragile flag, photo check, charges, tracking |
| Tracking | After any booking | Status advances every 6 s, or use **Next status (demo)**; cancel, retry, rate |
| Failure states | **Demo controls** on any review or checkout | No rider found / Network error / Payment declined |
| Marketplace | Bottom nav → Marketplace | Tabs, categories, tag chips, search suggestions, vendor and product pages |
| Cart & checkout | Cart icon (top right) | Quantity, remove, totals; checkout requires sign-in |
| Other Services | Bottom nav → Other Services | Wallet top-up, track code `PD-SEED2`, profile, photo credits, demo concepts |

## Reset

Use **Other Services → Reset demo**, or reload the page. Only cart line IDs and quantities are
saved in `localStorage`. The session, bookings and form data live in memory, and no credentials
or personal details are stored.

## Structure (MVC-style, mapped to CodeIgniter 4 later)

```
index.html            entry point and SVG icon sprite
app/main.js           bootstrap: routes, top bar, bottom nav
app/core/             html (escaping), router (hash), store (state), format (₱)
app/models/           catalog, cart, session, bookings, pricing   → CI4 Models / API
app/controllers/      one per screen group: events, validation, view updates → CI4 Controllers + page JS
app/views/            pure template functions                     → CI4 Views
app/data/             catalog source, tag vocabularies (from tags-autocomplete.html), photo manifest
styles/               tokens (orange + green brand), base, components, pages
assets/brand/         HatidKo logo (copied from the legacy project's public assets)
assets/img/           46 Wikimedia Commons photos + photos.json (author, licence, source)
tools/                fetch_photos.py, verify-catalog.mjs, build_tracker.py
qa/                   tracker workbook, e2e suite, evidence, ticket drafts, progress log
```

## QA

```bash
node tools/verify-catalog.mjs          # 50 stores, 500 products (300 food / 200 items), IDs, vendors, images
pip install playwright openpyxl        # Edge or Chrome must be installed
python qa/e2e/run_e2e.py               # 50 cases → qa/evidence/e2e-results.json + screenshots
python tools/build_tracker.py          # rebuilds qa/HatidKo_Rebuild_QA_Tracker.xlsx from the results
```

GitHub issue drafts are in `qa/tickets/`. They are marked **Pending publication** until someone
with repository access publishes them.

## Design assumptions

- Fares, delivery fees and the wallet top-up limits are samples, not legacy rates.
- The prototype's bottom nav ends with **Other Services**; the legacy navbar ends with Profile.
- Marketplace search returns products only. The legacy marketplace also had a Stores tab.
- The cart can hold products from several vendors, grouped by vendor. The legacy code appears to
  allow one merchant per cart.
- Pabili uses an item list instead of the legacy free-text description.
- The Padala 20 kg weight limit and the sender fields are additions.
- "Pasundo" and "Bills Pay" are proposals and are labelled **Demo concept**.
