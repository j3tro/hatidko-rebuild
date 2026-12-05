// Authentication against the CodeIgniter API (legacy AuthController rules,
// enforced again on the server): sign in with email OR mobile + password;
// sign-up needs first/last name (2+ chars), a valid email or mobile, and
// matching passwords of 8+ chars; duplicates are rejected; customers are
// active immediately. Roles: customer / driver / vendor (legacy "merchant").
//
// Demo accounts and one-tap shortcuts come from /api/v1/demo/accounts, which
// only exists in demo mode; outside it the shortcut buttons are hidden.
import { state } from '../core/store.js';
import { api, DEMO_CONTEXT, ADMIN_PANE, setDemoToken, clearDemoToken } from '../core/api.js';
import { applySync, syncNow } from '../core/sync.js';

const demo = await api.get('demo/accounts');
export const DEMO_MODE = demo.ok;
export const DEMO_ACCOUNT = demo.ok ? demo.customer : null;
/** Demo driver accounts (fictional people, vehicles and plates). */
export const DRIVER_ACCOUNTS = demo.ok ? demo.drivers : [];
/** Demo vendor account: manages the demo stores it is assigned to (all 50 in the demo). */
export const VENDOR_ACCOUNT = demo.ok ? demo.vendor : null;
/** Demo super admin for the admin console (demo mode only). */
export const ADMIN_ACCOUNT = demo.ok ? demo.admin : null;

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
const MOBILE = /^(\+?63|0)9\d{9}$/;

export const normalizeContact = (v) => String(v || '').trim().toLowerCase().replace(/[\s-]/g, '');
export const isEmail = (v) => EMAIL.test(String(v).trim());
export const isMobile = (v) => MOBILE.test(normalizeContact(v));
export const maskPhone = (p) => { const d = String(p || '').replace(/\D/g, ''); return d.length >= 7 ? `${d.slice(0, 4)} ••• ${d.slice(-4)}` : 'Hidden'; };

export function validateSignIn({ contact, password }) {
  const errors = {};
  if (!String(contact || '').trim()) errors.contact = 'Enter your email address or mobile number.';
  else if (!isEmail(contact) && !isMobile(contact)) errors.contact = 'Use a valid email (name@example.com) or PH mobile (09XXXXXXXXX).';
  if (!password) errors.password = 'Enter your password.';
  return errors;
}

/** Returns { ok, error }. `simulate: 'network'` lets QA force a network failure without a request. */
export async function signIn({ contact, password }, { simulate = 'success', role = 'customer', storeId } = {}) {
  if (simulate === 'network') return { ok: false, error: 'We could not reach HatidKo (simulated network error). Please try again.' };
  const res = await api.post('auth/signin', { contact, password, role, storeId, context: DEMO_CONTEXT ? 'demo' : undefined });
  if (!res.ok) return { ok: false, error: res.error, fields: res.fields };
  if (res.demoToken) setDemoToken(res.demoToken);
  await syncNow();
  return { ok: true };
}

/** Simulator / ?demo= links: create this pane's own demo identity (demo mode only). */
export async function demoSignIn(role, { driverId, storeId } = {}) {
  const res = await api.post('demo/actor', { role, driverId, storeId });
  if (!res.ok) return false;
  setDemoToken(res.demoToken);
  return true;
}

export function validateSignUp(f) {
  const errors = {};
  if (String(f.firstName || '').trim().length < 2) errors.firstName = 'First name needs at least 2 characters.';
  if (String(f.lastName || '').trim().length < 2) errors.lastName = 'Last name needs at least 2 characters.';
  if (!String(f.contact || '').trim()) errors.contact = 'Enter either an email address or mobile number.';
  else if (!isEmail(f.contact) && !isMobile(f.contact)) errors.contact = 'Use a valid email or PH mobile number (09XXXXXXXXX).';
  if (String(f.password || '').length < 8) errors.password = 'Password must contain at least 8 characters.';
  if (f.password !== f.confirm) errors.confirm = 'Passwords must match.';
  if (!f.terms) errors.terms = 'Please accept the demo terms to continue.';
  return errors;
}

/** Returns { ok, error, fields } (the server re-checks every rule, incl. duplicates). */
export async function signUp(f, { role = 'customer' } = {}) {
  const res = await api.post('auth/signup', { role, firstName: f.firstName, lastName: f.lastName, contact: f.contact, password: f.password, confirm: f.confirm, terms: Boolean(f.terms), context: ADMIN_PANE ? 'demo' : undefined });
  if (!res.ok) return { ok: false, error: res.error, fields: res.fields || {} };
  // New vendors are signed in right away so they can create their store.
  if (res.session) await syncNow();
  return { ok: true, signedIn: Boolean(res.session) };
}

export async function signOut() {
  await api.post('auth/signout');
  if (DEMO_CONTEXT) setDemoToken(null); else clearDemoToken();
  applySync({ ok: true, session: null, bookings: [] });
}

export const role = () => state.session?.role || null;
export const isSignedIn = () => role() === 'customer';
export const isDriver = () => role() === 'driver';
export const isVendor = () => role() === 'vendor';
export const isAdmin = () => role() === 'admin';
/** Does the signed-in account's role grant this permission? (The server checks again.) */
export const hasPerm = (perm) => (state.session?.permissions || []).includes(perm);
/** The signed-in driver's profile (server session: driverId, vehicle, model, plate…). */
export const driverAccount = () => (isDriver() ? state.session : null);
