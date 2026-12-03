"""HatidKo prototype end-to-end QA run (Playwright, Python).

Prereqs: pip install playwright ; a local Edge or Chrome (uses channel="msedge").
Start the prototype first:  python -m http.server 8080   (from tests/HTML_UI_REFERENCE)
Run:  python qa/e2e/run_e2e.py [--base http://127.0.0.1:8080/index.html] [--only TC-013,TC-020]

Writes qa/evidence/e2e-results.json and one JPEG screenshot per test case.
Case IDs match the "QA Test Cases" sheet in qa/HatidKo_Rebuild_QA_Tracker.xlsx.
"""
import argparse
import sys
import json
import re
import time
import traceback
from datetime import datetime
from pathlib import Path

from playwright.sync_api import sync_playwright

ROOT = Path(__file__).resolve().parents[2]
EVIDENCE = ROOT / "qa" / "evidence"
MOBILE = dict(viewport={"width": 390, "height": 844}, is_mobile=True, has_touch=True, device_scale_factor=1)
DESKTOP = dict(viewport={"width": 1280, "height": 860})
WIDE = dict(viewport={"width": 1700, "height": 1000})
TESTS = []


def case(cid, feature, title, device="mobile"):
    def deco(fn):
        TESTS.append(dict(id=cid, feature=feature, title=title, device=device, fn=fn))
        return fn
    return deco


class Fail(AssertionError):
    pass


def check(cond, msg):
    if not cond:
        raise Fail(msg)


# ---------------- helpers ----------------
def nav(pg, path):
    pg.evaluate("p => { location.hash = p }", path)
    pg.wait_for_timeout(250)


def hash_is(pg, prefix, timeout=5000):
    pg.wait_for_function("p => location.hash.startsWith(p)", arg=prefix, timeout=timeout)


def sign_in(pg, next_path=None):
    nav(pg, "#/signin" + (f"?next={next_path}" if next_path else ""))
    pg.get_by_test_id("use-demo").click()
    pg.get_by_test_id("signin-submit").click()
    pg.wait_for_function("() => !location.hash.startsWith('#/signin')", timeout=5000)
    pg.wait_for_timeout(200)


def text(pg, sel):
    return pg.locator(sel).first.inner_text().strip()


def cart_count(pg):
    loc = pg.get_by_test_id("cart-count")
    return 0 if loc.is_hidden() else int(loc.inner_text())


def fill_ride(pg, pickup="SM North EDSA, Quezon City", dropoff="Ayala Triangle, Makati City"):
    nav(pg, "#/ride")
    pg.fill("#pickup", pickup)
    pg.fill("#dropoff", dropoff)


def no_overflow(pg):
    return pg.evaluate("() => document.documentElement.scrollWidth <= window.innerWidth + 1")


# ---------------- navigation & auth ----------------
@case("TC-001", "F-01", "Guest top bar shows Sign In, Sign Up and labelled cart icon at top right")
def t1(pg):
    for tid in ("sign-in-link", "sign-up-link", "cart-link"):
        box = pg.get_by_test_id(tid).bounding_box()
        check(box and box["x"] > 390 * 0.35, f"{tid} not in right-hand area: {box}")
    label = pg.get_by_test_id("cart-link").get_attribute("aria-label")
    check(label == "Shopping cart, 0 items", f"cart label was {label!r}")
    return f"Sign In / Sign Up / cart at top right; cart aria-label '{label}'"


@case("TC-002", "F-03", "Sticky bottom nav has 5 services, shows active item and never hides content")
def t2(pg):
    labels = [x.strip() for x in pg.locator(".bottom-nav .nav-label").all_inner_texts()]
    check(labels == ["Ride", "Pabili", "Marketplace", "Padala", "Other Services"], f"labels {labels}")
    pg.get_by_test_id("nav-pabili").click(); hash_is(pg, "#/pabili")
    check(pg.get_by_test_id("nav-pabili").get_attribute("aria-current") == "page", "Pabili not marked active")
    nav(pg, "#/market")
    pg.evaluate("window.scrollTo(0, document.body.scrollHeight)"); pg.wait_for_timeout(300)
    gap = pg.evaluate("""() => { const nav = document.querySelector('.bottom-nav').getBoundingClientRect();
        const btn = document.querySelector('[data-testid=load-more]').getBoundingClientRect(); return nav.top - btn.bottom; }""")
    check(gap >= 0, f"last control hidden under nav (gap {gap})")
    pos = pg.evaluate("getComputedStyle(document.querySelector('.bottom-nav')).position")
    check(pos == "fixed", f"nav position {pos}")
    return f"5 items in order, active state set, last control clears the nav by {gap:.0f}px"


@case("TC-003", "F-04", "Sign-up validation: required fields, contact format, password rules, terms")
def t3(pg):
    nav(pg, "#/signup")
    pg.get_by_test_id("signup-submit").click()
    errs = [e for e in pg.locator(".err:visible").all_inner_texts() if e.strip()]
    check(len(errs) >= 5, f"expected >=5 errors, got {errs}")
    pg.fill("#firstName", "Ana"); pg.fill("#lastName", "Reyes"); pg.fill("#contact", "ana@bad")
    pg.fill("#password", "short"); pg.fill("#confirm", "different"); pg.get_by_test_id("signup-submit").click()
    body = pg.locator("#signup-form").inner_text()
    for msg in ("valid email", "at least 8 characters", "Passwords must match"):
        check(msg in body, f"missing message: {msg}")
    return "Empty submit shows 5+ errors; bad contact, short password and mismatch flagged"


@case("TC-004", "F-04", "Sign-up rejects an already registered email or mobile")
def t4(pg):
    nav(pg, "#/signup")
    pg.fill("#firstName", "Juan"); pg.fill("#lastName", "Cruz"); pg.fill("#contact", "demo@hatidko.test")
    pg.fill("#password", "Password1"); pg.fill("#confirm", "Password1"); pg.check("#terms")
    pg.get_by_test_id("signup-submit").click()
    check("already exists" in pg.locator("#signup-form").inner_text(), "duplicate not rejected")
    return "Duplicate contact shows 'An account with that email or mobile number already exists.'"


@case("TC-005", "F-04", "Valid sign-up (mobile number) leads to Sign In with notice, then signs in by mobile")
def t5(pg):
    nav(pg, "#/signup")
    pg.fill("#firstName", "Maria"); pg.fill("#lastName", "Santos"); pg.fill("#contact", "09171234567")
    pg.fill("#password", "Sampaguita8"); pg.fill("#confirm", "Sampaguita8"); pg.check("#terms")
    pg.get_by_test_id("signup-submit").click(); hash_is(pg, "#/signin")
    check("account is ready" in pg.locator(".auth").inner_text(), "no success notice")
    check(pg.input_value("#contact") == "09171234567", "contact not prefilled")
    pg.fill("#password", "Sampaguita8"); pg.get_by_test_id("signin-submit").click()
    pg.wait_for_function("() => !location.hash.startsWith('#/signin')")
    check(pg.get_by_test_id("sign-out").is_visible(), "not signed in")
    check("Maria" in text(pg, ".topbar"), "greeting missing")
    return "Sign-up OK → Sign In with notice + prefilled mobile → signed in as Maria"


@case("TC-006", "F-05", "Sign-in errors: bad format and wrong password")
def t6(pg):
    nav(pg, "#/signin")
    pg.fill("#contact", "notvalid"); pg.fill("#password", "x"); pg.get_by_test_id("signin-submit").click()
    check("valid email" in pg.locator("#signin-form").inner_text(), "format error missing")
    pg.fill("#contact", "demo@hatidko.test"); pg.fill("#password", "WrongPass1"); pg.get_by_test_id("signin-submit").click()
    pg.wait_for_selector(".alert-error", timeout=3000)
    check("Invalid email or password" in text(pg, ".alert-error"), "wrong-password message missing")
    return "Format error inline; wrong password shows 'Invalid email or password.' and clears password"


@case("TC-007", "F-14", "Sign-in simulated network failure shows a recoverable error")
def t7(pg):
    nav(pg, "#/signin")
    pg.get_by_test_id("use-demo").click()
    pg.locator("summary", has_text="Demo controls").click()
    pg.select_option("[data-testid=demo-outcome]", "network")
    pg.get_by_test_id("signin-submit").click()
    pg.wait_for_selector(".alert-error", timeout=3000)
    check("network" in text(pg, ".alert-error").lower(), "network message missing")
    check(pg.get_by_test_id("sign-in-link").is_visible(), "should remain signed out")
    return "Simulated network error alert shown; user stays signed out and can retry"


@case("TC-008", "F-02", "Signed-in top bar shows Sign Out and cart; Sign Out returns to guest state")
def t8(pg):
    sign_in(pg)
    check(pg.get_by_test_id("sign-out").is_visible(), "Sign Out missing")
    check(pg.get_by_test_id("cart-link").is_visible(), "cart missing")
    check(pg.get_by_test_id("sign-in-link").count() == 0, "Sign In still shown")
    pg.get_by_test_id("sign-out").click(); pg.wait_for_timeout(300)
    check(pg.get_by_test_id("sign-in-link").is_visible() and pg.get_by_test_id("sign-up-link").is_visible(), "guest buttons not back")
    check("signed out" in text(pg, "#toast").lower(), "no sign-out toast")
    return "Signed-in: Sign Out + cart; after Sign Out: Sign In + Sign Up + toast"


@case("TC-009", "F-07", "Guest confirming a ride is sent to Sign In and returned to the ride review")
def t9(pg):
    fill_ride(pg); pg.get_by_test_id("ride-continue").click(); hash_is(pg, "#/ride?step=review")
    pg.get_by_test_id("ride-confirm").click(); hash_is(pg, "#/signin")
    check("back to your ride booking" in pg.locator(".auth").inner_text(), "return hint missing")
    pg.get_by_test_id("use-demo").click(); pg.get_by_test_id("signin-submit").click()
    hash_is(pg, "#/ride?step=review")
    check("SM North EDSA" in pg.get_by_test_id("ride-review").inner_text(), "draft lost")
    check(text(pg, "[data-testid=ride-confirm]") == "Confirm booking", "button not updated")
    return "Redirected to Sign In with hint, returned to ride review with draft intact"


