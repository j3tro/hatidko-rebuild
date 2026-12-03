// Bookings & orders model (memory only). Status names follow the legacy
// source where verified: pending → accepted → arrived → in_progress → completed,
// plus cancelled and no_rider_found ("No rider accepted within 90 seconds").
// Pabili starts as `dispatching` (CustomerPabiliController::submit).
// `purchasing` and the marketplace order steps are prototype assumptions.
import { state, update } from '../core/store.js';
import { hash } from '../core/format.js';

export const FLOWS = {
  ride: ['pending', 'accepted', 'arrived', 'in_progress', 'completed'],
  padala: ['pending', 'accepted', 'arrived', 'in_progress', 'completed'],
  pabili: ['dispatching', 'accepted', 'purchasing', 'in_progress', 'completed'],
  order: ['placed', 'preparing', 'in_progress', 'completed'],
};

const LABELS = {
  ride: { pending: 'Finding you a rider', accepted: 'Rider is on the way', arrived: 'Rider has arrived', in_progress: 'On the trip', completed: 'Trip completed' },
  padala: { pending: 'Finding a rider', accepted: 'Rider heading to pickup', arrived: 'Rider at pickup', in_progress: 'Parcel on the way', completed: 'Parcel delivered' },
  pabili: { dispatching: 'Finding a rider', accepted: 'Rider accepted', purchasing: 'Rider is buying your items', in_progress: 'On the way to you', completed: 'Delivered' },
  order: { placed: 'Order placed', preparing: 'Store is preparing', in_progress: 'Out for delivery', completed: 'Delivered' },
};

export const SERVICE_NAMES = { ride: 'Ride', padala: 'Padala', pabili: 'Pabili', order: 'Marketplace' };

export function statusLabel(b) {
  if (b.status === 'cancelled') return 'Cancelled';
  if (b.status === 'no_rider_found') return 'No rider found';
  return LABELS[b.service][b.status] || b.status;
}

export const isActive = (b) => !['completed', 'cancelled', 'no_rider_found'].includes(b.status);
export const canCancel = (b) => ['pending', 'dispatching', 'placed', 'accepted', 'no_rider_found'].includes(b.status);

const RIDERS = [
  { name: 'Mark R.', lgu: 'LGU-QC-04821', model: 'Honda Click 125', color: 'Red', plate: 'NBA 4821' },
  { name: 'Joy S.', lgu: 'LGU-MKT-11930', model: 'Yamaha NMAX', color: 'Gray', plate: 'NDC 1193' },
  { name: 'Paolo D.', lgu: 'LGU-PSG-07745', model: 'Toyota Vios', color: 'White', plate: 'NEX 7745' },
];

let counter = 1000;
const newId = (prefix) => `${prefix}-${Date.now().toString(36).slice(-4).toUpperCase()}${(counter += 1)}`;

export function createBooking(service, data) {
  const prefix = { ride: 'RD', padala: 'PD', pabili: 'PB', order: 'MK' }[service];
  const id = newId(prefix);
  const booking = {
    id, service, status: FLOWS[service][0], createdAt: Date.now(),
    rider: RIDERS[hash(id) % RIDERS.length], rating: null,
    timeline: [{ status: FLOWS[service][0], at: Date.now() }],
    ...data,
  };
  update((s) => { s.bookings.unshift(booking); });
  return booking;
}

export const getBooking = (id) => state.bookings.find((b) => b.id === id) || null;

function setStatus(id, status) {
  update((s) => {
    const b = s.bookings.find((x) => x.id === id);
    if (!b) return;
    b.status = status;
    b.timeline.push({ status, at: Date.now() });
  });
}

/** Advance to the next status in the service flow. Returns the new status. */
export function advance(id) {
  const b = getBooking(id);
  if (!b || !isActive(b)) return b?.status;
  const flow = FLOWS[b.service];
  const next = flow[Math.min(flow.indexOf(b.status) + 1, flow.length - 1)];
  setStatus(id, next);
  return next;
}

export const markNoRider = (id) => setStatus(id, 'no_rider_found');
export const cancelBooking = (id) => setStatus(id, 'cancelled');
export const retryBooking = (id) => { const b = getBooking(id); if (b) setStatus(id, FLOWS[b.service][0]); };
export const rateBooking = (id, stars) => update((s) => { const b = s.bookings.find((x) => x.id === id); if (b) b.rating = stars; });

/** Seed a few past bookings so History is not empty for a first-time demo. */
export function seedHistory() {
  if (state.bookings.length) return;
  const day = 86400000;
  const now = Date.now();
  const seed = [
    { service: 'ride', status: 'completed', createdAt: now - 1 * day, pickup: 'SM North EDSA, Quezon City', dropoff: 'Trinoma Mall, Quezon City', vehicle: 'motorcycle', km: 2.4, total: 64, payment: 'cash' },
    { service: 'padala', status: 'completed', createdAt: now - 3 * day, pickup: 'Kapitolyo, Pasig City', dropoff: 'BGC, Taguig City', km: 5.6, total: 136, payment: 'gcash', parcel: { description: 'Documents in envelope', size: 'small', weight: 0.5, fragile: false }, recipient: { name: 'Demo recipient' } },
    { service: 'pabili', status: 'cancelled', createdAt: now - 6 * day, pickup: 'Puregold, Cubao', dropoff: 'Tandang Sora, Quezon City', km: 4.1, total: 406, payment: 'cash', items: ['Rice 5kg', 'Eggs (1 tray)', 'Cooking oil 1L'] },
  ];
  update((s) => {
    s.bookings = seed.map((b, i) => ({
      id: `${{ ride: 'RD', padala: 'PD', pabili: 'PB' }[b.service]}-SEED${i + 1}`,
      rider: RIDERS[i % RIDERS.length], rating: b.status === 'completed' ? 5 : null,
      timeline: [{ status: FLOWS[b.service][0], at: b.createdAt }, { status: b.status, at: b.createdAt + 1800000 }],
      ...b,
    }));
  });
}
