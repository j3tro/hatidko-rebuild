// Admin simulator: phone panes signed in as any customer, vendor or driver
// account, next to the admin console. Works on the live site.
//
// A pane is an iframe of the app with ?pane=asim-<kind>-<id>. The console asks
// the server for a pane token (POST admin/sim/pane) and stores it under that
// pane's sessionStorage key; the framed app sends it as X-Demo-Actor, so each
// pane is its own account and never touches the admin's cookie sign-in.
// Bots and "Clear test bookings" only touch test accounts (server-enforced).
import { $, $$, escapeHtml } from '../core/html.js';
import { api } from '../core/api.js';
import { can } from '../models/admin.js';
import { requireRole, toast, confirmDialog } from './ui.js';
import {
  simulatorView, accountOptions, phoneView, tabsView, presenceView, activeView, logView, frameSrc, storeOptions,
} from '../views/admin-simulator.js';

const PANES_KEY = 'hatidko-asim:panes';
const MAX_PANES = 6;
const tokenKey = (key) => `hatidko-actor:${key}`;

function loadPanes() {
  try { const p = JSON.parse(sessionStorage.getItem(PANES_KEY) || '[]'); return Array.isArray(p) ? p : []; } catch { return []; }
}
const savePanes = (panes) => { try { sessionStorage.setItem(PANES_KEY, JSON.stringify(panes)); } catch { /* private mode */ } };

/** Sign out a pane's token on the server (it stops working right away). */
function revoke(key) {
  let token = null;
  try { token = sessionStorage.getItem(tokenKey(key)); sessionStorage.removeItem(tokenKey(key)); } catch { /* ignore */ }
  if (!token || token === 'signed-out') return;
  fetch(new URL('api/v1/auth/signout', document.baseURI), { method: 'POST', headers: { 'X-HatidKo': '1', 'X-Demo-Actor': token, Accept: 'application/json' }, credentials: 'omit' }).catch(() => {});
}

