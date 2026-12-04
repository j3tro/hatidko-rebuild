// Vendor app controllers. Order lists re-render live as customers order and
// riders pick up; menu and store edits are broadcast to customer tabs.
import { $, html, icon } from '../core/html.js';
import { go } from '../core/router.js';
import { state, subscribe } from '../core/store.js';
import { vendorHomeView, vendorOrdersView, vendorMenuView, vendorSalesView, vendorStoreView, vendorProductView, vendorLocationView, vendorNewStoreView, myStoresList } from '../views/vendor.js';
import { img } from '../views/components.js';
import { myStore, storeOrders, ORDER_TABS, salesSummary, menuFor, setStoreOpen, saveStoreLocation, storeAddressLine, setProductAvailable, setProductPrice, validatePrice, REJECT_REASONS, createStore, switchStore, listMyStores, updateMyStore, openBlockers, MAX_STORES, createProduct, updateProduct, deleteProduct, categoriesForStore, validateProductInput } from '../models/vendor.js';
import { vendorAccept, vendorPreparing, vendorReady, vendorReject } from '../models/bookings.js';
import { getProduct } from '../models/catalog.js';
import { readImageFile } from '../core/image.js';
import { peso } from '../core/format.js';
import { toast, confirmDialog, formDialog, requireRole, showErrors, setLoading, readForm } from './ui.js';
import { placeCall, openChat } from './call.js';
import { createMap } from '../core/map.js';
import { reverseGeocode, currentPosition } from '../core/places.js';
import { wirePlaceInput } from './map-picker.js';
import { storeProfileEditor } from './store-profile.js';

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
  if (a === 'chat' && id) { openChat(id); return; }
  if (a === 'call' && id) { placeCall(id, t.dataset.to || 'customer'); return; }
  if (a === 'accept') {
    const data = await formDialog({
      title: `Accept ${id}?`, body: 'Tell the customer how long preparation takes.', confirm: 'Accept order',
      fields: [{ name: 'minutes', label: 'Preparation time', value: '15', options: [10, 15, 20, 30, 45].map((m) => ({ value: m, label: `${m} minutes` })) }],
    });
    if (!data) return;
    const r = await vendorAccept(id, Number(data.minutes));
    toast(r.ok ? 'Order accepted. The customer has been notified.' : (r.error || 'This order changed. It may have been cancelled.'), r.ok ? 'success' : 'error');
  }
  if (a === 'reject') {
    const data = await formDialog({
      title: `Reject ${id}?`, body: 'The customer sees this reason and is not charged.', confirm: 'Reject order',
      fields: [{ name: 'reason', label: 'Reason', value: REJECT_REASONS[0], options: REJECT_REASONS }],
    });
    if (!data) return;
    const r = await vendorReject(id, data.reason);
    toast(r.ok ? 'Order rejected. The customer has been notified.' : (r.error || 'This order can no longer be rejected.'), r.ok ? 'info' : 'error');
  }
  if (a === 'preparing') { const r = await vendorPreparing(id); toast(r.ok ? 'Marked as preparing.' : r.error, r.ok ? 'success' : 'error'); }
  if (a === 'ready') { const r = await vendorReady(id); toast(r.ok ? 'Ready for pickup. Riders have been notified.' : r.error, r.ok ? 'success' : 'error'); }
}

/** Signed in as a vendor AND managing a store; a new vendor is sent to create one. */
function requireStore() {
  if (!requireRole('vendor')) return false;
  if (myStore()) return true;
  go('/vendor/store/new', null, { replace: true });
  return false;
}

async function toggleStore(store) {
  if (store.isOpen) {
    const ok = await confirmDialog({ title: 'Close your store?', body: 'Customers will not be able to add your products to their cart until you open again. Orders already placed stay active.', confirm: 'Close store', danger: true });
    if (!ok) return;
  }
  const r = await setStoreOpen(store.id, !store.isOpen);
  if (!r.ok) {
    toast(r.error, 'error');
    if (r.reason === 'no_location') go('/vendor/store/location');
    return;
  }
  toast(store.isOpen ? 'Store is open. Customers can order now.' : 'Store is closed.', 'info');
}

