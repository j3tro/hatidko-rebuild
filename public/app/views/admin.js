// Admin console views (pure templates). Data comes from models/admin.js.
import { html, icon, raw } from '../core/html.js';
import { peso, dateTime, plural } from '../core/format.js';
import { pageHead, emptyState, field, alertBox } from './components.js';
import { ACCOUNT_TYPES, typeLabel, VEHICLES, can, movementLabel } from '../models/admin.js';
import { hbarChart } from './charts.js';

const initials = (a) => `${(a.firstName || '?')[0]}${(a.lastName || '')[0] || ''}`.toUpperCase();
const statusPill = (s) => html`<span class="pill ${s === 'active' ? 'pill-ok' : 'pill-bad'}">${s === 'active' ? 'Active' : 'Suspended'}</span>`;
const topupPill = (s) => html`<span class="pill ${s === 'Approved' ? 'pill-ok' : s === 'Rejected' ? 'pill-bad' : 'pill-live'}">${s === 'Pending verification' ? 'Pending' : s}</span>`;
const signed = (n) => html`<b class="${n < 0 ? 'neg' : 'pos'}">${n < 0 ? '−' : '+'}${peso(Math.abs(n))}</b>`;
const contact = (a) => a.email || a.mobile || 'No contact';

export const ADMIN_NAV = [
  { key: 'a-home', label: 'Dashboard', icon: 'chart', path: '/admin' },
  { key: 'a-accounts', label: 'Accounts', icon: 'user', path: '/admin/accounts' },
  { key: 'a-topups', label: 'Top-ups', icon: 'wallet', path: '/admin/topups' },
  { key: 'a-roles', label: 'Roles', icon: 'shield', path: '/admin/roles' },
  { key: 'a-stores', label: 'Stores', icon: 'store', path: '/admin/stores' },
  { key: 'a-pricing', label: 'Pricing', icon: 'tag', path: '/admin/pricing' },
  { key: 'a-map', label: 'Map', icon: 'pin', path: '/admin/map' },
  { key: 'a-sim', label: 'Simulator', icon: 'flask', path: '/admin/simulator', perm: 'simulator.use' },
  { key: 'a-settings', label: 'Settings', icon: 'doc', path: '/admin/settings' },
];

/* ---------------- sign in ---------------- */

export function adminSignInView({ next, demo }) {
  return html`<section class="auth partner-auth app-admin">
    <div class="auth-hero">
      <img src="assets/brand/hatidko-brand.webp" alt="HatidKo logo" width="88" height="88">
      <span class="role-badge role-admin">Admin console</span>
      <h1>HatidKo Admin</h1>
      <p>Manage accounts, roles, top-ups and driver credit.</p>
    </div>
    ${next && next !== '#/admin' ? alertBox('info', 'Sign in to continue where you left off.') : ''}
    <form class="card form" id="admin-form" novalidate data-testid="admin-signin-form">
      <div class="form-alert" aria-live="assertive"></div>
      ${field({ id: 'contact', label: 'Email or mobile number', placeholder: 'name@example.com', required: true, attrs: 'autocomplete="username" inputmode="email"' })}
      <div class="field pw-field">
        <label for="password">Password<span class="req" aria-hidden="true"> *</span></label>
        <div class="pw-wrap"><input id="password" name="password" type="password" required aria-required="true" autocomplete="current-password" aria-describedby="password-err">
          <button type="button" class="pw-toggle" data-action="toggle-pw" aria-label="Show password" aria-pressed="false">${icon('eye')}</button></div>
        <p class="err" id="password-err" hidden></p>
      </div>
      <button class="btn btn-primary btn-block btn-lg" type="submit" data-testid="admin-signin-submit">Sign In</button>
      ${demo ? html`<button class="btn btn-soft btn-block" type="button" data-action="use-demo" data-testid="use-demo-admin">${icon('shield')} Use demo super admin</button>
        <p class="demo-cred">Demo: <code>${demo.contact}</code> / <code>${demo.password}</code></p>` : ''}
    </form>
    <p class="auth-switch"><a href="#/">Customer app</a> · <a href="#/driver/signin">Driver</a> · <a href="#/vendor/signin">Vendor</a></p>
  </section>`;
}

/* ---------------- dashboard ---------------- */

export function adminHomeView(o, me) {
  const n = (t) => Object.values(o.counts[t] || {}).reduce((a, b) => a + b, 0);
  const sus = (t) => o.counts[t]?.suspended || 0;
  const pend = o.pending.wallet.count + o.pending.credit.count;
  return html`${pageHead(`Hello, ${me.firstName}`, { sub: `${me.roleLabel} · HatidKo admin console` })}
  <section class="stat-row admin-stats" aria-label="Accounts">
    ${ACCOUNT_TYPES.map((t) => html`<a class="stat" href="#/admin/accounts?type=${t.key}" data-testid="${`count-${t.key}`}"><small>${t.label}</small><strong>${n(t.key)}</strong><span>${sus(t.key) ? `${sus(t.key)} suspended` : 'all active'}</span></a>`)}
  </section>
  <section class="insights" aria-labelledby="ins-title" data-insights></section>
  <div class="admin-grid">
    <section class="card">
      <div class="card-title-row"><h2 class="card-title">Needs review</h2>${pend ? html`<span class="pill pill-live">${plural(pend, 'top-up')}</span>` : ''}</div>
      <ul class="plain-list">
        <li><span>Customer wallet top-ups<small class="muted block">${peso(o.pending.wallet.amount)} waiting</small></span><a class="btn btn-soft btn-sm" href="#/admin/topups?kind=wallet" data-testid="review-wallet">${o.pending.wallet.count} to review</a></li>
        <li><span>Driver credit top-ups<small class="muted block">${peso(o.pending.credit.amount)} waiting</small></span><a class="btn btn-soft btn-sm" href="#/admin/topups?kind=credit" data-testid="review-credit">${o.pending.credit.count} to review</a></li>
      </ul>
    </section>
    <section class="card">
      <h2 class="card-title">Driver credit</h2>
      <dl class="summary">
        <div><dt>Service charge per job</dt><dd data-testid="dash-pct">${o.settings.driver_service_charge_pct}% of the fare</dd></div>
        <div><dt>Minimum credit to accept jobs</dt><dd>${peso(o.settings.driver_min_credit)}</dd></div>
        <div><dt>Charges deducted today</dt><dd>${peso(o.today.chargeTotal)} <small class="muted">(${plural(o.today.charges, 'job')})</small></dd></div>
      </dl>
      ${can('settings.manage') ? html`<a class="link-btn" href="#/admin/settings">Change these settings</a>` : ''}
    </section>
    <section class="card">
      <div class="card-title-row"><h2 class="card-title">Low credit drivers</h2><span class="muted">${o.lowCreditCount} below ${peso(o.settings.driver_min_credit)}</span></div>
      ${o.lowCredit.length ? html`<ul class="plain-list">${o.lowCredit.map((d) => html`<li><a href="#/admin/accounts/${d.userId}"><strong>${d.name}</strong><small class="muted block">${d.driverId} · ${d.plate}</small></a><b class="neg">${peso(d.credit)}</b></li>`)}</ul>`
        : html`<p class="muted">Every active driver can take jobs.</p>`}
    </section>
    <section class="card">
      <h2 class="card-title">Recent admin activity</h2>
      ${auditList(o.audit)}
    </section>
  </div>`;
}

