// Vendor (merchant) model. Store open/closed, product availability and price
// edits are applied to the in-memory catalog and broadcast to other tabs, so
// customers see them immediately. Legacy anchors (source-verified):
// merchant/store/toggle-open, merchant/products/(:id)/update, merchant orders.
import { state, update } from '../core/store.js';
import { send, on, TAB_ID } from '../core/sync.js';
import { getProduct, getStore, storeProducts } from './catalog.js';

function apply(overrides) {
  Object.entries(overrides.products || {}).forEach(([id, o]) => { const p = getProduct(id); if (p) Object.assign(p, o); });
  Object.entries(overrides.stores || {}).forEach(([id, o]) => { const s = getStore(id); if (s) Object.assign(s, o); });
}

function commit(kind, id, patch) {
  update((s) => {
    s.overrides[kind][id] = { ...(s.overrides[kind][id] || {}), ...patch };
    apply({ [kind]: { [id]: patch } });
    s.catalogRev += 1;
  });
  send('catalog', { [kind]: { [id]: patch } });
}

function merge(o) {
  if (!Object.keys(o.products || {}).length && !Object.keys(o.stores || {}).length) return;
  update((s) => {
    ['products', 'stores'].forEach((k) => Object.entries(o[k] || {}).forEach(([id, patch]) => { s.overrides[k][id] = { ...(s.overrides[k][id] || {}), ...patch }; }));
    apply(o);
    s.catalogRev += 1;
  });
}

on('catalog', merge);
on('hello', (_, m) => send('catalog-snapshot', { to: m.from, overrides: state.overrides }));
on('catalog-snapshot', (p) => { if (p.to === TAB_ID) merge(p.overrides); });

export const setStoreOpen = (storeId, isOpen) => commit('stores', storeId, { isOpen: Boolean(isOpen) });
export const setProductAvailable = (pid, available) => commit('products', pid, { available: Boolean(available) });

export function validatePrice(value) {
  const n = Number(value);
  if (String(value).trim() === '' || Number.isNaN(n)) return 'Enter a price in pesos.';
  if (n < 1) return 'Price must be at least ₱1.00.';
  if (n > 100000) return 'Price must be ₱100,000 or less.';
  if (Math.round(n * 100) !== n * 100) return 'Use at most 2 decimal places.';
  return '';
}
export const setProductPrice = (pid, price) => commit('products', pid, { price: Number(price) });

/* ---------- selectors ---------- */
export const myStore = () => (state.session?.role === 'vendor' ? getStore(state.session.storeId) : null);
export const storeOrders = (storeId) => state.bookings.filter((b) => b.service === 'order' && b.storeId === storeId);

export const ORDER_TABS = {
  new: (b) => b.status === 'placed',
  active: (b) => ['accepted', 'preparing', 'ready', 'in_progress'].includes(b.status),
  done: (b) => ['completed', 'cancelled'].includes(b.status),
};

const startOfDay = (t = Date.now()) => { const d = new Date(t); d.setHours(0, 0, 0, 0); return d.getTime(); };

export function salesSummary(storeId) {
  const orders = storeOrders(storeId);
  const done = orders.filter((b) => b.status === 'completed');
  const today = done.filter((b) => b.createdAt >= startOfDay());
  const sum = (list) => list.reduce((n, b) => n + (b.subtotal || 0), 0);
  const items = new Map();
  done.forEach((b) => b.lines.forEach((l) => {
    const cur = items.get(l.name) || { name: l.name, qty: 0, total: 0 };
    cur.qty += l.qty; cur.total += l.total; items.set(l.name, cur);
  }));
  return {
    todayRevenue: sum(today), todayOrders: today.length, allRevenue: sum(done), allOrders: done.length,
    avg: done.length ? sum(done) / done.length : 0,
    rejected: orders.filter((b) => b.status === 'cancelled').length,
    newCount: orders.filter(ORDER_TABS.new).length, activeCount: orders.filter(ORDER_TABS.active).length,
    top: [...items.values()].sort((a, b) => b.qty - a.qty).slice(0, 5),
    recent: done.slice(0, 8),
  };
}

export const menuFor = (storeId) => storeProducts(storeId);
export const REJECT_REASONS = ['Item out of stock', 'Store is too busy', 'Closing soon', 'Cannot deliver to this area'];
