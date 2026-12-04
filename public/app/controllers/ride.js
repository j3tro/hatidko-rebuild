import { $, $$ } from '../core/html.js';
import { go } from '../core/router.js';
import { peso } from '../core/format.js';
import { VEHICLES, rideFare, rideVehicles } from '../models/pricing.js';
import { isSignedIn } from '../models/session.js';
import { rideFormView, rideReviewView, rideFareCard } from '../views/ride.js';
import { readForm, showErrors, setLoading } from './ui.js';
import { routeErrors, wireRadioCards, confirmBooking, watchFares } from './booking-shared.js';
import { wireTripMap, previewTrip } from './trip-map.js';

const blank = () => ({ pickup: '', dropoff: '', pickupLL: null, dropoffLL: null, route: null, vehicle: 'motorcycle', passengers: 1, payment: 'cash', notes: '' });
let draft = blank();

export function mountRide(root, { query }) {
  if (query.step === 'review' && draft.pickup && draft.dropoff && draft.route) return review(root);
  root.innerHTML = rideFormView(draft, draft.route);
  const form = $('#ride-form', root);

  const refreshFares = (r) => {
    rideVehicles().forEach((v) => { $(`[data-testid=fare-${v.code}]`, root).textContent = r ? peso(rideFare(v.code, r.km).total) : '—'; });
    $('#fare-hint', root).textContent = r ? `Sample fare for ${r.km} km ${r.source === 'osrm' ? 'by road' : '(estimated)'}. Final fare may vary.` : 'Set pickup and destination to see sample fares.';
  };
  const trip = wireTripMap(root, draft, { service: 'ride', labels: { pickup: 'Pickup', dropoff: 'Destination' }, onRoute: refreshFares, nearby: true });
  wireRadioCards(root);

  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    const d = readForm(form);
    d.passengers = Number(d.passengers);
    const btn = $('[data-testid=ride-continue]', root);
    setLoading(btn, true, 'Checking route…');
    const errors = { ...routeErrors(d), ...(await trip.ensurePoints()) };
    setLoading(btn, false);
    if (!errors.pickup && !errors.dropoff && !draft.route) errors.dropoff = 'We could not calculate this route. Check the pins and try again.';
    const v = rideVehicles().find((x) => x.code === d.vehicle);
    if (!v) errors.vehicle = 'Choose a ride option.';
    if (v && d.passengers > v.seats) errors.passengers = `This vehicle type supports up to ${v.seats} passenger${v.seats === 1 ? '' : 's'}.`;
    if (!showErrors(form, errors)) return;
    Object.assign(draft, d);
    go('/ride', { step: 'review' });
  });
  return trip.cleanup;
}

function review(root) {
  const route = draft.route;
  root.innerHTML = rideReviewView(draft, route, isSignedIn());
  const stop = previewTrip(root, draft, 'ride');
  const stopFares = watchFares(root, () => rideFareCard(draft, route));
  $('[data-action=confirm]', root).addEventListener('click', () => {
    const fare = rideFare(draft.vehicle, route.km);
    confirmBooking({
      root, service: 'ride', reviewHash: '#/ride?step=review',
      data: { pickup: draft.pickup, dropoff: draft.dropoff, pickupLL: draft.pickupLL, dropoffLL: draft.dropoffLL, vehicle: draft.vehicle, passengers: draft.passengers, payment: draft.payment, notes: draft.notes, km: route.km, minutes: route.minutes, total: fare.total },
      onDone: () => { draft = blank(); },
    });
  });
  return () => { stopFares(); stop.then((f) => f()); };
}

export const resetRideDraft = () => { draft = blank(); };
// exported for tests
export const _vehicleCards = (root) => $$('.vehicle', root);
