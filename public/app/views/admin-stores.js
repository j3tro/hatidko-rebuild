// Admin: every store, and one store with everything an admin can change
// (profile, cover, open/close, suspension, location, products, deletion).
import { html, icon, raw } from '../core/html.js';
import { peso, plural, dateTime } from '../core/format.js';
import { pageHead, emptyState, img, summaryRows } from './components.js';
import { storeSwitch } from './vendor.js';
import { auditList } from './admin.js';
import { storeTabs } from './admin-products.js';

const FILTERS = [['all', 'All'], ['open', 'Open'], ['closed', 'Closed'], ['suspended', 'Suspended'], ['nolocation', 'No location']];

export const storeMatches = (s, { q = '', f = 'all', type = '' }) => {
  const words = q.toLowerCase().trim();
  const text = `${s.id} ${s.name} ${s.area} ${s.categoryLabel} ${(s.owners || []).map((o) => `${o.name} ${o.email || ''} ${o.mobile || ''}`).join(' ')}`.toLowerCase();
  return (!words || text.includes(words)) && (!type || s.type === type)
    && (f === 'all' || (f === 'open' && s.isOpen) || (f === 'closed' && !s.isOpen && !s.suspended) || (f === 'suspended' && s.suspended) || (f === 'nolocation' && s.lat == null));
};

export const storeStatus = (s) => (s.suspended ? html`<span class="pill pill-bad">Suspended</span>`
  : s.isOpen ? html`<span class="pill pill-ok">Open</span>` : html`<span class="pill">Closed</span>`);

export function adminStoresView({ q, f, type }, canCreate = false) {
  return html`${pageHead('Stores', { sub: 'Every Marketplace store: details, cover photo, location, products and status',
    action: canCreate ? html`<a class="btn btn-primary btn-sm" href="#/admin/stores/new" data-testid="admin-new-store">${icon('plus')} New store</a>` : '' })}
  ${storeTabs('stores')}
  <div class="admin-filters store-filters">
    <div class="search-box">${icon('search')}<label class="sr-only" for="st-q">Search stores</label>
      <input id="st-q" type="search" placeholder="Store name, ID, area or owner" value="${q}" autocomplete="off" data-testid="store-search"></div>
    <label class="sr-only" for="st-type">Type</label>
    <select id="st-type" data-testid="store-type-filter"><option value="">Food and items</option>
      <option value="food" ${type === 'food' ? raw('selected') : ''}>Food</option><option value="item" ${type === 'item' ? raw('selected') : ''}>Items</option></select>
  </div>
  <div class="chips-row" role="group" aria-label="Show">${FILTERS.map(([k, l]) => html`<button type="button" class="chip ${f === k ? 'active' : ''}" aria-pressed="${String(f === k)}" data-action="filter" data-f="${k}" data-testid="${`sfilter-${k}`}">${l}</button>`)}</div>
  <div data-store-list><div class="admin-loading" role="status"><span class="load-dots"><i></i><i></i><i></i></span> Loading…</div></div>`;
}

export function storeRows(list, total) {
  if (!list.length) return emptyState({ iconName: 'store', title: 'No stores found', body: 'Try another search or filter.' });
  return html`<p class="muted result-line" data-testid="store-total">${list.length === total ? plural(total, 'store') : `${list.length} of ${plural(total, 'store')}`}</p>
  <ul class="acc-list" data-testid="store-list">${list.map((s) => html`<li>
    <a class="acc-row ${s.suspended ? 'is-off' : ''}" href="#/admin/stores/${s.id}" data-testid="store-row" data-id="${s.id}">
      ${img(s.photo, '', 'store-thumb')}
      <span class="acc-main"><strong>${s.name}</strong>
        <small>${s.id} · ${s.type === 'food' ? 'Food' : 'Items'} · ${s.categoryLabel} · ${s.area}</small>
        <small>${s.owners.length ? s.owners.map((o) => o.name).join(', ') : 'No vendor account'}</small></span>
      <span class="acc-side">${storeStatus(s)}<small>${plural(s.products, 'product')} · ${plural(s.orders, 'order')}</small>${s.lat == null ? html`<small class="neg">No location</small>` : ''}</span>
      ${icon('chev')}
    </a></li>`)}</ul>`;
}

