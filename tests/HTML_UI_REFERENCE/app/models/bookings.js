// Bookings & orders model (memory only, shared across open tabs via core/sync.js).
// Status names follow the legacy source where verified:
//   ride/padala: pending → accepted → arrived → in_progress → completed
//   plus cancelled and no_rider_found ("No rider accepted within 90 seconds").
//   Pabili starts as `dispatching` (CustomerPabiliController::submit); the rider
//   starts the purchase and uploads a receipt (DriverBookingController).
//   Marketplace orders: merchant accept (with preparation minutes) → preparing →
//   prepared/dispatch to drivers → pickup → complete (MerchantOrderController).
//   Prototype names: placed, accepted, preparing, ready, in_progress, completed.
import { state, update } from '../core/store.js';
import { hash, roundTo } from '../core/format.js';
import { send, on, TAB_ID } from '../core/sync.js';
import { customerKey, DEMO_ACCOUNT } from './session.js';
import { getProduct, getStore } from './catalog.js';

export const FLOWS = {
  ride: ['pending', 'accepted', 'arrived', 'in_progress', 'completed'],
  padala: ['pending', 'accepted', 'arrived', 'in_progress', 'completed'],
  pabili: ['dispatching', 'accepted', 'purchasing', 'in_progress', 'completed'],
  order: ['placed', 'accepted', 'preparing', 'ready', 'in_progress', 'completed'],
};

const LABELS = {
  ride: { pending: 'Finding you a rider', accepted: 'Rider is on the way', arrived: 'Rider has arrived', in_progress: 'On the trip', completed: 'Trip completed' },
  padala: { pending: 'Finding a rider', accepted: 'Rider heading to pickup', arrived: 'Rider at pickup', in_progress: 'Parcel on the way', completed: 'Parcel delivered' },
  pabili: { dispatching: 'Finding a rider', accepted: 'Rider accepted', purchasing: 'Rider is buying your items', in_progress: 'On the way to you', completed: 'Delivered' },
  order: { placed: 'Order placed', accepted: 'Store accepted your order', preparing: 'Store is preparing', ready: 'Ready for pickup', in_progress: 'Out for delivery', completed: 'Delivered' },
};

export const SERVICE_NAMES = { ride: 'Ride', padala: 'Padala', pabili: 'Pabili', order: 'Marketplace' };

export function statusLabel(b) {
  if (b.status === 'cancelled') return 'Cancelled';
  if (b.status === 'no_rider_found') return 'No rider found';
  return LABELS[b.service][b.status] || b.status;
}

export const isActive = (b) => !['completed', 'cancelled', 'no_rider_found'].includes(b.status);
export function canCancel(b) {
  if (b.service === 'order') return b.status === 'placed';
  return ['pending', 'dispatching', 'accepted', 'no_rider_found'].includes(b.status);
}

/** Simulated riders used when no real driver tab is online (bot). */
const BOT_RIDERS = [
  { name: 'Mark R.', lgu: 'LGU-QC-04821', color: 'Red', plate: 'NBA 4821' },
  { name: 'Joy S.', lgu: 'LGU-MKT-11930', color: 'Gray', plate: 'NDC 1193' },
  { name: 'Paolo D.', lgu: 'LGU-PSG-07745', color: 'White', plate: 'NEX 7745' },
];
const MODELS = { ebike: 'Nwow E-Bike', motorcycle: 'Yamaha NMAX', tricycle: 'Honda TMX Tricycle', car: 'Toyota Vios' };
export function botRider(b) {
  const r = BOT_RIDERS[hash(b.id) % BOT_RIDERS.length];
  const vehicle = b.vehicle || 'motorcycle';
  return { id: `BOT-${hash(b.id) % 97}`, ...r, vehicle, model: MODELS[vehicle], bot: true };
}

/* ---------- money ---------- */
/** Driver payout for a job (sample commission: 80% of the fare; delivery fees go to the rider). */
export function driverEarning(b) {
  if (b.service === 'order') return b.delivery || 0;
  if (b.service === 'pabili') return (b.charges?.delivery || 0) + (b.charges?.service || 0);
  return roundTo((b.total || 0) * 0.8, 1);
}
/** Cash the driver collects from the customer (0 when paid by GCash or wallet). */
export function cashToCollect(b) {
  if (b.payment !== 'cash') return 0;
  if (b.service === 'pabili') return (b.receipt ?? b.budget ?? 0) + (b.charges?.delivery || 0) + (b.charges?.service || 0);
  return b.total || 0;
}

