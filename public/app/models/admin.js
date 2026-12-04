// Admin console model: thin wrappers over /api/v1/admin/*. The server checks
// every permission again; `can()` only decides what the console shows.
import { api } from '../core/api.js';
import { state } from '../core/store.js';
import { href } from '../core/router.js';
import { update } from '../core/store.js';
import { setCatalogRev } from '../core/sync.js';
import { applyCatalogChanges, removeStore } from './catalog.js';

export const ACCOUNT_TYPES = [
  { key: 'customer', label: 'Customers', one: 'Customer', icon: 'user' },
  { key: 'driver', label: 'Drivers', one: 'Driver', icon: 'ride' },
  { key: 'vendor', label: 'Vendors', one: 'Vendor', icon: 'store' },
  { key: 'admin', label: 'Admins', one: 'Admin', icon: 'shield' },
];
export const typeLabel = (t) => ACCOUNT_TYPES.find((x) => x.key === t)?.one || t;
export const VEHICLES = [
  { value: 'motorcycle', label: 'Motorcycle' }, { value: 'tricycle', label: 'Tricycle' },
  { value: 'car', label: 'Car' }, { value: 'ebike', label: 'E-Bike' },
];

/** Does the signed-in admin's role grant this permission? */
export const can = (perm) => state.session?.role === 'admin' && (state.session.permissions || []).includes(perm);
export const pendingTotal = () => (state.admin?.pending?.wallet || 0) + (state.admin?.pending?.credit || 0);