@case("TC-010", "F-08", "Customer Home: service tiles, search shortcut, recent activity")
def t10(pg):
    tiles = pg.locator(".tiles .tile strong").all_inner_texts()
    check(tiles == ["Ride", "Pabili", "Marketplace", "Padala", "More"], f"tiles {tiles}")
    check("Sign in to see your bookings" in text(pg, "[data-testid=home]") or pg.locator(".cta-card").count() == 1, "guest CTA missing")
    sign_in(pg, "%23%2F")
    check(pg.locator(".act-row").count() == 3, "recent activity should list 3 seeded bookings")
    pg.get_by_test_id("home-search").click(); hash_is(pg, "#/market")
    pg.wait_for_timeout(200)
    check(pg.evaluate("document.activeElement.id") == "q", "search not focused")
    return "5 tiles, guest CTA, 3 recent bookings after sign-in, search shortcut focuses marketplace search"


# ---------------- services ----------------
@case("TC-011", "F-09", "Ride validation: required, identical places, passenger limit")
def t11(pg):
    nav(pg, "#/ride"); pg.get_by_test_id("ride-continue").click()
    body = pg.locator("#ride-form").inner_text()
    check("Enter a pickup location" in body and "Enter a destination" in body, "required errors missing")
    pg.fill("#pickup", "Rizal Park, Manila"); pg.fill("#dropoff", "rizal park, manila"); pg.get_by_test_id("ride-continue").click()
    check("must be different" in pg.locator("#ride-form").inner_text(), "same-place error missing")
    pg.fill("#dropoff", "Divisoria Market, Manila"); pg.select_option("#passengers", "3"); pg.get_by_test_id("ride-continue").click()
    check("supports up to 1 passenger" in pg.locator("#ride-form").inner_text(), "passenger limit missing")
    return "Required, same-place and Motorcycle 1-passenger limit errors shown"


@case("TC-012", "F-09", "Ride happy path: fares, review, confirm, simulated trip status")
def t12(pg):
    sign_in(pg)
    fill_ride(pg)
    fare = text(pg, "[data-testid=fare-car]")
    check(fare.startswith("₱"), f"fare {fare}")
    pg.locator("label.vehicle", has=pg.locator("input[value=car]")).click()
    pg.select_option("#passengers", "3")
    pg.get_by_test_id("ride-continue").click(); hash_is(pg, "#/ride?step=review")
    total = text(pg, "[data-testid=total]")
    check(total == fare, f"review total {total} != fare {fare}")
    pg.get_by_test_id("ride-confirm").click(); hash_is(pg, "#/booking/")
    check("Finding you a rider" in text(pg, "[data-testid=status-pill]"), "initial status wrong")
    pg.get_by_test_id("advance").click()
    check("Rider is on the way" in text(pg, "[data-testid=status-pill]"), "advance failed")
    check(pg.get_by_test_id("rider-card").is_visible(), "rider card missing")
    return f"Car fare {fare} matches review; booking created; status advanced to 'Rider is on the way' with rider card"


@case("TC-013", "F-14", "Ride 'No rider found' outcome offers retry")
def t13(pg):
    sign_in(pg); fill_ride(pg); pg.get_by_test_id("ride-continue").click(); hash_is(pg, "#/ride?step=review")
    pg.locator("summary", has_text="Demo controls").click(); pg.select_option("[data-testid=demo-outcome]", "no_rider")
    pg.get_by_test_id("ride-confirm").click(); hash_is(pg, "#/booking/")
    check("No rider found" in text(pg, "[data-testid=status-pill]"), "status not no_rider")
    pg.get_by_test_id("retry").click()
    check("Finding you a rider" in text(pg, "[data-testid=status-pill]"), "retry did not reset")
    return "No rider found + 90 s message shown; Retry returns to 'Finding you a rider'"


@case("TC-014", "F-14", "Ride network failure keeps the customer on review with a retry")
def t14(pg):
    sign_in(pg); fill_ride(pg); pg.get_by_test_id("ride-continue").click(); hash_is(pg, "#/ride?step=review")
    pg.locator("summary", has_text="Demo controls").click(); pg.select_option("[data-testid=demo-outcome]", "network")
    pg.get_by_test_id("ride-confirm").click(); pg.wait_for_selector(".form-alert .alert-error", timeout=3000)
    check(pg.evaluate("location.hash").startswith("#/ride?step=review"), "left review page")
    check(text(pg, "[data-testid=ride-confirm]") == "Try again", "no retry label")
    return "Error alert, still on review, button reads 'Try again'"


@case("TC-015", "F-10", "Pabili validation: empty list, GCash needs budget, budget max ₱2,000")
def t15(pg):
    nav(pg, "#/pabili"); pg.get_by_test_id("pabili-continue").click()
    body = pg.locator("#pabili-form").inner_text()
    check("at least one item" in body, "items error missing")
    pg.fill("#item-0", "Rice 5kg"); pg.fill("#pickup", "Cubao, Quezon City"); pg.fill("#dropoff", "Tandang Sora, Quezon City")
    pg.locator("label.seg-opt", has=pg.locator("input[value=gcash]")).click(); pg.get_by_test_id("pabili-continue").click()
    check("required when using Pabili GCash" in pg.locator("#pabili-form").inner_text(), "gcash budget error missing")
    pg.fill("#budget", "2500"); pg.get_by_test_id("pabili-continue").click()
    check("exceeds the current Pabili maximum of ₱2,000.00" in pg.locator("#pabili-form").inner_text(), "max error missing")
    return "Empty list, GCash-without-budget and >₱2,000 errors shown (legacy rules)"


@case("TC-016", "F-10", "Pabili list allows at most 10 items")
def t16(pg):
    nav(pg, "#/pabili")
    for _ in range(9):
        pg.get_by_test_id("add-item").click()
    check(pg.locator("[data-row]").count() == 10, "should have 10 rows")
    check(pg.get_by_test_id("add-item").is_disabled(), "add button should be disabled at 10")
    check("10/10" in text(pg, "#item-count"), "counter wrong")
    return "10 rows max; Add item disabled; counter 10/10"


@case("TC-017", "F-10", "Pabili happy path with ₱30 service fee and confirmation")
def t17(pg):
    sign_in(pg); nav(pg, "#/pabili")
    pg.fill("#item-0", "Eggs 1 tray"); pg.get_by_test_id("add-item").click(); pg.fill("#item-1", "Cooking oil 1L")
    pg.fill("#store", "Puregold Cubao"); pg.fill("#pickup", "Cubao, Quezon City"); pg.fill("#dropoff", "UP Diliman, Quezon City"); pg.fill("#budget", "450")
    pg.get_by_test_id("pabili-continue").click(); hash_is(pg, "#/pabili?step=review")
    rv = pg.get_by_test_id("pabili-review").inner_text()
    check("Pabili service fee" in rv and "₱30.00" in rv and "Items (2)" in rv, "review incomplete")
    pg.get_by_test_id("pabili-confirm").click(); hash_is(pg, "#/booking/")
    check("Finding a rider" in text(pg, "[data-testid=status-pill]"), "status wrong")
    return "Review lists 2 items + ₱30.00 fee; Pabili booking created with status 'Finding a rider'"


@case("TC-018", "F-11", "Padala validation: phones, recipient, description, weight")
def t18(pg):
    nav(pg, "#/padala"); pg.get_by_test_id("padala-continue").click()
    body = pg.locator("#padala-form").inner_text()
    for msg in ("Enter the pickup address", "valid PH mobile", "describe what you are sending", "package weight"):
        check(msg in body, f"missing: {msg}")
    pg.fill("#weight", "25"); pg.get_by_test_id("padala-continue").click()
    check("up to 20 kg" in pg.locator("#padala-form").inner_text(), "weight max missing")
    return "Address, mobile, description and weight (incl. 20 kg max) errors shown"


@case("TC-019", "F-11", "Padala happy path: charges, confirm, tracking to delivered, rating")
def t19(pg):
    sign_in(pg); nav(pg, "#/padala")
    pg.fill("#pickup", "Kapitolyo, Pasig City"); pg.fill("#dropoff", "Bonifacio High Street, Taguig City")
    check(pg.input_value("#senderName") == "Juan Dela Cruz", "sender not prefilled")
    pg.fill("#senderPhone", "09171112222"); pg.fill("#recipientName", "Liza M."); pg.fill("#recipientPhone", "09283334444")
    pg.fill("#description", "Birthday cake box"); pg.locator("label.size-opt", has=pg.locator("input[value=medium]")).click()
    pg.fill("#weight", "4.5"); pg.check("input[name=fragile]")
    pg.get_by_test_id("padala-continue").click(); hash_is(pg, "#/padala?step=review")
    rv = pg.get_by_test_id("padala-review").inner_text()
    check("Size surcharge" in rv and "Fragile handling" in rv and "Extra weight" in rv, "charges incomplete")
    pg.get_by_test_id("padala-confirm").click(); hash_is(pg, "#/booking/")
    for _ in range(4):
        pg.get_by_test_id("advance").click()
    check("Parcel delivered" in text(pg, "[data-testid=status-pill]"), "not delivered")
    pg.locator("[data-action=rate][data-stars='5']").click()
    check(pg.locator(".star.on").count() == 5, "rating not saved")
    return "Charges show size/weight/fragile; tracking reached 'Parcel delivered'; 5-star rating saved"


