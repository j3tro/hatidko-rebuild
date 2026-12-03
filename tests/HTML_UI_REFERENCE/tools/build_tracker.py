"""Build qa/HatidKo_Rebuild_QA_Tracker.xlsx from the QA data below and
qa/evidence/e2e-results.json (actual results of the last e2e run).

Usage (from tests/HTML_UI_REFERENCE):  python tools/build_tracker.py
Requires: openpyxl
"""
import json
from datetime import datetime
from pathlib import Path

from openpyxl import Workbook
from openpyxl.styles import Alignment, Font, PatternFill
from openpyxl.utils import get_column_letter
from openpyxl.worksheet.datavalidation import DataValidation
from openpyxl.worksheet.table import Table, TableStyleInfo

ROOT = Path(__file__).resolve().parent.parent
QA = ROOT / "qa"
OUT = QA / "HatidKo_Rebuild_QA_Tracker.xlsx"
RESULTS = {r["id"]: r for r in json.loads((QA / "evidence" / "e2e-results.json").read_text("utf-8"))}
REPO_ISSUES = "https://github.com/j3tro/haritdko-rebuild/issues"
LEGACY = "HatidKo/app/"  # read-only legacy project root (relative to c:/laragon/www/HATIDKOREBUILD)
DRAFT = {"epic": "tickets/DRAFT-001.md", "bug6": "tickets/DRAFT-002.md", "ci4": "tickets/DRAFT-003.md", "partner": "tickets/DRAFT-004.md"}

GREEN, ORANGE = "0E7A3D", "F7861B"

