// Driver app controllers. Pages re-render when shared booking state changes,
// so a customer booking in another tab appears here without a reload.
import { state, subscribe } from '../core/store.js';
import { driverHomeView, driverActiveView, driverEarningsView, driverTripsView, driverAccountView, navStage } from '../views/driver.js';
import { me, setOnline, togglePref, declineJob, incomingJobs, hiddenByPrefs, activeJob, myJobs, accept, earnings, withdraw, MIN_WITHDRAW, credit, requestCreditTopup } from '../models/driver.js';
import { driverStep, driverAdvance, releaseJob, getBooking, SERVICE_NAMES } from '../models/bookings.js';
import { peso } from '../core/format.js';
import { syncNow } from '../core/sync.js';
import { go } from '../core/router.js';
import { toast, confirmDialog, formDialog, requireRole } from './ui.js';
import { placeCall, openChat } from './call.js';
import { createMap } from '../core/map.js';
import { getRoute, bookingPoints } from '../core/places.js';
import { distance, fmtDistance } from '../core/geo.js';
import { onDriverPosition, driverPosition } from '../core/driver-gps.js';

/** Re-render `render` only when `key()` changes (avoids churn from unrelated updates). */
function live(render, key) {
  let last = key();
  render();
  return subscribe(() => { const k = key(); if (k !== last) { last = k; render(); } });
}

const bookingsKey = () => state.bookings.map((b) => `${b.id}:${b.rev}`).join('|');

export function mountDriverHome(root) {
  if (!requireRole('driver')) return;
  let seen = new Set(incomingJobs().map((b) => b.id));
  const render = () => {
    const jobs = incomingJobs();
    const fresh = jobs.filter((b) => !seen.has(b.id));
    if (fresh.length) {
      toast(`New ${SERVICE_NAMES[fresh[0].service]} request · ${fresh[0].id}`, 'success');
      if (navigator.userActivation?.hasBeenActive) { try { navigator.vibrate?.(120); } catch { /* unsupported */ } }
    }
    seen = new Set(jobs.map((b) => b.id));
    root.innerHTML = driverHomeView({ acc: me(), online: state.driver.online, jobs, active: activeJob(), earn: earnings(), prefs: state.driver.prefs, hiddenCount: hiddenByPrefs() });
    fillDistances();
  };
  // "1.2 km to pickup" on each request, from this driver's GPS.
  const fillDistances = () => {
    const pos = driverPosition();
    root.querySelectorAll('[data-pickup-dist]').forEach((el) => {
      const b = getBooking(el.dataset.pickupDist);
      if (!pos || !b?.pickupLL) { el.hidden = true; return; }
      el.hidden = false;
      el.textContent = `${fmtDistance(distance(pos.ll, b.pickupLL))} to pickup`;
    });
  };
  const stopGps = onDriverPosition(fillDistances);
  const stopLive = live(render, () => `${bookingsKey()}#${state.driver.online}#${JSON.stringify(state.driver.prefs)}#${state.driver.declined.length}#${credit().balance}#${credit().minCredit}#${credit().chargePct}`);
  const stop = () => { stopLive(); stopGps(); };

  root.addEventListener('click', async (e) => {
    const t = e.target.closest('[data-action]');
    if (!t) return;
    const a = t.dataset.action;
    if (a === 'toggle-online') {
      if (state.driver.online && activeJob()) { toast('Finish or release your current job before going offline.', 'error'); return; }
      const r = await setOnline(!state.driver.online);
      if (!r.ok) { toast(r.error, 'error'); return; }
      toast(state.driver.online ? 'You are online. Waiting for requests.' : 'You are offline.', state.driver.online ? 'success' : 'info');
      root.querySelector('[data-action=toggle-online]')?.focus();
    }
    if (a === 'pref') {
      const r = await togglePref(t.dataset.key);
      if (!r.ok) toast(r.error, 'error');
      root.querySelector(`[data-key=${t.dataset.key}]`)?.focus();
    }
    if (a === 'decline') { declineJob(t.dataset.id); toast('Request declined.', 'info'); }
    if (a === 'accept') {
      t.disabled = true;
      const res = await accept(t.dataset.id);
      if (!res.ok) {
        // Lost the race (another rider took it) or the booking changed: say so and refresh the queue.
        toast(res.reason === 'taken' ? 'Another rider already took this request.' : res.error, 'error');
        if (res.reason === 'credit') { go('/driver/earnings'); return; }
        await syncNow();
        return;
      }
      toast('Job accepted. Starting navigation.', 'success');
      go(`/driver/map/${t.dataset.id}`);
    }
  });
  return stop;
}

let lastDoneId = null;

