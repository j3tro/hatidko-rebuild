// Driver app controllers. Pages re-render when shared booking state changes,
// so a customer booking in another tab appears here without a reload.
import { state, subscribe } from '../core/store.js';
import { driverHomeView, driverActiveView, driverEarningsView, driverTripsView, driverAccountView } from '../views/driver.js';
import { me, setOnline, togglePref, declineJob, incomingJobs, hiddenByPrefs, activeJob, myJobs, accept, earnings, withdraw, MIN_WITHDRAW } from '../models/driver.js';
import { driverStep, driverAdvance, releaseJob, getBooking, SERVICE_NAMES } from '../models/bookings.js';
import { peso } from '../core/format.js';
import { go } from '../core/router.js';
import { toast, confirmDialog, formDialog, requireRole } from './ui.js';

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
  };
  const stop = live(render, () => `${bookingsKey()}#${state.driver.online}#${JSON.stringify(state.driver.prefs)}#${state.driver.declined.length}`);

  root.addEventListener('click', async (e) => {
    const t = e.target.closest('[data-action]');
    if (!t) return;
    const a = t.dataset.action;
    if (a === 'toggle-online') {
      if (state.driver.online && activeJob()) { toast('Finish or release your current job before going offline.', 'error'); return; }
      setOnline(!state.driver.online);
      toast(state.driver.online ? 'You are online. Waiting for requests.' : 'You are offline.', state.driver.online ? 'success' : 'info');
      root.querySelector('[data-action=toggle-online]')?.focus();
    }
    if (a === 'pref') {
      togglePref(t.dataset.key);
      root.querySelector(`[data-key=${t.dataset.key}]`)?.focus();
    }
    if (a === 'decline') { declineJob(t.dataset.id); toast('Request declined.', 'info'); }
    if (a === 'accept') {
      const res = accept(t.dataset.id);
      if (!res.ok) { toast(res.error, 'error'); return; }
      toast('Job accepted. The customer can see you now.', 'success');
      go('/driver/active');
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
  };
  const stop = live(render, bookingsKey);

  root.addEventListener('click', async (e) => {
    const t = e.target.closest('[data-action]');
    if (!t) return;
    const b = activeJob();
    const a = t.dataset.action;
    if (a === 'call' || a === 'chat') { toast(`${a === 'call' ? 'Calling' : 'Chat'} is simulated in this prototype.`, 'info'); return; }
    if (!b) return;
    const driverId = me().driverId;
    if (a === 'release') {
      const ok = await confirmDialog({ title: 'Release this job?', body: 'It goes back to dispatch and another rider can take it. Frequent releases may affect your rating.', confirm: 'Release job', danger: true });
      if (ok && releaseJob(b.id, driverId)) { toast('Job released.', 'info'); go('/driver'); }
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
      const res = driverAdvance(b.id, driverId, extra);
      if (!res) { toast('That step is no longer possible. The booking changed.', 'error'); return; }
      if (res.status === 'completed') toast(`Job completed · you earned ${peso(res.earning)}`, 'success');
      else toast('Status updated. The customer has been notified.', 'success');
    }
  });
  return stop;
}

export function mountDriverEarnings(root) {
  if (!requireRole('driver')) return;
  const render = () => { root.innerHTML = driverEarningsView(earnings(), state.driver.payouts, MIN_WITHDRAW); };
  const stop = live(render, () => `${bookingsKey()}#${state.driver.payouts.length}`);
  root.addEventListener('click', async (e) => {
    if (!e.target.closest('[data-action=withdraw]')) return;
    const { balance } = earnings();
    const data = await formDialog({
      title: 'Withdraw earnings', body: `Available: ${peso(balance)}. Sent to your GCash (simulated).`, confirm: 'Request withdrawal',
      fields: [{ name: 'amount', label: 'Amount (₱)', type: 'number', value: Math.floor(balance), attrs: `inputmode="decimal" min="${MIN_WITHDRAW}" max="${balance}" step="1"` }],
      validate: (d) => { const n = Number(d.amount); if (!(n >= MIN_WITHDRAW)) return { amount: `Minimum withdrawal is ${peso(MIN_WITHDRAW)}.` }; if (n > balance) return { amount: 'Amount is more than your balance.' }; return {}; },
    });
    if (!data) return;
    const res = withdraw(data.amount);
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
