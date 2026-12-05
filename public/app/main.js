// App bootstrap: one codebase, three apps (customer, driver, vendor).
// Shell (top bar + sticky bottom nav), routing, and live sync with the
// CodeIgniter backend (sessions, bookings and catalog come from the database).
import { $, html } from './core/html.js';
import { route, match, parseHash, go, currentHash } from './core/router.js';
import { state, subscribe } from './core/store.js';
import { syncNow, startSync } from './core/sync.js';
import { DEMO_CONTEXT, demoToken, demoSignedOut } from './core/api.js';
import { topBar, bottomNav, sideNav, partnerTopBar, DRIVER_NAV, VENDOR_NAV } from './views/components.js';
import { cartCount } from './models/cart.js';
import { signOut, demoSignIn, role, DEMO_MODE } from './models/session.js';
import { getBooking } from './models/bookings.js';
import { incomingJobs, setOnline } from './models/driver.js';
import { myStore, storeOrders, ORDER_TABS } from './models/vendor.js';
import { toast, wireImageFallbacks } from './controllers/ui.js';
import { mountSignIn, mountSignUp, mountPartnerSignIn, mountVendorSignUp } from './controllers/auth.js';
import { mountHome, mountServices, mountWallet, mountTrack, mountProfile, mountCredits } from './controllers/home.js';
import { mountRide } from './controllers/ride.js';
import { mountPabili } from './controllers/pabili.js';
import { mountPadala } from './controllers/padala.js';
import { mountHistory, mountBooking } from './controllers/activity.js';
import { mountMarket, mountProduct, mountStore, mountCart, mountCheckout, mountStoreMap } from './controllers/market.js';
import { mountDriverHome, mountDriverActive, mountDriverEarnings, mountDriverTrips, mountDriverAccount } from './controllers/driver.js';
import { mountDriverNav } from './controllers/driver-nav.js';
import { mountVendorHome, mountVendorOrders, mountVendorMenu, mountVendorProduct, mountVendorSales, mountVendorStore, mountVendorLocation, mountVendorNewStore, mountVendorStoreEdit } from './controllers/vendor.js';
import { initDriverGps } from './core/driver-gps.js';
import { initComms, primeComms } from './core/comms.js';
import { mountChat } from './controllers/chat.js';
import { initCalls, endAnyCall } from './controllers/call.js';
import { mountAdminSignIn, mountAdminHome, mountAdminAccounts, mountAdminAccount, mountAdminNewAccount, mountAdminTopups, mountAdminRoles, mountAdminRole, mountAdminSettings, mountAdminPricing } from './controllers/admin.js';
import { ADMIN_NAV } from './views/admin.js';
import { mountAdminMap } from './controllers/admin-map.js';
import { mountAdminProducts, mountAdminProduct } from './controllers/admin-products.js';
import { mountAdminStores, mountAdminNewStore, mountAdminStore, mountAdminStoreEdit, mountAdminStoreLocation, mountAdminStoreProduct } from './controllers/admin-stores.js';
import { pendingTotal, can } from './models/admin.js';
import { mountAdminSimulator } from './controllers/admin-simulator.js';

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
route('/market/map', mountStoreMap, { title: 'Stores near you', nav: 'market' });
route('/market/product/:id', mountProduct, { title: 'Product', nav: 'market', catalogLive: true });
route('/market/store/:id', mountStore, { title: 'Store', nav: 'market', catalogLive: true });
route('/cart', mountCart, { title: 'Cart', nav: 'market', catalogLive: true });
route('/checkout', mountCheckout, { title: 'Checkout', nav: 'market' });
route('/chat/:id', mountChat('customer'), { title: 'Chat', nav: 'booking' });