export function mountDriverActive(root) {
  if (!requireRole('driver')) return;
  let currentId = activeJob()?.id || null;
  const render = () => {
    const b = activeJob();
    if (currentId && !b) {
      const ended = getBooking(currentId);
      lastDoneId = currentId;
      if (ended?.status === 'cancelled') toast('The customer cancelled this booking.', 'error');
    }
    currentId = b?.id || null;
    root.innerHTML = driverActiveView(b, b ? driverStep(b) : null, { lastDone: lastDoneId ? getBooking(lastDoneId) : null });
    if (b) { mini.attach(root.querySelector('[data-map-slot]')); mini.update(b); } else mini.reset();
  };
  const mini = createDriverMini();
  const stopLive = live(render, bookingsKey);
  const stop = () => { stopLive(); mini.destroy(); };

  root.addEventListener('click', async (e) => {
    const t = e.target.closest('[data-action]');
    if (!t) return;
    const b = activeJob();
    const a = t.dataset.action;
    if (a === 'back') { go('/driver/active'); return; }
    if (!b) return;
    if (a === 'chat') { openChat(b.id); return; }
    if (a === 'call') { placeCall(b.id, t.dataset.to || 'customer'); return; }
    if (a === 'navigate') { go(`/driver/map/${b.id}`); return; }
    if (a === 'release') {
      const ok = await confirmDialog({ title: 'Release this job?', body: 'It goes back to dispatch and another rider can take it. Frequent releases may affect your rating.', confirm: 'Release job', danger: true });
      if (ok) { const r = await releaseJob(b.id); if (r.ok) { toast('Job released.', 'info'); go('/driver'); } else toast(r.error, 'error'); }
    }
    if (a === 'step') {
      const step = driverStep(b);
      let extra = {};
      if (step.needs === 'receipt') {
        const data = await formDialog({
          title: 'Enter receipt total', body: b.budget ? `Customer budget: ${peso(b.budget)}.` : 'Customer pays the receipt amount in cash.', confirm: 'Save & head to customer',
          fields: [{ name: 'receipt', label: 'Receipt total (₱)', type: 'number', attrs: 'inputmode="decimal" min="1" step="0.01" required' }, { name: 'photo', label: 'I took a photo of the receipt (simulated upload)', type: 'checkbox' }],
          validate: (d) => {
            const err = {}; const n = Number(d.receipt);
            if (!(n > 0)) err.receipt = 'Enter the amount on the receipt.';
            else if (b.budget && n > b.budget) err.receipt = `Receipt is over the customer budget of ${peso(b.budget)}. Call the customer first.`;
            if (!d.photo) err.photo = 'Attach the receipt photo (simulated) to continue.';
            return err;
          },
        });
        if (!data) return;
        extra = { receipt: Number(data.receipt) };
      }
      if (step.needs === 'proof') {
        const data = await formDialog({
          title: 'Proof of delivery', confirm: 'Complete delivery',
          fields: [{ name: 'receiver', label: 'Received by', value: b.recipient?.name || '', attrs: 'autocomplete="off"' }, { name: 'photo', label: 'I took a photo of the handed-over parcel (simulated)', type: 'checkbox' }],
          validate: (d) => { const err = {}; if (String(d.receiver || '').trim().length < 2) err.receiver = 'Enter who received the parcel.'; if (!d.photo) err.photo = 'Proof photo is required.'; return err; },
        });
        if (!data) return;
        extra = { proof: `Received by ${data.receiver}` };
      }
      const r = await driverAdvance(b.id, extra);
      if (!r.ok) { toast(r.error || 'That step is no longer possible. The booking changed.', 'error'); return; }
      const res = r.booking;
      if (res.status === 'completed') toast(`Job completed · you earned ${peso(res.earning)}`, 'success');
      else toast('Status updated. The customer has been notified.', 'success');
    }
  });
  return stop;
}

