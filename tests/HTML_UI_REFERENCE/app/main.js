// App bootstrap: one codebase, three apps (customer, driver, vendor).
// Shell (top bar + sticky bottom nav), routing, cross-tab sync and simulator.
import { $, html } from './core/html.js';
import { route, match, parseHash, go, currentHash } from './core/router.js';
import { state, subscribe, update, resetDemo } from './core/store.js';
import { send, on, setPresence } from './core/sync.js';
import { topBar, bottomNav, partnerTopBar, DRIVER_NAV, VENDOR_NAV } from './views/components.js';
import { cartCount } from './models/cart.js';
import { signOut, demoSignIn, role } from './models/session.js';
import { seedHistory, getBooking } from './models/bookings.js';
import { driverPresence, incomingJobs } from './models/driver.js';
import { myStore, storeOrders, ORDER_TABS } from './models/vendor.js';
import { startSimulator } from './models/simulator.js';
import { toast, wireImageFallbacks } from './controllers/ui.js';
import { mountSignIn, mountSignUp, mountPartnerSignIn } from './controllers/auth.js';
import { mountHome, mountServices, mountWallet, mountTrack, mountProfile, mountCredits } from './controllers/home.js';
import { mountRide } from './controllers/ride.js';
import { mountPabili } from './controllers/pabili.js';
import { mountPadala } from './controllers/padala.js';
import { mountHistory, mountBooking } from './controllers/activity.js';
import { mountMarket, mountProduct, mountStore, mountCart, mountCheckout } from './controllers/market.js';
import { mountDriverHome, mountDriverActive, mountDriverEarnings, mountDriverTrips, mountDriverAccount } from './controllers/driver.js';
import { mountVendorHome, mountVendorOrders, mountVendorMenu, mountVendorSales, mountVendorStore } from './controllers/vendor.js';

/* ---------- customer app ---------- */
route('/', mountHome, { title: 'Home' });
route('/signin', mountSignIn, { title: 'Sign In', chrome: 'auth' });
route('/signup', mountSignUp, { title: 'Sign Up', chrome: 'auth' });
route('/ride', mountRide, { title: 'Ride', nav: 'ride' });
route('/pabili', mountPabili, { title: 'Pabili', nav: 'pabili' });
route('/padala', mountPadala, { title: 'Padala', nav: 'padala' });
route('/services', mountServices, { title: 'Other Services', nav: 'services' });
route('/wallet', mountWallet, { title: 'Wallet', nav: 'services' });
route('/track', mountTrack, { title: 'Track a delivery', nav: 'services' });
route('/profile', mountProfile, { title: 'Profile', nav: 'services' });
route('/credits', mountCredits, { title: 'Photo credits', nav: 'services' });
route('/history', mountHistory, { title: 'My Activity', nav: 'services' });
route('/booking/:id', mountBooking, { title: 'Booking', nav: 'booking' });
route('/market', mountMarket, { title: 'Marketplace', nav: 'market' });
route('/market/product/:id', mountProduct, { title: 'Product', nav: 'market', catalogLive: true });
route('/market/store/:id', mountStore, { title: 'Store', nav: 'market', catalogLive: true });
route('/cart', mountCart, { title: 'Cart', nav: 'market', catalogLive: true });
route('/checkout', mountCheckout, { title: 'Checkout', nav: 'market' });

/* ---------- driver app ---------- */
route('/driver/signin', mountPartnerSignIn('driver'), { title: 'Driver sign in', app: 'driver', chrome: 'auth' });
route('/driver', mountDriverHome, { title: 'Driver · Jobs', app: 'driver', nav: 'd-home' });
route('/driver/active', mountDriverActive, { title: 'Driver · Active job', app: 'driver', nav: 'd-active' });
route('/driver/earnings', mountDriverEarnings, { title: 'Driver · Earnings', app: 'driver', nav: 'd-earn' });
route('/driver/trips', mountDriverTrips, { title: 'Driver · Trips', app: 'driver', nav: 'd-trips' });
route('/driver/account', mountDriverAccount, { title: 'Driver · Account', app: 'driver', nav: 'd-account' });

/* ---------- vendor app ---------- */
route('/vendor/signin', mountPartnerSignIn('vendor'), { title: 'Vendor sign in', app: 'vendor', chrome: 'auth' });
route('/vendor', mountVendorHome, { title: 'Vendor · Dashboard', app: 'vendor', nav: 'v-home' });
route('/vendor/orders', mountVendorOrders, { title: 'Vendor · Orders', app: 'vendor', nav: 'v-orders' });
route('/vendor/menu', mountVendorMenu, { title: 'Vendor · Menu', app: 'vendor', nav: 'v-menu' });
route('/vendor/sales', mountVendorSales, { title: 'Vendor · Sales', app: 'vendor', nav: 'v-sales' });
route('/vendor/store', mountVendorStore, { title: 'Vendor · Store', app: 'vendor', nav: 'v-store' });

const topEl = $('#topbar');
const navEl = $('#bottom-nav');
const mainEl = $('#main');
let cleanup = null;
let current = { app: 'customer', nav: '', meta: {} };
let firstRender = true;

