// Admin console: stores list and full management of any store. The store
// profile, location and product editors are the same ones vendors use.
import { $, $$, html, icon } from '../core/html.js';
import { go } from '../core/router.js';
import { getStore, getProduct, storeProducts } from '../models/catalog.js';
import { storeAddressLine, categoriesForStore } from '../models/vendor.js';
import {
  can, listStores, getAdminStore, updateStore, setStoreOpenAdmin, saveStoreLocationAdmin,
  createStoreProduct, updateStoreProduct, deleteStoreProduct, deleteStore, setStoreFeatured, vendorOptions, createStoreAdmin,
} from '../models/admin.js';
import { vendorNewStoreView } from '../views/vendor.js';
import { adminStoresView, storeRows, storeMatches, adminStoreView } from '../views/admin-stores.js';
import { createMap } from '../core/map.js';
import { toast, confirmDialog, formDialog, requireRole, showErrors, setLoading } from './ui.js';
import { storeProfileEditor } from './store-profile.js';
import { productEditor, locationEditor } from './vendor.js';

const failed = (root, msg) => {
  root.innerHTML = String(html`<div class="alert alert-error" role="alert">${icon('alert')}<div>${msg || 'Could not load this page.'}</div></div>`);
};

// Filters survive going into a store and back.
const filters = { q: '', f: 'all', type: '' };

/** Admin creates a store, optionally for a vendor account. */
export function mountAdminNewStore(root) {
  if (!requireRole('admin')) return;
  if (!can('stores.manage')) { failed(root, 'Only a super admin can create stores.'); return; }
  const values = { name: '', type: '', category: '', etaMin: 20, ownerId: '' };
  let admin = null;
  let alive = true;
  const render = (errors = {}) => {
    root.innerHTML = vendorNewStoreView({ values, categories: values.type ? categoriesForStore(values.type) : [], first: false, errors, admin });
  };
  root.innerHTML = '<div class="admin-loading" role="status"><span class="load-dots"><i></i><i></i><i></i></span> Loading…</div>';
  vendorOptions().then((r) => {
    if (!alive) return;
    if (!r.ok) { failed(root, r.error); return; }
    admin = { vendors: r.vendors, max: r.max };
    render();
  });
  root.addEventListener('input', (e) => { if (e.target.name === 'name') values.name = e.target.value; });
  root.addEventListener('change', (e) => {
    const { name, value } = e.target;
    if (name === 'etaMin') values.etaMin = value;
    if (name === 'category') values.category = value;
    if (name === 'ownerId') values.ownerId = value;
    if (name === 'type' && value !== values.type) {
      values.type = value; values.category = '';
      render();
      root.querySelector(`[name=type][value=${value}]`)?.focus();
    }
  });
  root.addEventListener('submit', async (e) => {
    e.preventDefault();
    const f = $('#store-form', root);
    const errors = {};
    if (values.name.trim().length < 3 || values.name.trim().length > 60) errors.name = 'Store name needs 3 to 60 characters.';
    if (!values.type) errors.type = 'Choose Food or Items.';
    else if (!values.category) errors.category = 'Choose a category for the store.';
    if (!showErrors(f, errors)) return;
    const btn = f.querySelector('[type=submit]');
    setLoading(btn, true, 'Creating store…');
    const r = await createStoreAdmin({ name: values.name.trim(), type: values.type, category: values.category, etaMin: Number(values.etaMin), ownerId: values.ownerId ? Number(values.ownerId) : null });
    setLoading(btn, false);
    if (!r.ok) {
      if (r.fields && Object.keys(r.fields).length) showErrors(f, r.fields);
      else $('.form-alert', f).innerHTML = `<div class="alert alert-error" role="alert">${String(r.error || 'We could not create the store.').replace(/[<>&]/g, '')}</div>`;
      return;
    }
    toast(`${r.store.name} is created. Next, set its location and add products.`, 'success');
    go(`/admin/stores/${r.store.id}`);
  });
  return () => { alive = false; };
}

export function mountAdminStores(root) {
  if (!requireRole('admin')) return;
  root.innerHTML = adminStoresView(filters, can('stores.manage'));
  const listEl = $('[data-store-list]', root);
  let all = null;
  let alive = true;
  const draw = () => { if (all) listEl.innerHTML = String(storeRows(all.filter((s) => storeMatches(s, filters)), all.length)); };
  listStores().then((r) => {
    if (!alive) return;
    if (!r.ok) { failed(listEl, r.error); return; }
    all = r.stores;
    draw();
  });
  $('#st-q', root).addEventListener('input', (e) => { filters.q = e.target.value; draw(); });
  $('#st-type', root).addEventListener('change', (e) => { filters.type = e.target.value; draw(); });
  root.addEventListener('click', (e) => {
    const chip = e.target.closest('[data-action=filter]');
    if (!chip) return;
    filters.f = chip.dataset.f;
    $$('[data-action=filter]', root).forEach((c) => { c.classList.toggle('active', c === chip); c.setAttribute('aria-pressed', String(c === chip)); });
    draw();
  });
  return () => { alive = false; };
}

