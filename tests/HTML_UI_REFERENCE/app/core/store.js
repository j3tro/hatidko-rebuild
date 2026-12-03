// Minimal observable state container.
// Only non-personal data (cart line ids/quantities, UI prefs) is written to
// localStorage. Session, bookings and form data live in memory only, so a
// reload or "Reset demo" returns the prototype to its seeded state.
const PERSIST_KEY = 'hatidko-demo:v1';
const listeners = new Set();

function loadPersisted() {
  try {
    const data = JSON.parse(localStorage.getItem(PERSIST_KEY) || '{}');
    return { cart: Array.isArray(data.cart) ? data.cart : [] };
  } catch { return { cart: [] }; }
}

export const state = {
  session: null,          // { firstName, lastName, contact } – memory only
  accounts: [],           // demo sign-ups – memory only
  bookings: [],           // seeded + created – memory only
  wallet: { balance: 250, logs: [] },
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