function partnerStatus(app) {
  if (app === 'driver') {
    const on = state.driver.online;
    return html`<span class="live-chip ${on ? 'on' : ''}" data-testid="driver-status">${on ? 'Online' : 'Offline'}</span>`;
  }
  const s = myStore();
  return s ? html`<span class="live-chip ${s.isOpen ? 'on' : ''}" data-testid="store-status">${s.isOpen ? 'Open' : 'Closed'}</span>` : '';
}

function renderChrome() {
  const { app } = current;
  if (app === 'customer') {
    topEl.innerHTML = topBar({
      signedIn: role() === 'customer', firstName: state.session?.firstName,
      cartCount: cartCount(), next: currentHash().startsWith('#/sign') ? '#/' : currentHash(),
    });
    return;
  }
  const signedIn = role() === app;
  const badge = !signedIn ? 0 : app === 'driver' ? incomingJobs().length : storeOrders(myStore().id).filter(ORDER_TABS.new).length;
  topEl.innerHTML = partnerTopBar({ app, signedIn, firstName: state.session?.firstName, status: signedIn ? partnerStatus(app) : '', badge });
}

function renderNav() {
  const { app, nav, meta } = current;
  navEl.hidden = app !== 'customer' && (meta.chrome === 'auth' || role() !== app);
  navEl.setAttribute('aria-label', app === 'driver' ? 'Driver app' : app === 'vendor' ? 'Vendor app' : 'Services');
  navEl.innerHTML = bottomNav(nav, app === 'driver' ? DRIVER_NAV : app === 'vendor' ? VENDOR_NAV : undefined);
}

function onRoute() {
  const { path, query } = parseHash();
  const r = match(path);
  if (!r) { go('/', null, { replace: true }); return; }
  if (typeof cleanup === 'function') cleanup();
  cleanup = null;

  let nav = r.meta.nav || '';
  if (nav === 'booking') {
    const b = getBooking(r.params.id);
    nav = b ? ({ ride: 'ride', pabili: 'pabili', padala: 'padala', order: 'market' }[b.service]) : 'services';
  }
  current = { app: r.meta.app || 'customer', nav, meta: r.meta };
  document.body.dataset.app = current.app;
  document.body.dataset.route = current.app === 'customer' ? (path.split('/')[1] || 'home') : `${current.app}-${path.split('/')[2] || 'home'}`;
  renderNav();
  renderChrome();

  // fresh container per route so page listeners never pile up
  const view = document.createElement('div');
  view.className = 'view';
  mainEl.replaceChildren(view);
  cleanup = r.handler(view, { params: r.params, query }) || null;
  wireImageFallbacks(view);

  document.title = `${r.meta.title} · HatidKo`;
  if (!query.focus && !query.keepScroll) window.scrollTo({ top: 0 });
  if (!firstRender) {
    const h1 = view.querySelector('h1');
    if (h1 && !query.focus) { h1.tabIndex = -1; h1.focus({ preventScroll: true }); }
  }
  firstRender = false;
}

document.addEventListener('click', (e) => {
  const t = e.target.closest('[data-action]');
  if (!t) return;
  if (t.dataset.action === 'sign-out') {
    const app = current.app;
    signOut();
    toast('You have been signed out.', 'info');
    go(app === 'customer' ? '/' : `/${app}/signin`);
  }
  if (t.dataset.action === 'back') {
    if (history.length > 1) history.back(); else go('/market');
  }
});

/* ---------- state → chrome, presence, live catalog ---------- */
let lastPresence = '';
let lastCatalogRev = state.catalogRev;
subscribe(() => {
  renderChrome();
  if (current.app !== 'customer') renderNav();
  const p = role() === 'driver' ? driverPresence() : role() === 'vendor' ? { role: 'vendor', storeId: state.session.storeId } : null;
  const key = JSON.stringify(p);
  if (key !== lastPresence) { lastPresence = key; setPresence(p); }
  // Vendor edits from another tab: refresh product, store and cart pages in place.
  if (state.catalogRev !== lastCatalogRev) {
    lastCatalogRev = state.catalogRev;
    if (current.meta.catalogLive) { const y = window.scrollY; onRoute(); window.scrollTo({ top: y }); }
  }
});

/* ---------- cross-tab reset (Other Services → Reset demo, simulator) ---------- */
on('reset', () => { resetDemo(); location.reload(); });

seedHistory();

// Simulator / deep links: ?demo=customer|driver|vendor[&driver=D002][&store=S005][&online=1]
const params = new URLSearchParams(location.search);
const demo = params.get('demo');
if (demo && !state.session) {
  demoSignIn(demo, { driverId: params.get('driver'), storeId: params.get('store') });
  if (demo === 'driver' && params.get('online') === '1') update((s) => { s.driver.online = true; });
}

window.addEventListener('hashchange', onRoute);
onRoute();
send('hello'); // ask other open tabs for their bookings, catalog edits and simulator settings
startSimulator();

// Exposed for automated QA (read-only helpers).
import('./models/catalog.js').then((m) => {
  window.__hatidko = Object.freeze({
    catalogReport: m.catalogReport,
    storeNames: () => m.catalog.stores.map((s) => s.name),
    bookings: () => state.bookings.map((b) => ({ id: b.id, service: b.service, status: b.status, driver: b.driver?.name || null, bot: Boolean(b.driver?.bot), storeId: b.storeId || null })),
  });
});
