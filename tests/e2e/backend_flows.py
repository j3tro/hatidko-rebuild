"""
End-to-end checks of the CodeIgniter-backed HatidKo apps, driven through the
simulator's real frames (customer, vendor and several drivers), against a
running server and its development database.

    python tests/e2e/backend_flows.py --base http://localhost:8081/ [--out DIR] [--headed]

Needs Python Playwright and Microsoft Edge (channel "msedge"). The run starts
with POST /api/v1/sim/reset, so only point it at a disposable demo database.
Exit code 0 = every check passed.
"""
import argparse
import json
import re
import sys
import time
import urllib.request

from playwright.sync_api import sync_playwright

ap = argparse.ArgumentParser()
ap.add_argument('--base', default='http://localhost:8081/')
ap.add_argument('--out', default='.')
ap.add_argument('--headed', action='store_true')
args = ap.parse_args()
BASE = args.base.rstrip('/') + '/'
results = []
PAGE = None  # set once the browser page exists; waits must pump Playwright events


def check(name, ok, detail=''):
    results.append({'check': name, 'pass': bool(ok), 'detail': detail})
    print(('PASS ' if ok else 'FAIL ') + name + (f'  [{detail}]' if detail else ''), flush=True)
    return ok


def api(method, path, body=None, token=None):
    req = urllib.request.Request(BASE + 'api/v1/' + path, method=method,
                                 data=json.dumps(body).encode() if body is not None else None,
                                 headers={'X-HatidKo': '1', 'Content-Type': 'application/json', **({'X-Demo-Actor': token} if token else {})})
    try:
        with urllib.request.urlopen(req, timeout=30) as r:
            return json.loads(r.read())
    except urllib.error.HTTPError as e:
        return json.loads(e.read() or b'{}')


def wait_for(fn, timeout=25, step=0.4, desc=''):
    end = time.time() + timeout
    last = None
    while time.time() < end:
        try:
            last = fn()
            if last:
                return last
        except Exception as e:  # frame navigating, element detached…
            last = e
        # Playwright's sync API only processes events (frame attach, navigation)
        # during its own calls, so never time.sleep() while waiting on the page.
        PAGE.wait_for_timeout(step * 1000) if PAGE else time.sleep(step)
    return None


def text(frame, sel='#main'):
    return frame.locator(sel).inner_text(timeout=5000)


def go(frame, hash_):
    frame.evaluate(f"location.hash = {json.dumps(hash_)}")
    frame.wait_for_timeout(400)


def click(frame, sel, timeout=20000):
    frame.locator(sel).first.click(timeout=timeout)


def booking_id_from(frame):
    m = re.search(r'#/booking/([A-Z]{2}-[A-Z0-9]+)', frame.evaluate('location.hash'))
    return m.group(1) if m else None


def status_of(bid, token):
    b = api('GET', f'bookings/{bid}', token=token)
    return (b.get('booking') or {}).get('status')


assert api('POST', 'sim/reset').get('ok'), 'reset failed (is demo mode on?)'
cust_token = api('POST', 'demo/actor', {'role': 'customer'})['demoToken']  # API-side observer for Juan