/* ---------- sync plumbing ---------- */
const newer = (a, b) => (a.rev || 0) > (b.rev || 0) || ((a.rev || 0) === (b.rev || 0) && (a.updatedAt || 0) > (b.updatedAt || 0));

function upsert(s, incoming) {
  const i = s.bookings.findIndex((x) => x.id === incoming.id);
  if (i < 0) { s.bookings.push(incoming); s.bookings.sort((a, b) => b.createdAt - a.createdAt); return true; }
  if (newer(incoming, s.bookings[i])) { s.bookings[i] = incoming; return true; }
  return false;
}

/** Apply a guarded change to one booking and broadcast it. `fn` returns false to abort. */
function commit(id, fn) {
  let changed = null;
  update((s) => {
    const b = s.bookings.find((x) => x.id === id);
    if (!b || fn(b) === false) return;
    b.rev = (b.rev || 0) + 1;
    b.updatedAt = Date.now();
    b.by = TAB_ID;
    changed = b;
  });
  if (changed) send('booking', changed);
  return changed;
}

function pushStatus(b, status) {
  b.status = status;
  b.timeline.push({ status, at: Date.now() });
}

on('booking', (b) => { let changed = false; update((s) => { changed = upsert(s, b); }); return changed; });
on('hello', (_, m) => send('snapshot', { to: m.from, bookings: state.bookings }));
on('snapshot', (p) => { if (p.to !== TAB_ID) return; update((s) => { p.bookings.forEach((b) => upsert(s, b)); }); });

/* ---------- customer actions ---------- */
let counter = 1000;
const newId = (prefix) => `${prefix}-${Date.now().toString(36).slice(-4).toUpperCase()}${(counter += 1)}${TAB_ID.slice(-2).toUpperCase()}`;

export function createBooking(service, data) {
  const prefix = { ride: 'RD', padala: 'PD', pabili: 'PB', order: 'MK' }[service];
  const id = newId(prefix);
  const now = Date.now();
  const session = state.session;
  const booking = {
    id, service, status: FLOWS[service][0], createdAt: now, updatedAt: now, rev: 1, by: TAB_ID,
    customerKey: session ? customerKey(session.contact) : null,
    customerName: session ? `${session.firstName} ${session.lastName[0]}.` : 'Guest',
    driver: null, rating: null, dispatchAt: service === 'order' ? null : now,
    timeline: [{ status: FLOWS[service][0], at: now }],
    ...data,
  };
  update((s) => { s.bookings.unshift(booking); });
  send('booking', booking);
  return booking;
}

export const getBooking = (id) => state.bookings.find((b) => b.id === id) || null;
export const myBookings = () => {
  const key = state.session?.role === 'customer' ? customerKey(state.session.contact) : null;
  return key ? state.bookings.filter((b) => b.customerKey === key) : [];
};

export const markNoRider = (id) => commit(id, (b) => { if (!isActive(b) || b.driver) return false; pushStatus(b, 'no_rider_found'); });
export const cancelBooking = (id, { by = 'customer', reason = '' } = {}) => commit(id, (b) => {
  if (by === 'customer' && !canCancel(b)) return false;
  pushStatus(b, 'cancelled'); b.cancelledBy = by; b.cancelReason = reason;
});
export const retryBooking = (id) => commit(id, (b) => {
  if (b.status !== 'no_rider_found') return false;
  pushStatus(b, FLOWS[b.service][0]); b.dispatchAt = Date.now(); b.driver = null;
});
export const rateBooking = (id, stars) => commit(id, (b) => { b.rating = stars; });

/* ---------- driver actions ---------- */
/** True while the job is waiting for a rider to accept it. */
export function needsDriver(b) {
  if (b.driver || !isActive(b)) return false;
  if (b.service === 'order') return ['accepted', 'preparing', 'ready'].includes(b.status);
  return b.status === FLOWS[b.service][0];
}