# ---------------------------------------------------------------- features
FEATURES = [
    ("F-01", "Navigation", "Guest top-right shows Sign In, Sign Up and shopping cart icon with count and accessible label", "Customer/Views/customer/partials/navbar.php (L44-45)", "P1", "Sign In, Sign Up and cart are top-right for guests; cart aria-label states item count"),
    ("F-02", "Navigation", "Signed-in top-right shows Sign Out and cart icon", "partials/navbar.php (L45 logout link)", "P1", "Sign Out + cart visible; Sign In/Up hidden"),
    ("F-03", "Navigation", "Sticky bottom bar: Ride, Pabili, Marketplace, Padala, Other Services; active state; never covers content", "partials/navbar.php (L37-41: Ride, Pabili, Marketplace, Padala, Profile)", "P1", "5 items in order, aria-current on active, last control and sticky CTAs stay above bar"),
    ("F-04", "Auth", "Sign-up with demo validation", "Auth/Controllers/AuthController.php::register (L157-308)", "P1", "Names 2+ chars, email or PH mobile, password 8+ and matching, duplicate rejected, then Sign In"),
    ("F-05", "Auth", "Sign-in with email or mobile + password, clear errors", "AuthController.php::login (L45-78)", "P1", "Invalid format inline; 'Invalid email or password.'; success toast"),
    ("F-06", "Auth", "Sign-out with feedback", "AuthController.php::logout (L84-85)", "P1", "Session cleared, 'You have been signed out.' toast, guest buttons return"),
    ("F-07", "Auth", "Return to previous step after sign-in", "AuthController.php redirect param (L28, L78, L308)", "P1", "Guest at a protected step returns there after signing in, draft intact"),
    ("F-08", "Home", "Customer Home with service access and recent activity", "Customer/Views/customer/dashboard.php", "P1", "Service tiles, search shortcut, recent bookings (signed in) or sign-in CTA"),
    ("F-09", "Ride", "Ride: pickup, destination, ride option, sample fare, review, confirm, simulated status", "CustomerRideController.php::store/estimate (L159-334)", "P1", "Validation, live sample fares, passenger limit, review total = fare, booking with status timeline"),
    ("F-10", "Pabili", "Pabili: list, optional store, address, notes, charges, review, confirm", "CustomerPabiliController.php::submit (L108-191)", "P1", "Max 10 items, GCash needs budget, budget max ₱2,000, ₱30 fee, status 'dispatching'"),
    ("F-11", "Padala", "Padala: sender, recipient, addresses, parcel details, charges, review, confirm, tracking", "CustomerRideController.php::store parcel branch (L222-260)", "P1", "PH mobile validation, size/weight/fragile/photo rules, charges, tracking to delivered"),
    ("F-12", "Other Services", "Other Services from legacy source + clearly labelled demo concepts", "Routes.php customer group (wallet L412-421, track L67-68, profile L306-321)", "P2", "Wallet, delivery-link tracking, activity, profile listed; proposals badged 'Demo concept'"),
    ("F-13", "History", "History and booking/order details", "CustomerBookingController.php::index/show/cancel; tracking.php", "P1", "Filters, detail with timeline, rider card, cancel with confirm, rating"),
    ("F-14", "Cross-cutting", "Simulated success and failure states", "CustomerBookingController.php (no_rider_found, L154-232)", "P1", "No rider found + retry, network error keeps draft, payment declined keeps cart"),
    ("F-15", "Marketplace", "Seed exactly 50 stores and 500 unique products (300 food / 200 items) with images", "MarketplaceController.php (products/stores)", "P1", "Counts exact, unique IDs/names, valid vendor IDs, every store has products, images load"),
    ("F-16", "Marketplace", "Vendor detail page", "CustomerFoodController::merchant / CustomerShopController::merchant", "P2", "Demo vendor badge, stats, all products, quick add"),
    ("F-17", "Marketplace", "Product detail page with add-to-cart", "CustomerFoodController::product / CustomerShopController::product", "P1", "Price, vendor link, tags, quantity stepper, add updates badge"),
    ("F-18", "Marketplace", "Cart: quantity, removal, subtotal", "MarketplaceController::cart/addToCart/updateCart (L50-330)", "P1", "Grouped by vendor, math correct, empty state, badge in sync"),
    ("F-19", "Marketplace", "Mock checkout", "Routes.php L53 cart/checkout auth:customer", "P1", "Requires sign-in, validates address/mobile, simulated failures keep cart, success creates order"),
    ("F-20", "Marketplace", "All, Food and Items tabs; All by default", "MarketplaceController::index tab param (L22-27)", "P1", "All selected on open; Food=300, Items=200"),
    ("F-21", "Marketplace", "Separate category options per tab; All shows scope", "MarketplaceController::categories($type) (L40)", "P1", "Food tab: 10 food categories, Items tab: 10 item categories, All groups labelled"),
    ("F-22", "Marketplace", "Tag input with removable chips and clear-all", "New (reuses tags-autocomplete.html vocabulary)", "P1", "Enter/select adds chip, click or Backspace removes, Clear filters resets, out-of-scope tags dropped"),
    ("F-23", "Marketplace", "Search and filters work together; empty state with reset", "MarketplaceController::index q + tab (L21-37)", "P1", "Combined filters narrow results; no matches shows empty state with Reset"),
    ("F-24", "Marketplace", "Product-only search and live suggestions (no vendors/services/accounts)", "MarketplaceController::search (legacy also returns stores tab)", "P1", "Suggestions/results are products only; match name, category, tags; respect tab + filters"),
    ("F-25", "Marketplace", "Sample-term dropdown on hover, click, tap, keyboard focus", "New", "P1", "Dropdown shows sample terms; choosing one runs search"),
    ("F-26", "Marketplace", "Keyboard and pointer control of dropdown", "New (pattern from tags-autocomplete.html)", "P1", "Arrow keys, Enter, Escape, pointer selection; aria-activedescendant"),
    ("F-27", "Marketplace", "Touch use; dropdown stays above sticky footer", "New", "P1", "Tap opens, list height fits above footer, tap selects"),
    ("F-28", "Marketplace", "Pagination / progressive rendering", "MarketplaceController::index limit 40", "P2", "24 per page, Show more, progress count"),
    ("F-29", "Cross-cutting", "Responsive mobile (320–480) and desktop layouts", "New", "P1", "No horizontal overflow at 320 px; 4-5 columns on desktop"),
    ("F-30", "Assets", "Real photos with recorded source and attribution", "New", "P2", "Every photo has author, licence, source in photos.json and Photo credits page"),
    ("F-31", "Cross-cutting", "Resettable demo; no credentials/personal data persisted", "New", "P1", "Only cart ids/qty in localStorage; Reset demo clears it"),
    ("F-32", "Cross-cutting", "Philippine peso formatting", "Pabili error text uses ₱number_format (L126)", "P2", "en-PH ₱1,234.00 across summaries"),
    ("F-33", "Driver app", "Driver sign-in, role guard and driver navigation (Jobs, Earnings, Active job, Trips, Account)", "Routes.php L183, L462 (auth:driver group)", "P1", "Validation and wrong-password errors; guarded pages return after sign-in; 5-item driver nav"),
    ("F-34", "Driver app", "Go online/offline and service preferences", "DriverWebController::toggleOnline; DriverBookingController::saveServicePreferences (Routes.php L185-188)", "P1", "Accessible switch; status chip; preferences filter requests"),
    ("F-35", "Driver app", "Incoming requests from customers; accept; step-by-step lifecycle visible to the customer live", "DriverBookingController incoming/accept/arrived/start/complete (Routes.php L189, L218-222)", "P1", "Customer booking appears for the online driver; accept shows real driver to customer; each step updates both sides"),
    ("F-36", "Driver app", "Request matching by vehicle and preferences; decline", "DriverBookingController::decline (L203); service-preferences", "P1", "Car rides only to car drivers; preference off hides with hint; declined request disappears"),
    ("F-37", "Driver app", "Pabili purchase with receipt; Padala proof of delivery", "start-pabili-purchase, pabili-receipt (L191-202); DriverFoodDeliveryController::complete", "P1", "Receipt within budget + photo required; proof required; customer sees receipt/proof"),
    ("F-38", "Driver app", "Cancellations: customer cancels after accept; driver releases job", "DriverBookingController::cancel (L223)", "P2", "Driver informed of customer cancel; released job returns to dispatch"),
    ("F-39", "Driver app", "Earnings, 7-day chart, trips history, withdrawal request", "DriverEarningsController, DriverWalletController::requestWithdrawal (L462-475)", "P2", "Seeded history; withdrawal min ₱100 and max balance; pending status"),
    ("F-40", "Vendor app", "Vendor sign-in with demo store choice, guard and vendor navigation", "Routes.php L495 (auth:merchant group)", "P1", "Store chosen at sign-in; guarded pages return; 5-item vendor nav"),
    ("F-41", "Vendor app", "Order handling: accept with prep time, preparing, ready (dispatch), reject with reason", "MerchantOrderController accept/preparing/prepared/reject (Routes.php L795-799)", "P1", "Each vendor action updates the customer live; reject reason shown; sales update after delivery"),
    ("F-42", "Vendor app", "Menu availability, price edit, store open/closed reflected in the customer marketplace", "MerchantProductController::update; MerchantStoreController::toggleOpen (L496-506)", "P1", "Sold out/closed blocks adding and checkout; price change shows live; inputs validated"),
    ("F-43", "Marketplace", "Multi-store cart becomes one order per store", "Legacy one merchant per order (see L-09)", "P2", "2-store cart → 2 orders; each vendor sees only its own"),
    ("F-44", "Simulator", "Bots stand in for missing driver/vendor; legacy no-rider timeout; skip-ahead control", "'No rider accepted within 90 seconds' (CustomerRideController)", "P1", "No partner tabs → order auto-delivers; bots never take steps a real partner can; timeout → No rider found"),
    ("F-45", "Simulator", "simulator.html: customer, vendor and driver side by side with presence, live board and event log", "Prototype only", "P1", "3 signed-in frames; presence and log update live; phone layout uses tabs"),
    ("F-46", "Cross-cutting", "Live sync between tabs (BroadcastChannel, memory only), late-join snapshot, cross-tab reset", "Prototype only (legacy uses server + polling/SSE)", "P1", "Late tab receives bookings; Reset demo reloads other tabs; nothing persisted"),
]
EXTRA_CASES = {"F-05": ["TC-005", "TC-007"], "F-06": ["TC-008"], "F-07": ["TC-040"], "F-14": ["TC-040"], "F-20": ["TC-026"], "F-24": ["TC-036"]}

