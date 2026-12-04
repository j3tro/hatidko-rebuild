import { html, icon } from '../core/html.js';
import { href } from '../core/router.js';
import { field, alertBox, demoOutcome } from './components.js';
import { DEMO_ACCOUNT } from '../models/session.js';

const VEHICLE_NAMES = { ebike: 'E-Bike', motorcycle: 'Motorcycle', tricycle: 'Tricycle', car: 'Car' };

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
      ${DEMO_ACCOUNT ? html`<button class="btn btn-soft btn-block" type="button" data-action="use-demo" data-testid="use-demo">${icon('user')} Use demo account</button>
      <p class="demo-cred">Demo: <code>${DEMO_ACCOUNT.contact}</code> / <code>${DEMO_ACCOUNT.password}</code></p>` : ''}
    </form>
    <p class="auth-switch">New to HatidKo? <a href="${href('/signup', { next })}">Create an account</a></p>
    <p class="auth-switch partner-links">Partner apps: <a href="#/driver/signin" data-testid="to-driver">Driver</a> · <a href="#/vendor/signin" data-testid="to-vendor">Vendor</a></p>
    <p class="auth-switch admin-link"><a href="#/admin/signin" data-testid="to-admin">Sign in as admin</a></p>
  </section>`;
}

export function signUpView({ next, app = 'customer' }) {
  const vendor = app === 'vendor';
  return html`<section class="auth ${vendor ? 'partner-auth app-vendor' : ''}">
    <div class="auth-hero">
      <img src="assets/brand/hatidko-brand.webp" alt="HatidKo logo" width="88" height="88">
      ${vendor ? html`<span class="role-badge role-vendor">Vendor app</span>` : ''}
      <h1>${vendor ? 'Open your store on HatidKo' : 'Create your account'}</h1>
      <p>${vendor ? 'Create a vendor account, then set up your store: name, category, location and products.' : 'One HatidKo account for rides, Pabili, Padala and the marketplace.'}</p>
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
      <button class="btn btn-primary btn-block btn-lg" type="submit" data-testid="signup-submit">${vendor ? 'Create vendor account' : 'Create account'}</button>
    </form>
    <p class="auth-switch">Already have an account? ${vendor ? html`<a href="#/vendor/signin" data-testid="to-vendor-signin">Vendor sign in</a>` : html`<a href="${href('/signin', { next })}">Sign in</a>`}</p>
  </section>`;
}

/** Driver / vendor sign-in (legacy: one login, routed by role; here each app has its own door). */
export function partnerSignInView({ app, next, stores = [], drivers = [], vendor }) {
  const isDriver = app === 'driver';
  return html`<section class="auth partner-auth app-${app}">
    <div class="auth-hero">
      <img src="assets/brand/hatidko-brand.webp" alt="HatidKo logo" width="88" height="88">
      <span class="role-badge role-${app}">${isDriver ? 'Driver app' : 'Vendor app'}</span>
      <h1>${isDriver ? 'Drive with HatidKo' : 'Sell on HatidKo'}</h1>
      <p>${isDriver ? 'Go online, accept ride and delivery requests, and track your earnings.' : 'Accept orders, manage your menu and see today’s sales.'}</p>
    </div>
    ${next && next !== `#/${app}` ? alertBox('info', 'Sign in to continue where you left off.') : ''}
    <form class="card form" id="partner-form" novalidate data-testid="partner-signin-form">
      <div class="form-alert" aria-live="assertive"></div>
      ${field({ id: 'contact', label: 'Email or mobile number', placeholder: 'name@example.com or 09XXXXXXXXX', required: true, attrs: 'autocomplete="username" inputmode="email"' })}
      <div class="field pw-field">
        <label for="password">Password<span class="req" aria-hidden="true"> *</span></label>
        <div class="pw-wrap"><input id="password" name="password" type="password" required aria-required="true" autocomplete="current-password" aria-describedby="password-err">
          <button type="button" class="pw-toggle" data-action="toggle-pw" aria-label="Show password" aria-pressed="false">${icon('eye')}</button></div>
        <p class="err" id="password-err" hidden></p>
      </div>
      ${isDriver ? '' : html`<div class="field"><label for="storeId">Demo store you manage</label>
        <select id="storeId" name="storeId" data-testid="vendor-store"><option value="">My store (the one I created)</option>${stores.map((s) => html`<option value="${s.id}">${s.id} · ${s.name}</option>`)}</select>
        <p class="hint">Your own account: keep “My store”. Demo vendor account: pick any of the demo stores to manage.</p></div>`}
      ${demoOutcome('simulate', ['success', 'network'])}
      <button class="btn btn-primary btn-block btn-lg" type="submit" data-testid="partner-signin-submit">Sign In</button>
      ${isDriver
        ? drivers.map((d) => html`<button class="btn btn-soft btn-block" type="button" data-action="use-demo" data-contact="${d.contact}" data-testid="${`use-demo-${d.driverId}`}">${icon(d.vehicle === 'car' ? 'car' : 'ride')} Use demo driver: ${d.firstName} (${VEHICLE_NAMES[d.vehicle] || d.vehicle})</button>`)
        : vendor ? html`<button class="btn btn-soft btn-block" type="button" data-action="use-demo" data-contact="${vendor.contact}" data-testid="use-demo-vendor">${icon('store')} Use demo vendor account</button>` : ''}
      ${(isDriver ? drivers[0] : vendor) ? html`<p class="demo-cred">Demo: <code>${isDriver ? drivers[0].contact : vendor.contact}</code> / <code>${isDriver ? drivers[0].password : vendor.password}</code></p>` : ''}
    </form>
    ${isDriver ? '' : html`<p class="auth-switch">New to HatidKo? <a href="#/vendor/signup" data-testid="to-vendor-signup">Create a vendor account</a></p>`}
    <p class="auth-switch">${isDriver ? html`Selling food or items? <a href="#/vendor/signin">Vendor sign in</a>` : html`Driving for HatidKo? <a href="#/driver/signin">Driver sign in</a>`} · <a href="#/">Customer app</a></p>
  </section>`;
}
