// Bookings & orders model. The server (BookingService) owns every rule and
// status change; this module keeps the same pure helpers the views use and
// sends actions to the API. Status names (legacy where verified):
//   ride/padala: pending → accepted → arrived → in_progress → completed
//   pabili: dispatching → accepted → purchasing → in_progress → completed
//   order: placed → accepted (prep time) → preparing → ready → in_progress → completed
//   plus cancelled and no_rider_found ("No rider accepted within 90 seconds").
import { state } from '../core/store.js';
import { api } from '../core/api.js';
import { upsertBooking, syncNow } from '../core/sync.js';
import { roundTo } from '../core/format.js';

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
  return LABELS[b.service]?.[b.status] || b.status;
}

export const isActive = (b) => !['completed', 'cancelled', 'no_rider_found'].includes(b.status);
export function canCancel(b) {
  if (b.service === 'order') return b.status === 'placed';
  return ['pending', 'dispatching', 'accepted', 'no_rider_found'].includes(b.status);
}

/* ---------- money (display; the server stores the real earning) ---------- */
/** The rider's fare before HatidKo's service charge (mirrors Pricing::jobFare on the server). */
export function jobFare(b) {
  if (b.service === 'order') return (b.delivery || 0) + (b.surge || 0);
  if (b.service === 'pabili') return (b.charges?.delivery || 0) + (b.charges?.surge || 0) + (b.charges?.service || 0);
  return b.total || 0;
}
/** HatidKo's service charge: the admin-set % of the fare, deducted from the driver's credit. */
export function serviceCharge(b, pct = state.driver?.credit?.chargePct ?? 20) {
  if (b.serviceCharge != null) return b.serviceCharge;
  return Math.round(jobFare(b) * pct) / 100;
}
/** What the rider keeps for a job: fare minus the service charge. */
export function driverEarning(b) {
  if (b.earning != null) return b.earning;
  return Math.round((jobFare(b) - serviceCharge(b)) * 100) / 100;
}
/** Cash the driver collects from the customer (0 when paid by GCash or wallet). */
export function cashToCollect(b) {
  if (b.payment !== 'cash') return 0;
  if (b.service === 'pabili') return (b.receipt ?? b.budget ?? 0) + (b.charges?.delivery || 0) + (b.charges?.service || 0);
  return b.total || 0;
}

/* ---------- queries ---------- */
export const getBooking = (id) => state.bookings.find((b) => b.id === id) || null;
export const myBookings = () => {
  const key = state.session?.role === 'customer' ? state.session.customerKey : null;
  return key ? state.bookings.filter((b) => b.customerKey === key) : [];
};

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

/* ---------- actions (server-enforced) ---------- */
/** Run an action; on success store the returned booking. Resolves { ok, booking, error, reason }. */
async function act(path, body) {
  const res = await api.post(path, body);
  if (res.ok && res.booking) upsertBooking(res.booking);
  if (!res.ok) syncNow(); // refresh: the booking probably changed elsewhere
  return res;
}

/** Customer: create a ride/padala/pabili booking. `simulate: 'no_rider'` is honoured in demo mode. */
export function createBooking(service, data, { simulate } = {}) {
  return act('bookings', { service, data, simulate });
}

export const cancelBooking = (id, reason = '') => act(`bookings/${encodeURIComponent(id)}/cancel`, { reason });
export const retryBooking = (id) => act(`bookings/${encodeURIComponent(id)}/retry`);
export const rateBooking = (id, stars) => act(`bookings/${encodeURIComponent(id)}/rate`, { stars });
/** Review a completed booking: { driver: {stars, comment}, products: [{id, stars, comment}] }. */
export const submitReviews = (id, body) => act(`bookings/${encodeURIComponent(id)}/reviews`, body);

/** Driver */
export const acceptJob = (id) => act(`driver/jobs/${encodeURIComponent(id)}/accept`);
export const releaseJob = (id) => act(`driver/jobs/${encodeURIComponent(id)}/release`);
export const driverAdvance = (id, extra = {}) => act(`driver/jobs/${encodeURIComponent(id)}/advance`, extra);

/** Vendor (legacy MerchantOrderController) */
export const vendorAccept = (id, minutes = 15) => act(`vendor/orders/${encodeURIComponent(id)}/accept`, { minutes });
export const vendorPreparing = (id) => act(`vendor/orders/${encodeURIComponent(id)}/preparing`);
export const vendorReady = (id) => act(`vendor/orders/${encodeURIComponent(id)}/ready`);
export const vendorReject = (id, reason) => act(`vendor/orders/${encodeURIComponent(id)}/reject`, { reason });