# ---------------------------------------------------------------- bugs
BUGS = [
    ("BUG-001", "Clear-search (×) button visible on an empty marketplace search", "Low", "P3",
     "1. Open #/market\n2. Look at the search box with no text", "× hidden until text is typed", "× visible (CSS display rule overrode [hidden])",
     "Smoke screenshot (scratch) before fix", "TC-025, TC-035", "Fixed", "Added global [hidden]{display:none!important} in styles/base.css"),
    ("BUG-002", "Tag suggestion list re-opened after adding/removing a chip and covered 'Clear filters'", "Medium", "P2",
     "1. #/market?tab=food\n2. Type 'spicy' in Tags, Enter\n3. Try to tap 'Clear filters'", "List closes after a tag is added; focus stays in the input", "List re-opened and blocked the button (TC-028 timed out)",
     "qa/evidence/e2e-run.log (first run)", "TC-028", "Fixed", "Quiet refocus in controllers/market.js, matching tags-autocomplete.html"),
    ("BUG-003", "Off-topic / person-centred stock photos picked by automated search", "Medium", "P2",
     "1. Run tools/fetch_photos.py\n2. Review contact sheet", "Photos show the product category only", "'halo-halo' returned a sun-halo photo; beauty/sports showed identifiable people; décor showed broken lamp",
     "Contact sheet review", "TC-024, TC-045", "Fixed", "Queries tightened (intitle:), 7 photos replaced"),
    ("BUG-004", "E2E runner crashed on Windows console (UnicodeEncodeError for '→')", "Low", "P3",
     "Run python qa/e2e/run_e2e.py in a cp1252 console", "Runner prints results", "Crash before writing results",
     "Console output", "All", "Fixed", "stdout reconfigured to UTF-8 in run_e2e.py"),
    ("BUG-005", "Visible focus ring around page title after every navigation", "Low", "P3",
     "1. Navigate to any product\n2. Observe title", "Focus moves to title for screen readers without a visual ring", "Orange outline drawn around h1",
     "Screenshot TC-036 from run 2 (overwritten by final run)", "TC-036", "Fixed", "Programmatic focus ring hidden in styles/base.css"),
    ("BUG-006", "Open search dropdown covers the All/Food/Items tabs", "Low", "P3",
     "1. #/market on 390×844\n2. Tap search\n3. Tap 'Items'", "Tab switches in one tap or dismiss is obvious", "First tap lands on the dropdown; Escape/outside tap needed",
     "Found automating TC-031", "TC-031, TC-036", "Open", "Ticket draft DRAFT-002 (Pending publication)"),
    ("BUG-007", "Boolean ARIA states rendered empty (aria-checked/pressed/selected=\"\" instead of \"false\")", "Medium", "P2",
     "1. Open #/driver signed in, offline\n2. Inspect Go online switch (or any unselected tab)", "aria-checked=\"false\"", "aria-checked=\"\" because the html tag renders false as ''",
     "Found automating TC-052", "TC-052, TC-026", "Fixed", "Views wrap boolean ARIA values in String(); 11 attributes fixed incl. Phase 1 tabs/categories"),
    ("BUG-008", "Console error from navigator.vibrate before any user tap", "Low", "P3",
     "1. Open a driver tab that has not been tapped\n2. A new request arrives", "No console errors", "Chromium logs 'Blocked call to navigator.vibrate'",
     "Found automating TC-073", "TC-073", "Fixed", "Vibrate only when navigator.userActivation.hasBeenActive"),
    ("BUG-009", "Simulator event log did not name the driver when a ride was accepted", "Low", "P3",
     "1. simulator.html\n2. Driver accepts a ride", "Log shows 'Pedro S. accepted'", "Log showed only the new status",
     "Found automating TC-071", "TC-071", "Fixed", "Log combines driver change and status change"),
    ("BUG-010", "New e2e cases compared against garbled ₱/★ text (test-suite encoding)", "Low", "P3",
     "Merge new tests through a cp1252 stdin pipe", "Test source in UTF-8", "41 non-ASCII runs saved as mojibake; 4 cases failed falsely",
     "qa/evidence/e2e-run.log (interim)", "TC-054, TC-057, TC-066, TC-071", "Fixed", "Test file repaired to UTF-8; app was not at fault"),
]