export function mountVendorHome(root) {
  if (!requireStore()) return;
  let seen = new Set(storeOrders(myStore().id).filter(ORDER_TABS.new).map((b) => b.id));
  const render = () => {
    const store = myStore();
    const orders = storeOrders(store.id);
    const fresh = orders.filter(ORDER_TABS.new);
    if (fresh.some((b) => !seen.has(b.id))) toast(`New order · ${fresh.find((b) => !seen.has(b.id)).id}`, 'success');
    seen = new Set(fresh.map((b) => b.id));
    root.innerHTML = vendorHomeView({ store, blockers: openBlockers(store), sum: salesSummary(store.id), fresh, active: orders.filter((b) => ['accepted', 'preparing', 'ready'].includes(b.status)), acc: state.session });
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
  if (!requireStore()) return;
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
  if (!requireStore()) return;
  const ui = { q: '', filter: 'all', cat: '' };
  const render = () => {
    const store = myStore();
    const all = menuFor(store.id);
    const words = ui.q.toLowerCase().split(/\s+/).filter(Boolean);
    const cats = categoriesForStore(store.type)
      .map((c) => ({ ...c, n: all.filter((p) => p.category === c.key).length })).filter((c) => c.n > 0);
    if (ui.cat && !cats.some((c) => c.key === ui.cat)) ui.cat = '';
    const list = all.filter((p) => words.every((w) => p.name.toLowerCase().includes(w))
      && (ui.filter === 'all' || (ui.filter === 'on' ? p.available : !p.available))
      && (!ui.cat || p.category === ui.cat));
    const counts = { all: all.length, on: all.filter((p) => p.available).length, off: all.filter((p) => !p.available).length };
    const hadFocus = document.activeElement?.id === 'menu-q';
    root.innerHTML = vendorMenuView({ store, list, q: ui.q, filter: ui.filter, counts, cats, cat: ui.cat });
    if (hadFocus) { const i = $('#menu-q', root); i.focus(); i.setSelectionRange(i.value.length, i.value.length); }
  };
  const stop = live(render, () => `${state.catalogRev}`);
  root.addEventListener('input', (e) => { if (e.target.id === 'menu-q') { ui.q = e.target.value; render(); } });
  root.addEventListener('change', async (e) => {
    const t = e.target.closest('[data-action=avail]');
    if (!t) return;
    const p = getProduct(t.dataset.id);
    const r = await setProductAvailable(p.id, t.checked);
    if (!r.ok) { toast(r.error, 'error'); return; }
    toast(`${p.name} is now ${t.checked ? 'available' : 'sold out'}.`, 'info');
    root.querySelector(`[data-action=avail][data-id=${p.id}]`)?.focus();
  });
  root.addEventListener('click', async (e) => {
    const t = e.target.closest('[data-action]');
    if (!t) return;
    if (t.dataset.action === 'filter') { ui.filter = t.dataset.f; render(); root.querySelector(`[data-f=${ui.filter}]`)?.focus(); }
    if (t.dataset.action === 'cat') { ui.cat = t.dataset.c; render(); root.querySelector(`[data-action=cat][data-c="${ui.cat}"]`)?.focus(); }
    if (t.dataset.action === 'price') {
      const p = getProduct(t.dataset.id);
      const data = await formDialog({
        title: 'Edit price', body: p.name, confirm: 'Save price',
        fields: [{ name: 'price', label: 'Price (₱)', type: 'number', value: p.price, attrs: 'inputmode="decimal" min="1" max="100000" step="0.01"' }],
        validate: (d) => { const m = validatePrice(d.price); return m ? { price: m } : {}; },
      });
      if (!data) return;
      const r = await setProductPrice(p.id, data.price);
      if (!r.ok) { toast(r.error, 'error'); return; }
      toast(`${p.name} now costs ${peso(data.price)}.`, 'success');
    }
  });
  return stop;
}

/** Add/edit a product, including a device upload or rear-camera photo. */
export function mountVendorProduct(root, { params }) {
  if (!requireStore()) return;
  const store = myStore();
  if (!store) { go('/vendor', null, { replace: true }); return; }

  const product = params.id ? getProduct(params.id) : null;
  if (params.id && (!product || product.vendorId !== store.id)) {
    toast('That product is no longer on your menu.', 'error');
    go('/vendor/menu', null, { replace: true });
    return;
  }
  return productEditor(root, { store, product, back: '/vendor/menu', save: { create: createProduct, update: updateProduct, del: deleteProduct } });
}

/**
 * Add/edit product form, shared by the vendor app (own store) and the admin
 * console (any store). `save` = { create(body), update(id, body), del(id) }.
 */
export function productEditor(root, { store, product, back, save }) {
  const editing = Boolean(product);

  const categories = categoriesForStore(store.type);
  const values = {
    name: product?.name || '',
    price: product ? String(product.price) : '',
    // New products start in the store's own category (a Filipino store adds Filipino dishes);
    // the vendor can pick another. Never silently default to the first alphabetical one.
    category: product?.category || (categories.some((c) => c.key === store.category) ? store.category : ''),
    description: product?.description || '',
    tags: (product?.tags || []).join(', '),
    available: product ? product.available : true,
    image: product?.image || '',
  };
  let imageChanged = false;

  root.innerHTML = vendorProductView({ store, mode: editing ? 'edit' : 'new', values, categories, back });
  const form = $('form.prod-form', root);

  const paintPreview = () => {
    const box = $('[data-testid=image-preview]', root);
    box.classList.toggle('is-empty', !values.image);
    box.innerHTML = String(values.image
      ? img(values.image, 'Product photo preview', 'preview-img')
      : html`<span class="preview-ico">${icon('image')}</span><small>No photo yet</small>`);
    $('[data-action=clear-image]', root).hidden = !values.image;
  };

  const takeFile = async (file) => {
    if (!file) return;
    try {
      values.image = await readImageFile(file);
      imageChanged = true;
      paintPreview();
      toast('Photo ready. It will be saved with this product.', 'info');
    } catch (err) {
      toast(err.message || 'That photo could not be used.', 'error');
    }
  };

  root.addEventListener('click', (e) => {
    const t = e.target.closest('[data-action]');
    if (!t) return;
    if (t.dataset.action === 'pick-image') $('#prod-image', root).click();
    if (t.dataset.action === 'take-photo') $('#prod-camera', root).click();
    if (t.dataset.action === 'clear-image') { values.image = ''; imageChanged = true; paintPreview(); }
  });

  root.addEventListener('change', (e) => {
    if (e.target.id === 'prod-image' || e.target.id === 'prod-camera') {
      const input = e.target;
      takeFile(input.files?.[0]).finally(() => { input.value = ''; });
    }
  });

  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    const data = readForm(form);
    const errors = validateProductInput(data, categories);
    if (!showErrors(form, errors)) { toast('Please fix the highlighted fields.', 'error'); return; }

    const body = {
      name: data.name, price: Number(data.price), category: data.category,
      description: data.description || '', tags: data.tags || '', available: Boolean(data.available),
    };
    if (imageChanged) body.image = values.image;

    const btn = $('[data-testid=save-product]', form);
    setLoading(btn, true, editing ? 'Saving…' : 'Adding…');
    const r = editing ? await save.update(product.id, body) : await save.create(body);
    setLoading(btn, false);

    if (!r.ok) {
      if (r.fields) showErrors(form, r.fields);
      toast(r.error || 'This product could not be saved. Try again.', 'error');
      return;
    }
    toast(editing ? `${body.name} was updated.` : `${body.name} was added to the menu.`, 'success');
    go(back);
  });

  $('[data-action=delete]', root)?.addEventListener('click', async () => {
    const ok = await confirmDialog({
      title: `Delete ${product.name}?`,
      body: 'Customers can no longer order it. Past orders keep their record.',
      confirm: 'Delete product', danger: true,
    });
    if (!ok) return;
    const r = await save.del(product.id);
    if (!r.ok) { toast(r.error || 'This product could not be deleted.', 'error'); return; }
    toast(`${product.name} was removed from the menu.`, 'info');
    go(back);
  });

  return null;
}