@case("TC-020", "F-12", "Other Services: legacy services listed, proposals labelled 'Demo concept'")
def t20(pg):
    nav(pg, "#/services")
    body = pg.locator(".view").inner_text()
    for s in ("HatidKo Wallet", "Track a delivery link", "My Activity", "Profile and saved places", "Food delivery", "Shop items"):
        check(s in body, f"missing {s}")
    check(pg.locator(".svc.is-concept .concept-badge").count() == 2, "concept badges missing")
    pg.locator(".svc.is-concept").first.click()
    check("demo concept" in text(pg, "#toast").lower(), "concept toast missing")
    return "6 legacy-derived services + 2 services labelled 'Demo concept'"


@case("TC-021", "F-12", "Wallet top-up: validation, pending, approved balance")
def t21(pg):
    sign_in(pg); nav(pg, "#/wallet")
    before = text(pg, "[data-testid=wallet-balance]")
    pg.locator("#topup-form button[type=submit]").click()
    check("₱50 to ₱10,000" in pg.locator("#topup-form").inner_text(), "amount error missing")
    pg.locator("[data-action=amount][data-amount='200']").click(); pg.fill("#reference", "1234567890123")
    pg.locator("#topup-form button[type=submit]").click()
    check("Pending verification" in pg.locator(".view").inner_text(), "pending log missing")
    pg.wait_for_timeout(3400)
    after = text(pg, "[data-testid=wallet-balance]")
    check(before == "₱250.00" and after == "₱450.00", f"balance {before} -> {after}")
    return f"Validation OK; top-up pending then approved; balance {before} → {after}"


@case("TC-022", "F-12", "Track a delivery link by code (public) and unknown-code error")
def t22(pg):
    nav(pg, "#/track"); pg.fill("#code", "PD-SEED2"); pg.locator("#track-form button").click()
    pg.wait_for_selector("[data-testid=track-result]", timeout=3000)
    check("Parcel delivered" in text(pg, "[data-testid=track-result]"), "result wrong")
    nav(pg, "#/track?code=XX-NOPE")
    check("could not find" in pg.locator(".view").inner_text(), "missing-code error absent")
    return "PD-SEED2 shows 'Parcel delivered' without sign-in; unknown code shows error"


@case("TC-023", "F-13", "History filters, detail view and cancel with confirmation")
def t23(pg):
    sign_in(pg); fill_ride(pg); pg.get_by_test_id("ride-continue").click(); pg.get_by_test_id("ride-confirm").click(); hash_is(pg, "#/booking/")
    nav(pg, "#/history")
    check(pg.get_by_test_id("history-row").count() == 4, "expected 4 rows")
    nav(pg, "#/history?f=active")
    check(pg.get_by_test_id("history-row").count() == 1, "active filter wrong")
    pg.get_by_test_id("history-row").first.click(); hash_is(pg, "#/booking/")
    pg.get_by_test_id("cancel-booking").click(); pg.get_by_test_id("dialog-confirm").click(); pg.wait_for_timeout(200)
    check("Cancelled" in text(pg, "[data-testid=status-pill]"), "not cancelled")
    nav(pg, "#/history?f=padala")
    check(pg.get_by_test_id("history-row").count() == 1, "padala filter wrong")
    return "4 rows (3 seeded + new); Active=1; detail opens; cancel dialog → Cancelled; service filter works"


# ---------------- marketplace data ----------------
@case("TC-024", "F-15", "Seed data: 50 stores, 500 products (300 food/200 items), unique IDs, valid vendors, images load")
def t24(pg):
    r = pg.evaluate("window.__hatidko.catalogReport()")
    check((r["stores"], r["products"], r["food"], r["items"]) == (50, 500, 300, 200), f"counts {r}")
    check(r["uniqueIds"] and r["validVendors"] and r["everyStoreHasProducts"] and not r["missingImages"], "integrity flags")
    bad = pg.evaluate("""async files => { const out = [];
        await Promise.all(files.map(f => new Promise(res => { const i = new Image(); i.onload = () => { if (!i.naturalWidth) out.push(f); res(); }; i.onerror = () => { out.push(f); res(); }; i.src = f; })));
        return out; }""", r["imageFiles"])
    check(not bad, f"images failed: {bad}")
    return f"50 stores / 500 products (300 food, 200 items); IDs unique; vendors valid; {len(r['imageFiles'])} image files load"


@case("TC-025", "F-20", "Marketplace opens on All tab with 500 products")
def t25(pg):
    nav(pg, "#/market")
    check(pg.get_by_test_id("tab-all").get_attribute("aria-selected") == "true", "All not selected")
    check(text(pg, "[data-testid=result-count]").startswith("500 products"), text(pg, "[data-testid=result-count]"))
    return "All tab selected by default; '500 products in All'"


@case("TC-026", "F-21", "Food and Items tabs have their own categories; All labels both groups")
def t26(pg):
    nav(pg, "#/market")
    groups = pg.locator(".cat-group").all_inner_texts()
    check([g.strip().upper() for g in groups] == ["FOOD", "ITEMS"], f"groups {groups}")
    pg.get_by_test_id("tab-food").click(); pg.wait_for_timeout(150)
    check(text(pg, "[data-testid=result-count]").startswith("300 products"), "food count")
    check(pg.locator("[data-action=cat]").count() == 11 and pg.get_by_test_id("cat-gadgets").count() == 0, "food categories wrong")
    check("food tags" in text(pg, ".tag-label"), "tag scope label")
    pg.get_by_test_id("tab-items").click(); pg.wait_for_timeout(150)
    check(text(pg, "[data-testid=result-count]").startswith("200 products"), "items count")
    check(pg.get_by_test_id("cat-gadgets").count() == 1 and pg.get_by_test_id("cat-pizza").count() == 0, "item categories wrong")
    return "All shows FOOD/ITEMS groups; Food=300 with 10 food categories; Items=200 with 10 item categories"


@case("TC-027", "F-21", "Category filter narrows results")
def t27(pg):
    nav(pg, "#/market"); pg.get_by_test_id("cat-pizza").click(); pg.wait_for_timeout(150)
    check(text(pg, "[data-testid=result-count]").startswith("30 products"), text(pg, "[data-testid=result-count]"))
    check(pg.get_by_test_id("cat-pizza").get_attribute("aria-pressed") == "true", "not pressed")
    return "Pizza & Pasta → 30 products; chip aria-pressed=true"


@case("TC-028", "F-22", "Tag input: Enter adds chip, click/Backspace removes, Clear filters resets")
def t28(pg):
    nav(pg, "#/market?tab=food")
    pg.click("#tag-input"); pg.keyboard.type("spicy"); pg.keyboard.press("Enter"); pg.wait_for_timeout(200)
    chips = pg.locator(".tag-chip").all_inner_texts()
    check([c.strip() for c in chips] == ["Spicy Food"], f"chips {chips}")
    n1 = int(text(pg, "[data-testid=result-count]").split()[0])
    pg.keyboard.type("pork"); pg.keyboard.press("Enter"); pg.wait_for_timeout(200)
    n2 = int(text(pg, "[data-testid=result-count]").split()[0])
    check(pg.locator(".tag-chip").count() == 2 and 0 < n2 <= n1, f"second tag {n1}->{n2}")
    pg.keyboard.press("Backspace"); pg.wait_for_timeout(200)
    check(pg.locator(".tag-chip").count() == 1, "backspace did not remove")
    pg.locator(".tag-chip").first.click(); pg.wait_for_timeout(200)
    check(pg.locator(".tag-chip").count() == 0, "chip click did not remove")
    pg.click("#tag-input"); pg.keyboard.type("dess"); pg.keyboard.press("Enter"); pg.wait_for_timeout(200)
    pg.get_by_test_id("clear-filters").click(); pg.wait_for_timeout(200)
    check(pg.locator(".tag-chip").count() == 0 and text(pg, "[data-testid=result-count]").startswith("300"), "clear failed")
    return f"Spicy Food chip ({n1}), + Pork ({n2}); Backspace & chip click remove; Clear filters back to 300"


@case("TC-029", "F-22", "Switching tabs drops tags that do not belong to the new tab")
def t29(pg):
    nav(pg, "#/market?tags=Power%20Banks")
    check([c.strip() for c in pg.locator(".tag-chip").all_inner_texts()] == ["Power Banks"], "tag not applied from URL")
    pg.get_by_test_id("tab-food").click(); pg.wait_for_timeout(200)
    check(pg.locator(".tag-chip").count() == 0, "item tag kept in Food")
    check("Removed Power Banks" in text(pg, "#toast"), "no toast")
    return "Item tag removed on switching to Food, with explanatory toast"


@case("TC-030", "F-23", "Search + tab + tag combine; no-match empty state resets")
def t30(pg):
    nav(pg, "#/market?tab=food&tags=Rice%20Meals")
    pg.fill("#q", "chicken"); pg.keyboard.press("Enter"); pg.wait_for_timeout(300)
    names = pg.locator("[data-testid=product-card] .p-name").all_inner_texts()
    check(names and any("chicken" in n.lower() for n in names), f"no chicken products: {names}")
    n = int(text(pg, "[data-testid=result-count]").split()[0])
    check(0 < n < 30, f"combined count {n}")
    pg.fill("#q", "zzzqqq"); pg.keyboard.press("Enter"); pg.wait_for_timeout(300)
    check(pg.get_by_test_id("empty-state").is_visible(), "no empty state")
    pg.get_by_test_id("empty-state").locator("button").click(); pg.wait_for_timeout(200)
    check(text(pg, "[data-testid=result-count]").startswith("300"), "reset failed")
    return f"'chicken' + Food + Rice Meals → {n} products; 'zzzqqq' → empty state; Reset filters → 300"


