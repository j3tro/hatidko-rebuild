// Shopping cart model. Lines are { id, qty } only (no personal data), persisted.
// Legacy (source-verified): browsing and add-to-cart are public; checkout
// requires a customer account (Routes.php `cart/checkout` uses auth:customer).
import { state, update } from '../core/store.js';
import { getProduct, getStore } from './catalog.js';

export const MAX_QTY = 20;

export const cartCount = () => state.cart.reduce((n, l) => n + l.qty, 0);
export const qtyOf = (id) => state.cart.find((l) => l.id === id)?.qty || 0;

export function addToCart(id, qty = 1) {
  const p = getProduct(id);
  if (!p || !p.available) return { ok: false, error: 'This product is currently unavailable.' };
  if (!getStore(p.vendorId)?.isOpen) return { ok: false, error: 'This store is closed right now. Try again later.' };
  update((s) => {
    const line = s.cart.find((l) => l.id === id);
    if (line) line.qty = Math.min(MAX_QTY, line.qty + qty);
    else s.cart.push({ id, qty: Math.min(MAX_QTY, qty) });
  });
  return { ok: true };
}

export function setQty(id, qty) {
  update((s) => {
    if (qty <= 0) s.cart = s.cart.filter((l) => l.id !== id);
    else { const line = s.cart.find((l) => l.id === id); if (line) line.qty = Math.min(MAX_QTY, qty); }
  });
}

export const removeLine = (id) => setQty(id, 0);
export const clearCart = () => update((s) => { s.cart = []; });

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
  const delivery = list.reduce((n, g) => n + g.store.deliveryFee, 0);
  const service = list.length ? 15 : 0;
  // Vendors can mark items sold out or close their store while items sit in a cart.
  const blocked = list.flatMap((g) => g.lines.filter((l) => l.blocked).map((l) => ({ name: l.product.name, reason: g.store.isOpen ? 'sold out' : 'store closed' })));
  return { groups: list, subtotal, delivery, service, total: subtotal + delivery + service, count: cartCount(), blocked };
}