export function mountAdminStore(root, { params }) {
  if (!requireRole('admin')) return;
  const id = params.id;
  let alive = true;
  let s = null;
  let canEdit = false;
  let preview = null;
  const mapEl = document.createElement('div');
  mapEl.className = 'store-loc-map';

  const showMap = async () => {
    const slot = root.querySelector('[data-store-map]');
    if (!slot || s.lat == null) return;
    slot.replaceWith(mapEl);
    try {
      preview ||= await createMap(mapEl, { center: [s.lat, s.lng], zoom: 16, interactive: false, controls: false });
      preview.map.jumpTo({ center: [s.lng, s.lat], zoom: 16 });
      preview.marker('store', [s.lat, s.lng], { kind: 'store', tone: s.type === 'food' ? 'orange' : 'green' });
      // The card settles its width after first paint; size the canvas to it.
      requestAnimationFrame(() => preview?.resize());
      setTimeout(() => preview?.resize(), 250);
    } catch { mapEl.classList.add('no-map'); }
  };

  const render = (res) => {
    s = res.store;
    canEdit = res.canEdit;
    const local = getStore(id);
    const products = local ? storeProducts(id) : [];
    root.innerHTML = adminStoreView({ s, products, audit: res.audit, canEdit, addressLine: storeAddressLine(s) });
    showMap();
  };
  const load = async () => {
    const res = await getAdminStore(id);
    if (!alive) return;
    if (!res.ok) { failed(root, res.status === 404 ? 'This store no longer exists.' : res.error); return; }
    render(res);
  };
  root.innerHTML = '<div class="admin-loading" role="status"><span class="load-dots"><i></i><i></i><i></i></span> Loading…</div>';
  load();

  const after = (res, okMsg) => {
    if (!res.ok) { toast(res.error || 'That did not work. Try again.', 'error'); load(); return; }
    toast(okMsg, 'success');
    if (res.store) render(res); else load();
  };

  root.addEventListener('input', (e) => {
    if (e.target.id !== 'sp-q') return;
    const q = e.target.value.toLowerCase().trim();
    $$('[data-testid=admin-product-row]', root).forEach((li) => { li.hidden = Boolean(q) && !li.dataset.name.includes(q); });
  });

  root.addEventListener('change', async (e) => {
    const t = e.target.closest('[data-action=avail]');
    if (!t) return;
    t.disabled = true;
    const res = await updateStoreProduct(id, t.dataset.id, { available: t.checked });
    after(res, t.checked ? 'Product is available again.' : 'Product marked sold out.');
  });

  root.addEventListener('click', async (e) => {
    const t = e.target.closest('[data-action]');
    if (!t || !s) return;
    const a = t.dataset.action;
    if (a === 'toggle-open') {
      if (s.isOpen && !(await confirmDialog({ title: `Close ${s.name}?`, body: 'Customers cannot order until the store opens again. The vendor can reopen it.', confirm: 'Close store', danger: true }))) return;
      after(await setStoreOpenAdmin(id, !s.isOpen), s.isOpen ? 'Store closed.' : 'Store is open.');
    }
    if (a === 'suspend') {
      const data = await formDialog({
        title: `Suspend ${s.name}?`, body: 'The store closes and is hidden from customers. The vendor sees your reason and cannot reopen it.', confirm: 'Suspend store',
        fields: [{ name: 'reason', label: 'Reason (shown to the vendor)', value: '', attrs: 'maxlength="190" required minlength="5"' }],
      });
      if (!data) return;
      after(await updateStore(id, { suspended: true, suspendReason: data.reason }), 'Store suspended.');
    }
    if (a === 'feature-store') {
      t.disabled = true;
      after(await setStoreFeatured(id, !s.featured), s.featured ? 'Removed from featured stores.' : 'Store featured on Home and in the Marketplace.');
    }
    if (a === 'unsuspend') {
      if (!(await confirmDialog({ title: `Lift the suspension of ${s.name}?`, body: 'The store stays closed; the vendor (or you) can open it again.', confirm: 'Lift suspension' }))) return;
      after(await updateStore(id, { suspended: false }), 'Suspension lifted. The store can open again.');
    }
    if (a === 'delete-store') {
      const ok = await confirmDialog({ title: `Delete ${s.name}?`, body: `This removes the store, its ${s.products} products and its vendor links. It cannot be undone.`, confirm: 'Delete store', danger: true });
      if (!ok) return;
      const res = await deleteStore(id);
      if (!res.ok) { toast(res.error, 'error'); return; }
      toast(`${s.name} was deleted.`, 'info');
      go('/admin/stores');
    }
  });

  return () => { alive = false; preview?.destroy(); };
}

/** The store from the catalog, for editors; bounces back when it is missing or not allowed. */
function editable(id) {
  if (!requireRole('admin')) return null;
  const store = getStore(id);
  if (!store) { toast('That store no longer exists.', 'error'); go('/admin/stores', null, { replace: true }); return null; }
  if (!can('stores.manage')) { toast('Your admin role cannot edit stores.', 'error'); go(`/admin/stores/${id}`, null, { replace: true }); return null; }
  return store;
}

export function mountAdminStoreEdit(root, { params }) {
  const store = editable(params.id);
  if (!store) return;
  return storeProfileEditor(root, { store, admin: true, back: `/admin/stores/${store.id}`, save: (body) => updateStore(store.id, body) });
}

export function mountAdminStoreLocation(root, { params }) {
  const store = editable(params.id);
  if (!store) return;
  return locationEditor(root, { store, back: `/admin/stores/${store.id}`, save: (body) => saveStoreLocationAdmin(store.id, body) });
}

export function mountAdminStoreProduct(root, { params }) {
  const store = editable(params.id);
  if (!store) return;
  const product = params.pid ? getProduct(params.pid) : null;
  if (params.pid && (!product || product.vendorId !== store.id)) {
    toast('That product is no longer in this store.', 'error');
    go(`/admin/stores/${store.id}`, null, { replace: true });
    return;
  }
  return productEditor(root, {
    store, product, back: `/admin/stores/${store.id}`,
    save: { create: (b) => createStoreProduct(store.id, b), update: (pid, b) => updateStoreProduct(store.id, pid, b), del: (pid) => deleteStoreProduct(store.id, pid) },
  });
}