# ---------------------------------------------------------------- legacy audit
AUDIT = [
    ("L-01", "Auth", "/auth/login", "Enter email OR mobile + password → validate → active check → session → redirect (redirect param or role home)",
     "Modules/Auth/Controllers/AuthController.php L28-78; Config/Routes.php L71-76", "Source read (static)", "Source-verified: messages 'Enter either your email address or mobile number…', 'Invalid email or password.', inactive account blocked", "Rate limiting/throttling not inspected; runtime unverified", "Mirrored in models/session.js"),
    ("L-02", "Auth", "/auth/register (+ /register/customer)", "Role select → names ≥2 → email or mobile → password ≥8 & match → duplicate check → customer active → redirect to login",
     "AuthController.php L157-308; Routes.php L296-299", "Source read (static)", "Source-verified: customers active immediately, drivers/merchants pending; success redirects to Sign In", "Mobile number format regex not confirmed (only 'valid mobile' message) – prototype assumes PH 09XXXXXXXXX", "Prototype is customer-only"),
    ("L-03", "Auth", "/auth/logout", "Destroy session → redirect to login with 'You have been signed out.'", "AuthController.php L84-85", "Source read (static)", "Source-verified", "-", "Prototype returns to Home instead of Sign In (design assumption)"),
    ("L-04", "Navigation", "Customer navbar partial", "Brand → Ride (customer/book), Pabili, Marketplace, Padala (book?type=parcel), Profile; cart; login/logout", "Customer/Views/customer/partials/navbar.php L32-45", "Source read (static)", "Source-verified: 5 entries incl. Profile; cart + auth links", "Legacy 5th item is Profile; rebuild uses 'Other Services' per requirement", "Deviation recorded"),
    ("L-05", "Ride", "GET/POST /customer/book, GET /customer/book/estimate", "Choose vehicle (service_types) → pickup/dropoff lat/lng → passengers ≤ capacity → ride_mode → payment (PaymentMethodService) → createBooking → /customer/bookings",
     "Customer/Controllers/CustomerRideController.php L159-334; Shared/Enums/VehicleType.php", "Source read (static)", "Source-verified: vehicles ebike/motorcycle/tricycle/car; 'This vehicle type supports up to N passengers'; 'Please set both pickup and destination locations.'", "PricingService rates not reproduced (prototype fares are samples); map pin picking not built", "Inferred: retry only when status no_rider_found (L118)"),
    ("L-06", "Pabili", "GET /customer/pabili, GET quote, POST submit", "Item description → store pin → drop pin → vehicle → payment → budget (required for GCash, ≤ max) → submit → status dispatching → /customer/bookings/{id}/track",
     "Customer/Controllers/CustomerPabiliController.php L26-31, L94-191; Routes.php L35-39", "Source read (static)", "Source-verified defaults: fixed fee ₱30, max purchase ₱2,000, max 10 items, receipt upload required", "Legacy uses free-text description; rebuild uses an item list (deviation)", "Max-items enforcement location not confirmed (setting only)"),
    ("L-07", "Padala", "GET /customer/book?type=parcel, POST /customer/book (booking_type parcel)", "Admin-enabled vehicle (ebike/motorcycle/car) → pickup/drop → description → size small/medium/large → weight → recipient name+mobile → photo (jpg/png/webp ≤5MB) → payment → track",
     "CustomerRideController.php L27-42, L222-260", "Source read (static)", "Source-verified messages: 'Recipient name and mobile number are required.', 'Please describe what you are sending.', photo rules", "Sender details not captured in legacy (taken from session) – rebuild adds sender fields; required-ness of description/weight is admin-configurable", "Weight max 20 kg is a prototype assumption"),
    ("L-08", "Marketplace", "GET / , /marketplace, /marketplace/search", "Tabs all/food/shop/new/popular/stores → q search → categories by type → product cards (badges, OPEN/CLOSED)",
     "Modules/Marketplace/Controllers/MarketplaceController.php L19-44; Customer/Views/customer/dashboard.php L24-50", "Source read (static)", "Source-verified tabs and 'stores' tab; product cards show store name and open state", "Legacy has a Stores tab (vendors as results) – rebuild intentionally keeps search product-only per requirement; tag filter is new", "Deviation recorded"),
    ("L-09", "Marketplace", "/cart, /cart/add, /cart/update, /marketplace/cart/checkout", "Public browse + add to session cart (food_cart / shop_cart) → checkout requires auth:customer → quote → order",
     "MarketplaceController.php L50-330; Routes.php L46-61", "Source read (static)", "Source-verified: browsing/adding public, checkout protected; separate food/shop carts; product option groups", "Inferred single-merchant cart check (L263-265) – rebuild allows multi-vendor cart grouped by vendor; options not built", "Deviation recorded"),
    ("L-10", "Tracking", "/customer/bookings/{id}/track, /status", "Status chip → rider found card (name, LGU no., service, model, colour, plate) → ETA → no rider found after 90 s → rate driver",
     "Customer/Views/customer/tracking.php L40-160; CustomerTrackingController.php", "Source read (static)", "Source-verified statuses: pending, accepted, picking_up, arrived, in_progress, completed, cancelled, no_rider_found", "Live map/Leaflet/Socket.IO not reproduced (simulated)", "Prototype rider card mirrors legacy fields"),
    ("L-11", "History", "/customer/bookings, /customer/orders, cancel, rate, retry", "List bookings/orders → detail → cancel (POST JSON) → rate → retry when no rider",
     "CustomerBookingController.php L154-299; Routes.php L323-393, L442-446", "Source read (static)", "Source-verified cancel endpoint and 90-second no-rider reason", "Exact cancellable statuses not confirmed; prototype allows pending/accepted/no_rider_found", "Inferred"),
    ("L-12", "Other Services", "/customer/wallet, POST wallet/topup", "Show balance → GCash top-up form → top-up logs", "CustomerWalletController.php; Views/customer/wallet.php L44-90", "Source read (static)", "Source-verified UI labels 'Top Up via GCash', 'Top-up logs'", "Approval workflow and limits unverified – prototype assumes pending → approved, ₱50–₱10,000", "Design assumption"),
    ("L-13", "Other Services", "/deliver/{token}, /track/{token}", "Merchant shares link → customer submits address → public tracking page", "CustomerDeliveryLinkController.php; Routes.php L63-68", "Source read (static)", "Source-verified public tracking route", "Rebuild offers code-based tracking only; link creation is merchant-side", "Partial"),
    ("L-14", "Other Services", "/customer/profile, locations/store, locations/{id}/delete", "Edit profile/emergency contact → add/delete saved locations", "CustomerProfileController.php; Routes.php L306-321", "Source read (static)", "Source-verified routes", "Emergency contact and avatar not built", "Partial"),
    ("L-15", "Cross-cutting", "Chat & WebRTC call endpoints", "Booking chat history/send/read; call config/start/answer/end", "Routes.php L359-380; Shared/Controllers/ChatController.php, CallController.php", "Source read (routes only)", "Source-verified endpoints exist", "Not built – prototype shows simulated call/chat toast", "Unverified runtime"),
    ("L-16", "Driver", "/driver/dashboard, /driver/toggle-online, /driver/bookings/incoming", "Driver goes online → incoming bookings filtered by service preferences → accept or decline → arrived → start → complete; Pabili: start purchase → receipt → deliver",
     "Config/Routes.php L183-224; Modules/Driver/Controllers/DriverBookingController.php, DriverWebController.php", "Source read (routes only)", "Source-verified endpoints and order of lifecycle actions", "Matching radius, broadcast timing and commission rules not inspected; runtime unverified", "Mirrored in models/driver.js + bookings.js"),
    ("L-17", "Driver", "/driver/earnings, /driver/wallet/withdraw, /driver/profile", "View earnings and commission; request wallet withdrawal; edit profile/vehicle", "Routes.php L462-475; DriverEarningsController.php, DriverWalletController.php", "Source read (routes only)", "Source-verified pages exist", "Commission %, minimum withdrawal and payout schedule unverified – prototype uses samples (80%, ₱100)", "Inferred values labelled as samples"),
    ("L-18", "Merchant", "/merchant/dashboard, /merchant/orders/(:id)/accept|reject|preparing|prepared|dispatch", "Merchant accepts with preparation_minutes → preparing → prepared (dispatched to drivers) or rejects with reason; toggle-open; products update",
     "Routes.php L228-252, L495-523, L795-803; Modules/Merchant/Controllers/MerchantOrderController.php L61-70, L389", "Source read (static)", "Source-verified: accept takes preparation_minutes; reject takes reason; 'prepared' dispatches to drivers; Pabili/shop orders skip merchant acceptance", "GCash verification step not built; shop (non-food) merchants follow Pabili flow in legacy but prototype treats all stores alike", "Prototype statuses placed/accepted/preparing/ready map to pending/merchant_accepted/preparing/prepared"),
]