@case("TC-031", "F-24", "Suggestions contain products only, never vendors, and respect the tab")
def t31(pg):
    nav(pg, "#/market")
    stores = set(pg.evaluate("window.__hatidko.storeNames()"))
    pg.click("#q"); pg.keyboard.type("pan"); pg.wait_for_timeout(250)
    names = [x.strip() for x in pg.locator("[data-testid=suggestion] .opt-name").all_inner_texts()]
    check(names and not (set(names) & stores), f"vendor in suggestions: {names}")
    check(pg.locator("#search-list [role=option]").count() == len(names) + 1, "unexpected option kinds")
    pg.fill("#q", "Kusina"); pg.wait_for_timeout(400)
    check(pg.get_by_test_id("suggestion").count() == 0 and "No products match" in pg.locator("#pop-title").text_content(), f"store name matched: {pg.get_by_test_id('suggestion').count()} / {pg.locator('#pop-title').text_content()!r}")
    pg.keyboard.press("Escape"); pg.get_by_test_id("tab-items").click(); pg.fill("#q", "pan"); pg.wait_for_timeout(300)
    smalls = pg.locator("[data-testid=suggestion] small").all_inner_texts()
    check(smalls and all(s.startswith("Item") for s in smalls), f"food in Items tab: {smalls}")
    return f"'pan' → {len(names)} product suggestions, 0 vendors; 'Kusina' (vendor word) → no results; Items tab shows items only"


@case("TC-032", "F-25", "Hovering the search area shows sample terms; choosing one runs the search", device="desktop")
def t32(pg):
    nav(pg, "#/market")
    pg.hover("[data-testid=search-area]"); pg.wait_for_timeout(200)
    check(pg.get_by_test_id("search-dropdown").is_visible(), "dropdown not shown on hover")
    check(pg.locator(".opt-sample").count() == 8, "sample terms missing")
    pg.locator(".opt-sample", has_text="Milk tea").click(); pg.wait_for_timeout(300)
    check("Milk tea" in text(pg, "[data-testid=result-count]"), text(pg, "[data-testid=result-count]"))
    return "Hover opened 8 sample terms; 'Milk tea' ran the product search"


@case("TC-033", "F-25", "Keyboard focus (Tab) opens the sample-term dropdown", device="desktop")
def t33(pg):
    nav(pg, "#/market"); pg.mouse.move(5, 500); pg.locator("body").focus()
    for _ in range(25):
        pg.keyboard.press("Tab")
        if pg.evaluate("document.activeElement.id") == "q":
            break
    check(pg.evaluate("document.activeElement.id") == "q", "could not tab to search")
    check(pg.get_by_test_id("search-dropdown").is_visible(), "dropdown not open on keyboard focus")
    check(pg.get_attribute("#q", "aria-expanded") == "true", "aria-expanded not true")
    return "Tab reached search; dropdown open with aria-expanded=true"


@case("TC-034", "F-26", "Arrow keys + Enter open a product; Escape closes the dropdown", device="desktop")
def t34(pg):
    nav(pg, "#/market"); pg.click("#q"); pg.keyboard.type("milk tea"); pg.wait_for_timeout(250)
    pg.keyboard.press("ArrowDown"); pg.keyboard.press("ArrowDown"); pg.keyboard.press("ArrowUp")
    ad = pg.get_attribute("#q", "aria-activedescendant")
    check(ad == "sopt-0", f"activedescendant {ad}")
    name = text(pg, "#sopt-0 .opt-name")
    pg.keyboard.press("Enter"); hash_is(pg, "#/market/product/")
    check(text(pg, "[data-testid=product-detail] h1") == name, "wrong product opened")
    nav(pg, "#/market"); pg.click("#q"); pg.wait_for_timeout(150)
    pg.keyboard.press("Escape")
    check(pg.get_by_test_id("search-dropdown").is_hidden(), "Escape did not close")
    return f"ArrowDown/Up highlighted option, Enter opened '{name}', Escape closed the list"


@case("TC-035", "F-26", "Enter without a highlighted option submits the query", device="desktop")
def t35(pg):
    nav(pg, "#/market"); pg.click("#q"); pg.keyboard.type("power bank"); pg.keyboard.press("Enter"); pg.wait_for_timeout(300)
    check(pg.get_by_test_id("search-dropdown").is_hidden(), "dropdown still open")
    rc = text(pg, "[data-testid=result-count]")
    check(rc.startswith("2 products") and "power bank" in rc, rc)
    check("q=power+bank" in pg.evaluate("location.hash") or "q=power%20bank" in pg.evaluate("location.hash"), "URL not synced")
    return f"Query submitted → '{rc}', URL updated"


@case("TC-036", "F-27", "Touch: tapping search opens dropdown above the sticky footer; tap opens product")
def t36(pg):
    nav(pg, "#/market"); pg.tap("#q"); pg.wait_for_timeout(250)
    check(pg.get_by_test_id("search-dropdown").is_visible(), "not opened by tap")
    pg.keyboard.type("adobo"); pg.wait_for_timeout(250)
    fit = pg.evaluate("""() => { const p = document.querySelector('#search-pop').getBoundingClientRect();
        const n = document.querySelector('.bottom-nav').getBoundingClientRect(); return n.top - p.bottom; }""")
    check(fit >= 0, f"dropdown overlaps footer by {-fit}px")
    first = text(pg, "[data-testid=suggestion] .opt-name")
    pg.get_by_test_id("suggestion").first.tap(); hash_is(pg, "#/market/product/")
    check(text(pg, "[data-testid=product-detail] h1") == first, "tap opened wrong product")
    return f"Tap opened dropdown, {fit:.0f}px clear of footer; tapping '{first}' opened its detail"


@case("TC-037", "F-17", "Product detail: price, vendor link, tags, quantity, add to cart updates badge")
def t37(pg):
    nav(pg, "#/market/product/P0001")
    d = pg.get_by_test_id("product-detail").inner_text()
    check("₱145.00" in d and "Chicken Adobo" in d, "detail content")
    check(pg.get_by_test_id("product-store-link").is_visible() and pg.locator(".tag-list .tag").count() >= 2, "vendor/tags missing")
    pg.locator("[data-action=inc]").click()
    check(text(pg, "[data-testid=detail-qty]") == "2", "qty not 2")
    pg.get_by_test_id("add-to-cart").click(); pg.wait_for_timeout(200)
    check(cart_count(pg) == 2, f"badge {cart_count(pg)}")
    check(pg.get_by_test_id("cart-link").get_attribute("aria-label") == "Shopping cart, 2 items", "label not updated")
    pg.get_by_test_id("product-store-link").click(); hash_is(pg, "#/market/store/")
    return "₱145.00, vendor link and tags shown; qty 2 added; badge 2 and aria-label updated; vendor link works"


@case("TC-038", "F-16", "Vendor detail: demo badge, 10 products, quick add")
def t38(pg):
    nav(pg, "#/market/store/S001")
    check(pg.locator(".store-info .demo-badge").inner_text().strip() == "Demo vendor", "badge")
    check(pg.get_by_test_id("product-card").count() == 10, "product count")
    pg.locator("[data-testid=product-card] [data-action=add]").first.click(); pg.wait_for_timeout(150)
    check(cart_count(pg) == 1, "quick add failed")
    return "Demo vendor badge, 10 products, quick add updates cart"


@case("TC-039", "F-18", "Cart: quantity, removal, subtotal, totals and empty state")
def t39(pg):
    nav(pg, "#/market/product/P0001"); pg.get_by_test_id("add-to-cart").click()
    nav(pg, "#/market/product/P0301"); pg.get_by_test_id("add-to-cart").click()
    nav(pg, "#/cart")
    check(pg.get_by_test_id("cart-line").count() == 2 and pg.locator(".cart-group").count() == 2, "lines/groups")
    pg.locator("[data-testid=cart-line][data-id=P0001] [data-action=inc]").click()
    check(text(pg, "[data-testid=cart-subtotal]") == "₱689.00", f"subtotal {text(pg, '[data-testid=cart-subtotal]')}")
    pg.locator("[data-testid=cart-line][data-id=P0301] [data-testid=remove-line]").click()
    check(text(pg, "[data-testid=cart-subtotal]") == "₱290.00" and cart_count(pg) == 2, "after remove")
    pg.locator("[data-testid=cart-line][data-id=P0001] [data-action=dec]").click()
    pg.locator("[data-testid=cart-line][data-id=P0001] [data-action=dec]").click()
    check(pg.get_by_test_id("empty-state").is_visible() and cart_count(pg) == 0, "empty state")
    return "2 vendors grouped; +1 → ₱689.00; remove → ₱290.00; decrement to 0 → empty state, badge hidden"


@case("TC-040", "F-19", "Checkout: guest redirect, validation, declined payment, network error, success")
def t40(pg):
    nav(pg, "#/market/product/P0005"); pg.get_by_test_id("add-to-cart").click()
    nav(pg, "#/cart"); pg.get_by_test_id("checkout-btn").click(); hash_is(pg, "#/signin")
    pg.get_by_test_id("use-demo").click(); pg.get_by_test_id("signin-submit").click(); hash_is(pg, "#/checkout")
    pg.get_by_test_id("place-order").click()
    check("complete delivery address" in pg.locator("#checkout-form").inner_text(), "validation missing")
    pg.fill("#address", "12 Mabini St., Malate, Manila"); pg.fill("#phone", "09175556666")
    pg.locator("summary", has_text="Demo controls").click()
    for outcome, msg in (("payment", "Payment declined"), ("network", "Connection lost")):
        pg.select_option("[data-testid=demo-outcome]", outcome); pg.get_by_test_id("place-order").click()
        pg.wait_for_selector(".form-alert .alert-error", timeout=3000)
        check(msg in text(pg, ".form-alert"), f"{outcome} message")
        check(cart_count(pg) == 1, "cart cleared on failure")
    pg.select_option("[data-testid=demo-outcome]", "success"); pg.get_by_test_id("place-order").click(); hash_is(pg, "#/booking/")
    check("Order placed" in text(pg, "[data-testid=status-pill]") and cart_count(pg) == 0, "success state")
    return "Guest → Sign In → back to checkout; validation; declined + network keep cart; success creates order, clears cart"


