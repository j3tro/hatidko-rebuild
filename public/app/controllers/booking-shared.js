// Shared controller logic for Ride / Pabili / Padala forms.
import { $, $$, escapeHtml } from '../core/html.js';
import { go } from '../core/router.js';
import { createBooking } from '../models/bookings.js';
import { syncNow } from '../core/sync.js';
import { state, subscribe } from '../core/store.js';
import { setLoading, toast, wait, requireAuth } from './ui.js';

export function wireRouteInputs(root, onChange) {
  root.addEventListener('click', (e) => {
    const t = e.target.closest('[data-action]');
    if (!t) return;
    const form = t.closest('form');
    if (t.dataset.action === 'swap') {
      const a = form.pickup.value; form.pickup.value = form.dropoff.value; form.dropoff.value = a; onChange?.();
    }
    if (t.dataset.action === 'quick-place') {
      const target = !form.pickup.value ? form.pickup : form.dropoff;
      target.value = t.dataset.place; onChange?.();
      target.dispatchEvent(new Event('input', { bubbles: true }));
    }
  });
  $$('#pickup,#dropoff', root).forEach((i) => i.addEventListener('input', () => onChange?.()));
}

export function routeErrors(d, { fromMsg = 'Enter a pickup location.', toMsg = 'Enter a destination.' } = {}) {
  const e = {};
  if (!d.pickup) e.pickup = fromMsg;
  if (!d.dropoff) e.dropoff = toMsg;
  if (d.pickup && d.dropoff && d.pickup.toLowerCase() === d.dropoff.toLowerCase()) e.dropoff = 'Pickup and destination must be different.';
  return e;
}

/** Highlight selected radio cards (vehicle, size…) as the user changes them. */
export function wireRadioCards(root, selector = '.vehicle, .size-opt') {
  root.addEventListener('change', (e) => {
    if (e.target.type !== 'radio') return;
    $$(selector, root).forEach((l) => l.classList.toggle('selected', $('input', l)?.checked));
  });
}

/**
 * Confirm a booking with simulated outcomes. Guests are sent to Sign In and
 * returned to `reviewHash` afterwards (the draft is kept in memory).
 */
export async function confirmBooking({ root, service, data, reviewHash, onDone }) {
  if (!requireAuth(reviewHash)) return;
  const btn = $('[data-action=confirm]', root);
  const alert = $('.form-alert', root);
  const outcome = $('[data-testid=demo-outcome]', root)?.value || 'success';
  alert.innerHTML = '';
  setLoading(btn, true, 'Sending request…');
  await wait(300);
  if (outcome === 'network') {
    setLoading(btn, false);
    alert.innerHTML = '<div class="alert alert-error" role="alert"><strong>Request not sent.</strong> We could not reach HatidKo (simulated network error). Your details are saved, so you can try again.</div>';
    btn.textContent = 'Try again';
    return;
  }
  const res = await createBooking(service, data, { simulate: outcome === 'no_rider' ? 'no_rider' : undefined });
  if (!res.ok && res.reason === 'price_changed') {
    // An admin changed the fares after this review was drawn: load them (watchFares redraws the price) and ask again.
    await syncNow();
    setLoading(btn, false);
    alert.innerHTML = `<div class="alert alert-error" role="alert" data-testid="price-changed"><strong>Fares were updated.</strong> ${escapeHtml(res.error)}</div>`;
    btn.textContent = 'Confirm new total';
    return;
  }
  if (!res.ok) {
    setLoading(btn, false);
    const fields = Object.values(res.fields || {});
    alert.innerHTML = `<div class="alert alert-error" role="alert"><strong>Request not sent.</strong> ${escapeHtml(res.error)}${fields.length ? `<ul>${fields.map((f) => `<li>${escapeHtml(f)}</li>`).join('')}</ul>` : ''}</div>`;
    btn.textContent = 'Try again';
    return;
  }
  const booking = res.booking;
  onDone?.();
  toast(booking.status === 'no_rider_found' ? 'No rider accepted in time. You can retry.' : 'Request sent. Searching for a rider.', booking.status === 'no_rider_found' ? 'error' : 'success');
  go(`/booking/${booking.id}`);
}


/**
 * Review screens: redraw the price card (`[data-fare-summary]`) when admins change
 * the fares while the customer is looking at it. `card()` returns its markup.
 */
export function watchFares(root, card) {
  let seen = state.pricingRev;
  return subscribe(() => {
    if (state.pricingRev === seen) return;
    seen = state.pricingRev;
    const el = $('[data-fare-summary]', root);
    if (!el) return;
    el.outerHTML = String(card());
    $('[data-fare-summary]', root)?.classList.add('fare-updated');
  });
}
