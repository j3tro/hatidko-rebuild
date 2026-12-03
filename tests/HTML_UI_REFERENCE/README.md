# HatidKo UI prototype: customer, driver and vendor apps

A UI-only, mobile-first prototype of the HatidKo customer, driver and vendor apps, built with native
HTML, CSS and JavaScript modules. Sign-in, bookings, tracking and checkout are simulated in the
browser, and there is no server or database. All people, vendors and products are fictional demo data.

The three apps share one live demo. A ride booked in the customer app appears for the online driver,
and a marketplace order appears for that store's vendor. Every step either side takes shows up on the
other screens right away.

## Run it

```bash
cd tests/HTML_UI_REFERENCE
python -m http.server 8080
# open http://127.0.0.1:8080/index.html
```

You need a local web server because ES modules don't load from `file://`. Laragon's Apache
won't serve this folder, because `tests/.htaccess` denies all requests.

| App | Open | Demo account |
|---|---|---|
| Customer | `index.html#/` | `demo@hatidko.test` / `Demo1234` |
| Driver | `index.html#/driver` | `driver@hatidko.test` (motorcycle) or `driver2@hatidko.test` (car) / `Driver1234` |
| Vendor | `index.html#/vendor` | `vendor@hatidko.test` / `Vendor1234`, then pick any of the 50 stores |
| **Simulator** | `simulator.html` | All three apps side by side, already signed in |

Each sign-in page has **Use demo** buttons. Other Services → *Partner apps* links to all three.

### Simulator

`simulator.html` shows the customer, vendor and driver apps next to each other, plus a live board
(who is online, active bookings, event log). On a phone it switches between them with tabs.

- **Bot drivers / bot vendors:** if no real driver who fits the job is online, or nobody manages the
  store, a simulated partner takes the step after a few seconds. A real driver or vendor always goes first.
- **No-rider timeout:** 90 seconds by default (the legacy rule), 30 seconds, or off.
- **Skip ahead (simulator)** on the customer's tracking screen runs the next bot step at once.
- You can also open any app in more tabs of the same browser and they join the same demo.
  Syncing uses a BroadcastChannel in memory only, so other browsers or devices don't share the demo.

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
| Driver: requests | Driver → Go online | Book a ride as the customer; accept it; *I've arrived* → *Start trip* → *Complete trip* |
| Driver: Pabili / Padala | Active job | Receipt total (within budget, photo required); proof of delivery |
| Driver: earnings | Driver → Earnings | 7-day chart, completed jobs, withdrawal (min ₱100) |
| Vendor: orders | Vendor → Orders | Accept with prep time → Start preparing → Mark ready; or Reject with a reason |
| Vendor: menu & store | Vendor → Menu / Store | Sold out, price edit, close store: the customer marketplace updates live |

## Reset

Use **Other Services → Reset demo** (or **Reset all** in the simulator). It reloads every open HatidKo
tab. Reloading only one tab keeps the bookings that other open tabs still hold. Only cart line IDs and
quantities are saved in `localStorage`. Sessions, bookings, driver status and vendor edits live in
memory, and no credentials or personal details are stored.

## Structure (MVC-style, mapped to CodeIgniter 4 later)

```
index.html            entry point (all three apps) and SVG icon sprite
simulator.html        side-by-side simulator (app/simulator.js, styles/simulator.css)
app/main.js           bootstrap: customer/driver/vendor routes, top bar, bottom nav, presence
app/core/             html (escaping), router (hash), store (state), format (₱), sync (cross-tab)
app/models/           catalog, cart, session (roles), bookings, pricing,
                      driver, vendor, simulator (bots)                   → CI4 Models / API
app/controllers/      one per screen group: events, validation, view updates → CI4 Controllers + page JS
app/views/            pure template functions                     → CI4 Views
app/data/             catalog source, tag vocabularies (from tags-autocomplete.html), photo manifest
styles/               tokens (orange + green brand), base, components, pages, partner, simulator
assets/brand/         HatidKo logo (copied from the legacy project's public assets)
assets/img/           46 Wikimedia Commons photos + photos.json (author, licence, source)
tools/                fetch_photos.py, verify-catalog.mjs, build_tracker.py
qa/                   tracker workbook, e2e suite, evidence, ticket drafts, progress log
```

## QA

```bash
node tools/verify-catalog.mjs          # 50 stores, 500 products (300 food / 200 items), IDs, vendors, images
pip install playwright openpyxl        # Edge or Chrome must be installed
python qa/e2e/run_e2e.py               # 76 cases (customer, driver, vendor, simulator) → qa/evidence/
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
- Driver commission (80% of fares, delivery fees to the rider), the ₱100 withdrawal minimum and
  the bot timings are samples, not legacy rules.
- Order statuses placed/accepted/preparing/ready map to the legacy pending/merchant_accepted/preparing/prepared.
  The prototype treats every store as merchant-fulfilled. In the legacy code, shop and Pabili orders skip
  merchant acceptance.
- A cart with items from several stores becomes one order per store, each with its own rider.