# ---------------------------------------------------------------- work log
LOG = [
    ("2026-12-03 15:05", "Session start – repo setup", "checkout https://github.com/j3tro/haritdko-rebuild.git to main", "git init; git remote add origin …; git fetch; git reset origin/main",
     "Local hatidko-rebuild linked to origin/main without overwriting files", "(git metadata)", "git status: main…origin/main", "-", "Push"),
    ("2026-12-03 15:12", "Initial push", "push hatidko-rebuild to haritdko-rebuild", "git add -A; git commit; git push origin main",
     "Commit e661de6 'Add CodeIgniter 4 application starter' pushed (.env excluded by .gitignore)", "99 files", "push d0e422a..e661de6", "-", "Build prototype"),
    ("2026-12-03 15:40", "Legacy audit (read-only)", "Build HatidKo UI prototype using old project as read-only reference", "grep/sed/read on HatidKo/app/Config/Routes.php, Modules/Auth, Customer, Marketplace",
     "15 legacy flows mapped (sheet Legacy Flow Audit); no files modified, no scripts run, no DB/API access", "none in legacy", "Source-verified findings recorded", "Runtime behaviour unverified by design", "Seed data + photos"),
    ("2026-12-03 15:55", "Photos", "Representative real photos with attribution", "python -I tools/fetch_photos.py (Wikimedia Commons API)",
     "46 CC0/PD/CC BY/CC BY-SA photos + manifest; 7 off-topic picks replaced", "assets/img/*, app/data/photos.js", "Contact sheet reviewed", "HTTP 429 rate limit → added backoff", "Catalog"),
    ("2026-12-03 16:05", "Catalog + core + models", "50 stores / 500 products, MVC structure", "write app/data, app/core, app/models",
     "Deterministic catalog; product-only search; legacy rules in session/pricing models", "app/data/*, app/core/*, app/models/*", "node tools/verify-catalog.mjs 11/11 PASS", "-", "Views/controllers"),
    ("2026-12-03 16:20", "Views + controllers + styles", "Customer UI, marketplace, orange/green brand, mobile-first", "write app/views, app/controllers, styles, index.html",
     "18 routes; sticky nav with raised Marketplace; search combobox; tag chips; cart/checkout", "app/views/*, app/controllers/*, styles/*, index.html", "Smoke test: 0 console errors", "-", "E2E"),
    ("2026-12-03 16:30", "Live progress log", "User asked for a tail-able log", "append qa/claude-progress.log",
     "Progress written per step; Get-Content -Wait -Tail 50", "qa/claude-progress.log", "-", "-", "Continue"),
    ("2026-12-03 16:40", "E2E QA", "Test all flows on mobile/narrow/desktop", "python qa/e2e/run_e2e.py (Edge, Playwright)",
     "Run 1: 46/50 (2 app issues fixed, 2 test issues fixed); final run 50/50 PASS", "app/controllers/market.js, styles/base.css, qa/e2e/run_e2e.py", "qa/evidence/e2e-results.json, TC-*.jpg", "-", "Tracker + tickets"),
    ("2026-12-03 16:55", "Tickets + tracker", "Excel tracker and Git issue linking", "GitHub API GET issues (0 found); python tools/build_tracker.py",
     "3 drafts Pending publication (no gh CLI/token); workbook generated", "qa/tickets/*, qa/HatidKo_Rebuild_QA_Tracker.xlsx", "Formulas/dropdowns/links validated", "Issue publication needs GitHub auth", "Publish drafts when authorised"),
    ("2026-12-03 17:00", "Push + tunnel", "push; tunnel via Cloudflare", "git commit/push (04b8ef3); cloudflared tunnel --url http://127.0.0.1:8080",
     "Prototype pushed; temporary trycloudflare URL verified 200", "149 files", "curl 200 on index.html and app/main.js", "Quick-tunnel URL is temporary", "Backup"),
    ("2026-12-03 18:23", "Backup", "backup HTML_UI_REFERENCE to zip", "Compress-Archive", "HTML_UI_REFERENCE_backup_20261203_182325.zip (149 files, 9.84 MB) outside the repo", "(none in repo)", "Zip entry count = source count", "-", "Phase 2"),
    ("2026-12-03 18:40", "Phase 2 – driver & vendor apps", "Build driver and vendor accounts full UI connected to customer bookings, simulator, test all together",
     "Read-only grep of HatidKo Routes.php + MerchantOrderController; write app/core/sync.js, models/driver|vendor|simulator.js, views+controllers, styles/partner.css, simulator.html",
     "One codebase, three apps; BroadcastChannel memory sync; bots fill missing roles; legacy lifecycle names mapped", "app/**, styles/partner.css, styles/simulator.css, simulator.html, index.html", "Smoke: ride + order across 3 tabs, 0 console errors", "-", "E2E"),
    ("2026-12-03 19:30", "Phase 2 – combined QA", "Test all together", "python qa/e2e/run_e2e.py (76 cases, multi-page contexts, simulator frames)",
     "Interim failures: 3 app bugs fixed (BUG-007/008/009), test fixes incl. encoding repair (BUG-010); final full run 76/76 PASS", "app/views/*, app/controllers/driver.js, app/simulator.js, qa/e2e/run_e2e.py", "qa/evidence/e2e-results.json, TC-051…TC-076.jpg", "Session paused once; server restarted", "Tracker + README"),
    ("(gap)", "Earlier Claude Code history", "-", "-", "No earlier Claude Code history stored in the rebuild workspace; log starts with this session", "-", "-", "History unavailable", "-"),
]