export const INSIGHT_PERIODS = [['7d', 'Last 7 days'], ['30d', 'Last 30 days'], ['all', 'All time']];

/** Dashboard leaderboards: period chips in one row, then four ranked bar charts. */
export function insightsView(ins, period, busy = false) {
  const n = (word) => (v) => plural(v, word);
  const charts = ins ? [
    hbarChart({ id: 'services', title: 'Most used services', sub: 'Bookings, not counting cancelled ones', unit: n('booking'), emptyText: 'No bookings in this period.',
      rows: ins.services.map((r) => ({ label: r.label, value: r.value, tip: [`${r.completed} completed`, `${peso(r.amount)} from completed`] })) }),
    hbarChart({ id: 'stores', title: 'Top stores', sub: 'Marketplace orders', unit: n('order'), emptyText: 'No Marketplace orders in this period.',
      rows: ins.stores.map((r) => ({ label: r.label, sub: r.key, value: r.value, href: `#/admin/stores/${r.key}`, tip: [`${r.completed} completed`, `${peso(r.amount)} in item sales`] })) }),
    hbarChart({ id: 'drivers', title: 'Top drivers', sub: 'Completed jobs', unit: n('job'), emptyText: 'No completed jobs in this period.',
      rows: ins.drivers.map((r) => ({ label: r.label, sub: r.sub, value: r.value, href: `#/admin/accounts/${r.userId}`, tip: [`${peso(r.amount)} earned`, r.rating != null ? `${r.rating.toFixed(1)} ★ rating` : 'No ratings yet'] })) }),
    hbarChart({ id: 'customers', title: 'Top customers', sub: 'Bookings, not counting cancelled ones', unit: n('booking'), emptyText: 'No bookings in this period.',
      rows: ins.customers.map((r) => ({ label: r.label, value: r.value, href: `#/admin/accounts/${r.userId}`, tip: [`${r.completed} completed`, `${peso(r.amount)} spent`] })) }),
  ] : [];
  return html`<div class="insights-head">
      <h2 class="section-title" id="ins-title">Top performers</h2>
      <div class="chips-row" role="group" aria-label="Period">${INSIGHT_PERIODS.map(([k, l]) => html`<button type="button" class="chip ${period === k ? 'active' : ''}" aria-pressed="${String(period === k)}" data-action="period" data-period="${k}" data-testid="${`period-${k}`}">${l}</button>`)}</div>
    </div>
    <div class="insights-grid ${busy ? 'is-busy' : ''}" aria-busy="${String(busy)}">${ins ? charts
      : html`<div class="admin-loading" role="status"><span class="load-dots"><i></i><i></i><i></i></span> Loading charts…</div>`}</div>`;
}

export function auditList(list) {
  return list.length ? html`<ul class="audit-list" data-testid="audit-list">${list.map((a) => html`<li>
      <span class="audit-dot" aria-hidden="true"></span>
      <div><p>${a.detail}</p><small class="muted">${a.admin} · ${dateTime(a.at)}${a.targetType === 'user' ? html` · <a href="#/admin/accounts/${a.targetId}">account #${a.targetId}</a>` : ''}${a.targetType === 'store' ? html` · <a href="#/admin/stores/${a.targetId}">store ${a.targetId}</a>` : ''}</small></div>
    </li>`)}</ul>` : html`<p class="muted">No admin actions yet.</p>`;
}

/* ---------------- accounts ---------------- */

