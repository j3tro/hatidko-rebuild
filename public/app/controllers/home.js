import { $ } from '../core/html.js';
import { html } from '../core/html.js';
import { state, update, resetDemo, subscribe } from '../core/store.js';
import { api } from '../core/api.js';
import { go } from '../core/router.js';
import { catalog, getStore } from '../models/catalog.js';
import { qtyOf } from '../models/cart.js';
import { statusLabel, SERVICE_NAMES, myBookings } from '../models/bookings.js';
import { isSignedIn, DEMO_MODE } from '../models/session.js';
import { PHOTOS } from '../data/photos.js';
import { homeView } from '../views/home.js';
import { servicesView, walletView, trackView, profileView, creditsView } from '../views/services.js';
import { statusPill } from '../views/activity.js';
import { readForm, showErrors, toast, confirmDialog, requireAuth } from './ui.js';
import { wireAddButtons } from './market.js';
import { wirePlaceInput, pickLocation, forgetSavedPlaces } from './map-picker.js';
import { lastPosition } from '../core/places.js';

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
      if (!DEMO_MODE) { toast('Reset is only available in the demo environment.', 'info'); return; }
      const ok = await confirmDialog({ title: 'Reset the demo?', body: 'This restores the seeded demo data: bookings, carts, payouts, demo sign-ins and vendor edits are cleared for every open HatidKo app.', confirm: 'Reset demo', danger: true });
      if (ok) {
        const r = await api.post('sim/reset');
        if (!r.ok) { toast(r.error, 'error'); return; }
        resetDemo(); location.hash = '#/'; location.reload();
      }
    }
  });
}

export function mountWallet(root) {
  if (!requireAuth()) return;
  let timer = null;
  const render = (notice) => {
    root.innerHTML = walletView(state.wallet, notice);
    const form = $('#topup-form', root);
    form.addEventListener('submit', async (e) => {
      e.preventDefault();
      const d = readForm(form);
      const amount = Number(d.amount);
      const errors = {};
      if (!(amount >= 50 && amount <= 10000)) errors.amount = 'Enter an amount from ₱50 to ₱10,000.';
      if (!/^\d{13}$/.test(d.reference)) errors.reference = 'The GCash reference number has 13 digits.';
      if (!showErrors(form, errors)) return;
      const res = await api.post('wallet/topup', { amount, reference: d.reference });
      if (!res.ok) { showErrors(form, res.fields || {}); if (!res.fields) toast(res.error, 'error'); return; }
      update((s) => { s.wallet = res.wallet; });
      if (!res.autoApprove) {
        // An admin checks the GCash reference; the balance updates through sync once approved.
        render('Top-up submitted. HatidKo will check the reference and add it to your wallet. You can leave this page.');
        return;
      }
      // Auto-approve is on (admin setting): verified on the server after a short pending state.
      render('Top-up submitted. It will be credited once verified (simulated in 3 seconds).');
      clearTimeout(timer);
      timer = setTimeout(async () => {
        const w = await api.get('wallet');
        if (!w.ok) return;
        update((s) => { s.wallet = w.wallet; });
        if (location.hash.startsWith('#/wallet')) render(`₱${amount.toLocaleString('en-PH')} added to your wallet.`);
      }, 3300);
    });
  };
  root.addEventListener('click', (e) => {
    const t = e.target.closest('[data-action=amount]');
    if (t) { const input = $('#amount', root); input.value = t.dataset.amount; input.focus(); }
  });
  render();
  // Admin approvals arrive through sync: refresh the balance and activity, keep the form as typed.
  let lastWallet = JSON.stringify(state.wallet);
  const unsub = subscribe(() => {
    const w = JSON.stringify(state.wallet);
    if (w === lastWallet) return;
    const before = lastWallet ? JSON.parse(lastWallet) : null;
    lastWallet = w;
    const tmp = document.createElement('div');
    tmp.innerHTML = walletView(state.wallet);
    ['.wallet-card', '[data-wallet-activity]'].forEach((sel) => { const el = $(sel, root); const fresh = $(sel, tmp); if (el && fresh) el.replaceWith(fresh); });
    if (before && state.wallet.balance > before.balance) toast(`Your wallet is now ₱${state.wallet.balance.toLocaleString('en-PH')}.`, 'success');
  });
  return () => { clearTimeout(timer); unsub(); };
}