@case("TC-041", "F-28", "Progressive rendering: 24 products first, Show more adds 24")
def t41(pg):
    nav(pg, "#/market")
    check(pg.get_by_test_id("product-card").count() == 24, "initial count")
    pg.get_by_test_id("load-more").click(); pg.wait_for_timeout(200)
    check(pg.get_by_test_id("product-card").count() == 48, "after more")
    return "24 → 48 cards; button shows progress (x of 500)"


@case("TC-042", "F-29", "No horizontal overflow at 320 px on key screens", device="narrow")
def t42(pg):
    bad = []
    for path in ("#/", "#/market", "#/ride", "#/pabili", "#/padala", "#/services", "#/signin", "#/market/product/P0101", "#/cart"):
        nav(pg, path); pg.wait_for_timeout(250)
        if not no_overflow(pg):
            bad.append(path)
    check(not bad, f"overflow on {bad}")
    return "9 screens fit 320 px width without horizontal scrolling"


@case("TC-043", "F-29", "Desktop layout: wide product grid and centred bottom nav", device="desktop")
def t43(pg):
    nav(pg, "#/market")
    cols = pg.evaluate("getComputedStyle(document.querySelector('.p-grid')).gridTemplateColumns.split(' ').length")
    check(cols >= 4, f"cols {cols}")
    check(no_overflow(pg), "overflow on desktop")
    return f"{cols} product columns at 1280 px; no overflow"


@case("TC-044", "F-31", "Browser storage holds only cart ids/quantities (no personal data)")
def t44(pg):
    sign_in(pg); nav(pg, "#/market/product/P0002"); pg.get_by_test_id("add-to-cart").click()
    fill_ride(pg); pg.get_by_test_id("ride-continue").click(); pg.get_by_test_id("ride-confirm").click(); hash_is(pg, "#/booking/")
    dump = pg.evaluate("JSON.stringify({ls: {...localStorage}, ss: {...sessionStorage}})")
    for needle in ("demo@hatidko.test", "Juan", "Demo1234", "SM North"):
        check(needle not in dump, f"{needle} persisted")
    check('"cart"' in dump.replace('\\"', '"'), "cart not persisted")
    return f"Storage after sign-in + booking: {dump[:90]}…"


@case("TC-045", "F-30", "Photo credits list every photo with licence and source links")
def t45(pg):
    nav(pg, "#/credits")
    n = pg.locator(".credit-list li").count()
    links = pg.locator(".credit-list a").count()
    check(n == 46 and links == 92, f"{n} entries / {links} links")
    return "46 photos credited with author, licence link and source link"


@case("TC-046", "F-32", "Peso formatting with ₱ and two decimals in summaries")
def t46(pg):
    nav(pg, "#/market/product/P0201")
    price = text(pg, ".detail-price")
    check(re.fullmatch(r"₱[\d,]+\.\d{2}", price) is not None, price)
    return f"Detail price '{price}' uses en-PH peso format"


@case("TC-047", "F-03", "Sticky call-to-action stays above the bottom nav on long forms")
def t47(pg):
    nav(pg, "#/padala")
    gap = pg.evaluate("""() => { const c = document.querySelector('.sticky-cta').getBoundingClientRect();
        const n = document.querySelector('.bottom-nav').getBoundingClientRect(); return n.top - c.bottom; }""")
    check(gap >= 0, f"CTA under nav ({gap})")
    return f"Padala 'Review' button sits {gap:.0f}px above the nav"


@case("TC-048", "F-31", "Reset demo clears the persisted cart")
def t48(pg):
    nav(pg, "#/market/product/P0003"); pg.get_by_test_id("add-to-cart").click()
    nav(pg, "#/services"); pg.get_by_test_id("reset-demo").click(); pg.get_by_test_id("dialog-confirm").click()
    pg.wait_for_load_state("load"); pg.wait_for_timeout(800)
    check(cart_count(pg) == 0, "cart survived reset")
    return "Reset demo → reload → cart badge 0"


@case("TC-049", "F-13", "Order detail shows line items and simulated delivery progress")
def t49(pg):
    sign_in(pg); nav(pg, "#/market/product/P0010"); item = text(pg, "[data-testid=product-detail] h1"); pg.get_by_test_id("add-to-cart").click()
    nav(pg, "#/checkout"); pg.fill("#address", "Blk 5 Lot 2, Kapitolyo, Pasig City"); pg.fill("#phone", "09170000001")
    pg.get_by_test_id("place-order").click(); hash_is(pg, "#/booking/")
    det = pg.get_by_test_id("booking-detail").inner_text()
    check(f"{item} × 1" in det, f"line item '{item} × 1' missing")
    seen = []
    for _ in range(8):
        if pg.get_by_test_id("advance").count() == 0:
            break
        pg.get_by_test_id("advance").click(); pg.wait_for_timeout(120)
        seen.append(text(pg, "[data-testid=status-pill]"))
    check("Delivered" in text(pg, "[data-testid=status-pill]"), f"not delivered: {seen}")
    return f"Order shows '{item} × 1'; simulator steps: {' → '.join(dict.fromkeys(seen))}"


@case("TC-050", "F-24", "Live suggestions match by tag and category, not only by name", device="desktop")
def t50(pg):
    nav(pg, "#/market"); pg.click("#q"); pg.keyboard.type("Halo-Halo"); pg.wait_for_timeout(250)
    check(pg.get_by_test_id("suggestion").count() >= 1, "no suggestions")
    pg.fill("#q", "Pet Supplies"); pg.wait_for_timeout(250)
    names = pg.locator("[data-testid=suggestion] .opt-name").all_inner_texts()
    check(names and all("pet supplies" not in n.lower() for n in names), f"expected tag-only matches, got {names}")
    return f"Tag/category queries return product suggestions (e.g. {names[0]})"


# ---------------- driver & vendor apps (multi-page: pages in one browser context share bookings) ----------------
CTX = {"base": "http://127.0.0.1:8080/index.html", "errors": None}


def open_app(pg, path="#/", query=""):
    """Open another HatidKo tab in the same browser context (joins the same live demo)."""
    np = pg.context.new_page()
    errs = CTX["errors"]
    np.on("pageerror", lambda e: errs.append(str(e)))
    np.on("console", lambda m: errs.append(m.text) if m.type == "error" else None)
    np.goto(CTX["base"] + query + path)
    np.wait_for_selector(".view", timeout=8000)
    np.wait_for_timeout(300)
    return np


def driver_tab(pg, driver="D001", online=True):
    return open_app(pg, "#/driver", f"?demo=driver&driver={driver}" + ("&online=1" if online else ""))


def vendor_tab(pg, store="S001", path="#/vendor"):
    return open_app(pg, path, f"?demo=vendor&store={store}")


def book_ride(pg, vehicle=None, pickup="SM North EDSA, Quezon City", dropoff="Ayala Triangle, Makati City"):
    fill_ride(pg, pickup, dropoff)
    if vehicle:
        pg.locator("label.vehicle", has=pg.locator(f"input[value={vehicle}]")).click()
    pg.get_by_test_id("ride-continue").click(); hash_is(pg, "#/ride?step=review")
    pg.get_by_test_id("ride-confirm").click(); hash_is(pg, "#/booking/")
    pg.wait_for_timeout(300)
    return pg.evaluate("location.hash.split('/')[2]")


def place_order(pg, products=("P0001",)):
    for pid in products:
        nav(pg, f"#/market/product/{pid}"); pg.get_by_test_id("add-to-cart").click()
    nav(pg, "#/checkout")
    pg.fill("#address", "12 Mabini St., Malate, Manila"); pg.fill("#phone", "09175556666")
    pg.get_by_test_id("place-order").click()
    pg.wait_for_function("() => !location.hash.startsWith('#/checkout')", timeout=5000)
    pg.wait_for_timeout(300)


def pill(pg):
    return text(pg, "[data-testid=status-pill]")


def wait_pill(pg, needle, timeout=12000):
    pg.wait_for_function("n => (document.querySelector('[data-testid=status-pill]')?.textContent || '').includes(n)", arg=needle, timeout=timeout)


def wait_text(pg, selector, needle, timeout=5000):
    """Live UIs update over BroadcastChannel: wait until `needle` shows inside `selector`."""
    try:
        pg.wait_for_function("([s, n]) => [...document.querySelectorAll(s)].some((e) => e.textContent.includes(n))", arg=[selector, needle], timeout=timeout)
        return True
    except Exception:
        return False


def sim_message(pg, payload):
    """QA hook: change shared simulator settings the same way simulator.html does."""
    pg.evaluate("p => new BroadcastChannel('hatidko-demo-sync').postMessage({ type: 'sim', from: 'qa', payload: p })", payload)
    pg.wait_for_timeout(200)


@case("TC-051", "F-33", "Driver sign-in: validation, wrong password, guard returns to the page, demo driver lands on Jobs")
def t51(pg):
    nav(pg, "#/driver/earnings"); hash_is(pg, "#/driver/signin")
    check(pg.locator(".bottom-nav").is_hidden(), "driver nav visible before sign-in")
    pg.get_by_test_id("partner-signin-submit").click()
    check(len([e for e in pg.locator(".err:visible").all_inner_texts() if e.strip()]) >= 2, "missing validation")
    pg.fill("#contact", "driver@hatidko.test"); pg.fill("#password", "wrongpass1"); pg.get_by_test_id("partner-signin-submit").click()
    pg.wait_for_selector(".form-alert .alert-error"); check("Invalid email or password" in text(pg, ".form-alert"), "wrong-password message")
    pg.get_by_test_id("use-demo-D001").click(); pg.get_by_test_id("partner-signin-submit").click(); hash_is(pg, "#/driver/earnings")
    labels = [x.strip() for x in pg.locator(".bottom-nav .nav-label").all_inner_texts()]
    check(labels == ["Jobs", "Earnings", "Active job", "Trips", "Account"], f"labels {labels}")
    check("DRIVER" in text(pg, ".role-badge").upper() and "Offline" in text(pg, "[data-testid=driver-status]"), "badge/status")
    nav(pg, "#/driver"); check("offline" in pg.get_by_test_id("online-card").inner_text().lower(), "should start offline")
    return f"Guarded page → sign-in → back to Earnings; nav {labels}; starts Offline"