export function mountVendorSales(root) {
  if (!requireStore()) return;
  return live(() => { root.innerHTML = vendorSalesView({ store: myStore(), sum: salesSummary(myStore().id) }); }, ordersKey);
}

export function mountVendorStore(root) {
  if (!requireStore()) return;
  // Static preview map of the store pin, kept across live re-renders.
  const mapEl = document.createElement('div');
  mapEl.className = 'store-loc-map';
  let preview = null; let previewAt = '';
  const showPreview = async (store) => {
    const slot = root.querySelector('[data-store-map]');
    if (!slot || store.lat == null) return;
    slot.replaceWith(mapEl);
    const at = `${store.lat},${store.lng}`;
    if (preview && at === previewAt) { preview.resize(); return; }
    previewAt = at;
    try {
      preview ||= await createMap(mapEl, { center: [store.lat, store.lng], zoom: 16, interactive: false, controls: false });
      preview.map.jumpTo({ center: [store.lng, store.lat], zoom: 16 });
      preview.marker('store', [store.lat, store.lng], { kind: 'store', tone: store.type === 'food' ? 'orange' : 'green' });
    } catch { mapEl.classList.add('no-map'); }
  };
  // "Your stores": fetched once per visit, redrawn into its slot after each render.
  let mine = null;
  const drawStores = () => {
    const slot = root.querySelector('[data-my-stores]');
    if (slot && mine) slot.innerHTML = String(myStoresList({ stores: mine, current: state.session?.storeId, max: MAX_STORES }));
  };
  const stop = live(() => {
    const store = myStore();
    root.innerHTML = vendorStoreView({ store, acc: state.session, blockers: openBlockers(store), productCount: menuFor(store.id).length, addressLine: storeAddressLine(store) });
    showPreview(store);
    drawStores();
  }, () => `${ordersKey()}@${state.session?.storeId}`);
  listMyStores().then((r) => { if (r.ok) { mine = r.stores; drawStores(); } });
  root.addEventListener('click', async (e) => {
    if (e.target.closest('[data-action=toggle-open]')) { toggleStore(myStore()); return; }
    const sw = e.target.closest('[data-action=switch-store]');
    if (sw) {
      sw.disabled = true;
      const r = await switchStore(sw.dataset.id);
      if (!r.ok) { sw.disabled = false; toast(r.error, 'error'); return; }
      toast(`Now managing ${myStore()?.name || sw.dataset.id}.`, 'success');
      go('/vendor');
    }
  });
  return () => { stop(); preview?.destroy(); };
}

