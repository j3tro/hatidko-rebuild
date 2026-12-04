// Vendor (merchant) model, scoped by the server to the vendor's assigned store.
// Store open/closed, product availability and price edits are saved in the
// database; customer apps pick them up on their next sync. Legacy anchors:
// merchant/store/toggle-open, merchant/products/(:id)/update, merchant orders.
import { state, update } from '../core/store.js';
import { api } from '../core/api.js';
import { setCatalogRev, syncNow } from '../core/sync.js';
import { applyCatalogChanges, getStore, storeProducts, catalog } from './catalog.js';

async function commit(path, body, method = 'post') {
  const res = await api[method](path, body);
  if (res.ok && res.changes) {
    applyCatalogChanges(res.changes);
    if (res.rev) setCatalogRev(res.rev);
    update((s) => { s.catalogRev += 1; });
  }
  return res;
}

/* ---------- the vendor's own stores ---------- */
/** Stores this vendor manages: { stores: [{ id, name, type, area, isOpen, hasLocation, products }], current }. */
export const listMyStores = () => api.get('vendor/stores');
/** Create a store (starts closed) and switch to it. Body: { name, type, category, etaMin }. */
export async function createStore(body) {
  const res = await api.post('vendor/stores', body);
  if (res.ok) {
    applyCatalogChanges({ stores: { [res.store.id]: res.store } });
    update((s) => { if (res.session) s.session = res.session; s.catalogRev += 1; });
    await syncNow();
  }
  return res;
}
/** Manage another of this vendor's stores. */
export async function switchStore(storeId) {
  const res = await api.post('vendor/stores/switch', { storeId });
  if (res.ok) {
    update((s) => { s.session = res.session; });
    await syncNow();
  }
  return res;
}
/** What is still missing before a store can open (the server checks the same). */
export const openBlockers = (store) => [
  ...(store.lat == null ? [{ key: 'location', label: 'Set your store location', href: '#/vendor/store/location' }] : []),
  ...(!(store.productIds || []).length ? [{ key: 'products', label: 'Add at least one product', href: '#/vendor/menu/new' }] : []),
];
export const MAX_STORES = 5;

export const setStoreOpen = (storeId, isOpen) => commit('vendor/store/open', { open: Boolean(isOpen) });
/** Save the vendor's own store pin + address (the server scopes it to the vendor's store). */
export const saveStoreLocation = (body) => commit('vendor/store/location', body, 'put');
/** Edit the current store's profile and cover (name, category, etaMin, description, phone, cover). */
export async function updateMyStore(body) {
  const res = await commit('vendor/store', body, 'put');
  if (res.ok && res.store) { applyCatalogChanges({ stores: { [res.store.id]: res.store } }); update((s) => { s.catalogRev += 1; }); }
  return res;
}
/** One-line address for a store. */
export const storeAddressLine = (s) => [s.address?.street, s.address?.barangay, s.address?.city, s.address?.province].filter(Boolean).join(', ') || s.area;
export const setProductAvailable = (pid, available) => commit(`vendor/products/${encodeURIComponent(pid)}`, { available: Boolean(available) });
export const setProductPrice = (pid, price) => commit(`vendor/products/${encodeURIComponent(pid)}`, { price: Number(price) });

/* ---------- create / edit / delete ---------- */
export const createProduct = (body) => commit('vendor/products', body);
export const updateProduct = (id, body) => commit(`vendor/products/${encodeURIComponent(id)}`, body);
export const deleteProduct = (id) => commit(`vendor/products/${encodeURIComponent(id)}`, undefined, 'del');

/** Categories that match the store's type (food vendors sell food, etc.). */
export const categoriesForStore = (type) => (type === 'food' ? catalog.foodCategories : catalog.itemCategories)
  .map(({ key, label, icon }) => ({ key, label, icon }));

/** Client-side checks mirror the server rules for instant feedback. */
export function validateProductInput(d, categories) {
  const errors = {};
  const name = String(d.name || '').trim();
  if (name.length < 2) errors.name = 'Enter a product name (at least 2 characters).';
  else if (name.length > 80) errors.name = 'Keep the name under 80 characters.';
  const price = validatePrice(d.price);
  if (price) errors.price = price;
  if (!categories.some((c) => c.key === d.category)) errors.category = 'Choose a category for this product.';
  if (String(d.description || '').length > 400) errors.description = 'Keep the description under 400 characters.';
  return errors;
}

export function validatePrice(value) {
  const n = Number(value);
  if (String(value).trim() === '' || Number.isNaN(n)) return 'Enter a price in pesos.';
  if (n < 1) return 'Price must be at least ₱1.00.';
  if (n > 100000) return 'Price must be ₱100,000 or less.';
  if (Math.round(n * 100) !== n * 100) return 'Use at most 2 decimal places.';
  return '';
}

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
  done.forEach((b) => (b.lines || []).forEach((l) => {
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