/** Does this job fit a driver's vehicle and service preferences? (legacy: service-preferences) */
export function fitsDriver(b, d) {
  if (!d?.prefs?.[b.service]) return false;
  if (b.service === 'ride' || b.service === 'padala') return !b.vehicle || b.vehicle === d.vehicle;
  return d.vehicle !== 'tricycle' || b.service !== 'order';
}

export function acceptJob(id, driver) {
  return commit(id, (b) => {
    if (!needsDriver(b)) return false;
    b.driver = driver;
    if (b.service !== 'order') pushStatus(b, 'accepted');
  });
}

/** Driver gives the job back before pickup (legacy: driver cancel). It goes back to dispatch. */
export const releaseJob = (id, driverId) => commit(id, (b) => {
  if (b.driver?.id !== driverId || !['accepted', 'arrived', 'preparing', 'ready'].includes(b.status)) return false;
  b.driver = null; b.dispatchAt = Date.now();
  if (b.service !== 'order') pushStatus(b, FLOWS[b.service][0]);
});

/** The driver's next step for a job, or null. `needs` asks the UI for extra input. */
export function driverStep(b) {
  const s = b.status;
  if (b.service === 'ride') return { accepted: { to: 'arrived', label: "I've arrived at pickup" }, arrived: { to: 'in_progress', label: 'Start trip' }, in_progress: { to: 'completed', label: 'Complete trip' } }[s] || null;
  if (b.service === 'padala') return { accepted: { to: 'arrived', label: 'Arrived at pickup' }, arrived: { to: 'in_progress', label: 'Parcel picked up' }, in_progress: { to: 'completed', label: 'Mark as delivered', needs: 'proof' } }[s] || null;
  if (b.service === 'pabili') return { accepted: { to: 'purchasing', label: 'Start buying items' }, purchasing: { to: 'in_progress', label: 'Items bought · enter receipt', needs: 'receipt' }, in_progress: { to: 'completed', label: 'Mark as delivered' } }[s] || null;
  if (b.service === 'order') {
    if (['accepted', 'preparing'].includes(s)) return { to: null, label: 'Waiting for the store to finish', waiting: true };
    return { ready: { to: 'in_progress', label: 'Picked up the order' }, in_progress: { to: 'completed', label: 'Mark as delivered' } }[s] || null;
  }
  return null;
}

export function driverAdvance(id, driverId, extra = {}) {
  return commit(id, (b) => {
    const step = driverStep(b);
    if (!step?.to || (driverId && b.driver?.id !== driverId)) return false;
    if (step.needs === 'receipt') {
      const amt = Number(extra.receipt);
      if (!(amt > 0) || (b.budget && amt > b.budget)) return false;
      b.receipt = amt;
    }
    if (step.needs === 'proof') b.proof = extra.proof || 'Recipient confirmed';
    pushStatus(b, step.to);
    if (step.to === 'completed') b.earning = driverEarning(b);
  });
}

/* ---------- vendor actions (legacy MerchantOrderController) ---------- */
export const vendorAccept = (id, minutes = 15) => commit(id, (b) => {
  if (b.service !== 'order' || b.status !== 'placed') return false;
  b.prepMinutes = minutes; b.dispatchAt = Date.now(); pushStatus(b, 'accepted');
});
export const vendorPreparing = (id) => commit(id, (b) => { if (b.status !== 'accepted') return false; pushStatus(b, 'preparing'); });
export const vendorReady = (id) => commit(id, (b) => { if (b.status !== 'preparing') return false; pushStatus(b, 'ready'); });
export const vendorReject = (id, reason) => commit(id, (b) => {
  if (b.service !== 'order' || b.status !== 'placed') return false;
  pushStatus(b, 'cancelled'); b.cancelledBy = 'store'; b.cancelReason = reason;
});

