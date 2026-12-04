import { $, escapeHtml } from '../core/html.js';
import { go } from '../core/router.js';
import { signInView, signUpView, partnerSignInView } from '../views/auth.js';
import { DEMO_ACCOUNT, DRIVER_ACCOUNTS, VENDOR_ACCOUNT, validateSignIn, signIn, validateSignUp, signUp, isSignedIn, role } from '../models/session.js';
import { catalog } from '../models/catalog.js';
import { readForm, showErrors, setLoading, toast, wait } from './ui.js';

// One-shot handoff from sign-up to sign-in (kept in memory, never in the URL).
let handoff = null;

const safeNext = (next) => (next && next.startsWith('#/') && !next.startsWith('#/sign') ? next : '#/');

export function mountSignIn(root, { query }) {
  const next = safeNext(query.next);
  if (isSignedIn()) { location.hash = next; return; }
  const h = handoff; handoff = null;
  root.innerHTML = signInView({ next, notice: h?.notice, contact: h?.contact });
  const form = $('#signin-form', root);

  root.addEventListener('click', (e) => {
    const t = e.target.closest('[data-action]');
    if (!t) return;
    if (t.dataset.action === 'use-demo' && DEMO_ACCOUNT) {
      form.contact.value = DEMO_ACCOUNT.contact;
      form.password.value = DEMO_ACCOUNT.password;
      form.contact.focus();
    }
    if (t.dataset.action === 'toggle-pw') {
      const show = form.password.type === 'password';
      form.password.type = show ? 'text' : 'password';
      t.setAttribute('aria-pressed', String(show));
      t.setAttribute('aria-label', show ? 'Hide password' : 'Show password');
    }
  });

  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    const data = readForm(form);
    const alert = $('.form-alert', form);
    alert.innerHTML = '';
    if (!showErrors(form, validateSignIn(data))) return;
    const btn = form.querySelector('[type=submit]');
    setLoading(btn, true, 'Signing in…');
    await wait(250);
    const res = await signIn(data, { simulate: data.simulate === 'network' ? 'network' : 'success' });
    setLoading(btn, false);
    if (!res.ok) {
      alert.innerHTML = `<div class="alert alert-error" role="alert">${escapeHtml(res.error)}</div>`;
      form.password.value = '';
      form.password.focus();
      return;
    }
    toast('Welcome back to HatidKo.', 'success');
    location.hash = next;
  });
}

export function mountSignUp(root, { query }) {
  const next = safeNext(query.next);
  if (isSignedIn()) { location.hash = next; return; }
  root.innerHTML = signUpView({ next });
  const form = $('#signup-form', root);
  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    const data = readForm(form);
    if (!showErrors(form, validateSignUp(data))) return;
    const btn = form.querySelector('[type=submit]');
    setLoading(btn, true, 'Creating account…');
    const res = await signUp(data);
    setLoading(btn, false);
    if (!res.ok) {
      showErrors(form, res.fields || {});
      if (!Object.keys(res.fields || {}).length) $('.form-alert', form).innerHTML = `<div class="alert alert-error" role="alert">${escapeHtml(res.error)}</div>`;
      return;
    }
    // Legacy parity: after registration the customer is sent to Sign In.
    handoff = { notice: 'Your HatidKo account is ready. Please sign in.', contact: data.contact };
    go('/signin', { next });
  });
}

/* ---------- vendor sign-up (drivers and admins are created by HatidKo) ---------- */
export function mountVendorSignUp(root) {
  if (role() === 'vendor') { go('/vendor', null, { replace: true }); return; }
  root.innerHTML = signUpView({ next: '#/vendor', app: 'vendor' });
  const form = $('#signup-form', root);
  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    const data = readForm(form);
    if (!showErrors(form, validateSignUp(data))) return;
    const btn = form.querySelector('[type=submit]');
    setLoading(btn, true, 'Creating account…');
    const res = await signUp(data, { role: 'vendor' });
    setLoading(btn, false);
    if (!res.ok) {
      showErrors(form, res.fields || {});
      if (!Object.keys(res.fields || {}).length) $('.form-alert', form).innerHTML = `<div class="alert alert-error" role="alert">${escapeHtml(res.error)}</div>`;
      return;
    }
    if (!res.signedIn) { go('/vendor/signin'); return; }
    toast('Your vendor account is ready. Now create your store.', 'success');
    go('/vendor/store/new');
  });
}

/* ---------- driver & vendor sign-in ---------- */
export function mountPartnerSignIn(app) {
  return (root, { query }) => {
    const next = query.next && query.next.startsWith(`#/${app}`) ? query.next : `#/${app}`;
    if (role() === app) { location.hash = next; return; }
    root.innerHTML = partnerSignInView({ app, next, stores: catalog.stores, drivers: DRIVER_ACCOUNTS, vendor: VENDOR_ACCOUNT });
    const form = $('#partner-form', root);
    root.addEventListener('click', (e) => {
      const t = e.target.closest('[data-action]');
      if (!t) return;
      if (t.dataset.action === 'use-demo') {
        const acc = app === 'driver' ? DRIVER_ACCOUNTS.find((d) => d.contact === t.dataset.contact) : VENDOR_ACCOUNT;
        if (!acc) return;
        form.contact.value = acc.contact; form.password.value = acc.password;
        form.querySelector('[type=submit]').focus();
      }
      if (t.dataset.action === 'toggle-pw') {
        const show = form.password.type === 'password';
        form.password.type = show ? 'text' : 'password';
        t.setAttribute('aria-pressed', String(show));
        t.setAttribute('aria-label', show ? 'Hide password' : 'Show password');
      }
    });
    form.addEventListener('submit', async (e) => {
      e.preventDefault();
      const data = readForm(form);
      const alert = $('.form-alert', form);
      alert.innerHTML = '';
      if (!showErrors(form, validateSignIn(data))) return;
      const btn = form.querySelector('[type=submit]');
      setLoading(btn, true, 'Signing in…');
      await wait(250);
      const res = await signIn(data, { simulate: data.simulate === 'network' ? 'network' : 'success', role: app, storeId: data.storeId });
      setLoading(btn, false);
      if (!res.ok) {
        alert.innerHTML = `<div class="alert alert-error" role="alert">${escapeHtml(res.error)}</div>`;
        form.password.value = ''; form.password.focus();
        return;
      }
      toast(app === 'driver' ? 'Signed in. Go online to receive requests.' : 'Signed in to your store.', 'success');
      location.hash = next;
    });
  };
}