/**
 * Vendor store location picker (the only map vendors get): search, GPS,
 * click or drag the pin, address fields filled from the pin, then save.
 */
export function mountVendorLocation(root) {
  if (!requireStore()) return;
  const store = myStore();
  if (!store) { go('/vendor', null, { replace: true }); return; }
  return locationEditor(root, { store, back: '/vendor/store', save: saveStoreLocation });
}

/** Store pin + address editor, shared by the vendor app and the admin console. */
export function locationEditor(root, { store, back, save }) {
  root.innerHTML = vendorLocationView(store, back);
  const form = $('#loc-form', root);
  const dirty = new Set(); // address fields the vendor typed into: never overwritten by the pin
  let ll = store.lat != null ? [store.lat, store.lng] : null;
  let map = null;
  let revSeq = 0;

  ['street', 'barangay', 'city', 'province', 'postalCode', 'landmark'].forEach((k) => form[k].addEventListener('input', () => dirty.add(k)));

  const placePin = async (p, { fly = false, fill = true } = {}) => {
    ll = [Number(p[0].toFixed(6)), Number(p[1].toFixed(6))];
    form.lat.value = ll[0]; form.lng.value = ll[1];
    form.lat.closest('.field').classList.remove('has-error');
    if (map) {
      map.marker('store', ll, { kind: 'store', tone: store.type === 'food' ? 'orange' : 'green', draggable: true, title: 'Store pin: drag to adjust', onDragEnd: (q) => placePin(q) });
      if (fly) map.map.flyTo({ center: [ll[1], ll[0]], zoom: 17.5, duration: 700 });
    }
    if (!fill) return;
    const my = ++revSeq;
    const a = await reverseGeocode(ll);
    if (my !== revSeq) return;
    const fillIn = { street: a.street, barangay: a.barangay, city: a.city, province: a.province, postalCode: (a.postalCode || '').slice(0, 4) };
    Object.entries(fillIn).forEach(([k, v]) => { if (v && !dirty.has(k)) form[k].value = v; });
    $('#loc-help', root).innerHTML = a.inService === false
      ? '<span class="err">This spot is outside the HatidKo service area.</span>'
      : `Pinned near <strong>${a.label.replace(/[<>&]/g, '')}</strong>. Drag the pin to fine-tune.`;
  };

  createMap($('[data-loc-map]', root), { center: ll || undefined, zoom: ll ? 17 : 12, cooperative: true, rotate: false }).then((m) => {
    map = m;
    if (ll) placePin(ll, { fill: false });
    m.on('click', (e) => placePin([e.lngLat.lat, e.lngLat.lng]));
  }).catch(() => { $('#loc-help', root).textContent = 'The map could not load. Search for your address or use your current location.'; });

  const unwire = wirePlaceInput($('#loc-q', root), {
    near: () => ll || map?.center(),
    onPick: (p) => { if (p.error) { toast(p.error, 'error'); return; } placePin(p.ll, { fly: true }); },
  });

  root.addEventListener('click', async (e) => {
    const t = e.target.closest('[data-action=gps]');
    if (!t) return;
    t.classList.add('busy');
    try { const f = await currentPosition(); placePin(f.ll, { fly: true }); if (f.accuracy > 60) toast(`GPS accuracy is about ${Math.round(f.accuracy)} m. Drag the pin onto your entrance.`, 'info'); } catch (err) { toast(err.message, 'error'); }
    t.classList.remove('busy');
  });

  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    const d = readForm(form);
    const errors = {};
    if (!ll) errors.lat = 'Place the pin on your store first.';
    if (!String(d.city || '').trim()) errors.city = 'Enter the city or municipality.';
    if (d.postalCode && !/^\d{4}$/.test(d.postalCode)) errors.postalCode = 'Postal codes in the Philippines have 4 digits.';
    if (!showErrors(form, errors)) return;
    const btn = $('[data-testid=save-store-location]', root);
    setLoading(btn, true, 'Saving…');
    const res = await save({ lat: ll[0], lng: ll[1], street: d.street, barangay: d.barangay, city: d.city, province: d.province, postalCode: d.postalCode, landmark: d.landmark });
    setLoading(btn, false);
    if (!res.ok) { if (res.fields) showErrors(form, res.fields); $('.form-alert', root).innerHTML = `<div class="alert alert-error" role="alert">${res.error.replace(/[<>&]/g, '')}</div>`; return; }
    toast('Store location saved. Customers and riders now see the new pin.', 'success');
    go(back);
  });

  return () => { unwire(); map?.destroy(); };
}

