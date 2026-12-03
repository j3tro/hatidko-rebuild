import { $ } from '../core/html.js';
import { go } from '../core/router.js';
import { signInView, signUpView } from '../views/auth.js';
import { DEMO_ACCOUNT, validateSignIn, signIn, validateSignUp, signUp, isSignedIn } from '../models/session.js';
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
    if (t.dataset.action === 'use-demo') {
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
    await wait(500);
    const res = signIn(data, { simulate: data.simulate === 'network' ? 'network' : 'success' });
    setLoading(btn, false);
    if (!res.ok) {
      alert.innerHTML = `<div class="alert alert-error" role="alert">${res.error}</div>`;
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
    await wait(600);
    signUp(data);
    setLoading(btn, false);
    // Legacy parity: after registration the customer is sent to Sign In.
    handoff = { notice: 'Your HatidKo account is ready. Please sign in.', contact: data.contact };
    go('/signin', { next });
  });
}
