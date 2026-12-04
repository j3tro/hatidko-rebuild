// Minimal observable state container: a client cache of server state.
// The server (CodeIgniter + MySQL) is the source of truth for sessions,
// bookings, driver state, wallet and catalog; core/sync.js copies it in.
// Only a guest's cart (product ids + quantities) is kept in localStorage; a
// signed-in customer's cart is saved on the server.
const PERSIST_KEY = 'hatidko-demo:v1';
const listeners = new Set();

function loadPersisted() {
  try {
    const data = JSON.parse(localStorage.getItem(PERSIST_KEY) || '{}');
    return { cart: Array.isArray(data.cart) ? data.cart : [] };
  } catch { return { cart: [] }; }
}

export const state = {
  session: null,          // { role, firstName, lastName, contact, customerKey?, driverId?, storeId?, vehicle… } from the server
  bookings: [],           // what the signed-in actor may see (server)
  hints: {},              // simulator hints per booking: { canSkip, waiting }
  presence: [],           // open driver/vendor apps
  wallet: { balance: 0, logs: [] },
  driver: { online: false, prefs: { ride: true, padala: true, pabili: true, order: true }, declined: [], payouts: [] },
  sim: { autoDriver: true, autoVendor: true, noRiderSec: 90 },
  comms: { chat: {}, call: null }, // unread chat per booking + current call (server)
  admin: { pending: { wallet: 0, credit: 0 } }, // admin console: top-ups waiting for review
  pricingRev: '',         // admin fare rates version (models/pricing.js)
  catalogRev: 0,          // bumps when vendor edits arrive
  syncedAt: 0,
  offline: false,
  ...loadPersisted(),
};

export function persist() {
  try { localStorage.setItem(PERSIST_KEY, JSON.stringify({ cart: state.cart })); } catch { /* private mode */ }
}

export function update(mutator) {
  mutator(state);
  persist();
  listeners.forEach((fn) => fn(state));
}

export const subscribe = (fn) => { listeners.add(fn); return () => listeners.delete(fn); };

export function resetDemo() {
  try { localStorage.removeItem(PERSIST_KEY); } catch { /* ignore */ }
  try { sessionStorage.clear(); } catch { /* ignore */ }
}
