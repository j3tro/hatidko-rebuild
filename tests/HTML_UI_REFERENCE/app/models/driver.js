// Driver model. Legacy anchors (source-verified, DriverWebController /
// DriverBookingController / DriverEarningsController / DriverWalletController):
// toggle-online, service-preferences, bookings/incoming, accept, decline,
// arrived/start/complete, pabili start-purchase + receipt, earnings, wallet withdraw.
// Commission rate, payouts and withdrawal rules here are samples.
import { state, update } from '../core/store.js';
import { driverAccount } from './session.js';
import { needsDriver, fitsDriver, acceptJob, isActive } from './bookings.js';

export const SERVICE_PREFS = [
  { key: 'ride', label: 'Ride', icon: 'ride' },
  { key: 'pabili', label: 'Pabili', icon: 'bag' },
  { key: 'padala', label: 'Padala', icon: 'box' },
  { key: 'order', label: 'Food & shop delivery', icon: 'store' },
];

export const me = () => driverAccount();

/** Public driver card stored on a booking when the job is accepted. */
export function driverCard(acc = me()) {
  return { id: acc.driverId, name: `${acc.firstName} ${acc.lastName[0]}.`, vehicle: acc.vehicle, model: acc.model, color: acc.color, plate: acc.plate, lgu: acc.lgu, bot: false };
}

/** Presence payload announced to other tabs while signed in as a driver. */
export function driverPresence() {
  const acc = me();
  if (!acc) return null;
  return { role: 'driver', driverId: acc.driverId, name: `${acc.firstName} ${acc.lastName[0]}.`, vehicle: acc.vehicle, online: state.driver.online, prefs: state.driver.prefs, declined: state.driver.declined };
}

export const setOnline = (online) => update((s) => { s.driver.online = Boolean(online); });
export const togglePref = (key) => update((s) => { s.driver.prefs[key] = !s.driver.prefs[key]; });
export const declineJob = (id) => update((s) => { if (!s.driver.declined.includes(id)) s.driver.declined.push(id); });

/** Requests this driver can accept right now. */
export function incomingJobs() {
  const acc = me();
  if (!acc || !state.driver.online || activeJob()) return [];
  const d = { vehicle: acc.vehicle, prefs: state.driver.prefs };
  return state.bookings.filter((b) => needsDriver(b) && fitsDriver(b, d) && !state.driver.declined.includes(b.id));
}

/** Requests that match everything except the current service preferences (shown as a hint). */
export function hiddenByPrefs() {
  const acc = me();
  if (!acc || !state.driver.online) return 0;
  const all = { vehicle: acc.vehicle, prefs: { ride: true, padala: true, pabili: true, order: true } };
  return state.bookings.filter((b) => needsDriver(b) && fitsDriver(b, all) && !fitsDriver(b, { vehicle: acc.vehicle, prefs: state.driver.prefs })).length;
}

export const myJobs = () => { const acc = me(); return acc ? state.bookings.filter((b) => b.driver?.id === acc.driverId) : []; };
export const activeJob = () => myJobs().find(isActive) || null;

export function accept(id) {
  const acc = me();
  if (!acc) return { ok: false, error: 'Sign in as a driver first.' };
  if (activeJob()) return { ok: false, error: 'Finish your current job first.' };
  const res = acceptJob(id, driverCard(acc));
  return res ? { ok: true, booking: res } : { ok: false, error: 'This request is no longer available. Another rider may have taken it, or the customer cancelled.' };
}

const DAY = 86400000;
const startOfDay = (t = Date.now()) => { const d = new Date(t); d.setHours(0, 0, 0, 0); return d.getTime(); };
const doneAt = (b) => b.timeline[b.timeline.length - 1]?.at || b.createdAt;

export function earnings() {
  const done = myJobs().filter((b) => b.status === 'completed');
  const today0 = startOfDay();
  const sum = (list, f) => list.reduce((n, b) => n + f(b), 0);
  const earn = (b) => b.earning ?? 0;
  const today = done.filter((b) => doneAt(b) >= today0);
  const week = done.filter((b) => doneAt(b) >= today0 - 6 * DAY);
  const days = Array.from({ length: 7 }, (_, i) => {
    const start = today0 - (6 - i) * DAY;
    const list = done.filter((b) => doneAt(b) >= start && doneAt(b) < start + DAY);
    return { start, label: new Date(start).toLocaleDateString('en-PH', { weekday: 'short' }), total: sum(list, earn), count: list.length };
  });
  const cash = sum(done.filter((b) => b.payment === 'cash'), (b) => b.total || 0);
  const withdrawn = state.driver.payouts.reduce((n, p) => n + p.amount, 0);
  const all = sum(done, earn);
  const rated = done.filter((b) => b.rating);
  return {
    today: sum(today, earn), todayCount: today.length, week: sum(week, earn), weekCount: week.length, all, allCount: done.length,
    cash, online: sum(done.filter((b) => b.payment !== 'cash'), earn), days,
    balance: Math.max(0, sum(done.filter((b) => b.payment !== 'cash'), earn) - withdrawn),
    rating: rated.length ? rated.reduce((n, b) => n + b.rating, 0) / rated.length : null, ratedCount: rated.length,
    list: done.slice().sort((a, b) => doneAt(b) - doneAt(a)),
  };
}

export const MIN_WITHDRAW = 100;
export function withdraw(amount) {
  const n = Number(amount);
  const { balance } = earnings();
  if (!(n >= MIN_WITHDRAW)) return { ok: false, error: `Minimum withdrawal is ₱${MIN_WITHDRAW}.00.` };
  if (n > balance) return { ok: false, error: 'Amount is more than your withdrawable balance.' };
  update((s) => { s.driver.payouts.unshift({ amount: n, at: Date.now(), ref: `WD-${Date.now().toString().slice(-6)}`, status: 'Pending review' }); });
  return { ok: true };
}