export function mountTrack(root, { query }) {
  const code = (query.code || '').trim().toUpperCase();
  root.innerHTML = trackView(null, code);
  const form = $('#track-form', root);
  form.addEventListener('submit', (e) => {
    e.preventDefault();
    const c = form.code.value.trim();
    if (!showErrors(form, c ? {} : { code: 'Enter a tracking code.' })) return;
    go('/track', { code: c });
  });
  if (!code) return;
  let alive = true;
  api.get(`track/${encodeURIComponent(code)}`).then((res) => {
    if (!alive) return;
    if (!res.ok) {
      root.innerHTML = trackView('missing', code);
      $('#track-form', root).addEventListener('submit', (e) => { e.preventDefault(); const c = e.target.code.value.trim(); if (c) go('/track', { code: c }); });
      return;
    }
    const b = res.booking;
    const result = document.createElement('section');
    result.className = 'card';
    result.setAttribute('data-testid', 'track-result');
    result.innerHTML = String(html`<div class="card-title-row"><h2 class="card-title">${SERVICE_NAMES[b.service]} · ${b.id}</h2>${statusPill(b)}</div>
      ${b.pickup ? html`<p class="muted">${b.pickup} → ${b.dropoff}</p>` : ''}<p>${statusLabel(b)}</p>`);
    root.append(result);
  });
  return () => { alive = false; };
}

export function mountProfile(root) {
  if (!requireAuth()) return;
  let places = [];
  let unwire = null;
  const render = () => {
    unwire?.();
    root.innerHTML = String(profileView(state.session, places));
    const form = $('#place-form', root);
    // Address suggestions + map pin: saved places with a pin become one-tap pickup/drop-off suggestions.
    let ll = null;
    const pinBtn = document.createElement('button');
    pinBtn.type = 'button'; pinBtn.className = 'btn btn-soft btn-sm'; pinBtn.dataset.action = 'place-pin';
    pinBtn.innerHTML = '<svg class="i" aria-hidden="true"><use href="#i-pin"></use></svg> Set on map';
    form.address.closest('.field').append(pinBtn);
    const note = document.createElement('p'); note.className = 'hint'; note.hidden = true;
    pinBtn.after(note);
    const setLL = (v) => { ll = v; note.hidden = !v; note.textContent = v ? `Pinned at ${v[0].toFixed(5)}, ${v[1].toFixed(5)}` : ''; };
    unwire = wirePlaceInput(form.address, { current: true, onType: () => setLL(null), onPick: (p) => { if (p.error) toast(p.error, 'error'); else { form.address.value = p.address ? `${p.name}, ${p.address}`.slice(0, 190) : p.name; setLL(p.ll); } } });
    pinBtn.addEventListener('click', async () => {
      const r = await pickLocation({ title: 'Pin this place', kind: 'home', initial: ll ? { ll, label: form.address.value } : null, near: lastPosition(), confirm: 'Use this spot' });
      if (r) { form.address.value = r.label; setLL(r.ll); }
    });
    form.addEventListener('submit', async (e) => {
      e.preventDefault();
      const d = readForm(form);
      const errors = {};
      if (!d.label) errors.label = 'Add a label.';
      if (!d.address) errors.address = 'Add an address.';
      if (!showErrors(form, errors)) return;
      const res = await api.post('places', { label: d.label, address: d.address, lat: ll?.[0], lng: ll?.[1] });
      if (!res.ok) { showErrors(form, res.fields || {}); return; }
      forgetSavedPlaces();
      places = res.places; toast(ll ? 'Place saved with its map pin.' : 'Place saved.', 'success'); render();
    });
  };
  root.addEventListener('click', async (e) => {
    const t = e.target.closest('[data-action=del-place]');
    if (!t) return;
    const p = places[Number(t.dataset.i)];
    if (!p) return;
    const res = await api.del(`places/${p.id}`);
    if (res.ok) { forgetSavedPlaces(); places = res.places; toast('Place removed.', 'info'); render(); }
  });
  render();
  api.get('places').then((res) => { if (res.ok) { places = res.places; if (location.hash.startsWith('#/profile')) render(); } });
  return () => unwire?.();
}

export function mountCredits(root) { root.innerHTML = creditsView(PHOTOS); }
