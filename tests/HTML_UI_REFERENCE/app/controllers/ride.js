import { $, $$ } from '../core/html.js';
import { go } from '../core/router.js';
import { peso } from '../core/format.js';
import { VEHICLES, simulateRoute, rideFare } from '../models/pricing.js';
import { isSignedIn } from '../models/session.js';
import { rideFormView, rideReviewView } from '../views/ride.js';
import { readForm, showErrors } from './ui.js';
import { wireRouteInputs, routeErrors, wireRadioCards, confirmBooking } from './booking-shared.js';

const blank = () => ({ pickup: '', dropoff: '', vehicle: 'motorcycle', passengers: 1, payment: 'cash', notes: '' });
let draft = blank();

export function mountRide(root, { query }) {
  if (query.step === 'review' && draft.pickup && draft.dropoff) return review(root);
  const route = draft.pickup && draft.dropoff ? simulateRoute(draft.pickup, draft.dropoff) : null;
  root.innerHTML = rideFormView(draft, route);
  const form = $('#ride-form', root);

  const refreshFares = () => {
    const p = form.pickup.value.trim(); const d = form.dropoff.value.trim();
    const r = p && d && p.toLowerCase() !== d.toLowerCase() ? simulateRoute(p, d) : null;
    VEHICLES.forEach((v) => { $(`[data-testid=fare-${v.code}]`, root).textContent = r ? peso(rideFare(v.code, r.km).total) : '—'; });
    $('#fare-hint', root).textContent = r ? `Sample fare for ${r.km} km. Final fare may vary.` : 'Enter pickup and destination to see sample fares.';
  };
  wireRouteInputs(root, refreshFares);
  wireRadioCards(root);

  form.addEventListener('submit', (e) => {
    e.preventDefault();
    const d = readForm(form);
    d.passengers = Number(d.passengers);
    const errors = routeErrors(d);
    const v = VEHICLES.find((x) => x.code === d.vehicle);
    if (v && d.passengers > v.seats) errors.passengers = `This vehicle type supports up to ${v.seats} passenger${v.seats === 1 ? '' : 's'}.`;
    if (!showErrors(form, errors)) return;
    draft = { ...draft, ...d };
    go('/ride', { step: 'review' });
  });
}

function review(root) {
  const route = simulateRoute(draft.pickup, draft.dropoff);
  root.innerHTML = rideReviewView(draft, route, isSignedIn());
  $('[data-action=confirm]', root).addEventListener('click', () => {
    const fare = rideFare(draft.vehicle, route.km);
    confirmBooking({
      root, service: 'ride', reviewHash: '#/ride?step=review',
      data: { pickup: draft.pickup, dropoff: draft.dropoff, vehicle: draft.vehicle, passengers: draft.passengers, payment: draft.payment, notes: draft.notes, km: route.km, minutes: route.minutes, total: fare.total },
      onDone: () => { draft = blank(); },
    });
  });
}

export const resetRideDraft = () => { draft = blank(); };
// exported for tests
export const _vehicleCards = (root) => $$('.vehicle', root);
