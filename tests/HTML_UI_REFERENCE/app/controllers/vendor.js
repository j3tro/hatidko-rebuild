// Vendor app controllers. Order lists re-render live as customers order and
// riders pick up; menu and store edits are broadcast to customer tabs.
import { $ } from '../core/html.js';
import { state, subscribe } from '../core/store.js';
import { VENDOR_ACCOUNT } from '../models/session.js';
import { vendorHomeView, vendorOrdersView, vendorMenuView, vendorSalesView, vendorStoreView } from '../views/vendor.js';
import { myStore, storeOrders, ORDER_TABS, salesSummary, menuFor, setStoreOpen, setProductAvailable, setProductPrice, validatePrice, REJECT_REASONS } from '../models/vendor.js';
import { vendorAccept, vendorPreparing, vendorReady, vendorReject } from '../models/bookings.js';
import { getProduct } from '../models/catalog.js';
import { peso } from '../core/format.js';
import { toast, confirmDialog, formDialog, requireRole } from './ui.js';

function live(render, key) {
  let last = key();
  render();
  return subscribe(() => { const k = key(); if (k !== last) { last = k; render(); } });
}
const ordersKey = () => { const s = myStore(); return s ? storeOrders(s.id).map((b) => `${b.id}:${b.rev}`).join('|') + `#${state.catalogRev}` : ''; };

/** Order actions shared by Dashboard and Orders. */
async function orderAction(t) {
  const id = t.dataset.id;
  const a = t.dataset.action;
  if (a === 'accept') {
    const data = await formDialog({
      title: `Accept ${id}?`, body: 'Tell the customer how long preparation takes.', confirm: 'Accept order',
      fields: [{ name: 'minutes', label: 'Preparation time', value: '15', options: [10, 15, 20, 30, 45].map((m) => ({ value: m, label: `${m} minutes` })) }],
    });
    if (!data) return;
    const ok = vendorAccept(id, Number(data.minutes));
    toast(ok ? 'Order accepted. The customer has been notified.' : 'This order changed. It may have been cancelled.', ok ? 'success' : 'error');
  }
  if (a === 'reject') {
    const data = await formDialog({
      title: `Reject ${id}?`, body: 'The customer sees this reason and is not charged.', confirm: 'Reject order',
      fields: [{ name: 'reason', label: 'Reason', value: REJECT_REASONS[0], options: REJECT_REASONS }],
    });
    if (!data) return;
    toast(vendorReject(id, data.reason) ? 'Order rejected. The customer has been notified.' : 'This order can no longer be rejected.', 'info');
  }
  if (a === 'preparing') { if (vendorPreparing(id)) toast('Marked as preparing.', 'success'); }
  if (a === 'ready') { if (vendorReady(id)) toast('Ready for pickup. Riders have been notified.', 'success'); }
}

async function toggleStore(store) {
  if (store.isOpen) {
    const ok = await confirmDialog({ title: 'Close your store?', body: 'Customers will not be able to add your products to their cart until you open again. Orders already placed stay active.', confirm: 'Close store', danger: true });
    if (!ok) return;
  }
  setStoreOpen(store.id, !store.isOpen);
  toast(store.isOpen ? 'Store is open. Customers can order now.' : 'Store is closed.', 'info');
}

export function mountVendorHome(root) {
  if (!requireRole('vendor')) return;
  let seen = new Set(storeOrders(myStore().id).filter(ORDER_TABS.new).map((b) => b.id));
  const render = () => {
    const store = myStore();
    const orders = storeOrders(store.id);
    const fresh = orders.filter(ORDER_TABS.new);
    if (fresh.some((b) => !seen.has(b.id))) toast(`New order · ${fresh.find((b) => !seen.has(b.id)).id}`, 'success');
    seen = new Set(fresh.map((b) => b.id));
    root.innerHTML = vendorHomeView({ store, sum: salesSummary(store.id), fresh, active: orders.filter((b) => ['accepted', 'preparing', 'ready'].includes(b.status)), acc: VENDOR_ACCOUNT });
  };
  const stop = live(render, ordersKey);
  root.addEventListener('click', (e) => {
    const t = e.target.closest('[data-action]');
    if (!t) return;
    if (t.dataset.action === 'toggle-open') toggleStore(myStore());
    else orderAction(t);
  });
  return stop;
}