export function accountsView({ res, q, roles }) {
  const typeRoles = roles.filter((r) => r.type === res.type);
  const filters = html`<div class="admin-filters">
    <div class="search-box">${icon('search')}<label class="sr-only" for="acc-q">Search accounts</label>
      <input id="acc-q" type="search" placeholder="Name, email, mobile, driver ID or plate" value="${q.q || ''}" autocomplete="off" data-testid="account-search"></div>
    <label class="sr-only" for="acc-status">Status</label>
    <select id="acc-status" data-filter="status"><option value="">Any status</option>
      ${['active', 'suspended'].map((s) => html`<option value="${s}" ${q.status === s ? raw('selected') : ''}>${s === 'active' ? 'Active' : 'Suspended'}</option>`)}</select>
    <label class="sr-only" for="acc-role">Role</label>
    <select id="acc-role" data-filter="role"><option value="">Any role</option>
      ${typeRoles.map((r) => html`<option value="${r.key}" ${q.role === r.key ? raw('selected') : ''}>${r.label}</option>`)}</select>
    ${res.type !== 'admin' ? html`<label class="sr-only" for="acc-test">Test accounts</label>
    <select id="acc-test" data-filter="test" data-testid="account-test-filter"><option value="">All accounts</option><option value="1" ${q.test ? raw('selected') : ''}>Test accounts only</option></select>` : ''}
  </div>`;
  return html`${pageHead('Accounts', { sub: 'Customers, drivers, vendors and admins', action: can('accounts.manage') && (res.type !== 'admin' || can('roles.manage'))
    ? html`<a class="btn btn-primary btn-sm" href="#/admin/accounts/new?type=${res.type}" data-testid="new-account">${icon('plus')} New ${typeLabel(res.type).toLowerCase()}</a>` : '' })}
  <div class="tabs" role="tablist" aria-label="Account type">${ACCOUNT_TYPES.map((t) => html`<a role="tab" class="tab ${res.type === t.key ? 'active' : ''}" aria-selected="${String(res.type === t.key)}" href="#/admin/accounts?type=${t.key}" data-testid="${`atab-${t.key}`}">${t.label}</a>`)}</div>
  ${filters}
  <p class="muted result-line" data-testid="account-total">${plural(res.total, 'account')}${q.q ? ` for “${q.q}”` : ''}</p>
  ${res.list.length ? html`<ul class="acc-list" data-testid="account-list">${res.list.map((a) => html`<li>
      <a class="acc-row ${a.status !== 'active' ? 'is-off' : ''}" href="#/admin/accounts/${a.id}" data-testid="account-row" data-id="${a.id}">
        <span class="avatar">${initials(a)}</span>
        <span class="acc-main"><strong>${a.firstName} ${a.lastName}${a.demo ? html` <span class="tag-mini">Demo</span>` : ''}${a.test ? html` <span class="tag-mini test" data-testid="test-tag">Test</span>` : ''}</strong>
          <small>${contact(a)}${a.driver ? ` · ${a.driver.id} · ${a.driver.plate}` : ''}${a.storeCount != null ? ` · ${plural(a.storeCount, 'store')}` : ''}</small></span>
        <span class="acc-side">
          <span class="role-chip">${a.roleLabel}</span>
          ${statusPill(a.status)}
          ${a.wallet != null ? html`<small>Wallet ${peso(a.wallet)}</small>` : ''}
          ${a.credit != null ? html`<small class="${a.credit < 0 ? 'neg' : ''}">Credit ${peso(a.credit)}</small>` : ''}
        </span>
        ${icon('chev')}
      </a></li>`)}</ul>
    ${res.pages > 1 ? html`<nav class="pager" aria-label="Pages">
      <button type="button" class="btn btn-ghost btn-sm" data-page="${res.page - 1}" ${res.page <= 1 ? raw('disabled') : ''}>Previous</button>
      <span>Page ${res.page} of ${res.pages}</span>
      <button type="button" class="btn btn-ghost btn-sm" data-page="${res.page + 1}" ${res.page >= res.pages ? raw('disabled') : ''}>Next</button></nav>` : ''}`
    : emptyState({ iconName: 'user', title: 'No accounts found', body: q.q || q.status || q.role || q.test ? 'Try another search or filter.' : 'No accounts of this type yet.' })}`;
}