# ---------------------------------------------------------------- helpers
def style_sheet(ws, headers, rows, table_name, widths, status_col=None, status_values=None):
    ws.append(headers)
    for r in rows:
        ws.append(list(r))
    head_fill = PatternFill("solid", fgColor=GREEN)
    for c in ws[1]:
        c.font = Font(bold=True, color="FFFFFF")
        c.fill = head_fill
        c.alignment = Alignment(vertical="center", wrap_text=True)
    for row in ws.iter_rows(min_row=2):
        for c in row:
            c.alignment = Alignment(vertical="top", wrap_text=True)
    for i, w in enumerate(widths, start=1):
        ws.column_dimensions[get_column_letter(i)].width = w
    ws.freeze_panes = "B2"
    ref = f"A1:{get_column_letter(len(headers))}{ws.max_row}"
    t = Table(displayName=table_name, ref=ref)
    t.tableStyleInfo = TableStyleInfo(name="TableStyleMedium7", showRowStripes=True)
    ws.add_table(t)
    if status_col and status_values:
        col = get_column_letter(headers.index(status_col) + 1)
        dv = DataValidation(type="list", formula1='"' + ",".join(status_values) + '"', allow_blank=True,
                            showErrorMessage=True, errorTitle="Invalid status", error="Pick a value from the list.")
        ws.add_data_validation(dv)
        dv.add(f"{col}2:{col}500")


def link(cell, target, text=None):
    cell.value = text or target
    cell.hyperlink = target
    cell.font = Font(color="0563C1", underline="single")


