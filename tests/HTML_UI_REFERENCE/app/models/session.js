// Demo authentication. Mirrors legacy AuthController rules (source-verified):
// sign in with email OR mobile + password; sign-up needs first/last name
// (2+ chars), a valid email or mobile, and matching passwords of 8+ chars;
// duplicate email/mobile is rejected; customers are active immediately.
// Nothing here touches a server, and nothing is persisted to browser storage.
import { state, update } from '../core/store.js';

export const DEMO_ACCOUNT = { firstName: 'Juan', lastName: 'Dela Cruz', contact: 'demo@hatidko.test', password: 'Demo1234' };

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
const MOBILE = /^(\+?63|0)9\d{9}$/;

export const normalizeContact = (v) => String(v || '').trim().toLowerCase().replace(/[\s-]/g, '');
export const isEmail = (v) => EMAIL.test(String(v).trim());
export const isMobile = (v) => MOBILE.test(normalizeContact(v));

function findAccount(contact) {
  const c = normalizeContact(contact);
  return [DEMO_ACCOUNT, ...state.accounts].find((a) => normalizeContact(a.contact) === c) || null;
}

export function validateSignIn({ contact, password }) {
  const errors = {};
  if (!String(contact || '').trim()) errors.contact = 'Enter your email address or mobile number.';
  else if (!isEmail(contact) && !isMobile(contact)) errors.contact = 'Use a valid email (name@example.com) or PH mobile (09XXXXXXXXX).';
  if (!password) errors.password = 'Enter your password.';
  return errors;
}

/** Returns { ok, error }. `simulate` lets QA force a network failure. */
export function signIn({ contact, password }, { simulate = 'success' } = {}) {
  if (simulate === 'network') return { ok: false, error: 'We could not reach HatidKo (simulated network error). Please try again.' };
  const account = findAccount(contact);
  if (!account || account.password !== password) return { ok: false, error: 'Invalid email or password.' };
  update((s) => { s.session = { firstName: account.firstName, lastName: account.lastName, contact: account.contact }; });
  return { ok: true };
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
    s.accounts.push({ firstName: f.firstName.trim(), lastName: f.lastName.trim(), contact: f.contact.trim(), password: f.password });
  });
  return { ok: true };
}

export function signOut() { update((s) => { s.session = null; }); }
export const isSignedIn = () => Boolean(state.session);
