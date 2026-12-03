// App bootstrap: shell (top bar + sticky bottom nav), routing and global actions.
import { $ } from './core/html.js';
import { route, match, parseHash, go, currentHash } from './core/router.js';
import { state, subscribe } from './core/store.js';
import { topBar, bottomNav } from './views/components.js';
import { cartCount } from './models/cart.js';
import { signOut } from './models/session.js';
import { seedHistory, getBooking } from './models/bookings.js';
import { toast, wireImageFallbacks } from './controllers/ui.js';
import { mountSignIn, mountSignUp } from './controllers/auth.js';
import { mountHome, mountServices, mountWallet, mountTrack, mountProfile, mountCredits } from './controllers/home.js';
import { mountRide } from './controllers/ride.js';
import { mountPabili } from './controllers/pabili.js';
import { mountPadala } from './controllers/padala.js';
import { mountHistory, mountBooking } from './controllers/activity.js';
import { mountMarket, mountProduct, mountStore, mountCart, mountCheckout } from './controllers/market.js';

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
route('/market/product/:id', mountProduct, { title: 'Product', nav: 'market' });
route('/market/store/:id', mountStore, { title: 'Store', nav: 'market' });
route('/cart', mountCart, { title: 'Cart', nav: 'market' });
route('/checkout', mountCheckout, { title: 'Checkout', nav: 'market' });

const topEl = $('#topbar');
const navEl = $('#bottom-nav');
const mainEl = $('#main');
let cleanup = null;
let activeNav = '';
let firstRender = true;

function renderChrome() {
  topEl.innerHTML = topBar({
    signedIn: Boolean(state.session), firstName: state.session?.firstName,
    cartCount: cartCount(), next: currentHash().startsWith('#/sign') ? '#/' : currentHash(),
  });
}

function renderNav(key) {
  activeNav = key;
  navEl.innerHTML = bottomNav(key);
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
  renderNav(nav);
  renderChrome();
  document.body.dataset.route = path.split('/')[1] || 'home';

  // fresh container per route so page listeners never pile up
  const view = document.createElement('div');
  view.className = 'view';
  mainEl.replaceChildren(view);
  cleanup = r.handler(view, { params: r.params, query }) || null;
  wireImageFallbacks(view);

  document.title = `${r.meta.title} · HatidKo`;
  if (!query.focus) window.scrollTo({ top: 0 });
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
    signOut();
    toast('You have been signed out.', 'info');
    go('/');
  }
  if (t.dataset.action === 'back') {
    if (history.length > 1) history.back(); else go('/market');
  }
});

// Keep the cart badge and auth buttons in sync with state changes.
subscribe(() => { renderChrome(); if (activeNav) navEl.querySelector('[aria-current]') || renderNav(activeNav); });

seedHistory();
window.addEventListener('hashchange', onRoute);
onRoute();

// Exposed for automated QA (read-only helpers).
import('./models/catalog.js').then((m) => {
  window.__hatidko = Object.freeze({ catalogReport: m.catalogReport, storeNames: () => m.catalog.stores.map((s) => s.name) });
});