def main():
    wb = Workbook()

    # 1 Feature Checklist
    ws = wb.active
    ws.title = "Feature Checklist"
    rows = []
    for fid, svc, req, ref, prio, acc in FEATURES:
        cases = sorted({r["id"] for r in RESULTS.values() if r["feature"] == fid} | set(EXTRA_CASES.get(fid, [])))
        ok = cases and all(RESULTS[c]["status"] == "Pass" for c in cases)
        remark = "All linked QA cases pass." if ok else "Linked QA case failing or missing."
        if fid in ("F-03", "F-22", "F-24", "F-09", "F-10", "F-11", "F-18"):
            remark += " Deviation from legacy recorded in Legacy Flow Audit."
        rows.append((fid, svc, req, ref, prio, acc,
                     "Done" if ok else "In Progress", ", ".join(cases), "", remark))
    style_sheet(ws, ["Feature ID", "Service", "Requirement", "Legacy reference (HatidKo/app/Modules/… unless Routes.php)", "Priority", "Acceptance criteria", "Implementation status",
                     "QA case IDs", "Git issue URL", "Remarks"], rows, "tblFeatures", [10, 14, 46, 40, 9, 46, 14, 26, 30, 40],
                "Implementation status", ["Not Started", "In Progress", "Done", "Blocked"])
    for r in range(2, ws.max_row + 1):
        partner = int(ws.cell(r, 1).value[2:]) >= 33
        link(ws.cell(r, 9), DRAFT["partner" if partner else "epic"], ("DRAFT-004" if partner else "DRAFT-001") + " (Pending publication)")

    # 2 Bugs and Issues
    ws = wb.create_sheet("Bugs and Issues")
    env = "Prototype @ http://127.0.0.1:8080/index.html · Edge (Chromium) via Playwright · Windows 11 · 390×844 touch / 1280×860"
    rows = [(b[0], b[1], env, b[2], b[3], b[4], b[5], b[6], b[7], b[8], "", b[9], b[10]) for b in BUGS]
    style_sheet(ws, ["Bug ID", "Summary", "Environment", "Severity", "Priority", "Reproduction steps", "Expected result", "Actual result",
                     "Evidence", "QA case IDs", "Git issue URL", "Status", "Remarks"], rows, "tblBugs",
                [10, 40, 30, 10, 9, 36, 30, 34, 26, 16, 30, 12, 34], "Status", ["Open", "In Progress", "Fixed", "Won't Fix", "Blocked"])
    for r in range(2, ws.max_row + 1):
        bid = ws.cell(r, 1).value
        if bid == "BUG-006":
            link(ws.cell(r, 11), DRAFT["bug6"], "DRAFT-002 (Pending publication)")
        else:
            ws.cell(r, 11).value = "Not ticketed (fixed in-session)"
        ev = ws.cell(r, 9).value
        if ev and ev.startswith("qa/"):
            link(ws.cell(r, 9), ev[3:].split(" ")[0], ev)

    # 3 QA Test Cases
    ws = wb.create_sheet("QA Test Cases")
    pre = {"mobile": "Prototype served locally; fresh browser context; 390×844 touch", "desktop": "Fresh context; 1280×860 mouse/keyboard", "narrow": "Fresh context; 320×640 touch", "wide": "Fresh context; 1700×1000 (simulator.html)"}
    data_hint = "Demo account demo@hatidko.test / Demo1234; seeded catalog"
    partner_hint = "Customer demo + driver@hatidko.test / driver2@hatidko.test / vendor@hatidko.test (pages share one browser context)"
    rows = []
    for cid in sorted(RESULTS):
        r = RESULTS[cid]
        bug = {"TC-028": "BUG-002", "TC-031": "BUG-006", "TC-036": "BUG-005", "TC-052": "BUG-007", "TC-073": "BUG-008", "TC-071": "BUG-009"}.get(cid, "")
        rows.append((cid, r["feature"], r["title"], pre[r["device"]], partner_hint if int(cid[3:]) >= 51 else data_hint, f"Automated: qa/e2e/run_e2e.py --only {cid}",
                     next((f[5] for f in FEATURES if f[0] == r["feature"]), ""), r["actual"], r["status"], bug, "",
                     r["evidence"], r["ran_at"], "Result observed in the new prototype (not legacy runtime)."))
    style_sheet(ws, ["Case ID", "Feature ID", "Scenario", "Preconditions", "Test data", "Steps", "Expected result", "Actual result",
                     "Test status", "Bug ID", "Git issue URL", "Evidence", "Last run", "Remarks"], rows, "tblCases",
                [9, 9, 44, 28, 26, 30, 40, 50, 10, 9, 30, 22, 15, 30], "Test status", ["Pass", "Fail", "Blocked", "Not Run"])
    for r in range(2, ws.max_row + 1):
        cid = ws.cell(r, 1).value
        key, label = ("bug6", "DRAFT-002") if cid in ("TC-031", "TC-036") else ("partner", "DRAFT-004") if int(cid[3:]) >= 51 else ("epic", "DRAFT-001")
        link(ws.cell(r, 11), DRAFT[key], label + " (Pending publication)")
        ev = ws.cell(r, 12).value
        if ev:
            link(ws.cell(r, 12), ev[3:], ev[3:])

    # 4 Git Issue Links
    ws = wb.create_sheet("Git Issue Links")
    epic_cases = ", ".join(c for c in sorted(RESULTS) if int(c[3:]) <= 50)
    partner_cases = ", ".join(c for c in sorted(RESULTS) if int(c[3:]) > 50)
    rows = [
        ("DRAFT-001", "Customer UI prototype (HTML/CSS/JS) – acceptance and QA tracking", "", "F-01 … F-32; " + epic_cases, "Pending publication",
         "main @ 04b8ef3", "Tracker: " + REPO_ISSUES),
        ("DRAFT-002", "Marketplace: open search dropdown covers the All/Food/Items tabs", "", "F-24, F-27; TC-031, TC-036; BUG-006", "Pending publication", "-", "Tracker: " + REPO_ISSUES),
        ("DRAFT-003", "Wire the UI prototype into CodeIgniter 4 and verify legacy runtime parity", "", "F-04, F-05, F-09, F-10, F-11, F-19; TC-003, TC-005, TC-006, TC-012, TC-017, TC-019, TC-040", "Pending publication", "-", "Tracker: " + REPO_ISSUES),
        ("DRAFT-004", "Driver and vendor apps connected to customer bookings + simulator – acceptance and QA tracking", "", "F-33 … F-46; " + partner_cases + "; BUG-007…BUG-010", "Pending publication", "main (not yet committed)", "Tracker: " + REPO_ISSUES),
    ]
    style_sheet(ws, ["Issue number or key", "Title", "Tracker URL", "Related feature and QA case IDs", "Issue status", "Branch / commit / PR", "Remarks"],
                rows, "tblIssues", [18, 50, 34, 60, 18, 30, 44], "Issue status", ["Pending publication", "Open", "In Progress", "Closed"])
    for r, key in zip(range(2, 6), ("epic", "bug6", "ci4", "partner")):
        link(ws.cell(r, 3), DRAFT[key], f"{DRAFT[key]} (draft file)")
    ws.cell(7, 1).value = ("Issue numbers will be filled in only after GitHub returns them. Existing issues checked on "
                           f"{datetime.now():%Y-%m-%d}: 0 found at {REPO_ISSUES}. Publication needs an authenticated gh CLI or token.")
    ws.cell(7, 1).font = Font(italic=True, color="5D6D63")

    # 5 Legacy Flow Audit
    ws = wb.create_sheet("Legacy Flow Audit")
    style_sheet(ws, ["Flow ID", "Service", "Entry point", "Main steps", "Source file paths", "Verification method", "Findings", "Gaps", "Remarks"],
                AUDIT, "tblAudit", [8, 14, 30, 56, 48, 18, 56, 48, 30])

    # 6 Claude Code Work Log
    ws = wb.create_sheet("Claude Code Work Log")
    style_sheet(ws, ["Date and time", "Session or task", "User request", "Relevant commands", "Response / outcome summary", "Files changed",
                     "Verification results", "Blockers", "Next action"], LOG, "tblLog", [17, 24, 34, 40, 50, 34, 30, 26, 22])

    # 7 Progress Summary (formulas)
    ws = wb.create_sheet("Progress Summary")
    ws["A1"] = "HatidKo Rebuild – Progress Summary"
    ws["A1"].font = Font(bold=True, size=16, color=GREEN)
    ws["A2"] = "All numbers below are live formulas over the other sheets."
    ws["A2"].font = Font(italic=True, color="5D6D63")
    blocks = [
        ("Features", "'Feature Checklist'!G:G", ["Done", "In Progress", "Not Started", "Blocked"]),
        ("QA test cases", "'QA Test Cases'!I:I", ["Pass", "Fail", "Blocked", "Not Run"]),
        ("Bugs and issues", "'Bugs and Issues'!L:L", ["Open", "In Progress", "Fixed", "Won't Fix", "Blocked"]),
        ("Git issues", "'Git Issue Links'!E:E", ["Pending publication", "Open", "In Progress", "Closed"]),
    ]
    row = 4
    for title, rng, values in blocks:
        ws.cell(row, 1, title).font = Font(bold=True, color="FFFFFF")
        ws.cell(row, 1).fill = PatternFill("solid", fgColor=GREEN)
        ws.cell(row, 2, "Count").font = Font(bold=True, color="FFFFFF")
        ws.cell(row, 2).fill = PatternFill("solid", fgColor=GREEN)
        start = row + 1
        for v in values:
            row += 1
            ws.cell(row, 1, v)
            ws.cell(row, 2, f'=COUNTIF({rng},"{v}")')
            if v in ("Blocked", "Open", "Fail", "Pending publication"):
                ws.cell(row, 1).font = Font(bold=True, color="B4500B")
                ws.cell(row, 2).font = Font(bold=True, color="B4500B")
        row += 1
        ws.cell(row, 1, "Total").font = Font(bold=True)
        ws.cell(row, 2, f"=SUM(B{start}:B{row - 1})").font = Font(bold=True)
        row += 2
    ws.cell(row, 1, "QA pass rate").font = Font(bold=True)
    ws.cell(row, 2, "=IFERROR(COUNTIF('QA Test Cases'!I:I,\"Pass\")/COUNTA('QA Test Cases'!A2:A500),0)").number_format = "0%"
    row += 1
    ws.cell(row, 1, "Features done").font = Font(bold=True)
    ws.cell(row, 2, "=IFERROR(COUNTIF('Feature Checklist'!G:G,\"Done\")/COUNTA('Feature Checklist'!A2:A500),0)").number_format = "0%"
    row += 2
    ws.cell(row, 1, "Needs attention (blocked work + open issues)").font = Font(bold=True, color=ORANGE)
    row += 1
    ws.cell(row, 1, "Open bugs")
    ws.cell(row, 2, "=COUNTIF('Bugs and Issues'!L:L,\"Open\")+COUNTIF('Bugs and Issues'!L:L,\"Blocked\")")
    row += 1
    ws.cell(row, 1, "Blocked or failing QA cases")
    ws.cell(row, 2, "=COUNTIF('QA Test Cases'!I:I,\"Blocked\")+COUNTIF('QA Test Cases'!I:I,\"Fail\")")
    row += 1
    ws.cell(row, 1, "Tickets awaiting publication")
    ws.cell(row, 2, "=COUNTIF('Git Issue Links'!E:E,\"Pending publication\")")
    row += 1
    link(ws.cell(row, 1), "#'Bugs and Issues'!A1", "→ Go to Bugs and Issues (filter Status = Open)")
    row += 1
    link(ws.cell(row, 1), "#'Git Issue Links'!A1", "→ Go to Git Issue Links")
    ws.column_dimensions["A"].width = 52
    ws.column_dimensions["B"].width = 14

    wb.save(OUT)
    print(f"Saved {OUT}")


if __name__ == "__main__":
    main()
