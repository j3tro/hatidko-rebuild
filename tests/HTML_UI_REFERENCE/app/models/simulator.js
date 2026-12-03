// Demo simulator ("bots"). When nobody is signed in as the vendor of a store,
// or no matching driver is online, a simulated partner takes the next step so
// the customer flow always moves. A real driver or vendor tab always wins: bots
// never act on a step a real partner can take. Exactly one tab (the sync leader)
// runs the bots. The no-rider timeout mirrors the legacy 90-second rule.
import { state, update } from '../core/store.js';
import { send, on, TAB_ID, isLeader, presences } from '../core/sync.js';
import {
  isActive, needsDriver, fitsDriver, acceptJob, botRider, driverAdvance, driverStep, markNoRider,
  vendorAccept, vendorPreparing, vendorReady,
} from './bookings.js';

export const BOT_DELAY = { vendor: 4000, driverAccept: 5000, driverStep: 6000 };

on('sim', (p) => update((s) => { s.sim = { ...s.sim, ...p }; }));
on('hello', (_, m) => send('sim-snapshot', { to: m.from, sim: state.sim }));
on('sim-snapshot', (p) => { if (p.to === TAB_ID) update((s) => { s.sim = { ...s.sim, ...p.sim }; }); });

export function setSim(patch) {
  update((s) => { s.sim = { ...s.sim, ...patch }; });
  send('sim', patch);
}

/** Is a real driver online who could take this job? */
export function realDriverFor(b) {
  return presences().some((p) => p.role === 'driver' && p.online && fitsDriver(b, p) && !(p.declined || []).includes(b.id));
}
export const realVendorFor = (storeId) => presences().some((p) => p.role === 'vendor' && p.storeId === storeId);
const realDriverAssigned = (b) => b.driver && !b.driver.bot;

/**
 * Steps a bot may take now for a booking: [{ actor, wait, run }].
 * `wait` = ms since the reference time before an automatic run.
 */
export function botSteps(b) {
  if (!isActive(b)) return [];
  const steps = [];
  const sinceUpdate = Date.now() - (b.updatedAt || b.createdAt);
  if (b.service === 'order' && !realVendorFor(b.storeId)) {
    const vendorRun = { placed: () => vendorAccept(b.id, 15), accepted: () => vendorPreparing(b.id), preparing: () => vendorReady(b.id) }[b.status];
    if (vendorRun) steps.push({ actor: 'vendor', ready: sinceUpdate > BOT_DELAY.vendor, run: vendorRun });
  }
  if (needsDriver(b) && !realDriverFor(b)) {
    steps.push({ actor: 'driver', ready: Date.now() - (b.dispatchAt || b.updatedAt) > BOT_DELAY.driverAccept, run: () => acceptJob(b.id, botRider(b)) });
  }
  if (b.driver?.bot && driverStep(b)?.to) {
    steps.push({ actor: 'driver', ready: sinceUpdate > BOT_DELAY.driverStep, run: () => driverAdvance(b.id, null, { receipt: b.budget ? Math.round(b.budget * 0.9) : 250, proof: 'Simulated recipient' }) });
  }
  return steps;
}

/** Can the customer's "Skip ahead (simulator)" button move this booking? */
export const canSimAdvance = (b) => botSteps(b).length > 0;

/** Run the next bot step immediately (customer-side demo control). */
export function simAdvance(b) {
  const step = botSteps(b)[0];
  return step ? step.run() : null;
}

/** Who the customer is waiting for, for the tracking screen. */
export function waitingOn(b) {
  if (!isActive(b)) return null;
  if (realDriverAssigned(b)) return { kind: 'driver', real: true, name: b.driver.name };
  if (b.service === 'order' && ['placed', 'accepted', 'preparing'].includes(b.status)) return { kind: 'vendor', real: realVendorFor(b.storeId) };
  if (needsDriver(b)) return { kind: 'dispatch', real: realDriverFor(b) };
  return { kind: 'driver', real: false, name: b.driver?.name };
}

function tick() {
  if (!isLeader()) return;
  const now = Date.now();
  state.bookings.filter(isActive).forEach((b) => {
    const steps = botSteps(b);
    const auto = steps.filter((s) => s.ready && (s.actor === 'vendor' ? state.sim.autoVendor : state.sim.autoDriver));
    if (auto.length) { auto[0].run(); return; }
    // Legacy rule: no rider accepted within the timeout → no_rider_found.
    const limit = Number(state.sim.noRiderSec) * 1000;
    if (limit > 0 && b.service !== 'order' && needsDriver(b) && now - (b.dispatchAt || b.createdAt) > limit) markNoRider(b.id);
  });
}

let timer = null;
export function startSimulator() {
  if (!timer) timer = setInterval(tick, 1000);
}
