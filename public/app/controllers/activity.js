import { state, subscribe } from '../core/store.js';
import { historyView, bookingDetailView } from '../views/activity.js';
import { getBooking, cancelBooking, retryBooking, submitReviews, myBookings } from '../models/bookings.js';
import { canSimAdvance, simAdvance, waitingOn } from '../models/simulator.js';
import { confirmDialog, toast, requireAuth } from './ui.js';
import { placeCall, openChat } from './call.js';
import { createTracker } from './track-map.js';

export function mountHistory(root, { query }) {
  if (!requireAuth()) return;
  const render = () => { root.innerHTML = historyView(myBookings(), query.f || 'all'); };
  render();
  let last = state.bookings.map((b) => b.rev).join();
  return subscribe(() => { const k = state.bookings.map((b) => b.rev).join(); if (k !== last) { last = k; render(); } });
}

/** Booking tracking. Re-renders when the booking changes in any tab (driver, vendor, simulator). */
export function mountBooking(root, { params }) {
  if (!requireAuth()) return;
  const id = params.id;
  let lastKey = '';
  let lastStatus = getBooking(id)?.status;
  const tracker = createTracker();
  let lastLoc = '';
  const render = (force = false) => {
    const b = getBooking(id);
    const key = b ? `${b.rev}:${canSimAdvance(b)}:${JSON.stringify(waitingOn(b))}` : 'none';
    // Live rider position: move the marker without re-rendering the page.
    const loc = b?.driverLoc ? `${b.driverLoc.at}` : '';
    if (!force && key === lastKey) { if (loc !== lastLoc) { lastLoc = loc; tracker.update(b); } return; }
    lastLoc = loc;
    lastKey = key;
    if (b && lastStatus && b.status !== lastStatus && b.by !== undefined) {
      if (b.status === 'cancelled' && b.cancelledBy === 'store') toast('The store rejected your order.', 'error');
    }
    lastStatus = b?.status;
    root.innerHTML = bookingDetailView(b, { canSkip: b ? canSimAdvance(b) : false, waiting: b ? waitingOn(b) : null });
    if (b) { tracker.attach(root.querySelector('[data-map-slot]')); tracker.update(b); }
  };
  render(true);
  const unsub = subscribe(() => render());

  root.addEventListener('click', async (e) => {
    const t = e.target.closest('[data-action]');
    if (!t) return;
    const a = t.dataset.action;
    const b = getBooking(id);
    if (a === 'advance' && b) { if (!(await simAdvance(b))) toast('A real partner is handling this step.', 'info'); }
    if (a === 'retry') { const r = await retryBooking(id); toast(r.ok ? 'Searching for a rider again…' : r.error, r.ok ? 'info' : 'error'); }
    if (a === 'cancel') {
      const ok = await confirmDialog({ title: 'Cancel this booking?', body: 'The rider search stops and nothing is charged in this demo.', confirm: 'Yes, cancel', cancel: 'Keep booking', danger: true });
      if (ok) { const r = await cancelBooking(id); if (r.ok) toast('Booking cancelled.', 'info'); else toast(r.error || 'It is too late to cancel this booking.', 'error'); }
    }
    if (a === 'star') {
      const g = t.closest('[data-group]');
      const n = Number(t.dataset.stars);
      g.dataset.value = n;
      g.querySelectorAll('.star').forEach((s, i) => { s.classList.toggle('on', i < n); s.setAttribute('aria-checked', String(i + 1 === n)); });
    }
    if (a === 'save-review') {
      const card = t.closest('[data-testid=review-card]');
      const body = { products: [] };
      card.querySelectorAll('[data-group]').forEach((g) => {
        const stars = Number(g.dataset.value || 0);
        if (!stars) return;
        const comment = card.querySelector(`[data-comment="${g.dataset.group}"]`)?.value.trim() || '';
        if (g.dataset.group === 'driver') body.driver = { stars, comment };
        else body.products.push({ id: g.dataset.group.slice(2), stars, comment });
      });
      if (!body.driver && !body.products.length) { toast('Tap the stars to rate first.', 'info'); return; }
      t.disabled = true;
      const r = await submitReviews(id, body);
      t.disabled = false;
      toast(r.ok ? 'Thanks for your review!' : r.error, r.ok ? 'success' : 'error');
    }
    if (a === 'chat') openChat(id);
    if (a === 'call' && b) {
      if ((t.dataset.to || 'driver') === 'driver' && b.driver?.bot) toast(`${b.driver.name} is a simulated rider, so voice calls are not available. Send a message instead.`, 'info');
      else placeCall(id, t.dataset.to || 'driver');
    }
  });
  return () => { unsub(); tracker.destroy(); };
}