export function mountAdminSimulator(root) {
  if (!requireRole('admin')) return undefined;
  if (!can('simulator.use')) {
    root.innerHTML = '<div class="alert alert-error" role="alert"><div>Your role does not include "Use the simulator". Ask a super admin to add it.</div></div>';
    return undefined;
  }
  let alive = true;
  let accounts = null;
  let board = null;
  let panes = loadPanes();
  let timer = 0;
  root.innerHTML = '<div class="admin-loading" role="status"><span class="load-dots"><i></i><i></i><i></i></span> Loading…</div>';

  const els = () => ({ form: $('#asim-controls', root), phones: $('#asim-phones', root), tabs: $('#asim-tabs', root), main: $('#asim-main', root) });

  function renderTabs() {
    const { tabs, main, phones } = els();
    const keys = [...panes.map((p) => p.key), 'board'];
    if (!keys.includes(main.dataset.show)) main.dataset.show = panes[0]?.key || 'board';
    tabs.innerHTML = String(tabsView(panes, main.dataset.show));
    $$('.phone', phones).forEach((p) => p.classList.toggle('shown', p.dataset.app === main.dataset.show));
  }

  /** Add/remove pane frames; existing frames are never reloaded, so their apps keep running. */
  function renderPanes() {
    const { phones } = els();
    const wanted = panes.map((p) => p.key);
    $$('.phone', phones).forEach((el) => { if (!wanted.includes(el.dataset.app)) el.remove(); });
    $('.asim-empty', phones)?.toggleAttribute('hidden', panes.length > 0);
    panes.forEach((p, i) => {
      let el = $(`.phone[data-app="${CSS.escape(p.key)}"]`, phones);
      if (!el) { phones.insertAdjacentHTML('beforeend', String(phoneView(p))); el = phones.lastElementChild; }
      const at = $$('.phone', phones)[i];
      if (at !== el) phones.insertBefore(el, at);
    });
    renderTabs();
    renderPicker();
  }

  function renderPicker() {
    const { form } = els();
    const kind = form.kind.value;
    form.account.innerHTML = String(accountOptions(accounts, kind, panes));
    renderStores();
    const full = panes.length >= MAX_PANES;
    $('[data-action=open]', form).disabled = full || !form.account.value;
    $('[data-action=open]', form).title = full ? `Up to ${MAX_PANES} panes at once` : '';
  }

  function renderStores() {
    const { form } = els();
    const field = $('[data-store-field]', form);
    const vendor = form.kind.value === 'vendor';
    field.hidden = !vendor;
    if (!vendor) return;
    const a = accounts.vendor.find((x) => String(x.id) === form.account.value);
    form.store.innerHTML = String(storeOptions(a?.stores));
  }

  function renderBoard() {
    if (!board) return;
    const { form } = els();
    if (document.activeElement?.form !== form) {
      form.autoDriver.checked = board.sim.autoDriver;
      form.autoVendor.checked = board.sim.autoVendor;
      form.noRiderSec.value = String(board.sim.noRiderSec);
    }
    $('#presence', root).innerHTML = String(presenceView(board));
    $('#active', root).innerHTML = String(activeView(board));
    $('#log', root).innerHTML = String(logView(board));
  }

  async function issue(p) {
    const r = await api.post('admin/sim/pane', { userId: p.userId, storeId: p.storeId || undefined });
    if (!r.ok) { toast(r.error || 'Could not open that account.', 'error'); return false; }
    try { sessionStorage.setItem(tokenKey(p.key), r.token); } catch { toast('This browser blocks session storage, so panes cannot sign in.', 'error'); return false; }
    return true;
  }

  async function openPane() {
    const { form } = els();
    const kind = form.kind.value;
    const a = (accounts[kind] || []).find((x) => String(x.id) === form.account.value);
    if (!a || panes.length >= MAX_PANES) return;
    const storeId = kind === 'vendor' ? form.store.value : null;
    if (kind === 'vendor' && !storeId) { toast('That vendor has no store yet.', 'error'); return; }
    const key = `asim-${kind}-${a.id}${storeId ? `-${storeId}` : ''}`;
    if (panes.some((p) => p.key === key)) { els().main.dataset.show = key; renderTabs(); return; }
    const btn = $('[data-action=open]', form);
    btn.disabled = true;
    const p = { key, kind, userId: a.id, storeId, name: a.name, test: a.test, storeName: storeId ? a.stores.find((s) => s.id === storeId)?.name : null };
    const ok = await issue(p);
    btn.disabled = false;
    if (!ok || !alive) return;
    panes.push(p); savePanes(panes);
    renderPanes();
    els().main.dataset.show = key; renderTabs();
    $(`.phone[data-app="${CSS.escape(key)}"]`, root)?.scrollIntoView({ behavior: 'smooth', inline: 'nearest', block: 'nearest' });
    if (!a.test && !board?.demoMode) toast(`${a.name} is a real account. Bookings made there are real and bots will not move them.`, 'info');
  }

  async function reopen(key) {
    const p = panes.find((x) => x.key === key);
    if (!p) return;
    revoke(key);
    if (!(await issue(p))) return;
    const frame = $(`.phone[data-app="${CSS.escape(key)}"] iframe`, root);
    if (frame) { frame.src = 'about:blank'; requestAnimationFrame(() => { frame.src = frameSrc(p); }); }
  }

  function closePane(key) {
    revoke(key);
    panes = panes.filter((p) => p.key !== key); savePanes(panes);
    renderPanes();
    $('[data-action=open]', root)?.focus();
  }

  async function clearTest() {
    const yes = await confirmDialog({
      title: 'Clear test bookings?',
      body: `This deletes every booking made by the ${board?.testCount || 0} test account(s), with their chats, reviews and payments, and resets test accounts' carts, wallets, driver credit and payouts. Real accounts are not touched.`,
      confirm: 'Clear test bookings', danger: true,
    });
    if (!yes) return;
    const r = await api.post('admin/sim/clear');
    if (!r.ok) { toast(r.error || 'Clearing failed.', 'error'); return; }
    toast(`Cleared ${r.cleared.bookings} test booking${r.cleared.bookings === 1 ? '' : 's'}.`, 'success');
    // Reload open panes so their apps drop the deleted bookings.
    $$('.phone iframe', root).forEach((f) => f.contentWindow?.location.reload());
    refresh();
  }

  async function refresh() {
    const r = await api.get(`admin/sim${accounts ? '' : '?accounts=1'}`);
    if (!alive) return;
    if (!r.ok) {
      if (!board) root.innerHTML = `<div class="alert alert-error" role="alert"><div>${escapeHtml(r.error || 'Could not load the simulator.')}</div></div>`;
      return;
    }
    board = r;
    if (!accounts) {
      accounts = r.accounts;
      root.innerHTML = String(simulatorView({ board, accounts, panes }));
      wire();
      renderPanes();
    }
    renderBoard();
  }

  function wire() {
    const { form, tabs } = els();
    form.addEventListener('change', async (e) => {
      const t = e.target;
      if (t.name === 'kind') renderPicker();
      if (t.name === 'account') { renderStores(); $('[data-action=open]', form).disabled = panes.length >= MAX_PANES || !form.account.value; }
      if (t.name === 'autoDriver' || t.name === 'autoVendor' || t.name === 'noRiderSec') {
        const r = await api.put('admin/sim/settings', { [t.name]: t.type === 'checkbox' ? t.checked : Number(t.value) });
        if (!r.ok) toast(r.error || 'Could not save the setting.', 'error');
        refresh();
      }
    });
    root.addEventListener('click', (e) => {
      const t = e.target.closest('[data-action], [data-remove], [data-reopen], [data-show]');
      if (!t) return;
      if (t.dataset.action === 'open') openPane();
      else if (t.dataset.action === 'clear') clearTest();
      else if (t.dataset.remove) closePane(t.dataset.remove);
      else if (t.dataset.reopen) reopen(t.dataset.reopen);
      else if (t.dataset.show && tabs.contains(t)) { els().main.dataset.show = t.dataset.show; renderTabs(); }
    });
  }

  (async function loop() {
    await refresh();
    if (alive) timer = setTimeout(loop, document.visibilityState === 'hidden' ? 5000 : 1500);
  }());

  return () => { alive = false; clearTimeout(timer); };
}