/* ---------- driver app ---------- */
route('/driver/signin', mountPartnerSignIn('driver'), { title: 'Driver sign in', app: 'driver', chrome: 'auth' });
route('/driver', mountDriverHome, { title: 'Driver · Jobs', app: 'driver', nav: 'd-home' });
route('/driver/active', mountDriverActive, { title: 'Driver · Active job', app: 'driver', nav: 'd-active' });
route('/driver/map/:id', mountDriverNav, { title: 'Driver · Navigation', app: 'driver', nav: 'd-active' });
route('/driver/earnings', mountDriverEarnings, { title: 'Driver · Earnings', app: 'driver', nav: 'd-earn' });
route('/driver/trips', mountDriverTrips, { title: 'Driver · Trips', app: 'driver', nav: 'd-trips' });
route('/driver/account', mountDriverAccount, { title: 'Driver · Account', app: 'driver', nav: 'd-account' });
route('/driver/chat/:id', mountChat('driver'), { title: 'Driver · Chat', app: 'driver', nav: 'd-active' });

/* ---------- vendor app ---------- */
route('/vendor/signin', mountPartnerSignIn('vendor'), { title: 'Vendor sign in', app: 'vendor', chrome: 'auth' });
route('/vendor/signup', mountVendorSignUp, { title: 'Vendor sign up', app: 'vendor', chrome: 'auth' });
route('/vendor', mountVendorHome, { title: 'Vendor · Dashboard', app: 'vendor', nav: 'v-home' });
route('/vendor/orders', mountVendorOrders, { title: 'Vendor · Orders', app: 'vendor', nav: 'v-orders' });
route('/vendor/menu', mountVendorMenu, { title: 'Vendor · Menu', app: 'vendor', nav: 'v-menu' });
route('/vendor/menu/new', mountVendorProduct, { title: 'Vendor · Add product', app: 'vendor', nav: 'v-menu' });
route('/vendor/menu/:id/edit', mountVendorProduct, { title: 'Vendor · Edit product', app: 'vendor', nav: 'v-menu' });
route('/vendor/sales', mountVendorSales, { title: 'Vendor · Sales', app: 'vendor', nav: 'v-sales' });
route('/vendor/store', mountVendorStore, { title: 'Vendor · Store', app: 'vendor', nav: 'v-store' });
route('/vendor/store/edit', mountVendorStoreEdit, { title: 'Vendor · Edit store', app: 'vendor', nav: 'v-store' });
route('/vendor/store/new', mountVendorNewStore, { title: 'Vendor · Create store', app: 'vendor', nav: 'v-store' });
route('/vendor/store/location', mountVendorLocation, { title: 'Vendor · Store location', app: 'vendor', nav: 'v-store' });
route('/vendor/chat/:id', mountChat('vendor'), { title: 'Vendor · Chat', app: 'vendor', nav: 'v-orders' });

/* ---------- admin console ---------- */
route('/admin/signin', mountAdminSignIn, { title: 'Admin sign in', app: 'admin', chrome: 'auth' });
route('/admin', mountAdminHome, { title: 'Admin · Dashboard', app: 'admin', nav: 'a-home' });
route('/admin/accounts', mountAdminAccounts, { title: 'Admin · Accounts', app: 'admin', nav: 'a-accounts' });
route('/admin/accounts/new', mountAdminNewAccount, { title: 'Admin · New account', app: 'admin', nav: 'a-accounts' });
route('/admin/accounts/:id', mountAdminAccount, { title: 'Admin · Account', app: 'admin', nav: 'a-accounts' });
route('/admin/topups', mountAdminTopups, { title: 'Admin · Top-ups', app: 'admin', nav: 'a-topups' });
route('/admin/roles', mountAdminRoles, { title: 'Admin · Roles', app: 'admin', nav: 'a-roles' });
route('/admin/roles/:key', mountAdminRole, { title: 'Admin · Role', app: 'admin', nav: 'a-roles' });
route('/admin/settings', mountAdminSettings, { title: 'Admin · Settings', app: 'admin', nav: 'a-settings' });
route('/admin/pricing', mountAdminPricing, { title: 'Admin · Pricing & fares', app: 'admin', nav: 'a-pricing' });
route('/admin/products', mountAdminProducts, { title: 'Admin · Products', app: 'admin', nav: 'a-stores' });
route('/admin/products/:id', mountAdminProduct, { title: 'Admin · Product', app: 'admin', nav: 'a-stores' });
route('/admin/stores', mountAdminStores, { title: 'Admin · Stores', app: 'admin', nav: 'a-stores' });
route('/admin/stores/new', mountAdminNewStore, { title: 'Admin · New store', app: 'admin', nav: 'a-stores' });
route('/admin/stores/:id', mountAdminStore, { title: 'Admin · Store', app: 'admin', nav: 'a-stores' });
route('/admin/stores/:id/edit', mountAdminStoreEdit, { title: 'Admin · Edit store', app: 'admin', nav: 'a-stores' });
route('/admin/stores/:id/location', mountAdminStoreLocation, { title: 'Admin · Store location', app: 'admin', nav: 'a-stores' });
route('/admin/stores/:id/products/new', mountAdminStoreProduct, { title: 'Admin · Add product', app: 'admin', nav: 'a-stores' });
route('/admin/stores/:id/products/:pid', mountAdminStoreProduct, { title: 'Admin · Edit product', app: 'admin', nav: 'a-stores' });
route('/admin/simulator', mountAdminSimulator, { title: 'Admin · Simulator', app: 'admin', nav: 'a-sim' });
route('/admin/map', mountAdminMap, { title: 'Admin · Service area & places', app: 'admin', nav: 'a-map' });

