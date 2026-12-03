import { $ } from '../core/html.js';
import { html } from '../core/html.js';
import { state, resetDemo } from '../core/store.js';
import { go } from '../core/router.js';
import { catalog, getStore } from '../models/catalog.js';
import { qtyOf } from '../models/cart.js';
import { getBooking, statusLabel, SERVICE_NAMES, myBookings } from '../models/bookings.js';
import { send } from '../core/sync.js';
import { isSignedIn } from '../models/session.js';
import { PHOTOS } from '../data/photos.js';
import { homeView } from '../views/home.js';
import { servicesView, walletView, trackView, profileView, creditsView } from '../views/services.js';
import { statusPill } from '../views/activity.js';
import { readForm, showErrors, toast, confirmDialog, requireAuth } from './ui.js';
import { wireAddButtons } from './market.js';
import { placesDatalist } from '../views/booking-shared.js';

export function mountHome(root) {
  const featured = catalog.stores.filter((s) => s.isOpen).filter((_, i) => i % 5 === 0).slice(0, 8);
  const popular = [...catalog.products].filter((p) => p.available).sort((a, b) => b.sold - a.sold).slice(0, 8);
  root.innerHTML = homeView({
    session: isSignedIn() ? state.session : null, recent: myBookings().slice(0, 3), stores: featured, products: popular, getStore, qtyOf,
  });
  wireAddButtons(root);
}

export function mountServices(root) {
  root.innerHTML = servicesView();
  root.addEventListener('click', async (e) => {
    const t = e.target.closest('[data-action]');
    if (!t) return;
    if (t.dataset.action === 'concept') toast(`${t.dataset.name} is a demo concept and is not bookable yet.`, 'info');
    if (t.dataset.action === 'reset') {
      const ok = await confirmDialog({ title: 'Reset the demo?', body: 'This clears the cart, bookings and sign-in, then reloads every open HatidKo tab (customer, driver, vendor, simulator).', confirm: 'Reset demo', danger: true });
      if (ok) { send('reset'); resetDemo(); location.hash = '#/'; location.reload(); }
    }
  });
}

export function mountWallet(root) {
  if (!requireAuth()) return;
  const render = (notice) => {
    root.innerHTML = walletView(state.wallet, notice);
    const form = $('#topup-form', root);
    form.addEventListener('submit', (e) => {
      e.preventDefault();
      const d = readForm(form);
      const amount = Number(d.amount);
      const errors = {};
      if (!(amount >= 50 && amount <= 10000)) errors.amount = 'Enter an amount from ₱50 to ₱10,000.';
      if (!/^\d{13}$/.test(d.reference)) errors.reference = 'The GCash reference number has 13 digits.';
      if (!showErrors(form, errors)) return;
      // Demo assumption: top-ups are verified (auto-approved here after a pending state).
      state.wallet.logs.unshift({ amount, at: Date.now(), status: 'Pending verification' });
      render('Top-up submitted. It will be credited once verified (simulated in 3 seconds).');
      setTimeout(() => {
        const log = state.wallet.logs.find((l) => l.status === 'Pending verification');
        if (!log) return;
        log.status = 'Approved'; state.wallet.balance += log.amount;
        if (location.hash.startsWith('#/wallet')) render(`₱${log.amount.toLocaleString('en-PH')} added to your wallet.`);
      }, 3000);
    });
  };
  root.addEventListener('click', (e) => {
    const t = e.target.closest('[data-action=amount]');
    if (t) { const input = $('#amount', root); input.value = t.dataset.amount; input.focus(); }
  });
  render();
}

export function mountTrack(root, { query }) {
  const code = (query.code || '').trim().toUpperCase();
  const b = code ? getBooking(code) : null;
  root.innerHTML = trackView(code && !b ? 'missing' : null, code);
  if (b) {
    const result = document.createElement('section');
    result.className = 'card';
    result.setAttribute('data-testid', 'track-result');
    result.innerHTML = String(html`<div class="card-title-row"><h2 class="card-title">${SERVICE_NAMES[b.service]} · ${b.id}</h2>${statusPill(b)}</div>
      <p class="muted">${b.pickup || ''} → ${b.dropoff || ''}</p><p>${statusLabel(b)}</p>`);
    root.append(result);
  }
  const form = $('#track-form', root);
  form.addEventListener('submit', (e) => {
    e.preventDefault();
    const c = form.code.value.trim();
    if (!showErrors(form, c ? {} : { code: 'Enter a tracking code.' })) return;
    go('/track', { code: c });
  });
}

const places = [
  { label: 'Home', address: 'Tandang Sora, Quezon City' },
  { label: 'Work', address: 'Ayala Triangle, Makati City' },
];

export function mountProfile(root) {
  if (!requireAuth()) return;
  const render = () => {
    root.innerHTML = String(profileView(state.session, places)) + String(placesDatalist());
    const form = $('#place-form', root);
    form.addEventListener('submit', (e) => {
      e.preventDefault();
      const d = readForm(form);
      const errors = {};
      if (!d.label) errors.label = 'Add a label.';
      if (!d.address) errors.address = 'Add an address.';
      if (!showErrors(form, errors)) return;
      places.push({ label: d.label, address: d.address });
      toast('Place saved.', 'success'); render();
    });
  };
  root.addEventListener('click', (e) => {
    const t = e.target.closest('[data-action=del-place]');
    if (t) { places.splice(Number(t.dataset.i), 1); toast('Place removed.', 'info'); render(); }
  });
  render();
}

export function mountCredits(root) { root.innerHTML = creditsView(PHOTOS); }
