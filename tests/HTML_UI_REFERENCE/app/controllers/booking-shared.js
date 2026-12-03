// Shared controller logic for Ride / Pabili / Padala forms.
import { $, $$ } from '../core/html.js';
import { go } from '../core/router.js';
import { createBooking, markNoRider } from '../models/bookings.js';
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
  await wait(700);
  if (outcome === 'network') {
    setLoading(btn, false);
    alert.innerHTML = '<div class="alert alert-error" role="alert"><strong>Request not sent.</strong> We could not reach HatidKo (simulated network error). Your details are saved, so you can try again.</div>';
    btn.textContent = 'Try again';
    return;
  }
  const booking = createBooking(service, data);
  if (outcome === 'no_rider') markNoRider(booking.id);
  onDone?.();
  toast(outcome === 'no_rider' ? 'No rider accepted in time. You can retry.' : 'Request sent. Searching for a rider.', outcome === 'no_rider' ? 'error' : 'success');
  go(`/booking/${booking.id}`);
}
