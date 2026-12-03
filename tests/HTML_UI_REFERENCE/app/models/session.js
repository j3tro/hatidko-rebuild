// Demo authentication. Mirrors legacy AuthController rules (source-verified):
// sign in with email OR mobile + password; sign-up needs first/last name
// (2+ chars), a valid email or mobile, and matching passwords of 8+ chars;
// duplicate email/mobile is rejected; customers are active immediately.
// Legacy roles (source-verified filters auth:customer / auth:driver / auth:merchant)
// map to the prototype roles customer / driver / vendor.
// Nothing here touches a server, and nothing is persisted to browser storage.
import { state, update } from '../core/store.js';
import { hash } from '../core/format.js';

export const DEMO_ACCOUNT = { role: 'customer', firstName: 'Juan', lastName: 'Dela Cruz', contact: 'demo@hatidko.test', password: 'Demo1234' };

/** Demo driver accounts (fictional people, vehicles and plates). */
export const DRIVER_ACCOUNTS = [
  { role: 'driver', driverId: 'D001', firstName: 'Pedro', lastName: 'Santos', contact: 'driver@hatidko.test', password: 'Driver1234',
    vehicle: 'motorcycle', model: 'Honda Click 125', color: 'Red', plate: 'NBA 4821', lgu: 'LGU-QC-04821', since: 'March 2024' },
  { role: 'driver', driverId: 'D002', firstName: 'Liza', lastName: 'Ramos', contact: 'driver2@hatidko.test', password: 'Driver1234',
    vehicle: 'car', model: 'Toyota Vios', color: 'White', plate: 'NEX 7745', lgu: 'LGU-PSG-07745', since: 'July 2023' },
];

/** Demo vendor account: manages one demo store, chosen at sign-in (default S001). */
export const VENDOR_ACCOUNT = { role: 'vendor', firstName: 'Carmen', lastName: 'Villanueva', contact: 'vendor@hatidko.test', password: 'Vendor1234' };

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
const MOBILE = /^(\+?63|0)9\d{9}$/;

export const normalizeContact = (v) => String(v || '').trim().toLowerCase().replace(/[\s-]/g, '');
export const isEmail = (v) => EMAIL.test(String(v).trim());
export const isMobile = (v) => MOBILE.test(normalizeContact(v));
/** Stable, non-reversible key that links a customer to their bookings across tabs. */
export const customerKey = (contact) => hash(`cust:${normalizeContact(contact)}`).toString(36);
export const maskPhone = (p) => { const d = String(p || '').replace(/\D/g, ''); return d.length >= 7 ? `${d.slice(0, 4)} ••• ${d.slice(-4)}` : 'Hidden'; };

function findAccount(contact, role = 'customer') {
  const c = normalizeContact(contact);
  const pool = role === 'driver' ? DRIVER_ACCOUNTS : role === 'vendor' ? [VENDOR_ACCOUNT] : [DEMO_ACCOUNT, ...state.accounts];
  return pool.find((a) => normalizeContact(a.contact) === c) || null;
}

export function validateSignIn({ contact, password }) {
  const errors = {};
  if (!String(contact || '').trim()) errors.contact = 'Enter your email address or mobile number.';
  else if (!isEmail(contact) && !isMobile(contact)) errors.contact = 'Use a valid email (name@example.com) or PH mobile (09XXXXXXXXX).';
  if (!password) errors.password = 'Enter your password.';
  return errors;
}

function startSession(account, extra = {}) {
  const { password, ...pub } = account; // never keep the password in the session
  update((s) => {
    s.session = { ...pub, ...extra };
    if (pub.role !== 'driver') s.driver.online = false;
  });
}

/** Returns { ok, error }. `simulate` lets QA force a network failure. */
export function signIn({ contact, password }, { simulate = 'success', role = 'customer', storeId } = {}) {
  if (simulate === 'network') return { ok: false, error: 'We could not reach HatidKo (simulated network error). Please try again.' };
  const account = findAccount(contact, role);
  if (!account || account.password !== password) return { ok: false, error: 'Invalid email or password.' };
  startSession(account, role === 'vendor' ? { storeId: storeId || 'S001' } : {});
  return { ok: true };
}

/** Simulator shortcut: sign a demo account in without typing (memory only). */
export function demoSignIn(role, { driverId, storeId } = {}) {
  if (role === 'driver') startSession(DRIVER_ACCOUNTS.find((d) => d.driverId === driverId) || DRIVER_ACCOUNTS[0]);
  else if (role === 'vendor') startSession(VENDOR_ACCOUNT, { storeId: storeId || 'S001' });
  else startSession(DEMO_ACCOUNT);
}

export function validateSignUp(f) {
  const errors = {};
  if (String(f.firstName || '').trim().length < 2) errors.firstName = 'First name needs at least 2 characters.';
  if (String(f.lastName || '').trim().length < 2) errors.lastName = 'Last name needs at least 2 characters.';
  if (!String(f.contact || '').trim()) errors.contact = 'Enter either an email address or mobile number.';
  else if (!isEmail(f.contact) && !isMobile(f.contact)) errors.contact = 'Use a valid email or PH mobile number (09XXXXXXXXX).';
  else if (findAccount(f.contact)) errors.contact = 'An account with that email or mobile number already exists.';
  if (String(f.password || '').length < 8) errors.password = 'Password must contain at least 8 characters.';
  if (f.password !== f.confirm) errors.confirm = 'Passwords must match.';
  if (!f.terms) errors.terms = 'Please accept the demo terms to continue.';
  return errors;
}

export function signUp(f) {
  update((s) => {
    s.accounts.push({ role: 'customer', firstName: f.firstName.trim(), lastName: f.lastName.trim(), contact: f.contact.trim(), password: f.password });
  });
  return { ok: true };
}

export function signOut() { update((s) => { s.session = null; s.driver.online = false; }); }
export const role = () => state.session?.role || null;
export const isSignedIn = () => role() === 'customer';
export const isDriver = () => role() === 'driver';
export const isVendor = () => role() === 'vendor';
export const driverAccount = () => (isDriver() ? DRIVER_ACCOUNTS.find((d) => d.driverId === state.session.driverId) : null);
