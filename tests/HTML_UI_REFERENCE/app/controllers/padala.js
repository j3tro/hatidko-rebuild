import { $ } from '../core/html.js';
import { go } from '../core/router.js';
import { simulateRoute, padalaCharges } from '../models/pricing.js';
import { isSignedIn, isMobile } from '../models/session.js';
import { state } from '../core/store.js';
import { padalaFormView, padalaReviewView } from '../views/padala.js';
import { readForm, showErrors } from './ui.js';
import { wireRouteInputs, routeErrors, wireRadioCards, confirmBooking } from './booking-shared.js';

const blank = () => ({
  pickup: '', dropoff: '', senderName: '', senderPhone: '', recipientName: '', recipientPhone: '', recipientNotes: '',
  description: '', size: 'small', weight: '', fragile: false, vehicle: 'motorcycle', payment: 'cash', photoName: '',
});
let draft = blank();

const PHOTO_TYPES = ['image/jpeg', 'image/png', 'image/webp'];

export function mountPadala(root, { query }) {
  if (query.step === 'review' && draft.dropoff) return review(root);
  if (state.session && !draft.senderName) draft.senderName = `${state.session.firstName} ${state.session.lastName}`;
  root.innerHTML = padalaFormView(draft);
  const form = $('#padala-form', root);
  wireRouteInputs(root);
  wireRadioCards(root);

  form.addEventListener('submit', (e) => {
    e.preventDefault();
    const d = readForm(form);
    const errors = routeErrors(d, { fromMsg: 'Enter the pickup address.', toMsg: 'Enter the delivery address.' });
    if (!d.senderName) errors.senderName = 'Enter the sender name.';
    if (!isMobile(d.senderPhone)) errors.senderPhone = 'Enter a valid PH mobile number (09XXXXXXXXX).';
    if (!d.recipientName) errors.recipientName = 'Recipient name and mobile number are required.';
    if (!isMobile(d.recipientPhone)) errors.recipientPhone = 'Enter a valid PH mobile number (09XXXXXXXXX).';
    if (!d.description) errors.description = 'Please describe what you are sending.';
    const w = Number(d.weight);
    if (!(w > 0)) errors.weight = 'Please enter the package weight.';
    else if (w > 20) errors.weight = 'Padala parcels can weigh up to 20 kg.';
    const file = form.photo.files[0];
    if (file && !PHOTO_TYPES.includes(file.type)) errors.photo = 'Package photo must be JPG, PNG, or WebP.';
    else if (file && file.size > 5 * 1024 * 1024) errors.photo = 'Package photo must be 5 MB or smaller.';
    if (!showErrors(form, errors)) return;
    draft = { ...draft, ...d, weight: w, photoName: file ? file.name : '' };
    delete draft.photo;
    go('/padala', { step: 'review' });
  });
}

function review(root) {
  const route = simulateRoute(draft.pickup, draft.dropoff);
  root.innerHTML = padalaReviewView(draft, route, isSignedIn());
  $('[data-action=confirm]', root).addEventListener('click', () => {
    const c = padalaCharges(draft.vehicle, route.km, draft.size, draft.weight, draft.fragile);
    confirmBooking({
      root, service: 'padala', reviewHash: '#/padala?step=review',
      data: {
        pickup: draft.pickup, dropoff: draft.dropoff, vehicle: draft.vehicle, payment: draft.payment, km: route.km, minutes: route.minutes,
        parcel: { description: draft.description, size: draft.size, weight: draft.weight, fragile: draft.fragile },
        sender: { name: draft.senderName }, recipient: { name: draft.recipientName }, notes: draft.recipientNotes, charges: c, total: c.total,
      },
      onDone: () => { draft = blank(); },
    });
  });
}

export const resetPadalaDraft = () => { draft = blank(); };