export function mountVendorOrders(root, { query }) {
  if (!requireRole('vendor')) return;
  const tab = ORDER_TABS[query.tab] ? query.tab : 'new';
  const render = () => {
    const orders = storeOrders(myStore().id);
    const counts = Object.fromEntries(Object.entries(ORDER_TABS).map(([k, f]) => [k, orders.filter(f).length]));
    root.innerHTML = vendorOrdersView({ tab, list: orders.filter(ORDER_TABS[tab]), counts: { ...counts, done: 0 } });
  };
  const stop = live(render, ordersKey);
  root.addEventListener('click', (e) => { const t = e.target.closest('[data-action]'); if (t) orderAction(t); });
  return stop;
}

export function mountVendorMenu(root) {
  if (!requireRole('vendor')) return;
  const ui = { q: '', filter: 'all' };
  const render = () => {
    const store = myStore();
    const all = menuFor(store.id);
    const words = ui.q.toLowerCase().split(/\s+/).filter(Boolean);
    const list = all.filter((p) => words.every((w) => p.name.toLowerCase().includes(w)) && (ui.filter === 'all' || (ui.filter === 'on' ? p.available : !p.available)));
    const counts = { all: all.length, on: all.filter((p) => p.available).length, off: all.filter((p) => !p.available).length };
    const hadFocus = document.activeElement?.id === 'menu-q';
    root.innerHTML = vendorMenuView({ store, list, q: ui.q, filter: ui.filter, counts });
    if (hadFocus) { const i = $('#menu-q', root); i.focus(); i.setSelectionRange(i.value.length, i.value.length); }
  };
  const stop = live(render, () => `${state.catalogRev}`);
  root.addEventListener('input', (e) => { if (e.target.id === 'menu-q') { ui.q = e.target.value; render(); } });
  root.addEventListener('change', (e) => {
    const t = e.target.closest('[data-action=avail]');
    if (!t) return;
    const p = getProduct(t.dataset.id);
    setProductAvailable(p.id, t.checked);
    toast(`${p.name} is now ${t.checked ? 'available' : 'sold out'}.`, 'info');
    root.querySelector(`[data-action=avail][data-id=${p.id}]`)?.focus();
  });
  root.addEventListener('click', async (e) => {
    const t = e.target.closest('[data-action]');
    if (!t) return;
    if (t.dataset.action === 'filter') { ui.filter = t.dataset.f; render(); root.querySelector(`[data-f=${ui.filter}]`)?.focus(); }
    if (t.dataset.action === 'price') {
      const p = getProduct(t.dataset.id);
      const data = await formDialog({
        title: 'Edit price', body: p.name, confirm: 'Save price',
        fields: [{ name: 'price', label: 'Price (₱)', type: 'number', value: p.price, attrs: 'inputmode="decimal" min="1" max="100000" step="0.01"' }],
        validate: (d) => { const m = validatePrice(d.price); return m ? { price: m } : {}; },
      });
      if (!data) return;
      setProductPrice(p.id, data.price);
      toast(`${p.name} now costs ${peso(data.price)}.`, 'success');
    }
  });
  return stop;
}

export function mountVendorSales(root) {
  if (!requireRole('vendor')) return;
  return live(() => { root.innerHTML = vendorSalesView({ store: myStore(), sum: salesSummary(myStore().id) }); }, ordersKey);
}

export function mountVendorStore(root) {
  if (!requireRole('vendor')) return;
  const stop = live(() => { const store = myStore(); root.innerHTML = vendorStoreView({ store, acc: VENDOR_ACCOUNT, productCount: menuFor(store.id).length }); }, ordersKey);
  root.addEventListener('click', (e) => { if (e.target.closest('[data-action=toggle-open]')) toggleStore(myStore()); });
  return stop;
}
