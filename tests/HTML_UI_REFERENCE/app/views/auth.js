import { html, icon } from '../core/html.js';
import { href } from '../core/router.js';
import { field, alertBox, demoOutcome } from './components.js';
import { DEMO_ACCOUNT } from '../models/session.js';

const nextLabel = (next) => {
  if (!next || next === '#/') return '';
  if (next.includes('checkout')) return 'checkout';
  if (next.includes('ride')) return 'your ride booking';
  if (next.includes('pabili')) return 'your Pabili request';
  if (next.includes('padala')) return 'your Padala booking';
  return 'where you left off';
};

export function signInView({ next, notice, contact = '' }) {
  const target = nextLabel(next);
  return html`<section class="auth">
    <div class="auth-hero">
      <img src="assets/brand/hatidko-brand.webp" alt="HatidKo logo" width="88" height="88">
      <h1>Welcome back</h1>
      <p>Sign in to book rides, send parcels and check out your cart.</p>
    </div>
    ${notice ? alertBox('success', notice) : ''}
    ${target ? alertBox('info', `After signing in, we'll take you back to ${target}.`) : ''}
    <form class="card form" id="signin-form" novalidate data-testid="signin-form">
      <div class="form-alert" aria-live="assertive"></div>
      ${field({ id: 'contact', label: 'Email or mobile number', value: contact, placeholder: 'name@example.com or 09XXXXXXXXX', required: true, attrs: 'autocomplete="username" inputmode="email"' })}
      <div class="field pw-field">
        <label for="password">Password<span class="req" aria-hidden="true"> *</span></label>
        <div class="pw-wrap"><input id="password" name="password" type="password" required aria-required="true" autocomplete="current-password" aria-describedby="password-err">
          <button type="button" class="pw-toggle" data-action="toggle-pw" aria-label="Show password" aria-pressed="false">${icon('eye')}</button></div>
        <p class="err" id="password-err" hidden></p>
      </div>
      ${demoOutcome('simulate', ['success', 'network'])}
      <button class="btn btn-primary btn-block btn-lg" type="submit" data-testid="signin-submit">Sign In</button>
      <button class="btn btn-soft btn-block" type="button" data-action="use-demo" data-testid="use-demo">${icon('user')} Use demo account</button>
      <p class="demo-cred">Demo: <code>${DEMO_ACCOUNT.contact}</code> / <code>${DEMO_ACCOUNT.password}</code></p>
    </form>
    <p class="auth-switch">New to HatidKo? <a href="${href('/signup', { next })}">Create an account</a></p>
  </section>`;
}

export function signUpView({ next }) {
  return html`<section class="auth">
    <div class="auth-hero">
      <img src="assets/brand/hatidko-brand.webp" alt="HatidKo logo" width="88" height="88">
      <h1>Create your account</h1>
      <p>One HatidKo account for rides, Pabili, Padala and the marketplace.</p>
    </div>
    <form class="card form" id="signup-form" novalidate data-testid="signup-form">
      <div class="form-alert" aria-live="assertive"></div>
      <div class="grid-2">
        ${field({ id: 'firstName', label: 'First name', required: true, attrs: 'autocomplete="given-name"' })}
        ${field({ id: 'lastName', label: 'Last name', required: true, attrs: 'autocomplete="family-name"' })}
      </div>
      ${field({ id: 'contact', label: 'Email or mobile number', placeholder: 'name@example.com or 09XXXXXXXXX', required: true, hint: 'Use either one. We use it to sign you in.', attrs: 'autocomplete="username"' })}
      ${field({ id: 'password', label: 'Password', type: 'password', required: true, hint: 'At least 8 characters.', attrs: 'autocomplete="new-password"' })}
      ${field({ id: 'confirm', label: 'Confirm password', type: 'password', required: true, attrs: 'autocomplete="new-password"' })}
      <div class="field check-field">
        <label class="check"><input type="checkbox" name="terms" id="terms" aria-describedby="terms-err"> I agree to the demo Terms and Privacy notice.</label>
        <p class="err" id="terms-err" hidden></p>
      </div>
      <button class="btn btn-primary btn-block btn-lg" type="submit" data-testid="signup-submit">Create account</button>
    </form>
    <p class="auth-switch">Already have an account? <a href="${href('/signin', { next })}">Sign in</a></p>
  </section>`;
}
