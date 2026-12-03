import { state, subscribe } from '../core/store.js';
import { onPresence } from '../core/sync.js';
import { historyView, bookingDetailView } from '../views/activity.js';
import { getBooking, cancelBooking, retryBooking, rateBooking, myBookings } from '../models/bookings.js';
import { canSimAdvance, simAdvance, waitingOn } from '../models/simulator.js';
import { confirmDialog, toast, requireAuth } from './ui.js';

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
  const render = (force = false) => {
    const b = getBooking(id);
    const key = b ? `${b.rev}:${canSimAdvance(b)}:${JSON.stringify(waitingOn(b))}` : 'none';
    if (!force && key === lastKey) return;
    lastKey = key;
    if (b && lastStatus && b.status !== lastStatus && b.by !== undefined) {
      if (b.status === 'cancelled' && b.cancelledBy === 'store') toast('The store rejected your order.', 'error');
    }
    lastStatus = b?.status;
    root.innerHTML = bookingDetailView(b, { canSkip: b ? canSimAdvance(b) : false, waiting: b ? waitingOn(b) : null });
  };
  render(true);
  const unsub = subscribe(() => render());
  const unPresence = onPresence(() => render());

  root.addEventListener('click', async (e) => {
    const t = e.target.closest('[data-action]');
    if (!t) return;
    const a = t.dataset.action;
    const b = getBooking(id);
    if (a === 'advance' && b) { if (!simAdvance(b)) toast('A real partner is handling this step.', 'info'); }
    if (a === 'retry') { retryBooking(id); toast('Searching for a rider again…', 'info'); }
    if (a === 'cancel') {
      const ok = await confirmDialog({ title: 'Cancel this booking?', body: 'The rider search stops and nothing is charged in this demo.', confirm: 'Yes, cancel', cancel: 'Keep booking', danger: true });
      if (ok) { if (cancelBooking(id)) toast('Booking cancelled.', 'info'); else toast('It is too late to cancel this booking.', 'error'); }
    }
    if (a === 'rate') { rateBooking(id, Number(t.dataset.stars)); toast('Thanks for rating your rider!', 'success'); }
    if (a === 'call' || a === 'chat') toast(`${a === 'call' ? 'Calling' : 'Chat'} is simulated in this prototype.`, 'info');
  });
  return () => { unsub(); unPresence(); };
}