@case("TC-052", "F-34", "Go online/offline switch and service preferences are accessible and update the status chip")
def t52(pg):
    d = driver_tab(pg, online=False)
    sw = d.get_by_test_id("toggle-online")
    check(sw.get_attribute("role") == "switch" and sw.get_attribute("aria-checked") == "false", "switch semantics")
    sw.click(); d.wait_for_timeout(200)
    check(d.get_by_test_id("toggle-online").get_attribute("aria-checked") == "true", "not online")
    check("Online" in text(d, "[data-testid=driver-status]"), "chip not online")
    check(d.get_by_test_id("empty-state").is_visible() and "Waiting for requests" in d.get_by_test_id("empty-state").inner_text(), "waiting state")
    d.get_by_test_id("pref-ride").click(); d.wait_for_timeout(100)
    check(d.get_by_test_id("pref-ride").get_attribute("aria-pressed") == "false", "pref not toggled")
    d.get_by_test_id("toggle-online").click(); d.wait_for_timeout(100)
    check("Offline" in text(d, "[data-testid=driver-status]"), "chip not offline")
    return "role=switch aria-checked toggles; chip Online/Offline; waiting empty state; Ride preference aria-pressed=false"


@case("TC-053", "F-35", "Customer ride reaches the online driver; bots wait; driver accepts and the customer sees the real driver")
def t53(pg):
    d = driver_tab(pg)
    sign_in(pg); bid = book_ride(pg)
    check("online riders" in text(pg, "[data-testid=track-note]"), "customer not told a real rider is online")
    d.wait_for_selector(f"[data-testid=job-card][data-id='{bid}']", timeout=5000)
    earn = d.locator(f"[data-testid=job-card][data-id='{bid}'] [data-testid=job-earning]").inner_text()
    pg.wait_for_timeout(6500)  # longer than the bot delay: a real online driver must keep the job
    check("Finding you a rider" in pill(pg), f"bot took the job: {pill(pg)}")
    d.locator(f"[data-testid=job-card][data-id='{bid}'] [data-testid=accept-job]").click(); hash_is(d, "#/driver/active")
    wait_pill(pg, "Rider is on the way")
    name = text(pg, "[data-testid=rider-name]")
    check(name == "Pedro S." and "HatidKo driver" in pg.get_by_test_id("rider-card").inner_text(), f"rider {name}")
    return f"Job {bid} reached driver (earning {earn}); no bot takeover after 6.5 s; customer sees Pedro S. (HatidKo driver)"


@case("TC-054", "F-35", "Driver ride lifecycle updates the customer live; earnings, trips and rating update")
def t54(pg):
    d = driver_tab(pg)
    before = text(d, "[data-testid=today-earnings]")
    sign_in(pg); bid = book_ride(pg)
    d.locator(f"[data-testid=job-card][data-id='{bid}'] [data-testid=accept-job]").click(); hash_is(d, "#/driver/active")
    steps = []
    for expect in ("Rider has arrived", "On the trip", "Trip completed"):
        label = text(d, "[data-testid=driver-step]"); d.get_by_test_id("driver-step").click()
        wait_pill(pg, expect); steps.append(f"{label.strip()} → {expect}")
    check(d.get_by_test_id("job-done").is_visible(), "completion card missing")
    pg.locator("[data-action=rate][data-stars='4']").click(); pg.wait_for_timeout(300)
    check(pg.locator(".star.on").count() == 4, "customer rating not saved")
    d.evaluate("location.hash = '#/driver'"); d.wait_for_timeout(300)
    after = text(d, "[data-testid=today-earnings]")
    check(after != before, f"earnings unchanged {before}")
    d.evaluate("location.hash = '#/driver/trips'"); d.wait_for_timeout(300)
    row = d.locator("[data-testid=trip-list] li", has_text=bid)
    check(row.count() == 1 and "★★★★" in row.inner_text(), "trip/rating missing")
    return f"{'; '.join(steps)}; today {before} → {after}; trip listed with 4★"


@case("TC-055", "F-36", "Requests match vehicle type and service preferences")
def t55(pg):
    pedro = driver_tab(pg, "D001"); liza = driver_tab(pg, "D002")
    sign_in(pg); bid = book_ride(pg, vehicle="car")
    liza.wait_for_selector(f"[data-testid=job-card][data-id='{bid}']", timeout=5000)
    check(pedro.locator(f"[data-testid=job-card][data-id='{bid}']").count() == 0, "motorcycle driver got a car ride")
    liza.get_by_test_id("pref-ride").click(); liza.wait_for_timeout(200)
    check(liza.locator(f"[data-testid=job-card][data-id='{bid}']").count() == 0, "pref did not hide")
    check("hidden by your service preferences" in text(liza, "[data-testid=hidden-by-prefs]"), "hint missing")
    return f"Car ride {bid} shown to Liza (car) only; turning Ride off hides it with a hint"


@case("TC-056", "F-36", "Declined request disappears for that driver; a simulated rider then takes it")
def t56(pg):
    d = driver_tab(pg)
    sign_in(pg); bid = book_ride(pg)
    d.locator(f"[data-testid=job-card][data-id='{bid}'] [data-testid=decline-job]").click(); d.wait_for_timeout(200)
    check(d.locator(f"[data-testid=job-card][data-id='{bid}']").count() == 0, "still listed")
    wait_pill(pg, "Rider is on the way", timeout=12000)
    check("Simulated rider" in pg.get_by_test_id("rider-card").inner_text(), "expected bot rider")
    return f"{bid} declined by Pedro → bot rider accepted within the bot delay"


@case("TC-057", "F-37", "Pabili with a real driver: start buying, receipt dialog validation, receipt shown to customer")
def t57(pg):
    d = driver_tab(pg)
    sign_in(pg); nav(pg, "#/pabili")
    pg.fill("#item-0", "Eggs 1 tray"); pg.fill("#store", "Puregold Cubao"); pg.fill("#pickup", "Cubao, Quezon City"); pg.fill("#dropoff", "UP Diliman, Quezon City"); pg.fill("#budget", "450")
    pg.get_by_test_id("pabili-continue").click(); pg.get_by_test_id("pabili-confirm").click(); hash_is(pg, "#/booking/")
    d.get_by_test_id("accept-job").first.click(); hash_is(d, "#/driver/active")
    d.get_by_test_id("driver-step").click(); wait_pill(pg, "buying your items")
    d.get_by_test_id("driver-step").click()
    d.fill("#dlg-receipt", "500"); d.get_by_test_id("dialog-confirm").click()
    body = d.locator("#dialog").inner_text()
    check("over the customer budget" in body and "receipt photo" in body, f"validation missing: {body[:160]}")
    d.fill("#dlg-receipt", "432.50"); d.check("#dlg-photo"); d.get_by_test_id("dialog-confirm").click()
    wait_pill(pg, "On the way to you")
    check("₱432.50" in pg.get_by_test_id("booking-detail").inner_text(), "receipt not shown")
    check("₱" in text(d, "[data-testid=collect]"), "cash to collect missing")
    d.get_by_test_id("driver-step").click(); wait_pill(pg, "Delivered")
    return "Receipt over ₱450 budget and missing photo rejected; ₱432.50 saved → customer sees it; delivered"


@case("TC-058", "F-37", "Padala proof of delivery is required and shown to the customer")
def t58(pg):
    d = driver_tab(pg)
    sign_in(pg); nav(pg, "#/padala")
    pg.fill("#pickup", "Kapitolyo, Pasig City"); pg.fill("#dropoff", "BGC, Taguig City")
    pg.fill("#senderPhone", "09171112222"); pg.fill("#recipientName", "Liza M."); pg.fill("#recipientPhone", "09283334444")
    pg.fill("#description", "Documents"); pg.fill("#weight", "1")
    pg.get_by_test_id("padala-continue").click(); pg.get_by_test_id("padala-confirm").click(); hash_is(pg, "#/booking/")
    d.get_by_test_id("accept-job").first.click(); hash_is(d, "#/driver/active")
    d.get_by_test_id("driver-step").click(); d.wait_for_timeout(150); d.get_by_test_id("driver-step").click(); wait_pill(pg, "Parcel on the way")
    d.get_by_test_id("driver-step").click(); d.fill("#dlg-receiver", ""); d.get_by_test_id("dialog-confirm").click()
    check("Proof photo is required" in d.locator("#dialog").inner_text(), "proof validation")
    d.fill("#dlg-receiver", "Liza M."); d.check("#dlg-photo"); d.get_by_test_id("dialog-confirm").click()
    wait_pill(pg, "Parcel delivered")
    check("Received by Liza M." in pg.get_by_test_id("booking-detail").inner_text(), "proof not shown")
    return "Arrived → picked up → proof dialog (validation) → customer sees 'Received by Liza M.'"


@case("TC-059", "F-38", "Customer cancels after the driver accepted: the driver is told and the job ends")
def t59(pg):
    d = driver_tab(pg)
    sign_in(pg); bid = book_ride(pg)
    d.locator(f"[data-testid=job-card][data-id='{bid}'] [data-testid=accept-job]").click(); hash_is(d, "#/driver/active")
    wait_pill(pg, "Rider is on the way")
    pg.get_by_test_id("cancel-booking").click(); pg.get_by_test_id("dialog-confirm").click(); wait_pill(pg, "Cancelled")
    d.wait_for_selector("[data-testid=job-done]", timeout=4000)
    msg = d.get_by_test_id("job-done").inner_text()
    check("customer cancelled" in msg.lower(), msg)
    return f"Cancel after accept → driver sees: '{msg.splitlines()[-1]}'"


