import { state } from '../core/store.js';
import { historyView, bookingDetailView } from '../views/activity.js';
import { getBooking, advance, cancelBooking, retryBooking, rateBooking, isActive } from '../models/bookings.js';
import { confirmDialog, toast, requireAuth } from './ui.js';

export function mountHistory(root, { query }) {
  if (!requireAuth()) return;
  root.innerHTML = historyView(state.bookings, query.f || 'all');
}

export function mountBooking(root, { params }) {
  if (!requireAuth()) return;
  const id = params.id;
  const render = () => { root.innerHTML = bookingDetailView(getBooking(id)); };
  render();

  // Simulated progress: auto-advance active bookings every 6 s while open.
  const timer = setInterval(() => {
    const b = getBooking(id);
    if (!b || !isActive(b) || document.hidden) return;
    advance(id); render();
  }, 6000);

  root.addEventListener('click', async (e) => {
    const t = e.target.closest('[data-action]');
    if (!t) return;
    const a = t.dataset.action;
    if (a === 'advance') { advance(id); render(); }
    if (a === 'retry') { retryBooking(id); toast('Searching for a rider again…', 'info'); render(); }
    if (a === 'cancel') {
      const ok = await confirmDialog({ title: 'Cancel this booking?', body: 'The rider search stops and nothing is charged in this demo.', confirm: 'Yes, cancel', cancel: 'Keep booking', danger: true });
      if (ok) { cancelBooking(id); toast('Booking cancelled.', 'info'); render(); }
    }
    if (a === 'rate') { rateBooking(id, Number(t.dataset.stars)); toast('Thanks for rating your rider!', 'success'); render(); }
    if (a === 'call' || a === 'chat') toast(`${a === 'call' ? 'Calling' : 'Chat'} is simulated in this prototype.`, 'info');
  });
  return () => clearInterval(timer);
}
