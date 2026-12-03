// Admin console model: thin wrappers over /api/v1/admin/*. The server checks
// every permission again; `can()` only decides what the console shows.
import { api } from '../core/api.js';
import { state } from '../core/store.js';
import { href } from '../core/router.js';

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
