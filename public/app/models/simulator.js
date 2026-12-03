// Demo simulator hooks for the apps. The bots themselves run on the server
// (App\Libraries\Simulator): when no vendor app is open for a store, or no
// eligible driver is online, a simulated partner takes the next step. A real
// driver or vendor always wins. The server sends per-booking hints with each sync.
import { state, update } from '../core/store.js';
import { api } from '../core/api.js';
import { upsertBooking, syncNow } from '../core/sync.js';

/** Save simulator settings (demo mode). */
export async function setSim(patch) {
  const res = await api.put('sim/settings', patch);
  if (res.ok) update((s) => { s.sim = res.sim; });
  return res;
}

/** Can the customer's "Skip ahead (simulator)" button move this booking? */
export const canSimAdvance = (b) => Boolean(state.hints?.[b.id]?.canSkip);

/** Run the next bot step now (customer-side demo control). Resolves true if something moved. */
export async function simAdvance(b) {
  const res = await api.post(`bookings/${encodeURIComponent(b.id)}/skip`);
  if (res.ok && res.booking) upsertBooking(res.booking);
  await syncNow();
  return res.ok;
}

/** Who the customer is waiting for, for the tracking screen. */
export const waitingOn = (b) => state.hints?.[b.id]?.waiting || null;
