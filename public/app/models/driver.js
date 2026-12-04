// Driver model. Availability, preferences, declines, jobs and payouts are
// persisted per driver on the server (legacy DriverWebController /
// DriverBookingController / DriverEarningsController / DriverWalletController).
// Commission rate, payouts and withdrawal rules are samples.
import { state, update } from '../core/store.js';
import { api } from '../core/api.js';
import { syncNow } from '../core/sync.js';
import { driverAccount } from './session.js';
import { needsDriver, fitsDriver, acceptJob, isActive, driverEarning } from './bookings.js';

export const SERVICE_PREFS = [
  { key: 'ride', label: 'Ride', icon: 'ride' },
  { key: 'pabili', label: 'Pabili', icon: 'bag' },
  { key: 'padala', label: 'Padala', icon: 'box' },
  { key: 'order', label: 'Food & shop delivery', icon: 'store' },
];

export const me = () => driverAccount();

function applyDriver(res) {
  if (res.ok && res.driver) update((s) => { s.driver = res.driver; });
  return res;
}

/** Resolves { ok, error }. Going offline is refused while a job is active. */
export const setOnline = async (online) => applyDriver(await api.post('driver/online', { online: Boolean(online) }));
export const togglePref = async (key) => applyDriver(await api.post('driver/prefs', { key, on: !state.driver.prefs[key] }));
/** A decline only affects this driver. */
export async function declineJob(id) {
  update((s) => { if (!s.driver.declined.includes(id)) s.driver.declined.push(id); }); // instant feedback
  return applyDriver(await api.post(`driver/jobs/${encodeURIComponent(id)}/decline`));
}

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

/** Accept a request. Exactly one driver wins a job; a loser gets a clear message and a fresh queue. */
export async function accept(id) {
  const acc = me();
  if (!acc) return { ok: false, error: 'Sign in as a driver first.' };
  if (activeJob()) return { ok: false, error: 'Finish your current job first.' };
  const res = await acceptJob(id);
  if (res.ok) await syncNow();
  return res.ok ? { ok: true, booking: res.booking } : { ok: false, error: res.error, reason: res.reason };
}

const DAY = 86400000;
const startOfDay = (t = Date.now()) => { const d = new Date(t); d.setHours(0, 0, 0, 0); return d.getTime(); };
const doneAt = (b) => b.timeline[b.timeline.length - 1]?.at || b.createdAt;

export function earnings() {
  const done = myJobs().filter((b) => b.status === 'completed');
  const today0 = startOfDay();
  const sum = (list, f) => list.reduce((n, b) => n + f(b), 0);
  const earn = (b) => b.earning ?? driverEarning(b) ?? 0;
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
  // The server's average (customer reviews, minus any an admin hid) comes on the driver card of each job.
  const card = done.map((b) => b.driver).filter((d) => d && !d.bot && d.ratingCount != null)[0];
  const server = card ? { rating: card.ratingCount ? card.rating : null, ratedCount: card.ratingCount } : null;
  return {
    today: sum(today, earn), todayCount: today.length, week: sum(week, earn), weekCount: week.length, all, allCount: done.length,
    cash, online: sum(done.filter((b) => b.payment !== 'cash'), earn), days,
    // Same as the server: online jobs pay out the full fare; the service charge came out of credit.
    balance: Math.max(0, sum(done.filter((b) => b.payment !== 'cash'), (b) => earn(b) + (b.serviceCharge || 0)) - withdrawn),
    rating: server ? server.rating : (rated.length ? rated.reduce((n, b) => n + b.rating, 0) / rated.length : null),
    ratedCount: server ? server.ratedCount : rated.length,
    list: done.slice().sort((a, b) => doneAt(b) - doneAt(a)),
  };
}

/** Driver credit: balance, minimum to accept jobs, service charge %, movements (server). */
export const credit = () => state.driver.credit || { balance: 0, minCredit: 0, chargePct: 20, logs: [] };
/** Can the driver take a job with this charge? Mirrors the server check on accept. */
export const creditShort = (charge = 0) => { const c = credit(); return c.balance + 0.001 < Math.max(c.minCredit, charge); };
/** GCash top-up request for driver credit. Resolves { ok, error, fields, autoApproved }. */
export async function requestCreditTopup(amount, reference) {
  const res = applyDriver(await api.post('driver/credit/topup', { amount: Number(amount), reference }));
  return res.ok ? { ok: true, autoApproved: res.autoApproved } : { ok: false, error: res.error, fields: res.fields };
}

export const MIN_WITHDRAW = 100;
export async function withdraw(amount) {
  const res = applyDriver(await api.post('driver/withdraw', { amount: Number(amount) }));
  return res.ok ? { ok: true } : { ok: false, error: res.error };
}
