// Admin console controllers: sign-in, dashboard, accounts, top-up review, roles, settings.
import { $, $$, html, icon, escapeHtml } from '../core/html.js';
import { go, href } from '../core/router.js';
import { peso, plural } from '../core/format.js';
import { state, subscribe } from '../core/store.js';
import { catalog } from '../models/catalog.js';
import { signIn, validateSignIn, role, ADMIN_ACCOUNT } from '../models/session.js';
import {
  can, overview, insights, listAccounts, getAccount, createAccount, updateAccount, resetPassword, adjustWallet, adjustCredit,
  listRoles, createRole, updateRole, deleteRole, listTopups, reviewTopup, getSettings, saveSettings, typeLabel,
  getPricing, savePricing, previewFares, rateLabel,
} from '../models/admin.js';
import {
  adminSignInView, adminHomeView, insightsView, accountsView, accountDetailView, newAccountView, topupsView,
  rolesView, roleFormView, permChecks, settingsView, roleOptions, pricingView, fareCalcView,
} from '../views/admin.js';
import { toast, confirmDialog, formDialog, readForm, showErrors, setLoading, requireRole } from './ui.js';
import { wireChartTips } from '../views/charts.js';
import { listReviews } from '../models/admin.js';
import { adminReviews } from '../views/admin-products.js';
import { wireReviewActions } from './admin-products.js';

const loading = (root) => { root.innerHTML = '<div class="admin-loading" role="status"><span class="load-dots"><i></i><i></i><i></i></span> Loading…</div>'; };
const failed = (root, res) => {
  root.innerHTML = String(html`<div class="alert alert-error" role="alert">${icon('alert')}<div>${res.error || 'Could not load this page.'}</div></div>`);
};

/* ---------------- sign in ---------------- */