export function mountDriverEarnings(root) {
  if (!requireRole('driver')) return;
  const render = () => { root.innerHTML = driverEarningsView(earnings(), state.driver.payouts, MIN_WITHDRAW, credit()); };
  const stop = live(render, () => `${bookingsKey()}#${state.driver.payouts.length}#${JSON.stringify(credit().logs.map((l) => [l.id, l.status]))}#${credit().balance}#${credit().chargePct}#${credit().minCredit}`);
  if (location.hash.includes('show=credit')) setTimeout(() => root.querySelector('#credit')?.scrollIntoView({ block: 'start' }), 50);
  root.addEventListener('click', async (e) => {
    if (e.target.closest('[data-action=credit-topup]')) {
      const c = credit();
      const data = await formDialog({
        title: 'Top up driver credit', body: `Send the amount by GCash, then enter the reference number. HatidKo checks it and adds the credit. Current credit: ${peso(c.balance)}.`, confirm: 'Submit top-up',
        fields: [
          { name: 'amount', label: 'Amount (₱)', type: 'number', value: Math.max(100, Math.ceil(c.minCredit - c.balance)), attrs: 'inputmode="decimal" min="50" max="10000" step="1"', hint: 'From ₱50 to ₱10,000.' },
          { name: 'reference', label: 'GCash reference number', attrs: 'inputmode="numeric" maxlength="13"', hint: 'Demo only: any 13 digits.' },
        ],
        validate: (d) => {
          const er = {};
          const n = Number(d.amount);
          if (!(n >= 50 && n <= 10000)) er.amount = 'Enter an amount from ₱50 to ₱10,000.';
          if (!/^\d{13}$/.test(d.reference || '')) er.reference = 'The GCash reference number has 13 digits.';
          return er;
        },
      });
      if (!data) return;
      const res = await requestCreditTopup(data.amount, data.reference);
      if (!res.ok) { toast(res.fields ? Object.values(res.fields)[0] : res.error, 'error'); return; }
      toast(res.autoApproved ? `${peso(data.amount)} added to your credit.` : 'Top-up sent. HatidKo will check the reference and add the credit.', 'success');
      return;
    }
    if (!e.target.closest('[data-action=withdraw]')) return;
    const { balance } = earnings();
    const data = await formDialog({
      title: 'Withdraw earnings', body: `Available: ${peso(balance)}. Sent to your GCash (simulated).`, confirm: 'Request withdrawal',
      fields: [{ name: 'amount', label: 'Amount (₱)', type: 'number', value: Math.floor(balance), attrs: `inputmode="decimal" min="${MIN_WITHDRAW}" max="${balance}" step="1"` }],
      validate: (d) => { const n = Number(d.amount); if (!(n >= MIN_WITHDRAW)) return { amount: `Minimum withdrawal is ${peso(MIN_WITHDRAW)}.` }; if (n > balance) return { amount: 'Amount is more than your balance.' }; return {}; },
    });
    if (!data) return;
    const res = await withdraw(data.amount);
    toast(res.ok ? 'Withdrawal requested. Status: pending review.' : res.error, res.ok ? 'success' : 'error');
  });
  return stop;
}

export function mountDriverTrips(root, { query }) {
  if (!requireRole('driver')) return;
  return live(() => { root.innerHTML = driverTripsView(myJobs(), query.f || 'all'); }, bookingsKey);
}

export function mountDriverAccount(root) {
  if (!requireRole('driver')) return;
  return live(() => { root.innerHTML = driverAccountView(me(), earnings(), state.driver.online); }, () => `${bookingsKey()}#${state.driver.online}`);
}

/**
 * Small live map on the Active job page: your position, the stop you are
 * heading to and the route. One map element survives re-renders.
 */
function createDriverMini() {
  const el = document.createElement('div');
  el.className = 'track-live';
  el.innerHTML = '<div class="track-live-map"></div><div class="track-chip" aria-live="polite" hidden></div>';
  const chip = el.lastElementChild;
  let map = null; let starting = null; let b = null; let pts = null; let routedFor = '';
  let destroyed = false;
  const stopGps = onDriverPosition((pos) => { if (map && pos) { map.marker('me', pos.ll, { kind: 'driver', vehicle: state.session?.vehicle, state: 'self', heading: pos.heading ?? undefined, animate: 900, z: 6 }); draw(); } });

  async function start() {
    pts = await bookingPoints(b);
    if (destroyed || !pts.pickup || !pts.dropoff) { el.classList.add('no-map'); return; }
    map = await createMap(el.firstElementChild, { center: pts.pickup, zoom: 14, cooperative: true, compass: false, rotate: false });
    if (destroyed) { map.destroy(); return; }
    draw();
  }
  async function draw() {
    if (!map || !b || !pts) return;
    const stage = navStage(b);
    const target = stage.target === 'pickup' ? pts.pickup : pts.dropoff;
    map.marker('pickup', pts.pickup, { kind: ['order', 'pabili'].includes(b.service) ? 'store' : 'pickup', z: 3 });
    map.marker('dropoff', pts.dropoff, { kind: 'dropoff', z: 3 });
    const pos = driverPosition();
    const from = stage.key === 'to_dropoff' || !pos ? (stage.key === 'to_dropoff' && pos ? pos.ll : pts.pickup) : pos.ll;
    const key = `${stage.key}|${from.map((n) => n.toFixed(3)).join(',')}`;
    if (key === routedFor) return;
    routedFor = key;
    const r = await getRoute(stage.key === 'at_pickup' ? [pts.pickup, pts.dropoff] : [from, target]);
    if (destroyed || r.ok === false) return;
    map.route('mini', r.geometry, stage.key === 'to_pickup' ? 'next' : 'main');
    map.fit([from, target, pos?.ll].filter(Boolean), { padding: 40, maxZoom: 16 });
    chip.hidden = false;
    chip.className = 'track-chip is-live';
    chip.textContent = stage.key === 'at_pickup' ? 'You are at the pickup' : `${stage.label} · ${fmtDistance(r.distance)}`;
  }
  return {
    attach(slot) { if (slot) { slot.replaceWith(el); map?.resize(); } },
    update(next) { const changed = !b || b.id !== next.id; b = next; if (changed && map) { routedFor = ''; pts = null; map.destroy(); map = null; starting = null; } if (!starting) starting = start().catch(() => el.classList.add('no-map')); else draw(); },
    reset() { b = null; },
    destroy() { destroyed = true; stopGps(); map?.destroy(); el.remove(); },
  };
}