const topEl = $('#topbar');
const navEl = $('#bottom-nav');
const mainEl = $('#main');
let cleanup = null;
let current = { app: 'customer', nav: '', meta: {} };
let firstRender = true;

function partnerStatus(app) {
  if (app === 'admin') return html`<span class="live-chip on" data-testid="admin-role">${state.session?.roleLabel || 'Admin'}</span>`;
  if (app === 'driver') {
    const on = state.driver.online;
    return html`<span class="live-chip ${on ? 'on' : ''}" data-testid="driver-status">${on ? 'Online' : 'Offline'}</span>`;
  }
  const s = myStore();
  return s ? html`<span class="live-chip ${s.isOpen ? 'on' : ''}" data-testid="store-status">${s.isOpen ? 'Open' : 'Closed'}</span>` : '';
}

/** Replace an element's markup only when it changed (keeps focus during live updates). */
const lastHtml = new WeakMap();
function setHtml(el, markup) {
  const next = String(markup);
  if (lastHtml.get(el) === next) return;
  lastHtml.set(el, next);
  el.innerHTML = next;
}

function renderChrome() {
  const { app } = current;
  if (app === 'customer') {
    setHtml(topEl, topBar({
      signedIn: role() === 'customer', firstName: state.session?.firstName,
      cartCount: cartCount(), next: currentHash().startsWith('#/sign') ? '#/' : currentHash(),
    }));
    return;
  }
  const signedIn = role() === app;
  const badge = !signedIn ? 0 : app === 'driver' ? incomingJobs().length : app === 'admin' ? pendingTotal() : storeOrders(myStore()?.id).filter(ORDER_TABS.new).length;
  setHtml(topEl, partnerTopBar({ app, signedIn, firstName: state.session?.firstName, status: signedIn ? partnerStatus(app) : '', badge, sideOpen: document.body.classList.contains('side-open') }));
}

function renderNav() {
  const { app, nav, meta } = current;
  navEl.hidden = app !== 'customer' && (meta.chrome === 'auth' || role() !== app);
  navEl.setAttribute('aria-label', app === 'driver' ? 'Driver app' : app === 'vendor' ? 'Vendor app' : app === 'admin' ? 'Admin console' : 'Services');
  const side = app === 'admin';
  navEl.classList.toggle('admin-side', side);
  document.body.classList.toggle('has-side', side && !navEl.hidden);
  if (!side || navEl.hidden) setSide(false);
  setHtml(navEl, side
    ? sideNav(nav, ADMIN_NAV.filter((n) => !n.perm || can(n.perm)), { 'a-topups': pendingTotal() })
    : bottomNav(nav, app === 'driver' ? DRIVER_NAV : app === 'vendor' ? VENDOR_NAV : undefined));
}