export function mountAdminSignIn(root, { query }) {
  const next = query.next && query.next.startsWith('#/admin') ? query.next : '#/admin';
  if (role() === 'admin') { location.hash = next; return; }
  root.innerHTML = adminSignInView({ next, demo: ADMIN_ACCOUNT });
  const form = $('#admin-form', root);
  root.addEventListener('click', (e) => {
    const t = e.target.closest('[data-action]');
    if (!t) return;
    if (t.dataset.action === 'use-demo' && ADMIN_ACCOUNT) {
      form.contact.value = ADMIN_ACCOUNT.contact; form.password.value = ADMIN_ACCOUNT.password;
      form.querySelector('[type=submit]').focus();
    }
    if (t.dataset.action === 'toggle-pw') {
      const show = form.password.type === 'password';
      form.password.type = show ? 'text' : 'password';
      t.setAttribute('aria-pressed', String(show));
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
    const res = await signIn(data, { role: 'admin' });
    setLoading(btn, false);
    if (!res.ok) {
      alert.innerHTML = `<div class="alert alert-error" role="alert">${escapeHtml(res.error)}</div>`;
      form.password.value = ''; form.password.focus();
      return;
    }
    toast('Signed in to the admin console.', 'success');
    location.hash = next;
  });
}

/* ---------------- dashboard ---------------- */

let homePeriod = '30d'; // the chosen chart period survives leaving the dashboard

export function mountAdminHome(root) {
  if (!requireRole('admin')) return;
  let alive = true;
  let ins = null;
  let insReq = 0;
  const drawInsights = (busy = false) => { const el = $('[data-insights]', root); if (el) el.innerHTML = String(insightsView(ins, homePeriod, busy)); };
  const loadInsights = async () => {
    const req = ++insReq;
    const r = await insights(homePeriod);
    if (!alive || req !== insReq) return; // a newer period was chosen meanwhile
    if (r.ok) ins = r;
    else if (!ins) { const el = $('[data-insights]', root); if (el) failed(el, r); return; }
    drawInsights();
  };
  const load = async (first) => {
    if (first) loading(root);
    const [res] = await Promise.all([overview(), loadInsights()]);
    if (!alive) return;
    if (!res.ok) { failed(root, res); return; }
    root.innerHTML = adminHomeView(res, state.session);
    drawInsights();
  };
  load(true);
  wireChartTips(root);
  root.addEventListener('click', (e) => {
    const t = e.target.closest('[data-action=period]');
    if (!t || t.dataset.period === homePeriod) return;
    homePeriod = t.dataset.period;
    drawInsights(true);
    $(`[data-period="${homePeriod}"]`, root)?.focus();
    loadInsights();
  });
  // Refresh when the pending top-up count changes (sync) or every 20 s.
  let lastPending = JSON.stringify(state.admin?.pending);
  const unsub = subscribe(() => { const p = JSON.stringify(state.admin?.pending); if (p !== lastPending) { lastPending = p; load(false); } });
  const timer = setInterval(() => load(false), 20000);
  return () => { alive = false; unsub(); clearInterval(timer); };
}

/* ---------------- accounts ---------------- */

let rolesCache = null;
async function roles(force = false) {
  if (!rolesCache || force) {
    const res = await listRoles();
    if (res.ok) rolesCache = res;
    else return null;
  }
  return rolesCache;
}

export function mountAdminAccounts(root, { query }) {
  if (!requireRole('admin')) return;
  const q = { type: query.type || 'customer', q: query.q || '', status: query.status || '', role: query.role || '', test: query.test || '', page: Number(query.page) || 1 };
  let alive = true;
  let seq = 0;
  const load = async () => {
    const mine = ++seq;
    const [res, r] = await Promise.all([listAccounts(q), roles()]);
    if (!alive || mine !== seq) return;
    if (!res.ok || !r) { failed(root, res.ok ? { error: 'Could not load roles.' } : res); return; }
    const hadFocus = document.activeElement?.id === 'acc-q';
    root.innerHTML = accountsView({ res, q, roles: r.roles });
    if (hadFocus) { const i = $('#acc-q', root); i.focus(); i.setSelectionRange(i.value.length, i.value.length); }
  };
  const syncUrl = () => history.replaceState(null, '', href('/admin/accounts', { ...q, page: q.page > 1 ? q.page : '' }));
  loading(root);
  load();
  let debounce = null;
  root.addEventListener('input', (e) => {
    if (e.target.id !== 'acc-q') return;
    clearTimeout(debounce);
    debounce = setTimeout(() => { q.q = e.target.value.trim(); q.page = 1; syncUrl(); load(); }, 300);
  });
  root.addEventListener('change', (e) => {
    const f = e.target.dataset.filter;
    if (!f) return;
    q[f] = e.target.value; q.page = 1; syncUrl(); load();
  });
  root.addEventListener('click', (e) => {
    const p = e.target.closest('[data-page]');
    if (!p || p.disabled) return;
    q.page = Number(p.dataset.page); syncUrl(); load(); window.scrollTo({ top: 0 });
  });
  return () => { alive = false; clearTimeout(debounce); };
}

/** Wire the shared account form: type/role switching, permission preview, store picker, payload. */
function wireAccountForm(root, form, r, initialType) {
  const typeSel = $('[name=type]', form);
  const roleSel = $('[name=roleKey]', form);
  const preview = () => {
    const t = typeSel.value;
    const roleDef = r.roles.find((x) => x.key === roleSel.value) || r.roles.find((x) => x.key === t);
    const box = $('[data-perm-preview]', form);
    const hint = $('[data-role-hint]', form);
    if (hint) hint.textContent = roleDef?.description || '';
    if (box && roleDef) {
      box.innerHTML = String(html`<p class="muted small">This role allows:</p><ul class="perm-chips">${(r.catalog[t] || []).map((p) => html`<li class="${roleDef.permissions.includes(p.key) ? 'on' : 'off'}">${icon(roleDef.permissions.includes(p.key) ? 'check' : 'x')} ${p.label}</li>`)}</ul>`);
    }
  };
  const onType = () => {
    const t = typeSel.value;
    roleSel.innerHTML = String(html`${roleOptions(r.roles, t, t)}`);
    $$('.type-only', form).forEach((fs) => { fs.hidden = fs.dataset.only !== t; });
    form.dataset.type = t;
    preview();
  };
  typeSel.addEventListener('change', () => {
    onType();
    if (typeSel.value !== initialType) toast(`Changing to ${typeLabel(typeSel.value).toLowerCase()}: fill in the extra details below, then save.`, 'info');
  });
  roleSel.addEventListener('change', preview);
  const storeQ = $('#store-q', form);
  storeQ?.addEventListener('input', () => {
    const w = storeQ.value.trim().toLowerCase();
    $$('.store-pick', form).forEach((l) => { l.hidden = w && !l.dataset.name.includes(w); });
  });
  form.addEventListener('change', (e) => {
    if (e.target.name === 'stores') $('[data-store-count]', form).textContent = `${$$('input[name=stores]:checked', form).length} selected`;
  });
  preview();

  return () => {
    const d = readForm(form);
    const t = typeSel.value;
    const body = {
      firstName: d.firstName, lastName: d.lastName, email: d.email || '', mobile: d.mobile || '', type: t, roleKey: roleSel.value,
    };
    if (d.password !== undefined) body.password = $('[name=password]', form).value;
    if (d.status !== undefined) { body.status = d.status; body.statusNote = d.statusNote || ''; }
    if (t === 'driver') body.driver = { vehicle: d['driver.vehicle'], model: d['driver.model'], color: d['driver.color'], plate: d['driver.plate'], lgu: d['driver.lgu'] || '' };
    if (t === 'vendor') body.stores = $$('input[name=stores]:checked', form).map((c) => c.value);
    const testBox = $('[name=isTest]', form);
    if (testBox) body.isTest = t !== 'admin' && testBox.checked;
    return body;
  };
}

function showFormErrors(form, res) {
  const fields = res.fields || {};
  showErrors(form, fields);
  const storeErr = $('[data-only=vendor] > .err', form);
  if (storeErr) { storeErr.hidden = !fields.stores; storeErr.textContent = fields.stores || ''; }
  const first = Object.keys(fields)[0];
  toast(first ? 'Please fix the highlighted fields.' : (res.error || 'Could not save.'), 'error');
}

export function mountAdminAccount(root, { params }) {
  if (!requireRole('admin')) return;
  const id = Number(params.id);
  let alive = true;
  const render = async () => {
    const [res, r] = await Promise.all([getAccount(id), roles()]);
    if (!alive) return;
    if (!res.ok || !r) { failed(root, res); return; }
    const a = res.account;
    root.innerHTML = accountDetailView({ a, roles: r.roles, stores: catalog.stores, catalog: r.catalog });
    if (a.driver) {
      listReviews('driver', a.driver.id).then((rv) => {
        const slot = root.querySelector('[data-driver-reviews]');
        if (slot) slot.innerHTML = rv.ok ? String(adminReviews({ reviews: rv.reviews, breakdown: rv.breakdown, canEdit: can('accounts.manage') })) : '<p class="muted">Reviews could not load.</p>';
      });
    }
    const form = $('[data-testid=account-form]', root);
    const collect = wireAccountForm(root, form, r, a.type);
    form.addEventListener('submit', async (e) => {
      e.preventDefault();
      const body = collect();
      if (body.type !== a.type) {
        const ok = await confirmDialog({ title: `Change ${a.firstName} to ${typeLabel(body.type).toLowerCase()}?`, body: `They will sign in to the ${typeLabel(body.type).toLowerCase()} app from now on. Their history stays.`, confirm: 'Change account type' });
        if (!ok) return;
      }
      if (body.status === 'suspended' && a.status !== 'suspended') {
        const ok = await confirmDialog({ title: `Suspend ${a.firstName}?`, body: 'They are signed out and cannot sign in until an admin re-activates the account.', confirm: 'Suspend', danger: true });
        if (!ok) return;
      }
      const btn = $('[data-testid=save-account]', form);
      setLoading(btn, true, 'Saving…');
      const out = await updateAccount(id, body);
      setLoading(btn, false);
      if (!out.ok) { showFormErrors(form, out); return; }
      toast('Account saved.', 'success');
      render();
    });
  };
  loading(root);
  render();
  wireReviewActions(root, render);

  root.addEventListener('click', async (e) => {
    const t = e.target.closest('[data-action]');
    if (!t) return;
    const act = t.dataset.action;
    if (act === 'password') {
      const d = await formDialog({
        title: 'Reset password', body: 'Set a temporary password and share it privately. They stay signed in on devices that already have a session until it expires.', confirm: 'Reset password',
        fields: [{ name: 'password', label: 'New password', type: 'password', attrs: 'autocomplete="new-password" minlength="8"', hint: 'At least 8 characters.' }],
        validate: (x) => (String(x.password || '').length < 8 ? { password: 'Password must contain at least 8 characters.' } : {}),
      });
      if (!d) return;
      const out = await resetPassword(id, d.password);
      toast(out.ok ? 'Password reset.' : out.error, out.ok ? 'success' : 'error');
    }
    if (['wallet-add', 'wallet-deduct', 'credit-add', 'credit-deduct'].includes(act)) {
      const credit = act.startsWith('credit');
      const add = act.endsWith('add');
      const d = await formDialog({
        title: credit ? (add ? 'Load driver credit' : 'Deduct driver credit') : (add ? 'Add to wallet' : 'Deduct from wallet'),
        body: credit ? (add ? 'For cash paid at the office, a promo, or a correction. Added right away.' : 'For corrections. The driver sees the note.') : 'The customer sees the note in their wallet.',
        confirm: add ? 'Add' : 'Deduct',
        fields: [
          { name: 'amount', label: 'Amount (₱)', type: 'number', attrs: 'min="1" max="50000" step="0.01" inputmode="decimal"' },
          { name: 'note', label: 'Note', attrs: 'maxlength="200"', hint: credit ? 'e.g. Cash load at Tanauan office, OR #123' : 'e.g. Refund for cancelled order HK-1234' },
          ...(credit && add ? [{ name: 'reference', label: 'Receipt / reference (optional)', attrs: 'maxlength="40"' }] : []),
        ],
        validate: (x) => {
          const er = {};
          if (!(Number(x.amount) > 0)) er.amount = 'Enter an amount above ₱0.';
          if (String(x.note || '').trim().length < 3) er.note = 'Say why (at least 3 characters).';
          return er;
        },
      });
      if (!d) return;
      const amount = (add ? 1 : -1) * Number(d.amount);
      const out = credit ? await adjustCredit(id, amount, d.note, d.reference || '') : await adjustWallet(id, amount, d.note);
      if (!out.ok) { toast(out.fields ? Object.values(out.fields)[0] : out.error, 'error'); return; }
      toast(`${add ? 'Added' : 'Deducted'} ${peso(Math.abs(amount))}. New balance ${peso(out.balance)}.`, 'success');
      render();
    }
  });
  return () => { alive = false; };
}

export function mountAdminNewAccount(root, { query }) {
  if (!requireRole('admin')) return;
  const type = ['customer', 'driver', 'vendor', 'admin'].includes(query.type) ? query.type : 'customer';
  let alive = true;
  (async () => {
    loading(root);
    const r = await roles();
    if (!alive) return;
    if (!r) { failed(root, { error: 'Could not load roles.' }); return; }
    root.innerHTML = newAccountView({ type, roles: r.roles, stores: catalog.stores, catalog: r.catalog });
    const form = $('[data-testid=account-form]', root);
    const collect = wireAccountForm(root, form, r, type);
    form.addEventListener('submit', async (e) => {
      e.preventDefault();
      const body = collect();
      const btn = $('[data-testid=save-account]', form);
      setLoading(btn, true, 'Creating…');
      const out = await createAccount(body);
      setLoading(btn, false);
      if (!out.ok) { showFormErrors(form, out); return; }
      toast(`${typeLabel(body.type)} account created for ${body.firstName}.`, 'success');
      go(`/admin/accounts/${out.account.id}`);
    });
  })();
  return () => { alive = false; };
}

/* ---------------- top-ups ---------------- */

export function mountAdminTopups(root, { query }) {
  if (!requireRole('admin')) return;
  const q = { status: query.status || 'pending', kind: query.kind || 'all' };
  let alive = true;
  const load = async (first) => {
    if (first) loading(root);
    const res = await listTopups(q);
    if (!alive) return;
    if (!res.ok) { failed(root, res); return; }
    root.innerHTML = topupsView({ res, q });
  };
  load(true);
  let lastPending = JSON.stringify(state.admin?.pending);
  const unsub = subscribe(() => { const p = JSON.stringify(state.admin?.pending); if (p !== lastPending) { lastPending = p; load(false); } });
  root.addEventListener('click', async (e) => {
    const t = e.target.closest('[data-action=approve], [data-action=reject]');
    if (!t) return;
    const { kind, id } = t.dataset;
    const row = t.closest('[data-testid=topup-row]');
    const amount = row?.querySelector('.topup-amt')?.textContent || '';
    const who = row?.querySelector('strong')?.textContent || '';
    let note = '';
    if (t.dataset.action === 'approve') {
      const ok = await confirmDialog({ title: `Approve ${amount} for ${who}?`, body: `Confirm the GCash reference matches a received payment. The ${kind === 'credit' ? 'driver credit' : 'wallet'} goes up right away.`, confirm: 'Approve' });
      if (!ok) return;
    } else {
      const d = await formDialog({
        title: `Reject ${amount} from ${who}?`, body: 'No money is added. They see your reason.', confirm: 'Reject top-up',
        fields: [{ name: 'note', label: 'Reason', attrs: 'maxlength="200"', hint: 'e.g. Reference number not found in GCash' }],
        validate: (x) => (String(x.note || '').trim().length < 3 ? { note: 'Give a reason (at least 3 characters).' } : {}),
      });
      if (!d) return;
      note = d.note;
    }
    t.disabled = true;
    const out = await reviewTopup(kind, id, t.dataset.action, note);
    if (!out.ok) { toast(out.fields?.note || out.error, 'error'); t.disabled = false; load(false); return; }
    toast(t.dataset.action === 'approve' ? `Approved ${amount} for ${who}.` : `Rejected the top-up from ${who}.`, t.dataset.action === 'approve' ? 'success' : 'info');
    load(false);
  });
  return () => { alive = false; unsub(); };
}

/* ---------------- roles ---------------- */

export function mountAdminRoles(root) {
  if (!requireRole('admin')) return;
  let alive = true;
  (async () => {
    loading(root);
    const r = await roles(true);
    if (!alive) return;
    if (!r) { failed(root, { error: 'Could not load roles.' }); return; }
    root.innerHTML = rolesView({ data: r });
  })();
  return () => { alive = false; };
}

export function mountAdminRole(root, { params, query }) {
  if (!requireRole('admin')) return;
  if (!can('roles.manage')) { toast('Your admin role cannot change roles.', 'error'); go('/admin/roles', null, { replace: true }); return; }
  let alive = true;
  (async () => {
    loading(root);
    const r = await roles(true);
    if (!alive) return;
    if (!r) { failed(root, { error: 'Could not load roles.' }); return; }
    const isNew = params.key === 'new';
    const role0 = isNew ? null : r.roles.find((x) => x.key === params.key);
    if (!isNew && (!role0 || role0.locked)) { toast(role0 ? 'The super admin role always has every permission.' : 'Role not found.', 'info'); go('/admin/roles', null, { replace: true }); return; }
    root.innerHTML = roleFormView({ role: role0, type: query.type || 'driver', catalog: r.catalog });
    const form = $('[data-testid=role-form]', root);
    $('[name=type]', form)?.addEventListener('change', (e) => { $('[data-perm-list]', form).innerHTML = String(permChecks(r.catalog, e.target.value, new Set())); });
    form.addEventListener('submit', async (e) => {
      e.preventDefault();
      const d = readForm(form);
      const body = { label: d.label, description: d.description || '', permissions: $$('input[name=perm]:checked', form).map((c) => c.value) };
      if (isNew) body.type = d.type;
      const btn = $('[data-testid=save-role]', form);
      setLoading(btn, true, 'Saving…');
      const out = isNew ? await createRole(body) : await updateRole(role0.key, body);
      setLoading(btn, false);
      if (!out.ok) { showErrors(form, out.fields || {}); toast(out.fields ? 'Please fix the highlighted fields.' : out.error, 'error'); return; }
      rolesCache = { roles: out.roles, catalog: out.catalog };
      toast(isNew ? `Role “${body.label}” created.` : `Role “${body.label}” saved.`, 'success');
      go('/admin/roles');
    });
    $('[data-action=delete-role]', root)?.addEventListener('click', async () => {
      const ok = await confirmDialog({ title: `Delete “${role0.label}”?`, body: `${role0.users} account(s) move to the default ${typeLabel(role0.type).toLowerCase()} role.`, confirm: 'Delete role', danger: true });
      if (!ok) return;
      const out = await deleteRole(role0.key);
      if (!out.ok) { toast(out.error, 'error'); return; }
      rolesCache = { roles: out.roles, catalog: out.catalog };
      toast('Role deleted.', 'info');
      go('/admin/roles');
    });
  })();
  return () => { alive = false; };
}

/* ---------------- settings ---------------- */

export function mountAdminSettings(root) {
  if (!requireRole('admin')) return;
  let alive = true;
  const render = (s, errors) => {
    root.innerHTML = settingsView({ s, errors });
    const form = $('[data-testid=settings-form]', root);
    const pct = $('#s-pct', form);
    pct.addEventListener('input', () => {
      const p = Math.max(0, Number(pct.value) || 0);
      $('[data-example]', form).textContent = `Example: a ${peso(100)} ride → ${peso(p)} deducted; the driver keeps ${peso(100 - p)}.`;
    });
    form.addEventListener('submit', async (e) => {
      e.preventDefault();
      const d = readForm(form);
      const btn = $('[data-testid=save-settings]', form);
      setLoading(btn, true, 'Saving…');
      const out = await saveSettings({
        driver_service_charge_pct: Number(d.driver_service_charge_pct), driver_min_credit: Number(d.driver_min_credit),
        customer_topup_auto_approve: Boolean(d.customer_topup_auto_approve), driver_topup_auto_approve: Boolean(d.driver_topup_auto_approve),
      });
      setLoading(btn, false);
      if (!out.ok) { showErrors(form, out.fields || {}); toast(out.error, 'error'); return; }
      toast('Settings saved. They apply to the next job or top-up.', 'success');
      render(out.settings);
    });
  };
  (async () => {
    loading(root);
    const res = await getSettings();
    if (!alive) return;
    if (!res.ok) { failed(root, res); return; }
    render(res.settings);
  })();
  return () => { alive = false; };
}

/* ---------------- pricing & fares ---------------- */

const flat = (o, pre = '', out = {}) => {
  Object.entries(o).forEach(([k, v]) => { const p = pre ? `${pre}.${k}` : k; if (v && typeof v === 'object') flat(v, p, out); else out[p] = v; });
  return out;
};
const setPath = (o, path, v) => { const ks = path.split('.'); const last = ks.pop(); ks.reduce((x, k) => (x[k] ??= {}), o)[last] = v; };
const ratesOnly = (r) => { const { rev, ...rest } = r; return rest; };

export function mountAdminPricing(root) {
  if (!requireRole('admin')) return;
  let alive = true;
  let p = null;
  let km = 5;

  const read = (form) => {
    const out = JSON.parse(JSON.stringify(ratesOnly(p.rates)));
    $$('[data-rate]', form).forEach((i) => setPath(out, i.name, i.value === '' ? '' : Number(i.value)));
    $$('[data-rate-bool]', form).forEach((i) => setPath(out, i.name, i.checked));
    $$('[data-rate-text]', form).forEach((i) => setPath(out, i.name, i.value.trim()));
    return out;
  };
  const changes = (next) => {
    const a = flat(ratesOnly(p.rates));
    return Object.entries(flat(next)).filter(([k, v]) => a[k] !== v).map(([k, v]) => ({ path: k, from: a[k], to: v }));
  };
  const PLAIN = { includedKm: ' km', freeKg: ' kg', maxKg: ' kg', maxItems: '', multiplier: '', label: '' };
  const fmt = (path, v) => {
    const k = path.split('.').pop();
    if (typeof v === 'boolean') return v ? 'on' : 'off';
    if (k in PLAIN) return v === '' ? '(none)' : `${k === 'multiplier' ? '×' : ''}${v}${PLAIN[k]}`;
    return peso(v);
  };
  let refresh = () => {};

  const calc = (form) => {
    const r = read(form);
    const ok = Object.entries(flat(r)).every(([k, v]) => k === 'surge.label' || (v !== '' && (typeof v !== 'number' || Number.isFinite(v))));
    const box = $('[data-calc]', root);
    if (!ok) { box.innerHTML = '<p class="muted small">Fill in every fare to see the calculator.</p>'; return; }
    const f = previewFares(r, km, p.vehicles);
    box.innerHTML = String(fareCalcView([
      { title: `Ride · ${km} km`, items: f.ride.map((x) => ({ label: x.name, value: peso(x.total), testid: `calc-ride-${x.code}` })) },
      { title: 'Padala delivery fare (before parcel fees)', items: f.padala.map((x) => ({ label: x.name, value: peso(x.total) })) },
      { title: 'Pabili', items: [{ label: 'Delivery fee', value: peso(f.pabili.delivery) }, { label: 'Service fee', value: peso(f.pabili.fee) }, { label: 'Fees total (before items)', value: peso(f.pabili.delivery + f.pabili.fee), testid: 'calc-pabili' }] },
      { title: `Marketplace · store ${km} km away`, items: [{ label: 'Delivery fee', value: peso(f.market.delivery), testid: 'calc-market' }, { label: 'Service fee (once per checkout)', value: peso(f.market.fee) }] },
    ]));
  };

  const render = (errors = {}) => {
    root.innerHTML = pricingView({ p, errors, km });
    const form = $('[data-testid=pricing-form]', root);
    const dirtyNote = $('[data-dirty]', root);
    const revert = $('[data-action=revert]', root);
    refresh = () => {
      calc(form);
      const n = changes(read(form)).length;
      if (dirtyNote) { dirtyNote.hidden = !n; dirtyNote.textContent = `${plural(n, 'unsaved change')}`; }
      if (revert) revert.hidden = !n;
    };
    form.addEventListener('input', refresh);
    form.addEventListener('change', refresh);
    $('#calc-km', root).addEventListener('input', (e) => { km = Math.min(50, Math.max(0.5, Number(e.target.value) || 0.5)); calc(form); });
    form.addEventListener('submit', (e) => { e.preventDefault(); submit(form); });
    calc(form);
  };

  // One click handler for the page (render() replaces the markup, not the root).
  root.addEventListener('click', async (e) => {
      const form = $('[data-testid=pricing-form]', root);
      if (!form) return;
      const chip = e.target.closest('[data-surge]');
      if (chip && !form.querySelector('fieldset[disabled]')) {
        const inp = $('[name="surge.multiplier"]', form);
        inp.value = chip.dataset.surge;
        $$('[data-surge]', form).forEach((c) => c.classList.toggle('active', c === chip));
        refresh();
        return;
      }
      if (e.target.closest('[data-action=revert]')) { render(); return; }
      if (e.target.closest('[data-action=defaults]')) {
        const d = flat(p.defaults);
        Object.entries(d).forEach(([k, v]) => {
          const el = form.elements[k];
          if (!el) return;
          if (el.type === 'checkbox') el.checked = Boolean(v); else el.value = v;
        });
        refresh();
        toast('Sample fares filled in. Review them, then Save fares.', 'info');
        return;
      }
  });

  const submit = async (form) => {
      const next = read(form);
      const diff = changes(next);
      if (!diff.length) { toast('No changes to save.', 'info'); return; }
      const shown = diff.slice(0, 6).map((c) => `${rateLabel(c.path, p.vehicles)}: ${fmt(c.path, c.from)} → ${fmt(c.path, c.to)}`).join('; ');
      const ok = await confirmDialog({
        title: `Save ${plural(diff.length, 'fare change')}?`,
        body: `${shown}${diff.length > 6 ? `; and ${diff.length - 6} more` : ''}. New bookings use the new fares right away; existing bookings keep their price.`,
        confirm: 'Save fares',
      });
      if (!ok) return;
      const btn = $('[data-testid=save-pricing]', form);
      setLoading(btn, true, 'Saving…');
      const res = await savePricing(next);
      setLoading(btn, false);
      if (!res.ok) {
        showErrors(form, res.fields || {});
        const ve = $('[data-testid=vehicles-error]', form);
        if (ve) { ve.hidden = !res.fields?.vehicles; ve.textContent = res.fields?.vehicles || ''; }
        toast(res.error, 'error');
        return;
      }
      p = res;
      toast('Fares saved. Customers see them within a few seconds.', 'success');
      render();
  };

  (async () => {
    loading(root);
    const res = await getPricing();
    if (!alive) return;
    if (!res.ok) { failed(root, res); return; }
    p = res;
    render();
  })();
  return () => { alive = false; };
}