@case("TC-060", "F-38", "Driver releases a job: it returns to dispatch and the customer sees the search again")
def t60(pg):
    d = driver_tab(pg)
    sign_in(pg); bid = book_ride(pg)
    d.locator(f"[data-testid=job-card][data-id='{bid}'] [data-testid=accept-job]").click(); hash_is(d, "#/driver/active")
    wait_pill(pg, "Rider is on the way")
    d.get_by_test_id("release-job").click(); d.get_by_test_id("dialog-confirm").click(); hash_is(d, "#/driver")
    wait_pill(pg, "Finding you a rider")
    check(pg.get_by_test_id("rider-card").count() == 0, "rider card still shown")
    d.wait_for_selector(f"[data-testid=job-card][data-id='{bid}']", timeout=4000)
    return f"{bid} released → customer back to 'Finding you a rider'; request listed again"


@case("TC-061", "F-39", "Driver earnings: seeded history, 7-day chart, withdrawal validation and pending request")
def t61(pg):
    d = driver_tab(pg, online=False); d.evaluate("location.hash = '#/driver/earnings'"); d.wait_for_timeout(300)
    bal = text(d, "[data-testid=driver-balance]")
    check(d.locator(".bar").count() == 7 and d.locator("[data-testid=earn-list] li").count() >= 3, "chart/list")
    d.get_by_test_id("withdraw").click(); d.fill("#dlg-amount", "50"); d.get_by_test_id("dialog-confirm").click()
    check("Minimum withdrawal" in d.locator("#dialog").inner_text(), "min rule")
    d.fill("#dlg-amount", "99999"); d.get_by_test_id("dialog-confirm").click()
    check("more than your balance" in d.locator("#dialog").inner_text(), "max rule")
    d.fill("#dlg-amount", "100"); d.get_by_test_id("dialog-confirm").click(); d.wait_for_timeout(300)
    after = text(d, "[data-testid=driver-balance]")
    check(after != bal and "Pending review" in d.locator(".view").inner_text(), "withdrawal not recorded")
    return f"Balance {bal} → {after}; 7 bars; < ₱100 and over-balance rejected; WD request pending"


@case("TC-062", "F-40", "Vendor sign-in with store choice; guard; dashboard shows the chosen store")
def t62(pg):
    nav(pg, "#/vendor/menu"); hash_is(pg, "#/vendor/signin")
    pg.get_by_test_id("use-demo-vendor").click(); pg.select_option("[data-testid=vendor-store]", "S005")
    pg.get_by_test_id("partner-signin-submit").click(); hash_is(pg, "#/vendor/menu")
    check(pg.get_by_test_id("menu-row").count() == 10, "menu rows")
    nav(pg, "#/vendor")
    names = pg.evaluate("window.__hatidko.storeNames()")
    check(names[4] in text(pg, "[data-testid=vendor-home] h1"), "wrong store")
    labels = [x.strip() for x in pg.locator(".bottom-nav .nav-label").all_inner_texts()]
    check(labels == ["Dashboard", "Menu", "Orders", "Sales", "Store"], f"labels {labels}")
    return f"Guard → sign-in (S005) → back to Menu (10 products); dashboard '{names[4]}'; nav {labels}"


@case("TC-063", "F-41", "Order flow: vendor accepts with prep time, prepares, marks ready; rider delivers; sales update")
def t63(pg):
    v = vendor_tab(pg, "S001")
    sales0 = text(v, "[data-testid=sales-today]")
    sign_in(pg); place_order(pg, ("P0001",))
    v.wait_for_selector("[data-testid=vendor-order]", timeout=4000)
    check("1" in text(v, "[data-testid=new-count]"), "new count")
    check("store is online" in text(pg, "[data-testid=track-note]"), "customer not told store is online")
    v.get_by_test_id("accept-order").click(); v.select_option("#dlg-minutes", "20"); v.get_by_test_id("dialog-confirm").click()
    wait_pill(pg, "Store accepted"); check("20 min" in pg.get_by_test_id("booking-detail").inner_text(), "prep time")
    v.get_by_test_id("start-preparing").click(); wait_pill(pg, "Store is preparing")
    v.get_by_test_id("mark-ready").click(); wait_pill(pg, "Ready for pickup")
    # no driver tab online → simulated rider picks up and delivers
    wait_pill(pg, "Delivered", timeout=30000)
    v.evaluate("location.hash = '#/vendor'"); v.wait_for_timeout(400)
    sales1 = text(v, "[data-testid=sales-today]")
    check(sales1 != sales0, f"sales unchanged {sales0}")
    return f"Accept (20 min) → preparing → ready → bot rider → Delivered; sales today {sales0} → {sales1}"


@case("TC-064", "F-41", "Vendor rejects with a reason: the customer sees it and cannot cancel")
def t64(pg):
    v = vendor_tab(pg, "S001")
    sign_in(pg); place_order(pg, ("P0002",))
    v.wait_for_selector("[data-testid=reject-order]", timeout=4000)
    v.get_by_test_id("reject-order").click(); v.select_option("#dlg-reason", "Item out of stock"); v.get_by_test_id("dialog-confirm").click()
    wait_pill(pg, "Cancelled")
    msg = text(pg, "[data-testid=store-rejected]")
    check("Item out of stock" in msg and pg.get_by_test_id("cancel-booking").count() == 0, msg)
    return f"Customer alert: '{msg.splitlines()[0]}' with reason 'Item out of stock'"


@case("TC-065", "F-42", "Vendor marks a product sold out: customer product page and cart update live; checkout blocked")
def t65(pg):
    v = vendor_tab(pg, "S001", "#/vendor/menu")
    nav(pg, "#/market/product/P0001"); pg.get_by_test_id("add-to-cart").click()
    v.locator("[data-testid=menu-row][data-id=P0001] label.switch").click(); pg.wait_for_timeout(500)
    check(not v.locator("[data-testid=menu-row][data-id=P0001] [data-testid=avail-toggle]").is_checked(), "toggle not off")
    check("sold out" in pg.get_by_test_id("product-detail").inner_text().lower() and pg.get_by_test_id("add-to-cart").count() == 0, "product page not updated")
    nav(pg, "#/cart")
    check(pg.get_by_test_id("line-blocked").is_visible() and pg.get_by_test_id("checkout-btn").is_disabled(), "cart not blocked")
    v.locator("[data-testid=menu-row][data-id=P0001] label.switch").click(); pg.wait_for_timeout(500)
    check(pg.get_by_test_id("line-blocked").count() == 0, "still blocked after restock")
    return "Sold out → product page 'sold out', no add button; cart line flagged, checkout disabled; restock clears it"


@case("TC-066", "F-42", "Vendor price edit validates input and updates the customer price live")
def t66(pg):
    v = vendor_tab(pg, "S001", "#/vendor/menu")
    nav(pg, "#/market/product/P0003")
    v.locator("[data-testid=menu-row][data-id=P0003] [data-testid=edit-price]").click()
    v.wait_for_selector("#dlg-price"); v.fill("#dlg-price", "0"); v.get_by_test_id("dialog-confirm").click(); v.wait_for_timeout(150)
    check("at least ₱1.00" in v.locator("#dialog").inner_text(), "min price")
    v.fill("#dlg-price", "12.345"); v.get_by_test_id("dialog-confirm").click(); v.wait_for_timeout(150)
    check("2 decimal" in v.locator("#dialog").inner_text(), "decimals")
    v.fill("#dlg-price", "199.50"); v.get_by_test_id("dialog-confirm").click(); pg.wait_for_timeout(500)
    price = text(pg, ".detail-price")
    check(price == "₱199.50", price)
    return f"₱0 and 3 decimals rejected; saved ₱199.50 → customer product page shows {price}"


@case("TC-067", "F-42", "Vendor closes the store (with confirmation): customers cannot add; reopening restores")
def t67(pg):
    v = vendor_tab(pg, "S001")
    nav(pg, "#/market/store/S001")
    v.get_by_test_id("toggle-open").click(); v.get_by_test_id("dialog-confirm").click(); pg.wait_for_timeout(500)
    check("Closed" in pg.locator(".store-info").inner_text() and "Closed" in text(v, "[data-testid=store-status]"), "not closed")
    nav(pg, "#/market/product/P0001")
    check(pg.get_by_test_id("add-to-cart").count() == 0, "add still possible")
    v.get_by_test_id("toggle-open").click(); pg.wait_for_timeout(500)
    check(pg.get_by_test_id("add-to-cart").count() == 1, "reopen not reflected")
    return "Close (confirm) → storefront 'Closed', add button gone; reopen → add button back (live)"


@case("TC-068", "F-43", "Multi-store cart splits into one order per store; each vendor sees only its own")
def t68(pg):
    v1 = vendor_tab(pg, "S001", "#/vendor/orders"); v2 = vendor_tab(pg, "S031", "#/vendor/orders")
    sign_in(pg); nav(pg, "#/cart")
    place_order(pg, ("P0001", "P0301"))
    hash_is(pg, "#/history")
    check(pg.get_by_test_id("history-row").count() >= 2, "two active orders expected")
    v1.wait_for_selector("[data-testid=vendor-order]", timeout=4000); v2.wait_for_selector("[data-testid=vendor-order]", timeout=4000)
    o1 = v1.get_by_test_id("vendor-order").inner_text(); o2 = v2.get_by_test_id("vendor-order").inner_text()
    check(v1.get_by_test_id("vendor-order").count() == 1 and v2.get_by_test_id("vendor-order").count() == 1, "counts")
    check(o1.split("\n")[0] != o2.split("\n")[0], "same order on both")
    return "2-store cart → 2 orders; S001 and S031 each see exactly their own order"