const qs = (path, query) => href(path, query).replace(/^#\//, '');

export const overview = () => api.get('admin/overview');
export const listAccounts = (q) => api.get(qs('/admin/accounts', q));
export const getAccount = (id) => api.get(`admin/accounts/${id}`);
export const createAccount = (body) => api.post('admin/accounts', body);
export const updateAccount = (id, body) => api.post(`admin/accounts/${id}`, body);
export const resetPassword = (id, password) => api.post(`admin/accounts/${id}/password`, { password });
export const adjustWallet = (id, amount, note) => api.post(`admin/accounts/${id}/wallet`, { amount: Number(amount), note });
export const adjustCredit = (id, amount, note, reference) => api.post(`admin/accounts/${id}/credit`, { amount: Number(amount), note, reference });
export const listRoles = () => api.get('admin/roles');
export const createRole = (body) => api.post('admin/roles', body);
export const updateRole = (key, body) => api.post(`admin/roles/${encodeURIComponent(key)}`, body);
export const deleteRole = (key) => api.del(`admin/roles/${encodeURIComponent(key)}`);
export const listTopups = (q) => api.get(qs('/admin/topups', q));
export const reviewTopup = (kind, id, decision, note = '') => api.post(`admin/topups/${kind}/${id}/${decision}`, { note });
export const getSettings = () => api.get('admin/settings');
export const saveSettings = (body) => api.put('admin/settings', body);

/** Display name for a credit/wallet movement. */
export function movementLabel(m) {
  return ({
    opening: 'Opening credit', topup: 'GCash top-up', load: 'Credit loaded by HatidKo', charge: 'Service charge',
    adjustment: m.amount < 0 ? 'Deducted by HatidKo' : 'Added by HatidKo',
  })[m.type] || m.type;
}

/* Pricing & fares */
export const getPricing = () => api.get('admin/pricing');
export const savePricing = (rates) => api.put('admin/pricing', rates);

/* ---------- service areas & quick places ---------- */
export const getMapSettings = () => api.get('admin/map');
export const saveZone = (id, body) => (id ? api.put(`admin/map/zones/${id}`, body) : api.post('admin/map/zones', body));
export const deleteZone = (id) => api.del(`admin/map/zones/${id}`);
export const savePlace = (id, body) => (id ? api.put(`admin/map/places/${id}`, body) : api.post('admin/map/places', body));
export const deletePlace = (id) => api.del(`admin/map/places/${id}`);

const round1 = (n) => Math.round(n);
const surgeExtra = (rates, amount) => (rates.surge.multiplier > 1 ? round1(amount * rates.surge.multiplier) - round1(amount) : 0);

/** Fares for a trip of `km` under `rates` (same formulas as the server's Pricing). */
export function previewFares(rates, km, vehicles) {
  const ride = vehicles.filter((v) => rates.vehicles[v.code]?.ride).map((v) => {
    const x = rates.vehicles[v.code];
    const raw = x.base + x.perKm * km;
    const fare = round1(raw) + surgeExtra(rates, raw);
    return { code: v.code, name: v.name, total: Math.max(fare, x.minFare || 0) };
  });
  const pb = rates.pabili;
  const pRaw = pb.deliveryBase + pb.perKm * Math.max(0, km - pb.includedKm);
  const pabili = { delivery: round1(pRaw) + surgeExtra(rates, pRaw), fee: pb.fixedFee };
  const padala = vehicles.filter((v) => rates.vehicles[v.code]?.padala).map((v) => {
    const x = rates.vehicles[v.code];
    const raw = x.base + x.perKm * km;
    return { code: v.code, name: v.name, total: round1(raw) + surgeExtra(rates, raw) };
  });
  const m = rates.market;
  const mRaw = m.deliveryBase + m.perKm * Math.max(0, km - m.includedKm);
  const market = { delivery: round1(mRaw) + surgeExtra(rates, mRaw), fee: m.serviceFee };
  return { ride, pabili, padala, market };
}

/** Readable name of a rates path for change lists ("Car · base fare"). */
export function rateLabel(path, vehicles = []) {
  const [a, b, c] = path.split('.');
  const words = { base: 'base fare', perKm: 'per km', minFare: 'minimum fare', ride: 'rides', padala: 'Padala', multiplier: 'peak multiplier', label: 'peak reason',
    deliveryBase: 'delivery base', includedKm: 'included km', fixedFee: 'service fee', maxPurchase: 'maximum budget', maxItems: 'maximum items',
    freeKg: 'included kg', perKg: 'per extra kg', fragileFee: 'fragile fee', maxKg: 'maximum weight', serviceFee: 'service fee' };
  if (a === 'vehicles') return `${vehicles.find((v) => v.code === b)?.name || b} · ${words[c] || c}`;
  if (a === 'padala' && b === 'sizes') return `Padala · ${c} parcel fee`;
  if (a === 'surge') return words[b] || b;
  return `${{ pabili: 'Pabili', padala: 'Padala', market: 'Marketplace' }[a] || a} · ${words[b] || b}`;
}

/* ---------------- stores (admins manage any store) ---------------- */
/** Apply catalog changes from a store edit so every open screen updates at once. */
async function storeCommit(method, path, body) {
  const res = await api[method](path, body);
  if (res.ok && res.changes) {
    applyCatalogChanges(res.changes);
    if (res.rev) setCatalogRev(res.rev);
  }
  if (res.ok) update((s) => { s.catalogRev += 1; });
  return res;
}
const sp = (id) => `admin/stores/${encodeURIComponent(id)}`;
export const listStores = () => api.get('admin/stores');
export const vendorOptions = () => api.get('admin/vendor-options');
export const createStoreAdmin = (body) => storeCommit('post', 'admin/stores', body);
/** Dashboard leaderboards: period 7d | 30d | all. */
export const insights = (period) => api.get(`admin/insights?period=${encodeURIComponent(period)}`);
export const getAdminStore = (id) => api.get(sp(id));
export const updateStore = (id, body) => storeCommit('put', sp(id), body);
export const setStoreOpenAdmin = (id, open) => storeCommit('post', `${sp(id)}/open`, { open: Boolean(open) });
export const saveStoreLocationAdmin = (id, body) => storeCommit('put', `${sp(id)}/location`, body);
export const createStoreProduct = (id, body) => storeCommit('post', `${sp(id)}/products`, body);
export const updateStoreProduct = (id, pid, body) => storeCommit('post', `${sp(id)}/products/${encodeURIComponent(pid)}`, body);
export const deleteStoreProduct = (id, pid) => storeCommit('del', `${sp(id)}/products/${encodeURIComponent(pid)}`);
export async function deleteStore(id) {
  const res = await api.del(sp(id));
  if (res.ok) { removeStore(id, res.removedProducts || []); update((s) => { s.catalogRev += 1; }); }
  return res;
}

/* ---------------- products, badges, reviews ---------------- */
export const listProducts = () => api.get('admin/products');
export const getAdminProduct = (pid) => api.get(`admin/products/${encodeURIComponent(pid)}`);
export const saveBadges = (pid, body) => storeCommit('put', `admin/products/${encodeURIComponent(pid)}/badges`, body);
export const saveBadgeRules = (body) => api.put('admin/badge-rules', body);
export const recalculateProducts = () => api.post('admin/products/recalculate');
export const listReviews = (type, target) => api.get(`admin/reviews?type=${encodeURIComponent(type)}&target=${encodeURIComponent(target)}`);
export const moderateReview = (id, hidden, reason = '') => api.put(`admin/reviews/${id}`, { hidden, reason });
export const deleteReview = (id) => api.del(`admin/reviews/${id}`);
export const setStoreFeatured = (id, featured) => storeCommit('post', `${sp(id)}/featured`, { featured: Boolean(featured) });