/** Edit the current store's profile and cover photo. */
export function mountVendorStoreEdit(root) {
  if (!requireStore()) return;
  return storeProfileEditor(root, { store: myStore(), back: '/vendor/store', save: updateMyStore });
}

/** Create a store (a new vendor's first step, or "Add another store"). */
export function mountVendorNewStore(root) {
  if (!requireRole('vendor')) return;
  const first = !myStore();
  const values = { name: '', type: '', category: '', etaMin: 20 };
  const render = (errors = {}) => {
    root.innerHTML = vendorNewStoreView({ values, categories: values.type ? categoriesForStore(values.type) : [], first, errors });
  };
  render();
  const form = () => $('#store-form', root);
  root.addEventListener('input', (e) => { if (e.target.name === 'name') values.name = e.target.value; });
  root.addEventListener('change', (e) => {
    const { name, value } = e.target;
    if (name === 'etaMin') values.etaMin = value;
    if (name === 'category') values.category = value;
    if (name === 'type' && value !== values.type) {
      values.type = value; values.category = '';
      render();
      root.querySelector(`[name=type][value=${value}]`)?.focus();
    }
  });
  root.addEventListener('submit', async (e) => {
    e.preventDefault();
    const f = form();
    const errors = {};
    if (values.name.trim().length < 3 || values.name.trim().length > 60) errors.name = 'Store name needs 3 to 60 characters.';
    if (!values.type) errors.type = 'Choose whether you sell food or items.';
    else if (!values.category) errors.category = 'Choose a category for your store.';
    if (!showErrors(f, errors)) return;
    const btn = f.querySelector('[type=submit]');
    setLoading(btn, true, 'Creating store…');
    const r = await createStore({ name: values.name.trim(), type: values.type, category: values.category, etaMin: Number(values.etaMin) });
    setLoading(btn, false);
    if (!r.ok) {
      if (r.fields && Object.keys(r.fields).length) showErrors(form(), r.fields);
      else $('.form-alert', form()).innerHTML = `<div class="alert alert-error" role="alert">${String(r.error || 'We could not create your store.').replace(/[<>&]/g, '')}</div>`;
      return;
    }
    toast(`${r.store.name} is created. Next, pin its location.`, 'success');
    go('/vendor/store/location');
  });
  return null;
}