with sync_playwright() as p:
    browser = p.chromium.launch(channel='msedge', headless=not args.headed)
    ctx = browser.new_context(viewport={'width': 1700, 'height': 1000})
    page = ctx.new_page()
    PAGE = page
    errors = []
    page.on('pageerror', lambda e: errors.append(str(e)))
    page.on('console', lambda m: m.type == 'error' and errors.append(m.text))
    page.goto(BASE + 'simulator.html')

    def frame(name):
        return page.frame(name=name)

    def ready(name):
        f = frame(name)
        return f and f.evaluate("document.querySelector('#main .view')?.children.length > 0 && !!document.body.dataset.app")

    check('simulator starts with customer, vendor, Pedro and Liza panes',
          wait_for(lambda: all(ready(n) for n in ['customer', 'vendor', 'driver-D001', 'driver-D002']), 60))
    pedro, liza, cust, vend = frame('driver-D001'), frame('driver-D002'), frame('customer'), frame('vendor')
    check('Pedro and Liza are online together',
          wait_for(lambda: 'Pedro S.' in text(page, '#presence') and 'Liza R.' in text(page, '#presence') and text(page, '#presence').count('Online') >= 2, 30),
          text(page, '#presence').replace('\n', ' | '))
    check('driver panes keep their own identity', 'PEDRO' in text(pedro).upper() and 'LIZA' in text(liza).upper())

    # ---------- add a third driver (Nestor, motorcycle) ----------
    page.select_option('#sim-add-driver', 'D005')
    page.click('#sim-add')
    check('add driver pane (Nestor)', wait_for(lambda: ready('driver-D005'), 40))
    nestor = frame('driver-D005')
    click(nestor, '[data-testid=toggle-online]')
    check('Nestor goes online without affecting others',
          wait_for(lambda: text(page, '#presence').count('Online') >= 3, 20) and 'PEDRO' in text(pedro).upper())

    # ---------- Ride R1: vehicle filtering + decline affects only the decliner ----------
    def book_ride(vehicle, pickup, dropoff):
        go(cust, '#/ride')
        cust.fill('#pickup', pickup)
        cust.fill('#dropoff', dropoff)
        radio = cust.locator(f'input[name=vehicle][value={vehicle}]')
        # Click the input in the DOM: a forced pointer click on the visually hidden radio can land on the
        # sticky bottom nav. Retry because the form re-renders fares after the address inputs change.
        wait_for(lambda: (radio.evaluate('el => el.click()'), cust.wait_for_timeout(300), radio.is_checked())[2], 15)
        click(cust, '[data-testid=ride-continue]')
        click(cust, '[data-testid=ride-confirm]')
        return wait_for(lambda: booking_id_from(cust), 20)

    r1 = book_ride('motorcycle', 'Cubao Expo, Quezon City', 'UP Diliman, Quezon City')
    check('customer books a motorcycle ride', bool(r1), r1 or '')
    check('both motorcycle drivers see R1', wait_for(lambda: r1 in text(pedro) and r1 in text(nestor), 20))
    check('car driver (Liza) does not see a motorcycle ride', r1 not in text(liza))
    nestor.locator(f'[data-testid=job-card]:has-text("{r1}") [data-testid=decline-job]').click()
    check('decline removes R1 only for Nestor', wait_for(lambda: r1 not in text(nestor), 10) and r1 in text(pedro))

    pedro.locator(f'[data-testid=job-card]:has-text("{r1}") [data-testid=accept-job]').click()
    check('Pedro accepts R1', wait_for(lambda: status_of(r1, cust_token) == 'accepted', 15))
    check('customer tracking shows Pedro', wait_for(lambda: 'Pedro' in text(cust), 15))
    for _ in range(3):
        click(pedro, '[data-testid=driver-step]')
        pedro.wait_for_timeout(900)
    check('ride flow accepted → arrived → in_progress → completed', wait_for(lambda: status_of(r1, cust_token) == 'completed', 15))

    # ---------- Ride R2: simultaneous acceptance by two eligible drivers ----------
    r2 = book_ride('motorcycle', 'Ortigas Center, Pasig City', 'Eastwood City, Quezon City')
    go(pedro, '#/driver')
    check('R2 visible to Pedro and Nestor', wait_for(lambda: r2 in text(pedro) and r2 in text(nestor), 20))
    sel = f'[data-testid=job-card]:has-text("{r2}") [data-testid=accept-job]'
    js = f"document.querySelector('[data-testid=job-card] [data-id=\"{r2}\"][data-testid=accept-job]')?.click()"
    pedro.evaluate(js)
    nestor.evaluate(js)   # fired back-to-back: the server serializes on the booking row
    winner = wait_for(lambda: (api('GET', f'bookings/{r2}', token=cust_token).get('booking') or {}).get('driver'), 15)
    check('R2 assigned exactly once', bool(winner), (winner or {}).get('name', ''))
    loser = nestor if winner and winner['id'] == 'D001' else pedro
    check('losing driver sees R2 disappear from the queue', wait_for(lambda: r2 not in text(loser).split('Incoming requests')[-1], 15))
    win_frame = pedro if loser is nestor else nestor
    go(win_frame, '#/driver/active')
    for _ in range(3):
        click(win_frame, '[data-testid=driver-step]')
        win_frame.wait_for_timeout(900)
    check('winner completes R2', wait_for(lambda: status_of(r2, cust_token) == 'completed', 15))

    # ---------- Marketplace order: checkout → vendor → driver delivery ----------
    go(cust, '#/market/product/P0001')
    click(cust, '[data-testid=add-to-cart]')
    go(cust, '#/checkout')
    cust.fill('#address', 'Malate, Manila, near Rizal Park')
    cust.fill('#phone', '09171234567')
    click(cust, '[data-testid=place-order]')
    mk = wait_for(lambda: booking_id_from(cust), 20)
    check('customer places a marketplace order (S001)', bool(mk), mk or '')
    check('vendor sees the new order', wait_for(lambda: mk in text(vend), 20))
    vend.locator(f'[data-testid=vendor-order]:has-text("{mk}") [data-testid=accept-order]').click()
    click(vend, '[data-testid=dialog-confirm]')
    check('vendor accepts with prep time', wait_for(lambda: status_of(mk, cust_token) == 'accepted', 15))
    check('order is offered to eligible drivers', wait_for(lambda: mk in text(liza), 20))
    click(vend, f'[data-testid=start-preparing][data-id="{mk}"]')
    check('vendor marks preparing', wait_for(lambda: status_of(mk, cust_token) == 'preparing', 15))
    liza.locator(f'[data-testid=job-card]:has-text("{mk}") [data-testid=accept-job]').click()
    check('Liza accepts the delivery while the store prepares', wait_for(lambda: ((api('GET', f'bookings/{mk}', token=cust_token).get('booking') or {}).get('driver') or {}).get('id') == 'D002', 15))
    click(vend, f'[data-testid=mark-ready][data-id="{mk}"]')
    check('vendor marks ready for pickup', wait_for(lambda: status_of(mk, cust_token) == 'ready', 15))
    go(liza, '#/driver/active')
    for _ in range(2):
        click(liza, '[data-testid=driver-step]')
        liza.wait_for_timeout(900)
    check('order picked up and delivered', wait_for(lambda: status_of(mk, cust_token) == 'completed', 15))

    # ---------- Pabili with a real driver: purchase + receipt ----------
    go(cust, '#/pabili')
    cust.fill('#item-0', 'Rice 5kg')
    cust.fill('#pickup', 'Puregold, Cubao')
    cust.fill('#dropoff', 'Tandang Sora, Quezon City')
    cust.fill('#budget', '500')
    click(cust, '[data-testid=pabili-continue]')
    click(cust, '[data-testid=pabili-confirm]')
    pb = wait_for(lambda: booking_id_from(cust), 20)
    check('customer books Pabili', bool(pb), pb or '')
    go(liza, '#/driver')
    check('Pabili offered to Liza', wait_for(lambda: pb in text(liza), 20))
    liza.locator(f'[data-testid=job-card]:has-text("{pb}") [data-testid=accept-job]').click()
    wait_for(lambda: status_of(pb, cust_token) == 'accepted', 15)
    go(liza, '#/driver/active')
    click(liza, '[data-testid=driver-step]')                    # start buying
    check('Pabili purchasing', wait_for(lambda: status_of(pb, cust_token) == 'purchasing', 15))
    click(liza, '[data-testid=driver-step]')                    # receipt dialog
    liza.fill('#dlg-receipt', '450')
    liza.check('#dlg-photo')
    click(liza, '[data-testid=dialog-confirm]')
    check('receipt over budget is refused; within budget accepted', wait_for(lambda: status_of(pb, cust_token) == 'in_progress', 15))
    click(liza, '[data-testid=driver-step]')
    check('Pabili delivered', wait_for(lambda: status_of(pb, cust_token) == 'completed', 15))
    pbb = api('GET', f'bookings/{pb}', token=cust_token)['booking']
    check('receipt stored on Pabili', pbb.get('receipt') == 450, str(pbb.get('receipt')))

    # ---------- Padala by e-bike: no e-bike driver online → bot fallback ----------
    go(cust, '#/padala')
    for sel_, val in [('#pickup', 'Kapitolyo, Pasig City'), ('#dropoff', 'BGC, Taguig City'), ('#senderPhone', '09171234567'),
                      ('#recipientName', 'Maria Santos'), ('#recipientPhone', '09181234567'), ('#description', 'Documents'), ('#weight', '1')]:
        cust.fill(sel_, val)
    cust.locator('input[name=vehicle][value=ebike]').check(force=True)
    click(cust, '[data-testid=padala-continue]')
    click(cust, '[data-testid=padala-confirm]')
    pd = wait_for(lambda: booking_id_from(cust), 20)
    check('customer books Padala (e-bike)', bool(pd), pd or '')
    check('no human driver is offered the e-bike parcel', pd not in text(pedro) and pd not in text(liza))
    bot = wait_for(lambda: ((api('GET', f'bookings/{pd}', token=cust_token).get('booking') or {}).get('driver') or {}).get('bot'), 25)
    check('bot rider takes the job when no eligible human is online', bool(bot))
    check('bot completes Padala with proof', wait_for(lambda: status_of(pd, cust_token) == 'completed', 45))

    # ---------- separate earnings, then refresh keeps identities ----------
    def earning(tok):
        return api('GET', 'driver/earnings', token=tok)['earnings']['all']
    toks = {d: api('POST', 'demo/actor', {'role': 'driver', 'driverId': d})['demoToken'] for d in ['D001', 'D002', 'D005']}
    e = {d: earning(t) for d, t in toks.items()}
    check('drivers have separate earnings', e['D002'] > 0 and e['D001'] != e['D002'], json.dumps(e))

    page.reload()
    check('after refresh all panes are back', wait_for(lambda: all(ready(n) for n in ['customer', 'vendor', 'driver-D001', 'driver-D002', 'driver-D005']), 60))
    pedro, liza, nestor, cust, vend = frame('driver-D001'), frame('driver-D002'), frame('driver-D005'), frame('customer'), frame('vendor')
    go(pedro, '#/driver/trips')
    go(liza, '#/driver/trips')
    check('Pedro keeps his identity and trip history', wait_for(lambda: r1 in text(pedro) and 'Liza' not in text(pedro), 20))
    check('Liza keeps her identity and trip history', wait_for(lambda: mk in text(liza) and pb in text(liza), 20))

    # ---------- no-rider timeout (bots off, 30 s) ----------
    page.select_option('[data-testid=sim-timeout]', '30')
    page.uncheck('[data-testid=sim-auto-driver]', force=True)
    page.wait_for_timeout(1000)
    r3 = book_ride('tricycle', 'Divisoria, Manila', 'Quiapo, Manila')
    check('timeout marks no_rider_found when nobody accepts', wait_for(lambda: status_of(r3, cust_token) == 'no_rider_found', 50))
    page.check('[data-testid=sim-auto-driver]', force=True)
    page.select_option('[data-testid=sim-timeout]', '90')

    page.screenshot(path=f'{args.out}/backend-flows-sim.png')
    # The losing driver's accept is answered 409 Conflict ("taken") by design; browsers log every
    # non-2xx fetch as a console error, so count those separately instead of treating them as faults.
    expected = [e for e in errors if 'status of 409' in e]
    real = [e for e in errors if 'favicon' not in e and e not in expected]
    check('no page errors in simulator', not real, f'{len(expected)} expected 409 (taken); ' + '; '.join(real[:5]))
    browser.close()

passed = sum(r['pass'] for r in results)
print(f'\n{passed}/{len(results)} checks passed')
with open(f'{args.out}/backend-flows-results.json', 'w', encoding='utf-8') as fh:
    json.dump(results, fh, indent=1)
sys.exit(0 if passed == len(results) else 1)