/* ---------- seed data ---------- */
function seedOrder(id, createdAt, items, dropoff, customerName, key, driver) {
  const lines = items.map(([pid, qty]) => { const p = getProduct(pid); return { id: pid, name: p.name, qty, price: p.price, total: p.price * qty }; });
  const store = getStore(getProduct(items[0][0]).vendorId);
  const subtotal = lines.reduce((n, l) => n + l.total, 0);
  return { id, service: 'order', status: 'completed', createdAt, storeId: store.id, vendorNames: [store.name], lines, subtotal,
    pickup: `${store.name}, ${store.area}`, dropoff, delivery: store.deliveryFee, service_fee: 15, total: subtotal + store.deliveryFee + 15,
    payment: 'cash', customerKey: key, customerName, driver, prepMinutes: 15 };
}

/** Past bookings so History, driver earnings and vendor sales are not empty on first open. */
export function seedHistory() {
  if (state.bookings.length) return;
  const day = 86400000;
  const now = Date.now();
  const me = customerKey(DEMO_ACCOUNT.contact);
  const other = customerKey('seed-customer@hatidko.test');
  const pedro = { id: 'D001', name: 'Pedro S.', vehicle: 'motorcycle', model: 'Honda Click 125', color: 'Red', plate: 'NBA 4821', lgu: 'LGU-QC-04821' };
  const seed = [
    { id: 'RD-SEED1', service: 'ride', status: 'completed', createdAt: now - 1 * day, pickup: 'SM North EDSA, Quezon City', dropoff: 'Trinoma Mall, Quezon City', vehicle: 'motorcycle', km: 2.4, total: 64, payment: 'cash', customerKey: me, customerName: 'Juan D.', driver: pedro },
    { id: 'PD-SEED2', service: 'padala', status: 'completed', createdAt: now - 3 * day, pickup: 'Kapitolyo, Pasig City', dropoff: 'BGC, Taguig City', vehicle: 'motorcycle', km: 5.6, total: 136, payment: 'gcash', parcel: { description: 'Documents in envelope', size: 'small', weight: 0.5, fragile: false }, recipient: { name: 'Demo recipient' }, customerKey: me, customerName: 'Juan D.', driver: botRider({ id: 'PD-SEED2' }) },
    { id: 'PB-SEED3', service: 'pabili', status: 'cancelled', createdAt: now - 6 * day, pickup: 'Puregold, Cubao', dropoff: 'Tandang Sora, Quezon City', km: 4.1, total: 406, payment: 'cash', items: ['Rice 5kg', 'Eggs (1 tray)', 'Cooking oil 1L'], budget: 300, charges: { delivery: 76, service: 30, budget: 300, total: 406 }, customerKey: me, customerName: 'Juan D.' },
    { id: 'RD-SEED4', service: 'ride', status: 'completed', createdAt: now - 2 * 3600000, pickup: 'Cubao Expo, Quezon City', dropoff: 'UP Diliman, Quezon City', vehicle: 'motorcycle', km: 4.2, total: 82, payment: 'gcash', customerKey: other, customerName: 'Ana R.', driver: pedro },
    { id: 'PD-SEED5', service: 'padala', status: 'completed', createdAt: now - 1 * day - 3600000, pickup: 'Ortigas Center, Pasig City', dropoff: 'Eastwood City, Quezon City', vehicle: 'motorcycle', km: 6.1, total: 121, payment: 'gcash', parcel: { description: 'Phone case', size: 'small', weight: 0.3, fragile: false }, recipient: { name: 'Demo recipient' }, customerKey: other, customerName: 'Ben C.', driver: pedro },
    seedOrder('MK-SEED6', now - 4 * 3600000, [['P0001', 2], ['P0003', 1]], 'Malate, Manila', 'Rosa M.', other, pedro),
    seedOrder('MK-SEED7', now - 1 * day - 7200000, [['P0002', 1]], 'Ermita, Manila', 'Leo T.', other, botRider({ id: 'MK-SEED7' })),
  ];
  update((s) => {
    s.bookings = seed.map((b) => ({
      rev: 0, updatedAt: b.createdAt, rating: b.status === 'completed' ? 5 : null,
      timeline: [{ status: FLOWS[b.service][0], at: b.createdAt }, { status: b.status, at: b.createdAt + 1800000 }],
      earning: b.status === 'completed' && b.driver ? driverEarning(b) : undefined,
      ...b,
    }));
  });
}