/** Create / edit form. `a` is null for a new account. */
export function accountFormView({ a, type, roles, stores, catalog, errors = {} }) {
  const editing = Boolean(a);
  const t = editing ? a.type : type;
  const v = a || { firstName: '', lastName: '', email: '', mobile: '', status: 'active', roleKey: t, driver: {}, stores: [] };
  const err = (k) => html`<p class="err" ${errors[k] ? '' : raw('hidden')}>${errors[k] || ''}</p>`;
  const manage = can('accounts.manage') && (t !== 'admin' || can('roles.manage'));
  const dis = manage ? '' : raw('disabled');
  const myStores = new Set((v.stores || []).map((s) => s.id));
  const d = v.driver || {};
  return html`
  <form class="admin-form" novalidate data-testid="account-form" data-type="${t}">
    <fieldset class="card stack" ${dis}>
      <h2 class="card-title">Profile</h2>
      <div class="grid-2">
        ${textField('firstName', 'First name', v.firstName, errors, { required: true })}
        ${textField('lastName', 'Last name', v.lastName, errors, { required: true })}
        ${textField('email', 'Email', v.email || '', errors, { type: 'email', hint: 'Used to sign in.' })}
        ${textField('mobile', 'Mobile number', v.mobile || '', errors, { hint: '09XXXXXXXXX. Optional if there is an email.' })}
      </div>
      ${editing ? '' : textField('password', 'Temporary password', '', errors, { type: 'password', required: true, hint: 'At least 8 characters. Share it privately; they can sign in right away.' })}
    </fieldset>
    <fieldset class="card stack" ${dis}>
      <h2 class="card-title">Access</h2>
      <div class="grid-2">
        <div class="field ${errors.type ? 'has-error' : ''}"><label for="f-type">Account type</label>
          <select id="f-type" name="type" data-testid="f-type">${ACCOUNT_TYPES.filter((x) => x.key !== 'admin' || can('roles.manage') || t === 'admin').map((x) => html`<option value="${x.key}" ${x.key === t ? raw('selected') : ''}>${x.one}</option>`)}</select>
          ${editing ? html`<p class="hint">Changing the type changes which app they sign in to.</p>` : ''}${err('type')}</div>
        <div class="field"><label for="f-role">Role</label>
          <select id="f-role" name="roleKey" data-testid="f-role">${roleOptions(roles, t, v.roleKey)}</select>
          <p class="hint" data-role-hint></p></div>
      </div>
      <div class="perm-preview" data-perm-preview></div>
      ${t !== 'admin' ? html`<label class="check" data-test-flag><input type="checkbox" name="isTest" data-testid="f-test" ${v.test ? raw('checked') : ''}>
        <span><strong>Test account</strong><small class="muted block">For trying HatidKo out in the admin simulator. Simulator bots only move test customers' bookings, and "Clear test bookings" deletes them.</small></span></label>` : ''}
      ${editing ? html`<div class="grid-2">
        <div class="field"><label for="f-status">Status</label>
          <select id="f-status" name="status" data-testid="f-status"><option value="active" ${v.status === 'active' ? raw('selected') : ''}>Active: can sign in</option><option value="suspended" ${v.status === 'suspended' ? raw('selected') : ''}>Suspended: cannot sign in</option></select></div>
        ${textField('statusNote', 'Reason for suspension', v.statusNote || '', errors, { hint: 'Required when suspending. Visible to admins only.' })}
      </div>` : ''}
    </fieldset>
    <fieldset class="card stack type-only" data-only="driver" ${dis} ${t === 'driver' ? '' : raw('hidden')}>
      <h2 class="card-title">Driver & vehicle</h2>
      <div class="grid-2">
        <div class="field ${errors['driver.vehicle'] ? 'has-error' : ''}"><label for="f-vehicle">Vehicle type</label>
          <select id="f-vehicle" name="driver.vehicle">${VEHICLES.map((x) => html`<option value="${x.value}" ${x.value === (d.vehicle || 'motorcycle') ? raw('selected') : ''}>${x.label}</option>`)}</select>${err('driver.vehicle')}</div>
        ${textField('driver.model', 'Make & model', d.model || '', errors, { placeholder: 'e.g. Honda Click 125' })}
        ${textField('driver.color', 'Colour', d.color || '', errors)}
        ${textField('driver.plate', 'Plate number', d.plate || '', errors)}
        ${textField('driver.lgu', 'LGU permit no. (optional)', d.lgu || '', errors)}
      </div>
    </fieldset>
    <fieldset class="card stack type-only" data-only="vendor" ${dis} ${t === 'vendor' ? '' : raw('hidden')}>
      <div class="card-title-row"><h2 class="card-title">Stores they manage</h2><small class="muted" data-store-count>${myStores.size} selected</small></div>
      <div class="search-box">${icon('search')}<label class="sr-only" for="store-q">Find a store</label><input id="store-q" type="search" placeholder="Find a store" autocomplete="off"></div>
      <div class="store-picks ${errors.stores ? 'has-error' : ''}" data-testid="store-picks">${stores.map((s) => html`<label class="check store-pick" data-name="${`${s.id} ${s.name} ${s.area}`.toLowerCase()}">
        <input type="checkbox" name="stores" value="${s.id}" ${myStores.has(s.id) ? raw('checked') : ''}><span><strong>${s.name}</strong><small class="muted block">${s.id} · ${s.type === 'food' ? 'Food' : 'Items'} · ${s.area}</small></span></label>`)}</div>
      ${err('stores')}
    </fieldset>
    ${manage ? html`<div class="form-actions">
      <button type="submit" class="btn btn-primary" data-testid="save-account">${icon('check')} ${editing ? 'Save changes' : `Create ${typeLabel(t).toLowerCase()}`}</button>
      <a class="btn btn-ghost" href="${editing ? '#/admin/accounts?type=' + t : '#/admin/accounts?type=' + t}">Cancel</a>
    </div>` : html`<p class="muted">Your admin role can view this account but not change it.</p>`}
  </form>`;
}

export function roleOptions(roles, type, selected) {
  return roles.filter((r) => r.type === type).map((r) => html`<option value="${r.key}" ${r.key === selected ? raw('selected') : ''}>${r.label}${r.system ? '' : ' (custom)'}</option>`);
}

function textField(name, label, value, errors, { type = 'text', required = false, hint = '', placeholder = '' } = {}) {
  const id = `f-${name.replace('.', '-')}`;
  return html`<div class="field ${errors[name] ? 'has-error' : ''}">
    <label for="${id}">${label}${required ? html`<span class="req" aria-hidden="true"> *</span>` : ''}</label>
    <input id="${id}" name="${name}" type="${type}" value="${value}" placeholder="${placeholder}" ${errors[name] ? raw('aria-invalid="true"') : ''} ${type === 'password' ? raw('autocomplete="new-password"') : ''}>
    ${hint ? html`<p class="hint">${hint}</p>` : ''}
    <p class="err" ${errors[name] ? '' : raw('hidden')}>${errors[name] || ''}</p>
  </div>`;
}

export function accountDetailView({ a, roles, stores, catalog }) {
  const money = a.type === 'customer' ? walletCard(a) : a.type === 'driver' ? creditCard(a) : '';
  return html`${pageHead(`${a.firstName} ${a.lastName}`, { back: `#/admin/accounts?type=${a.type}`, sub: `${typeLabel(a.type)} #${a.id} · ${a.roleLabel}${a.demo ? ' · demo account' : ''}${a.test ? ' · test account' : ''}` })}
  <div class="acc-head card">
    <span class="avatar lg">${initials(a)}</span>
    <div class="grow"><strong>${contact(a)}</strong>
      <small class="muted block">Joined ${a.createdAt ? a.createdAt.slice(0, 10) : '—'} · Last sign-in ${a.lastLoginAt ? a.lastLoginAt.slice(0, 16) : 'never recorded'}</small>
      ${a.status === 'suspended' && a.statusNote ? html`<small class="neg block">Suspended: ${a.statusNote}</small>` : ''}</div>
    ${statusPill(a.status)}
    ${can('accounts.manage') && (a.type !== 'admin' || can('roles.manage')) ? html`<button type="button" class="btn btn-ghost btn-sm" data-action="password" data-testid="reset-password">${icon('shield')} Reset password</button>` : ''}
  </div>
  ${a.stats ? html`<section class="stat-row" aria-label="Activity">
    <div class="stat"><small>Bookings</small><strong>${a.stats.bookings}</strong><span>${a.stats.completed} completed</span></div>
    <div class="stat"><small>Cancelled</small><strong>${a.stats.cancelled}</strong><span>no rider, rejected or cancelled</span></div>
    <div class="stat"><small>Last booking</small><strong class="sm">${a.stats.lastAt ? dateTime(a.stats.lastAt) : '—'}</strong><span>${a.activeJob ? `On job ${a.activeJob}` : a.driver ? (a.driver.online ? 'Online now' : 'Offline') : ''}</span></div>
  </section>` : ''}
  <div class="admin-cols">
    <div class="stack">${accountFormView({ a, roles, stores, catalog })}</div>
    <div class="stack">${money}
      ${a.driver ? html`<section class="card" data-testid="driver-reviews"><h2 class="card-title">Rider rating & reviews</h2><div data-driver-reviews><p class="muted">Loading reviews…</p></div></section>` : ''}
      <section class="card"><h2 class="card-title">Admin activity on this account</h2>${auditList(a.audit)}</section>
    </div>
  </div>`;
}

function walletCard(a) {
  const w = a.wallet;
  return html`<section class="card money-card" data-testid="wallet-card">
    <div class="card-title-row"><h2 class="card-title">Wallet</h2>${w.pending ? html`<a class="pill pill-live" href="#/admin/topups?kind=wallet">${w.pending} pending</a>` : ''}</div>
    <p class="money-big" data-testid="admin-wallet-balance">${peso(w.balance)}</p>
    ${can('wallet.manage') ? html`<div class="btn-row"><button type="button" class="btn btn-soft btn-sm" data-action="wallet-add" data-testid="wallet-add">${icon('plus')} Add</button><button type="button" class="btn btn-ghost btn-sm" data-action="wallet-deduct">${icon('minus')} Deduct</button></div>` : ''}
    ${w.logs.length ? html`<ul class="ledger">${w.logs.slice(0, 15).map((l) => html`<li><span><strong>${l.type === 'topup' ? 'GCash top-up' : l.amount < 0 ? 'Deducted by HatidKo' : 'Added by HatidKo'}</strong><small class="muted block">${dateTime(l.at)}${l.note ? ` · ${l.note}` : ''}</small></span><span class="ledger-side">${signed(l.amount)}${l.type === 'topup' ? topupPill(l.status) : ''}</span></li>`)}</ul>` : html`<p class="muted">No wallet activity yet.</p>`}
  </section>`;
}

function creditCard(a) {
  const c = a.credit;
  if (!c) return '';
  const low = c.balance < c.minCredit;
  return html`<section class="card money-card" data-testid="credit-card">
    <div class="card-title-row"><h2 class="card-title">Driver credit</h2>${low ? html`<span class="pill pill-bad">Below minimum</span>` : html`<span class="pill pill-ok">Can take jobs</span>`}</div>
    <p class="money-big ${c.balance < 0 ? 'neg' : ''}" data-testid="admin-credit-balance">${peso(c.balance)}</p>
    <p class="muted small">${c.chargePct}% service charge is deducted after each completed job. Minimum to accept jobs: ${peso(c.minCredit)}.</p>
    ${can('credit.manage') ? html`<div class="btn-row"><button type="button" class="btn btn-soft btn-sm" data-action="credit-add" data-testid="credit-add">${icon('plus')} Load credit</button><button type="button" class="btn btn-ghost btn-sm" data-action="credit-deduct">${icon('minus')} Deduct</button></div>` : ''}
    ${c.logs.length ? html`<ul class="ledger" data-testid="credit-ledger">${c.logs.map((l) => html`<li><span><strong>${movementLabel(l)}</strong><small class="muted block">${dateTime(l.at)}${l.bookingId ? ` · ${l.bookingId}` : ''}${l.reference ? ` · Ref ${l.reference}` : ''}${l.note && l.type !== 'charge' ? ` · ${l.note}` : ''}</small></span><span class="ledger-side">${signed(l.amount)}${l.type === 'topup' ? topupPill(l.status) : ''}</span></li>`)}</ul>` : html`<p class="muted">No credit activity yet.</p>`}
  </section>`;
}

export function newAccountView({ type, roles, stores, catalog, errors }) {
  return html`${pageHead(`New ${typeLabel(type).toLowerCase()}`, { back: `#/admin/accounts?type=${type}`, sub: 'They can sign in as soon as you create the account.' })}
  ${accountFormView({ a: null, type, roles, stores, catalog, errors })}`;
}

/* ---------------- top-ups ---------------- */

export function topupsView({ res, q }) {
  const tabs = [['pending', 'Pending'], ['approved', 'Approved'], ['rejected', 'Rejected'], ['all', 'All']];
  const kinds = [['all', 'All'], ['wallet', 'Customer wallet'], ['credit', 'Driver credit']].filter(([k]) => k === 'all' || can(k === 'wallet' ? 'wallet.manage' : 'credit.manage'));
  const both = can('wallet.manage') && can('credit.manage');
  return html`${pageHead('Top-ups', { sub: 'Check the GCash reference before approving. Approved money is added right away.' })}
  <div class="tabs" role="tablist" aria-label="Status">${tabs.map(([k, l]) => html`<a role="tab" class="tab ${res.status === k ? 'active' : ''}" aria-selected="${String(res.status === k)}" href="#/admin/topups?status=${k}&kind=${res.kind}" data-testid="${`ttab-${k}`}">${l}${k === 'pending' && (res.pending.wallet + res.pending.credit) ? html` <span class="count">${res.pending.wallet + res.pending.credit}</span>` : ''}</a>`)}</div>
  ${both ? html`<div class="chips-row" role="group" aria-label="Kind">${kinds.map(([k, l]) => html`<a class="chip ${res.kind === k ? 'active' : ''}" aria-pressed="${String(res.kind === k)}" href="#/admin/topups?status=${res.status}&kind=${k}">${l}</a>`)}</div>` : ''}
  ${res.list.length ? html`<ul class="topup-list" data-testid="topup-list">${res.list.map((t) => html`<li class="card topup" data-testid="topup-row" data-kind="${t.kind}" data-id="${t.id}">
      <span class="kind-badge ${t.kind}">${icon(t.kind === 'credit' ? 'ride' : 'wallet')} ${t.kind === 'credit' ? 'Driver credit' : 'Wallet'}</span>
      <div class="topup-main">
        <p class="topup-amt">${peso(t.amount)}</p>
        <a href="#/admin/accounts/${t.account.id}"><strong>${t.account.name}</strong></a>
        <small class="muted block">${t.account.contact}${t.account.driverId ? ` · ${t.account.driverId}` : ''}</small>
        <small class="block">GCash ref <code>${t.reference || '—'}</code> · ${dateTime(t.at)}</small>
        ${t.note && t.status !== 'Pending verification' ? html`<small class="muted block">Note: ${t.note}</small>` : ''}
        ${t.reviewedBy ? html`<small class="muted block">${t.status} by ${t.reviewedBy}${t.reviewedAt ? ` · ${dateTime(t.reviewedAt)}` : ''}</small>` : ''}
      </div>
      <div class="topup-actions">
        ${t.status === 'Pending verification' && !t.autoPending ? html`
          <button type="button" class="btn btn-primary btn-sm" data-action="approve" data-kind="${t.kind}" data-id="${t.id}" data-testid="approve">${icon('check')} Approve</button>
          <button type="button" class="btn btn-danger-ghost btn-sm" data-action="reject" data-kind="${t.kind}" data-id="${t.id}" data-testid="reject">${icon('x')} Reject</button>`
          : topupPill(t.status)}
      </div>
    </li>`)}</ul>`
    : emptyState({ iconName: 'wallet', title: res.status === 'pending' ? 'Nothing to review' : 'No top-ups here', body: res.status === 'pending' ? 'New top-up requests appear here automatically.' : 'Try another filter.' })}`;
}

/* ---------------- roles ---------------- */

export function rolesView({ data }) {
  const byType = ACCOUNT_TYPES.map((t) => [t, data.roles.filter((r) => r.type === t.key)]);
  const label = (type, key) => data.catalog[type]?.find((p) => p.key === key)?.label || key;
  return html`${pageHead('Roles & permissions', { sub: 'A role is a set of permissions. Every account has one role for its account type.', action: can('roles.manage')
    ? html`<a class="btn btn-primary btn-sm" href="#/admin/roles/new" data-testid="new-role">${icon('plus')} New role</a>` : '' })}
  ${byType.map(([t, list]) => html`<section class="section" data-testid="${`roles-${t.key}`}">
    <div class="section-head"><h2>${icon(t.icon)} ${t.label}</h2><span class="muted">${plural(list.length, 'role')}</span></div>
    <div class="role-grid">${list.map((r) => html`<article class="card role-card" data-testid="role-card" data-key="${r.key}">
      <div class="card-title-row"><h3 class="card-title">${r.label}</h3><span class="muted">${plural(r.users, 'account')}</span></div>
      <p class="muted small">${r.description || (r.system ? 'Built-in role.' : 'Custom role.')}</p>
      <ul class="perm-chips">${data.catalog[t.key].map((p) => html`<li class="${r.permissions.includes(p.key) ? 'on' : 'off'}">${icon(r.permissions.includes(p.key) ? 'check' : 'x')} ${label(t.key, p.key)}</li>`)}</ul>
      <div class="btn-row">
        ${r.system ? html`<span class="tag-mini">Built-in</span>` : html`<span class="tag-mini custom">Custom</span>`}
        ${r.locked ? html`<span class="muted small">Always has every permission</span>`
          : can('roles.manage') ? html`<a class="btn btn-soft btn-sm" href="#/admin/roles/${r.key}" data-testid="edit-role">${icon('pencil')} Edit</a>` : ''}
        <a class="link-btn" href="#/admin/accounts?type=${t.key}&role=${r.key}">See accounts</a>
      </div>
    </article>`)}</div>
  </section>`)}`;
}

export function roleFormView({ role, type, catalog, errors = {} }) {
  const editing = Boolean(role);
  const t = role?.type || type;
  const perms = new Set(role?.permissions || []);
  const err = (k) => html`<p class="err" ${errors[k] ? '' : raw('hidden')}>${errors[k] || ''}</p>`;
  return html`${pageHead(editing ? `Edit role: ${role.label}` : 'New role', { back: '#/admin/roles', sub: editing ? `${typeLabel(t)} role · ${plural(role.users, 'account')} use it. Changes apply on their next action.` : 'Pick who it is for, then tick what they may do.' })}
  <form class="admin-form" novalidate data-testid="role-form">
    <section class="card stack">
      ${editing ? '' : html`<div class="field ${errors.type ? 'has-error' : ''}"><label for="r-type">For which accounts</label>
        <select id="r-type" name="type" data-testid="r-type">${ACCOUNT_TYPES.map((x) => html`<option value="${x.key}" ${x.key === t ? raw('selected') : ''}>${x.label}</option>`)}</select>${err('type')}</div>`}
      <div class="field ${errors.label ? 'has-error' : ''}"><label for="r-label">Role name<span class="req" aria-hidden="true"> *</span></label>
        <input id="r-label" name="label" type="text" maxlength="60" value="${role?.label || ''}" placeholder="e.g. Rides-only driver" data-testid="r-label">${err('label')}</div>
      <div class="field"><label for="r-desc">Description</label>
        <input id="r-desc" name="description" type="text" maxlength="200" value="${role?.description || ''}" placeholder="Who should get this role?"></div>
    </section>
    <fieldset class="card stack perm-field">
      <legend class="card-title">Permissions</legend>
      <div data-perm-list>${permChecks(catalog, t, perms)}</div>
    </fieldset>
    <div class="form-actions">
      <button type="submit" class="btn btn-primary" data-testid="save-role">${icon('check')} ${editing ? 'Save role' : 'Create role'}</button>
      <a class="btn btn-ghost" href="#/admin/roles">Cancel</a>
      ${editing && !role.system ? html`<button type="button" class="btn btn-danger-ghost" data-action="delete-role" data-testid="delete-role">${icon('trash')} Delete role</button>` : ''}
    </div>
  </form>`;
}

export function permChecks(catalog, type, perms) {
  return html`<ul class="perm-checks">${(catalog[type] || []).map((p) => html`<li><label class="check">
    <input type="checkbox" name="perm" value="${p.key}" ${perms.has(p.key) ? raw('checked') : ''} data-testid="${`perm-${p.key}`}">
    <span><strong>${p.label}</strong><small class="muted block">${p.help}</small></span></label></li>`)}</ul>`;
}

/* ---------------- settings ---------------- */

export function settingsView({ s, errors = {} }) {
  const editable = can('settings.manage');
  const dis = editable ? '' : raw('disabled');
  const ex = 100;
  return html`${pageHead('Settings', { sub: 'Platform rules for driver credit and top-ups' })}
  <form class="admin-form" novalidate data-testid="settings-form">
    <fieldset class="card stack" ${dis}>
      <h2 class="card-title">Driver credit & service charge</h2>
      <p class="muted">Drivers keep a prepaid credit. When they complete a job, HatidKo's service charge is deducted from it automatically.
        The charge is a share of the rider's fare: the trip total for rides and Padala, the delivery + Pabili fee for Pabili, and the delivery fee for Marketplace orders.</p>
      <div class="grid-2">
        <div class="field ${errors.driver_service_charge_pct ? 'has-error' : ''}"><label for="s-pct">Service charge (% of the fare)</label>
          <input id="s-pct" name="driver_service_charge_pct" type="number" min="0" max="50" step="0.5" value="${s.driver_service_charge_pct}" data-testid="s-pct">
          <p class="hint" data-example>Example: a ${peso(ex)} ride → ${peso(ex * s.driver_service_charge_pct / 100)} deducted; the driver keeps ${peso(ex - ex * s.driver_service_charge_pct / 100)}.</p>
          <p class="err" ${errors.driver_service_charge_pct ? '' : raw('hidden')}>${errors.driver_service_charge_pct || ''}</p></div>
        <div class="field ${errors.driver_min_credit ? 'has-error' : ''}"><label for="s-min">Minimum credit to accept jobs (₱)</label>
          <input id="s-min" name="driver_min_credit" type="number" min="0" max="5000" step="1" value="${s.driver_min_credit}" data-testid="s-min">
          <p class="hint">A driver also needs enough credit for the job's own charge.</p>
          <p class="err" ${errors.driver_min_credit ? '' : raw('hidden')}>${errors.driver_min_credit || ''}</p></div>
      </div>
    </fieldset>
    <fieldset class="card stack" ${dis}>
      <h2 class="card-title">Top-up review</h2>
      <label class="check"><input type="checkbox" name="customer_topup_auto_approve" ${s.customer_topup_auto_approve ? raw('checked') : ''} data-testid="s-auto-wallet">
        <span><strong>Auto-approve customer wallet top-ups</strong><small class="muted block">Off: every top-up waits in Top-ups for an admin. On: approved after a short simulated check (demo only; not for real money).</small></span></label>
      <label class="check"><input type="checkbox" name="driver_topup_auto_approve" ${s.driver_topup_auto_approve ? raw('checked') : ''} data-testid="s-auto-credit">
        <span><strong>Auto-approve driver credit top-ups</strong><small class="muted block">Off: drivers wait for an admin to check the GCash reference.</small></span></label>
    </fieldset>
    ${editable ? html`<div class="form-actions"><button type="submit" class="btn btn-primary" data-testid="save-settings">${icon('check')} Save settings</button></div>`
      : html`<p class="muted">Your admin role can view these settings but not change them.</p>`}
  </form>`;
}

/* ---------------- pricing & fares ---------------- */

const SIZE_NAMES = { small: 'Small', medium: 'Medium', large: 'Large' };

/** One number input bound to a rates path (name = path, e.g. "vehicles.car.base"). */
function rateInput(path, value, { label, prefix = '₱', step = 1, min = 0, max, suffix = '', hint = '', errors = {}, compact = false, testid } = {}) {
  const id = `r-${path.replace(/\./g, '-')}`;
  return html`<div class="field rate-field ${compact ? 'compact' : ''} ${errors[path] ? 'has-error' : ''}">
    ${label ? html`<label for="${id}">${label}</label>` : ''}
    <div class="rate-input">${prefix ? html`<span class="affix">${prefix}</span>` : ''}<input id="${id}" name="${path}" type="number" inputmode="decimal" step="${step}" min="${min}" ${max != null ? raw(`max="${max}"`) : ''} value="${value}" data-rate="${path}" data-testid="${testid || id}" ${compact && !label ? raw(`aria-label="${path}"`) : ''}>${suffix ? html`<span class="affix">${suffix}</span>` : ''}</div>
    ${hint ? html`<p class="hint">${hint}</p>` : ''}
    <p class="err" ${errors[path] ? '' : raw('hidden')}>${errors[path] || ''}</p></div>`;
}

export function pricingView({ p, errors = {}, km = 5 }) {
  const r = p.rates;
  const editable = can('pricing.manage');
  const dis = editable ? '' : raw('disabled');
  const lim = (k) => p.limits[k] || {};
  return html`${pageHead('Pricing & fares', { sub: 'What customers pay. Changes apply to new bookings; bookings already made keep their price.' })}
  ${p.updated ? html`<p class="muted small" data-testid="pricing-updated">Last changed ${dateTime(p.updated.at)}${p.updated.by ? ` by ${p.updated.by}` : ''}.</p>` : html`<p class="muted small">Using the built-in sample fares (never changed).</p>`}
  <div class="admin-cols pricing-cols">
    <form class="admin-form" novalidate data-testid="pricing-form">
      <fieldset class="card stack" ${dis}>
        <div class="card-title-row"><h2 class="card-title">Peak pricing</h2>${r.surge.multiplier > 1 ? html`<span class="pill pill-live" data-testid="surge-pill">On · ×${r.surge.multiplier}</span>` : html`<span class="pill">Off</span>`}</div>
        <p class="muted small">Multiplies the distance-based fares (rides, Padala, and the Pabili and Marketplace delivery fees), e.g. during rain or rush hour. Fixed fees (service fees, parcel size, weight, fragile) are not multiplied. Set ×1 to turn it off.</p>
        <div class="grid-2">
          ${rateInput('surge.multiplier', r.surge.multiplier, { label: 'Multiplier', prefix: '×', step: 0.05, min: lim('surge.multiplier').min, max: lim('surge.multiplier').max, errors, testid: 'p-surge' })}
          <div class="field ${errors['surge.label'] ? 'has-error' : ''}"><label for="r-surge-label">Reason shown to customers (optional)</label>
            <input id="r-surge-label" name="surge.label" maxlength="40" value="${r.surge.label}" placeholder="e.g. Rainy day" data-rate-text="surge.label" data-testid="p-surge-label">
            <p class="err" ${errors['surge.label'] ? '' : raw('hidden')}>${errors['surge.label'] || ''}</p></div>
        </div>
        <div class="chips-row" role="group" aria-label="Quick multiplier">${[1, 1.2, 1.5, 2].map((m) => html`<button type="button" class="chip ${Number(r.surge.multiplier) === m ? 'active' : ''}" data-surge="${m}">${m === 1 ? 'Off' : `×${m}`}</button>`)}</div>
      </fieldset>

      <fieldset class="card stack" ${dis}>
        <h2 class="card-title">Vehicle fares</h2>
        <p class="muted small">Ride fare = base + per km × distance (× peak), never below the minimum fare. Padala uses the same base and per km, plus the parcel fees below. Turn a vehicle off to stop offering it.</p>
        <p class="err" ${errors.vehicles ? '' : raw('hidden')} data-testid="vehicles-error">${errors.vehicles || ''}</p>
        <div class="fare-table" role="table" aria-label="Vehicle fares">
          <div class="fare-row head" role="row"><span role="columnheader">Vehicle</span><span role="columnheader">Base</span><span role="columnheader">Per km</span><span role="columnheader">Min fare</span><span role="columnheader">Offer for</span></div>
          ${p.vehicles.map((v) => {
            const x = r.vehicles[v.code];
            return html`<div class="fare-row" role="row" data-testid="${`vehicle-${v.code}`}">
              <span class="fare-veh" role="cell"><span class="v-ico">${icon(v.code === 'car' ? 'car' : v.code === 'tricycle' ? 'tricycle' : 'ride')}</span><span><strong>${v.name}</strong><small class="muted block">${plural(v.seats, 'seat')}</small></span></span>
              <span role="cell" data-label="Base">${rateInput(`vehicles.${v.code}.base`, x.base, { compact: true, max: lim('vehicle.base').max, errors })}</span>
              <span role="cell" data-label="Per km">${rateInput(`vehicles.${v.code}.perKm`, x.perKm, { compact: true, step: 0.5, max: lim('vehicle.perKm').max, errors })}</span>
              <span role="cell" data-label="Min fare">${rateInput(`vehicles.${v.code}.minFare`, x.minFare, { compact: true, max: lim('vehicle.minFare').max, errors })}</span>
              <span class="fare-toggles" role="cell" data-label="Offer for">
                <label class="check"><input type="checkbox" name="${`vehicles.${v.code}.ride`}" data-rate-bool ${x.ride ? raw('checked') : ''} data-testid="${`p-${v.code}-ride`}"> Ride</label>
                ${v.padalaEligible ? html`<label class="check"><input type="checkbox" name="${`vehicles.${v.code}.padala`}" data-rate-bool ${x.padala ? raw('checked') : ''} data-testid="${`p-${v.code}-padala`}"> Padala</label>`
                  : html`<small class="muted" title="Padala uses e-bikes, motorcycles and cars">No Padala</small>`}
              </span></div>`;
          })}
        </div>
      </fieldset>

      <fieldset class="card stack" ${dis}>
        <h2 class="card-title">Pabili (buy & deliver)</h2>
        <p class="muted small">Delivery fee = base for the first included km, then per km (× peak). The service fee is added once per request.</p>
        <div class="grid-3">
          ${rateInput('pabili.deliveryBase', r.pabili.deliveryBase, { label: 'Delivery base', max: lim('pabili.deliveryBase').max, errors })}
          ${rateInput('pabili.includedKm', r.pabili.includedKm, { label: 'Included distance', prefix: '', suffix: 'km', step: 0.5, max: lim('pabili.includedKm').max, errors })}
          ${rateInput('pabili.perKm', r.pabili.perKm, { label: 'Per km after that', step: 0.5, max: lim('pabili.perKm').max, errors })}
          ${rateInput('pabili.fixedFee', r.pabili.fixedFee, { label: 'Pabili service fee', max: lim('pabili.fixedFee').max, errors, testid: 'p-pabili-fee' })}
          ${rateInput('pabili.maxPurchase', r.pabili.maxPurchase, { label: 'Maximum item budget', step: 50, min: lim('pabili.maxPurchase').min, max: lim('pabili.maxPurchase').max, errors })}
          ${rateInput('pabili.maxItems', r.pabili.maxItems, { label: 'Maximum items', prefix: '', min: 1, max: lim('pabili.maxItems').max, errors })}
        </div>
      </fieldset>

      <fieldset class="card stack" ${dis}>
        <h2 class="card-title">Padala (parcels)</h2>
        <p class="muted small">Delivery fare comes from the vehicle above. These fees are added on top.</p>
        <div class="grid-3">
          ${Object.keys(r.padala.sizes).map((s) => rateInput(`padala.sizes.${s}`, r.padala.sizes[s], { label: `${SIZE_NAMES[s] || s} parcel`, max: lim('padala.size').max, errors }))}
          ${rateInput('padala.freeKg', r.padala.freeKg, { label: 'Included weight', prefix: '', suffix: 'kg', step: 0.5, max: lim('padala.freeKg').max, errors })}
          ${rateInput('padala.perKg', r.padala.perKg, { label: 'Per extra kg', step: 0.5, max: lim('padala.perKg').max, errors })}
          ${rateInput('padala.fragileFee', r.padala.fragileFee, { label: 'Fragile handling', max: lim('padala.fragileFee').max, errors })}
          ${rateInput('padala.maxKg', r.padala.maxKg, { label: 'Maximum weight', prefix: '', suffix: 'kg', min: 1, max: lim('padala.maxKg').max, errors })}
        </div>
      </fieldset>

      <fieldset class="card stack" ${dis}>
        <h2 class="card-title">Marketplace</h2>
        <p class="muted small">The customer pays both. Delivery is priced by road distance from the store's pin to the customer's pin (× peak): the base covers the first included km, then per km. With several stores, each store's delivery is charged; the service fee only once. Stores receive the full item price.</p>
        <div class="grid-3">
          ${rateInput('market.deliveryBase', r.market.deliveryBase, { label: 'Delivery base', max: lim('market.deliveryBase').max, errors, testid: 'p-market-base' })}
          ${rateInput('market.includedKm', r.market.includedKm, { label: 'Included distance', prefix: '', suffix: 'km', step: 0.5, max: lim('market.includedKm').max, errors })}
          ${rateInput('market.perKm', r.market.perKm, { label: 'Per km after that', step: 0.5, max: lim('market.perKm').max, errors, testid: 'p-market-perkm' })}
          ${rateInput('market.serviceFee', r.market.serviceFee, { label: 'Service fee per checkout', max: lim('market.serviceFee').max, errors, testid: 'p-market-fee' })}
        </div>
      </fieldset>

      ${editable ? html`<div class="form-actions sticky-save">
          <button type="submit" class="btn btn-primary" data-testid="save-pricing">${icon('check')} Save fares</button>
          <button type="button" class="btn btn-ghost" data-action="revert" data-testid="revert-pricing" hidden>Undo changes</button>
          <button type="button" class="btn btn-soft btn-sm" data-action="defaults" data-testid="defaults-pricing">Fill in sample fares</button>
          <span class="muted small" data-dirty hidden>Unsaved changes</span></div>`
        : html`<p class="muted">Your admin role can view the fares but not change them. Ask a super admin for the "Manage pricing & fares" permission.</p>`}
    </form>

    <aside class="stack pricing-side">
      <section class="card stack fare-calc" data-testid="fare-calc">
        <h2 class="card-title">Fare calculator</h2>
        <p class="muted small">Updates as you type, before saving.</p>
        <div class="field"><label for="calc-km">Trip distance</label>
          <div class="rate-input"><input id="calc-km" type="number" min="0.5" max="50" step="0.5" value="${km}" data-testid="calc-km"><span class="affix">km</span></div></div>
        <div data-calc></div>
      </section>
    </aside>
  </div>`;
}

/** Live preview of fares for the calculator (uses the same formulas as the server). */
export function fareCalcView(rows) {
  return html`<dl class="calc-list">${rows.map((g) => html`<div class="calc-group"><dt>${g.title}</dt>${g.items.map((it) => html`<dd><span>${it.label}</span><b data-testid="${it.testid || ''}">${it.value}</b></dd>`)}</div>`)}</dl>`;
}
