import { $ } from '../core/html.js';
import { readImageFile } from '../core/image.js';
import { go } from '../core/router.js';
import { padalaCharges, padalaVehicles, PADALA } from '../models/pricing.js';
import { isSignedIn, isMobile } from '../models/session.js';
import { state } from '../core/store.js';
import { padalaFormView, padalaReviewView, padalaFareCard, parcelPhotoBox } from '../views/padala.js';
import { readForm, showErrors, setLoading } from './ui.js';
import { routeErrors, wireRadioCards, confirmBooking, watchFares } from './booking-shared.js';
import { wireTripMap, previewTrip } from './trip-map.js';

const blank = () => ({
  pickup: '', dropoff: '', pickupLL: null, dropoffLL: null, route: null, senderName: '', senderPhone: '', recipientName: '', recipientPhone: '', recipientNotes: '',
  description: '', size: 'small', weight: '', fragile: false, vehicle: 'motorcycle', payment: 'cash', photoName: '', photoUrl: '',
});
let draft = blank();

export function mountPadala(root, { query }) {
  if (query.step === 'review' && draft.dropoff && draft.route) return review(root);
  if (state.session && !draft.senderName) draft.senderName = `${state.session.firstName} ${state.session.lastName}`;
  root.innerHTML = padalaFormView(draft);
  const form = $('#padala-form', root);
  const trip = wireTripMap(root, draft, { service: 'padala', labels: { pickup: 'Pickup', dropoff: 'Delivery address' } });
  wireRadioCards(root);
  wirePhoto(root);

  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    const d = readForm(form);
    const btn = $('[data-testid=padala-continue]', root);
    setLoading(btn, true, 'Checking route…');
    const errors = { ...routeErrors(d, { fromMsg: 'Enter the pickup address.', toMsg: 'Enter the delivery address.' }), ...(await trip.ensurePoints()) };
    setLoading(btn, false);
    if (!errors.pickup && !errors.dropoff && !draft.route) errors.dropoff = 'We could not calculate this route. Check the pins and try again.';
    if (!d.senderName) errors.senderName = 'Enter the sender name.';
    if (!isMobile(d.senderPhone)) errors.senderPhone = 'Enter a valid PH mobile number (09XXXXXXXXX).';
    if (!d.recipientName) errors.recipientName = 'Recipient name and mobile number are required.';
    if (!isMobile(d.recipientPhone)) errors.recipientPhone = 'Enter a valid PH mobile number (09XXXXXXXXX).';
    if (!d.description) errors.description = 'Please describe what you are sending.';
    const w = Number(d.weight);
    if (!(w > 0)) errors.weight = 'Please enter the package weight.';
    else if (w > PADALA.maxKg) errors.weight = `Padala parcels can weigh up to ${PADALA.maxKg} kg.`;
    if (!padalaVehicles().some((v) => v.code === d.vehicle)) errors.vehicle = 'Choose a vehicle for your parcel.';
    if (!showErrors(form, errors)) return;
    Object.assign(draft, d, { weight: w });
    go('/padala', { step: 'review' });
  });
  return trip.cleanup;
}

/** Parcel photo: choose a file or take one with the rear camera; kept in the draft. */
function wirePhoto(root) {
  const box = $('[data-photo-box]', root);
  const errEl = $('#photo-err', root);
  const draw = (busy) => { box.innerHTML = String(parcelPhotoBox(draft, { busy })); };
  const showErr = (msg) => { errEl.textContent = msg || ''; errEl.hidden = !msg; };
  root.addEventListener('click', (e) => {
    const t = e.target.closest('[data-action^=photo-]');
    if (!t) return;
    if (t.dataset.action === 'photo-file') $('#photo-file', root).click();
    if (t.dataset.action === 'photo-camera') $('#photo-camera', root).click();
    if (t.dataset.action === 'photo-remove') {
      Object.assign(draft, { photoUrl: '', photoName: '' });
      showErr('');
      draw();
    }
  });
  root.addEventListener('change', async (e) => {
    if (e.target.id !== 'photo-file' && e.target.id !== 'photo-camera') return;
    const file = e.target.files[0];
    e.target.value = '';
    if (!file) return;
    showErr('');
    draw(true);
    try {
      draft.photoUrl = await readImageFile(file, { max: 1280, quality: 0.8 });
      draft.photoName = e.target.id === 'photo-camera' ? 'Taken with camera' : file.name;
    } catch (err) {
      showErr(err.message);
    }
    draw();
  });
}

function review(root) {
  const route = draft.route;
  root.innerHTML = padalaReviewView(draft, route, isSignedIn());
  const stop = previewTrip(root, draft, 'padala');
  const stopFares = watchFares(root, () => padalaFareCard(draft, route));
  $('[data-action=confirm]', root).addEventListener('click', () => {
    const c = padalaCharges(draft.vehicle, route.km, draft.size, draft.weight, draft.fragile);
    confirmBooking({
      root, service: 'padala', reviewHash: '#/padala?step=review',
      data: {
        pickup: draft.pickup, dropoff: draft.dropoff, pickupLL: draft.pickupLL, dropoffLL: draft.dropoffLL, vehicle: draft.vehicle, payment: draft.payment, km: route.km, minutes: route.minutes,
        parcel: { description: draft.description, size: draft.size, weight: draft.weight, fragile: draft.fragile },
        sender: { name: draft.senderName }, recipient: { name: draft.recipientName }, senderPhone: draft.senderPhone, recipientPhone: draft.recipientPhone, notes: draft.recipientNotes, charges: c, total: c.total,
      },
      onDone: () => { draft = blank(); },
    });
  });
  return () => { stopFares(); stop.then((f) => f()); };
}

export const resetPadalaDraft = () => { draft = blank(); };