export function adminStoreView({ s, products, audit, canEdit, addressLine }) {
  const base = `#/admin/stores/${s.id}`;
  return html`${pageHead(s.name, { back: '#/admin/stores', sub: `${s.id} · ${s.categoryLabel} · ${s.area}`,
    action: html`<a class="btn btn-ghost btn-sm" href="#/market/store/${s.id}" data-testid="view-storefront">${icon('eye')} Storefront</a>` })}
  ${s.suspended ? html`<div class="alert alert-error" role="status" data-testid="suspended-alert">${icon('alert')}<div><strong>Suspended.</strong> ${s.suspendReason} The store is closed and hidden from customers; its vendor cannot reopen it.</div></div>` : ''}
  <div class="admin-cols">
    <div class="stack">
      <section class="card store-admin-hero">
        <div class="cover-preview ${s.photo ? '' : 'is-empty'}" data-testid="store-cover">${s.photo ? html`<img src="${s.photo}" alt="${`${s.name} cover photo`}">` : html`<span>${icon('image')}<small>No cover photo</small></span>`}</div>
        <div class="store-admin-row">
          <div><strong>Status</strong><p class="muted">${s.suspended ? 'Suspended by HatidKo' : s.isOpen ? 'Open: customers can order now.' : 'Closed: ordering is paused.'}</p></div>
          ${canEdit && !s.suspended ? storeSwitch(s) : storeStatus(s)}
        </div>
        ${canEdit ? html`<div class="img-btns">
          <a class="btn btn-primary btn-sm" href="${base}/edit" data-testid="edit-store">${icon('pencil')} Edit details & cover</a>
          <button type="button" class="btn btn-soft btn-sm ${s.featured ? 'is-on' : ''}" data-action="feature-store" aria-pressed="${String(s.featured)}" data-testid="feature-store">${icon('star')} ${s.featured ? 'Featured' : 'Feature store'}</button>
          ${s.suspended ? html`<button type="button" class="btn btn-soft btn-sm" data-action="unsuspend" data-testid="unsuspend-store">${icon('check')} Lift suspension</button>`
            : html`<button type="button" class="btn btn-danger-ghost btn-sm" data-action="suspend" data-testid="suspend-store">${icon('alert')} Suspend</button>`}
        </div>` : ''}
      </section>
      <section class="card"><h2 class="card-title">Details</h2>${summaryRows([
        ['Store ID', s.id], ['Type', s.type === 'food' ? 'Food' : 'Items'], ['Category', s.categoryLabel], ['Prep time', `${s.etaMin} minutes`],
        ['Phone', s.phone || 'Not set'], ['About', s.description || 'Not set'],
        ['Rating', s.reviews ? `${Number(s.rating).toFixed(1)} ★ from ${s.reviews} product review${s.reviews === 1 ? '' : 's'}` : 'No reviews yet'], ['Orders', String(s.orders)], ['Featured', s.featured ? 'Yes' : 'No'],
        s.createdAt && ['Created', dateTime(new Date(s.createdAt.replace(' ', 'T')).getTime())],
      ])}</section>
      <section class="card"><h2 class="card-title">Vendor accounts</h2>
        ${s.owners.length ? html`<ul class="owner-list">${s.owners.map((o) => html`<li><a href="#/admin/accounts/${o.id}" data-testid="store-owner">${icon('user')} <span><strong>${o.name}</strong><small class="muted block">${o.email || o.mobile || 'No contact'}${o.status !== 'active' ? ' · suspended' : ''}</small></span>${icon('chev')}</a></li>`)}</ul>`
          : html`<p class="muted">No vendor account manages this store. Assign one from Accounts → Vendors.</p>`}
      </section>
      <section class="card store-loc">
        <div class="card-title-row"><h2 class="card-title">Location</h2>${canEdit ? html`<a class="btn btn-ghost btn-sm" href="${base}/location" data-testid="edit-store-location">${icon('pin')} ${s.lat == null ? 'Set location' : 'Edit'}</a>` : ''}</div>
        ${s.lat != null ? html`<div class="store-loc-map" data-store-map aria-hidden="true"></div>` : ''}
        <p class="store-loc-addr">${icon('pin')} <span>${s.lat != null ? addressLine : 'No location yet: the store cannot open.'}</span></p>
      </section>
    </div>
    <div class="stack">
      <section class="card">
        <div class="card-title-row"><h2 class="card-title">Products <span class="count">${products.length}</span></h2>
          ${canEdit ? html`<a class="btn btn-primary btn-sm" href="${base}/products/new" data-testid="admin-add-product">${icon('plus')} Add product</a>` : ''}</div>
        ${products.length ? html`<div class="search-box v-search">${icon('search')}<label class="sr-only" for="sp-q">Search products</label><input id="sp-q" type="search" placeholder="Search products" autocomplete="off" data-testid="admin-product-search"></div>
        <ul class="menu-list" data-testid="admin-product-list">${products.map((p) => html`<li class="menu-row ${p.available ? '' : 'is-off'}" data-testid="admin-product-row" data-id="${p.id}" data-name="${p.name.toLowerCase()}">
          ${img(p.image, '', 'menu-img menu-thumb')}
          <div class="grow menu-main">
            <a class="menu-name" href="#/admin/products/${p.id}">${p.name}</a>
            <small class="menu-meta">${p.categoryLabel || 'No category'} · ${p.id} · ${peso(p.price)} · ${p.sold} ordered · ${p.ratingCount ? `★ ${p.rating.toFixed(1)} (${p.ratingCount})` : 'no ratings'}</small>
          </div>
          ${canEdit ? html`<label class="switch"><input type="checkbox" role="switch" data-action="avail" data-id="${p.id}" ${p.available ? raw('checked') : ''} aria-label="${`${p.name} available`}" data-testid="admin-avail-toggle"><span aria-hidden="true"></span><small>${p.available ? 'Available' : 'Sold out'}</small></label>`
            : html`<small>${p.available ? 'Available' : 'Sold out'}</small>`}
        </li>`)}</ul>` : html`<p class="muted">No products yet. The store cannot open until it has at least one.</p>`}
      </section>
      <section class="card"><h2 class="card-title">Admin activity on this store</h2>${auditList(audit)}</section>
      ${canEdit ? html`<section class="card danger-zone">
        <h2 class="card-title">Delete store</h2>
        <p class="hint">${s.orders ? 'This store has orders, so it cannot be deleted. Suspend it instead: order history stays intact.' : 'Removes the store, its products and its vendor links. This cannot be undone.'}</p>
        <button type="button" class="btn btn-danger-ghost btn-sm" data-action="delete-store" data-testid="delete-store" ${s.orders ? raw('disabled') : ''}>${icon('trash')} Delete store</button>
      </section>` : ''}
    </div>
  </div>`;
}