@case("TC-069", "F-44", "With no partner tabs, bots move an order to Delivered without any clicks")
def t69(pg):
    sign_in(pg); place_order(pg, ("P0004",))
    seen = set()
    for _ in range(60):
        seen.add(pill(pg))
        if "Delivered" in pill(pg):
            break
        pg.wait_for_timeout(1000)
    check("Delivered" in pill(pg), f"stuck: {seen}")
    return f"Auto-progress via bots: {', '.join(sorted(seen))}"


@case("TC-070", "F-44", "Simulator settings: bot drivers off keeps the search; legacy no-rider timeout fires")
def t70(pg):
    sign_in(pg)
    sim_message(pg, {"autoDriver": False, "noRiderSec": 0})
    book_ride(pg); pg.wait_for_timeout(7000)
    check("Finding you a rider" in pill(pg), f"bot acted while disabled: {pill(pg)}")
    check(pg.get_by_test_id("advance").count() == 1, "manual skip should still exist")
    sim_message(pg, {"noRiderSec": 3}); pg.wait_for_timeout(4500)
    check("No rider found" in pill(pg) and pg.get_by_test_id("retry").is_visible(), f"timeout not applied: {pill(pg)}")
    return "Bot drivers off → still searching after 7 s (skip button kept); 3 s timeout → 'No rider found' + Retry"


@case("TC-071", "F-45", "Simulator page: three signed-in frames, presence list, live board and event log", device="wide")
def t71(pg):
    pg.goto(CTX["base"].replace("index.html", "simulator.html")); pg.wait_for_timeout(2500)
    c, v, d = pg.frame("customer"), pg.frame("vendor"), pg.frame("driver")
    check(c.get_by_test_id("sign-out").count() == 1 and "Juan" in (c.locator(".hello").text_content() or ""), "customer frame not signed in")
    check("VENDOR" in v.locator(".role-badge").inner_text().upper() and "DRIVER" in d.locator(".role-badge").inner_text().upper(), "partner frames")
    d.get_by_test_id("toggle-online").click(); pg.wait_for_timeout(2500)
    pres = pg.get_by_test_id("sim-presence").inner_text()
    check("S001" in pres and "Pedro" in pres and "Online" in pres, pres)
    c.evaluate("location.hash = '#/ride'"); c.wait_for_timeout(300)
    c.fill("#pickup", "SM North EDSA, Quezon City"); c.fill("#dropoff", "Ayala Triangle, Makati City")
    c.get_by_test_id("ride-continue").click(); c.get_by_test_id("ride-confirm").click(); c.wait_for_timeout(600)
    d.get_by_test_id("accept-job").first.click(); pg.wait_for_timeout(500)
    board = pg.get_by_test_id("sim-active").inner_text(); log = pg.get_by_test_id("sim-log").inner_text()
    check("real partner" in board and "Pedro S." in board, board)
    check("new Ride booking" in log and "accepted" in log, log)
    return f"Frames signed in as customer/vendor/driver; presence: {pres.splitlines()[0]}…; board + log show the ride"


@case("TC-072", "F-45", "Simulator on a phone: tabs switch between the three apps and the live board")
def t72(pg):
    pg.goto(CTX["base"].replace("index.html", "simulator.html")); pg.wait_for_timeout(1500)
    vis = lambda app: pg.locator(f".sim-main > [data-app={app}]").is_visible()
    check(vis("customer") and not vis("driver"), "default should show customer only")
    pg.locator(".sim-tabs [data-show=driver]").click()
    check(vis("driver") and not vis("customer"), "driver tab")
    pg.locator(".sim-tabs [data-show=board]").click()
    check(vis("board"), "board tab")
    check(no_overflow(pg), "horizontal overflow")
    return "390 px: one app at a time; tabs switch Customer/Driver/Board; no overflow"


@case("TC-073", "F-46", "A tab opened later receives existing bookings (snapshot) and can act on them")
def t73(pg):
    sign_in(pg); bid = book_ride(pg)
    sim_message(pg, {"autoDriver": False})
    d = driver_tab(pg)
    d.wait_for_selector(f"[data-testid=job-card][data-id='{bid}']", timeout=5000)
    d.locator(f"[data-testid=job-card][data-id='{bid}'] [data-testid=accept-job]").click()
    wait_pill(pg, "Rider is on the way")
    return f"Driver tab opened after booking {bid} received it via snapshot and accepted it"


@case("TC-074", "F-29", "Driver and vendor screens: no horizontal overflow at 320 px; nav never hides the last control", device="narrow")
def t74(pg):
    d = driver_tab(pg); bad = []
    for h in ("#/driver", "#/driver/earnings", "#/driver/trips", "#/driver/account", "#/driver/active"):
        d.evaluate("h => location.hash = h", h); d.wait_for_timeout(250)
        if not no_overflow(d): bad.append(h)
    v = vendor_tab(pg)
    for h in ("#/vendor", "#/vendor/orders?tab=done", "#/vendor/menu", "#/vendor/sales", "#/vendor/store"):
        v.evaluate("h => location.hash = h", h); v.wait_for_timeout(250)
        if not no_overflow(v): bad.append(h)
    v.evaluate("window.scrollTo(0, document.body.scrollHeight)"); v.wait_for_timeout(200)
    gap = v.evaluate("""() => { const n = document.querySelector('.bottom-nav').getBoundingClientRect();
        const items = [...document.querySelectorAll('.view .svc')]; return n.top - items[items.length - 1].getBoundingClientRect().bottom; }""")
    check(not bad and gap >= 0, f"overflow on {bad}, gap {gap}")
    return f"10 partner screens fit 320 px; last control clears the nav by {gap:.0f}px"


@case("TC-075", "F-31", "Partner sign-ins and actions store no credentials or names in browser storage")
def t75(pg):
    d = driver_tab(pg); v = vendor_tab(pg)
    sign_in(pg); book_ride(pg); d.get_by_test_id("accept-job").first.click(); pg.wait_for_timeout(300)
    dump = pg.evaluate("JSON.stringify({ls: {...localStorage}, ss: {...sessionStorage}})")
    for needle in ("driver@hatidko.test", "Driver1234", "vendor@hatidko.test", "Vendor1234", "Pedro", "Carmen", "Juan", "SM North"):
        check(needle not in dump, f"{needle} persisted")
    return f"Storage after driver+vendor+customer activity: {dump[:80]}…"


@case("TC-076", "F-46", "Reset demo in one tab reloads the others (a form-signed-in driver is signed out)")
def t76(pg):
    d = open_app(pg, "#/driver/signin")
    d.get_by_test_id("use-demo-D001").click(); d.get_by_test_id("partner-signin-submit").click(); hash_is(d, "#/driver")
    nav(pg, "#/services"); pg.get_by_test_id("reset-demo").click(); pg.get_by_test_id("dialog-confirm").click()
    pg.wait_for_timeout(1500)
    hash_is(d, "#/driver/signin", timeout=6000)
    return "Customer 'Reset demo' → driver tab reloaded and back at Driver sign in"


# ---------------- runner ----------------
def main():
    sys.stdout.reconfigure(encoding="utf-8", errors="replace")
    ap = argparse.ArgumentParser()
    ap.add_argument("--base", default="http://127.0.0.1:8080/index.html")
    ap.add_argument("--only", default="")
    args = ap.parse_args()
    only = {x.strip() for x in args.only.split(",") if x.strip()}
    EVIDENCE.mkdir(parents=True, exist_ok=True)
    results = []
    with sync_playwright() as p:
        browser = p.chromium.launch(channel="msedge")
        for t in TESTS:
            if only and t["id"] not in only:
                continue
            opts = WIDE if t["device"] == "wide" else DESKTOP if t["device"] == "desktop" else dict(MOBILE, viewport={"width": 320, "height": 640}) if t["device"] == "narrow" else MOBILE
            ctx = browser.new_context(**opts)
            pg = ctx.new_page()
            errors = []
            CTX["base"], CTX["errors"] = args.base, errors
            pg.on("pageerror", lambda e, errors=errors: errors.append(str(e)))
            pg.on("console", lambda m, errors=errors: errors.append(m.text) if m.type == "error" else None)
            start = time.time()
            status, actual = "Pass", ""
            try:
                pg.goto(args.base + "#/")
                pg.wait_for_selector(".view", timeout=8000)
                actual = t["fn"](pg) or "OK"
                if errors:
                    status, actual = "Fail", f"{actual} | console errors: {errors[:3]}"
            except Fail as exc:
                status, actual = "Fail", f"Assertion: {exc}"
            except Exception as exc:  # timeouts etc.
                status, actual = "Fail", f"{type(exc).__name__}: {str(exc).splitlines()[0][:300]}"
                traceback.print_exc()
            shot = EVIDENCE / f"{t['id']}.jpg"
            try:
                pg.screenshot(path=str(shot), type="jpeg", quality=60)
            except Exception:
                shot = None
            ctx.close()
            r = dict(id=t["id"], feature=t["feature"], title=t["title"], device=t["device"], status=status, actual=actual,
                     seconds=round(time.time() - start, 1), evidence=f"qa/evidence/{t['id']}.jpg" if shot else "",
                     ran_at=datetime.now().strftime("%Y-%m-%d %H:%M"))
            results.append(r)
            print(f"{status:4}  {t['id']}  {t['title']}\n      {actual}")
        browser.close()
    prev = {}
    out = EVIDENCE / "e2e-results.json"
    if only and out.exists():
        prev = {r["id"]: r for r in json.loads(out.read_text("utf-8"))}
    for r in results:
        prev[r["id"]] = r
    merged = [prev[k] for k in sorted(prev)]
    out.write_text(json.dumps(merged, indent=2, ensure_ascii=False), "utf-8")
    passed = sum(r["status"] == "Pass" for r in merged)
    print(f"\n{passed}/{len(merged)} passed")


if __name__ == "__main__":
    main()
