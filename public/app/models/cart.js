// Shopping cart model. Lines are { id, qty } only (no personal data).
// Legacy (source-verified): browsing and add-to-cart are public; checkout
// requires a customer account. A guest's cart lives in localStorage; once a
// customer signs in it is merged with their saved cart and kept on the server.
// Prices, availability and open status always come from the catalog/server.
import { state, update, subscribe } from '../core/store.js';
import { api, request } from '../core/api.js';
import { upsertBooking } from '../core/sync.js';
import { getProduct, getStore } from './catalog.js';
import { MARKET } from './pricing.js';

export const MAX_QTY = 20;

export const cartCount = () => state.cart.reduce((n, l) => n + l.qty, 0);
export const qtyOf = (id) => state.cart.find((l) => l.id === id)?.qty || 0;

/* ---------- server persistence for signed-in customers ---------- */
let owner = null;     // customerKey whose cart is loaded
let suppress = false; // don't echo a cart we just loaded
let saving = null;    // the PUT in flight
let dirty = false;    // changed again while saving (or a save failed)
let retryTimer = null;

/**
 * Save the cart to the signed-in customer's account right away. Taps made
 * while a save is in flight are sent together right after it; a failed save
 * is retried, and anything unsaved is sent when the page closes.
 */
function scheduleSave() {
  if (!owner || suppress) return;
  dirty = true;
  if (saving) return;
  const key = owner;
  dirty = false;
  saving = api.put('cart', { cart: state.cart }).then((r) => {
    if (!r.ok && owner === key) { dirty = true; clearTimeout(retryTimer); retryTimer = setTimeout(scheduleSave, 3000); }
  }).finally(() => { saving = null; if (dirty && owner === key) scheduleSave(); });
}

// Closing the tab or app mid-change: send the latest cart anyway.
window.addEventListener('pagehide', () => {
  if (owner && (dirty || saving)) request('PUT', 'cart', { cart: state.cart }, { keepalive: true });
});

subscribe(async (s) => {
  const key = s.session?.role === 'customer' ? s.session.customerKey : null;
  if (key === owner) return;
  owner = key;
  if (!key) return;
  const res = await api.get('cart');
  if (!res.ok || owner !== key) return;
  // Merge: guest lines + saved lines (larger quantity wins).
  const merged = new Map(res.cart.map((l) => [l.id, l.qty]));
  state.cart.forEach((l) => merged.set(l.id, Math.min(MAX_QTY, Math.max(merged.get(l.id) || 0, l.qty))));
  suppress = true;
  update((st) => { st.cart = [...merged].map(([id, qty]) => ({ id, qty })).filter((l) => getProduct(l.id)); });
  suppress = false;
  if (merged.size !== res.cart.length || state.cart.some((l) => res.cart.find((r) => r.id === l.id)?.qty !== l.qty)) api.put('cart', { cart: state.cart });
});

export function addToCart(id, qty = 1) {
  const p = getProduct(id);
  if (!p || !p.available) return { ok: false, error: 'This product is currently unavailable.' };
  if (!getStore(p.vendorId)?.isOpen) return { ok: false, error: 'This store is closed right now. Try again later.' };
  update((s) => {
    const line = s.cart.find((l) => l.id === id);
    if (line) line.qty = Math.min(MAX_QTY, line.qty + qty);
    else s.cart.push({ id, qty: Math.min(MAX_QTY, qty) });
  });
  scheduleSave();
  return { ok: true };
}

export function setQty(id, qty) {
  update((s) => {
    if (qty <= 0) s.cart = s.cart.filter((l) => l.id !== id);
    else { const line = s.cart.find((l) => l.id === id); if (line) line.qty = Math.min(MAX_QTY, qty); }
  });
  scheduleSave();
}

export const removeLine = (id) => setQty(id, 0);
export const clearCart = () => { update((s) => { s.cart = []; }); scheduleSave(); };

/** Cart grouped by vendor with per-vendor delivery fee and totals. */
export function cartSummary() {
  const groups = new Map();
  state.cart.forEach((l) => {
    const p = getProduct(l.id);
    if (!p) return;
    const store = getStore(p.vendorId);
    if (!groups.has(store.id)) groups.set(store.id, { store, lines: [], subtotal: 0 });
    const g = groups.get(store.id);
    g.lines.push({ product: p, qty: l.qty, total: p.price * l.qty, blocked: !p.available || !store.isOpen });
    g.subtotal += p.price * l.qty;
  });
  const list = [...groups.values()];
  const subtotal = list.reduce((n, g) => n + g.subtotal, 0);
  // Delivery is priced by distance from each store to the customer's pin: quoted at checkout (quoteCheckout).
  const service = list.length ? MARKET.serviceFee : 0; // admin-set Marketplace service fee
  // Vendors can mark items sold out or close their store while items sit in a cart.
  const blocked = list.flatMap((g) => g.lines.filter((l) => l.blocked).map((l) => ({ name: l.product.name, reason: g.store.isOpen ? 'sold out' : 'store closed' })));
  return { groups: list, subtotal, delivery: null, service, total: subtotal + service, count: cartCount(), blocked };
}

/**
 * Checkout on the server: one order per store, prices and availability re-read
 * from the database. Resolves { ok, orders, error, fields, blocked }.
 */
/**
 * Delivery quote for the current cart and address: per store { storeId, name, km, delivery, surge,
 * serviceFee } plus { subtotal, delivery, service, total }. Resolves { ok, quote, error, fields }.
 */
export async function quoteCheckout(form) {
  return api.post('checkout/quote', { lines: state.cart.map(({ id, qty }) => ({ id, qty })), form });
}

export async function checkout(form) {
  const res = await api.post('checkout', { lines: state.cart.map(({ id, qty }) => ({ id, qty })), form });
  if (res.ok) {
    res.orders.forEach(upsertBooking);
    clearTimeout(retryTimer); dirty = false;
    suppress = true; update((s) => { s.cart = []; }); suppress = false; // the server already emptied the saved cart
  }
  return res;
}