/* Admin sidebar as a slide-in menu on narrow screens. */
const scrim = document.createElement('div');
scrim.className = 'side-scrim';
scrim.dataset.action = 'close-side';
document.body.append(scrim);
function setSide(open, { focus = false } = {}) {
  if (document.body.classList.contains('side-open') === open) return;
  document.body.classList.toggle('side-open', open);
  renderChrome(); // the menu button's aria-expanded
  if (open && focus) ($('a.active', navEl) || $('a', navEl))?.focus();
  if (!open && focus) $('.side-toggle', topEl)?.focus();
}
document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape' && document.body.classList.contains('side-open')) setSide(false, { focus: true });
});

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
  setSide(false);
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

document.addEventListener('click', async (e) => {
  const t = e.target.closest('[data-action]');
  if (!t) return;
  if (t.dataset.action === 'sign-out') {
    const app = current.app;
    endAnyCall();
    await signOut();
    toast('You have been signed out.', 'info');
    go(app === 'customer' ? '/' : `/${app}/signin`);
  }
  if (t.dataset.action === 'toggle-side') setSide(!document.body.classList.contains('side-open'), { focus: true });
  if (t.dataset.action === 'close-side') setSide(false, { focus: true });
  if (t.dataset.action === 'back') {
    if (history.length > 1) history.back(); else go('/market');
  }
});

/* ---------- state → chrome, live catalog, session changes ---------- */
let lastCatalogRev = state.catalogRev;
let lastRole = role();
subscribe(() => {
  renderChrome();
  if (current.app !== 'customer') renderNav();
  // Vendor edits from any app: refresh product, store and cart pages in place.
  if (state.catalogRev !== lastCatalogRev) {
    lastCatalogRev = state.catalogRev;
    if (current.meta.catalogLive) { const y = window.scrollY; onRoute(); window.scrollTo({ top: y }); }
  }
  // Signed out elsewhere (or the demo was reset): re-run the route guard.
  if (role() !== lastRole) { const was = lastRole; lastRole = role(); if (was && !lastRole) onRoute(); }
});

// Simulator / deep links: ?demo=customer|driver|vendor[&driver=D002][&store=S005][&online=1][&pane=id]
// Each demo context gets its own server-side demo identity (demo mode only).
const params = new URLSearchParams(location.search);
const demo = params.get('demo');
await syncNow();
if (DEMO_MODE && demo && DEMO_CONTEXT && !demoSignedOut() && (!demoToken() || !state.session)) {
  if (await demoSignIn(demo, { driverId: params.get('driver'), storeId: params.get('store') })) {
    await syncNow();
    if (demo === 'driver' && params.get('online') === '1' && !state.driver.online) { await setOnline(true); }
  }
}

window.addEventListener('hashchange', onRoute);
onRoute();
window.hkBootDone?.(); // fade out the loading screen in index.html
startSync();
initDriverGps(); // reports the driver's GPS while online or on a job (no-op for other roles)
// Chat badges + "new message" alerts, and voice calls (LiveKit) on every screen.
primeComms();
initComms((bookingId, count) => {
  const who = state.session?.role === 'customer' ? 'your rider or store' : state.session?.role === 'driver' ? 'your customer' : 'a customer';
  toast(`New message from ${who} (${bookingId}).${count > 1 ? ` ${count} unread.` : ''} Open the chat to reply.`, 'info');
  try { if (navigator.userActivation?.hasBeenActive !== false) navigator.vibrate?.(120); } catch { /* unsupported */ }
});
initCalls();

// Exposed for automated QA (read-only helpers).
import('./models/catalog.js').then((m) => {
  window.__hatidko = Object.freeze({
    catalogReport: m.catalogReport,
    storeNames: () => m.catalog.stores.map((s) => s.name),
    bookings: () => state.bookings.map((b) => ({ id: b.id, service: b.service, status: b.status, driver: b.driver?.name || null, bot: Boolean(b.driver?.bot), storeId: b.storeId || null })),
  });
});
