// Vendor (merchant) app views.
import { html, icon, raw } from '../core/html.js';
import { peso, dateTime, plural } from '../core/format.js';
import { statusLabel } from '../models/bookings.js';
import { pageHead, emptyState, summaryRows, img, field } from './components.js';
import { statusPill } from './activity.js';

const PAY = { cash: 'Cash on delivery', gcash: 'GCash', wallet: 'HatidKo Wallet' };
const minsAgo = (t) => { const m = Math.max(0, Math.round((Date.now() - t) / 60000)); return m < 1 ? 'just now' : `${m} min ago`; };

export function storeSwitch(store) {
  return html`<button type="button" class="store-switch ${store.isOpen ? 'is-open' : ''}" role="switch" aria-checked="${String(store.isOpen)}" data-action="toggle-open" data-testid="toggle-open"
    aria-label="${store.isOpen ? 'Store is open. Close store' : 'Store is closed. Open store'}"><span class="knob" aria-hidden="true"></span>${store.isOpen ? 'Open' : 'Closed'}</button>`;
}

function riderLine(b) {
  if (!b.driver) return ['ready', 'preparing', 'accepted'].includes(b.status) ? html`<p class="rider-line wait">${icon('clock')} Finding a rider…</p>` : '';
  return html`<p class="rider-line">${icon('ride')} ${b.driver.name} · ${b.driver.model} · ${b.driver.plate}${b.driver.bot ? ' (simulated)' : ''}</p>`;
}

export function orderCard(b) {
  const items = b.lines.reduce((n, l) => n + l.qty, 0);
  let actions = '';
  if (b.status === 'placed') {
    actions = html`<div class="job-actions">
      <button type="button" class="btn btn-danger-ghost" data-action="reject" data-id="${b.id}" data-testid="reject-order">Reject</button>
      <button type="button" class="btn btn-primary grow" data-action="accept" data-id="${b.id}" data-testid="accept-order">${icon('check')} Accept</button></div>`;
  } else if (b.status === 'accepted') {
    actions = html`<button type="button" class="btn btn-accent btn-block" data-action="preparing" data-id="${b.id}" data-testid="start-preparing">${icon('flame')} Start preparing</button>`;
  } else if (b.status === 'preparing') {
    actions = html`<button type="button" class="btn btn-primary btn-block" data-action="ready" data-id="${b.id}" data-testid="mark-ready">${icon('bag')} Mark ready for pickup</button>`;
  }
  return html`<article class="order-card st-${b.status}" data-testid="vendor-order" data-id="${b.id}">
    <header class="job-head">
      <div class="job-title"><strong>${b.id}</strong><small>${b.customerName} · ${minsAgo(b.createdAt)}</small></div>
      ${statusPill(b)}
    </header>
    <ul class="order-lines">${b.lines.map((l) => html`<li><b>${l.qty}×</b><span class="grow">${l.name}</span><span>${peso(l.total)}</span></li>`)}</ul>
    ${b.notes ? html`<p class="order-note">${icon('info')} ${b.notes}</p>` : ''}
    <p class="order-foot"><span>${plural(items, 'item')} · ${PAY[b.payment] || b.payment}</span><strong>${peso(b.subtotal)}</strong></p>
    ${b.prepMinutes && ['accepted', 'preparing'].includes(b.status) ? html`<p class="hint">${icon('clock')} Promised in ${b.prepMinutes} min</p>` : ''}
    ${['accepted', 'preparing', 'ready', 'in_progress'].includes(b.status) ? riderLine(b) : ''}
    ${b.status === 'cancelled' && b.cancelReason ? html`<p class="hint">Reason: ${b.cancelReason}</p>` : ''}
    ${!['completed', 'cancelled', 'no_rider_found'].includes(b.status) ? html`<div class="order-contact">
      <button type="button" class="btn btn-soft btn-sm" data-action="chat" data-id="${b.id}" data-chat-for="${b.id}" aria-label="${`Message about order ${b.id}`}" data-testid="order-chat">${icon('chat')} Message</button>
      <button type="button" class="btn btn-soft btn-sm" data-action="call" data-to="customer" data-id="${b.id}" data-testid="order-call-customer">${icon('phone')} Call customer</button>
      ${b.driver && !b.driver.bot ? html`<button type="button" class="btn btn-soft btn-sm" data-action="call" data-to="driver" data-id="${b.id}">${icon('phone')} Call rider</button>` : ''}
    </div>` : ''}
    ${actions}
  </article>`;
}

export function vendorHomeView({ store, sum, fresh, active, acc, blockers = [] }) {
  return html`<section class="v-hero" data-testid="vendor-home">
    ${img(store.photo, '', 'v-hero-img')}
    <div class="v-hero-body">
      <small>Hi, ${acc.firstName} · ${store.id}</small>
      <h1>${store.name}</h1>
      <p>${store.categoryLabel} · ${store.area}</p>
    </div>
    ${store.suspended ? html`<span class="pill pill-bad">Suspended</span>` : storeSwitch(store)}
  </section>
  ${store.suspended ? suspendedAlert(store) : blockers.length ? setupChecklist(blockers) : store.isOpen ? '' : html`<div class="alert alert-info" role="status">${icon('info')}<div>Your store is closed. Customers can browse but cannot add your products to their cart.</div></div>`}
  ${store.locationSetByVendor || blockers.some((b) => b.key === 'location') ? '' : html`<a class="alert alert-info loc-nudge" href="#/vendor/store/location" data-testid="location-nudge">${icon('pin')}<div><strong>Confirm your store location</strong><br>Your pin is approximate. Set it exactly so riders find you fast.</div>${icon('chev')}</a>`}
  <section class="stat-row" aria-label="Today">
    <div class="stat"><small>New orders</small><strong data-testid="new-count">${sum.newCount}</strong></div>
    <div class="stat"><small>In progress</small><strong>${sum.activeCount}</strong></div>
    <div class="stat"><small>Sales today</small><strong data-testid="sales-today">${peso(sum.todayRevenue)}</strong></div>
  </section>
  <section class="section" aria-live="polite">
    <div class="section-head"><h2>New orders</h2><a href="#/vendor/orders">All orders</a></div>
    ${fresh.length ? html`<div class="job-list">${fresh.map(orderCard)}</div>`
      : emptyState({ iconName: 'bell', title: 'No new orders', body: 'Orders customers place from your store appear here instantly.', action: html`<a class="btn btn-soft" href="#/market/store/${store.id}">${icon('eye')} View your storefront</a>` })}
  </section>
  ${active.length ? html`<section class="section"><div class="section-head"><h2>In the kitchen</h2></div><div class="job-list">${active.map(orderCard)}</div></section>` : ''}`;
}

export function vendorOrdersView({ tab, list, counts }) {
  const tabs = [['new', 'New'], ['active', 'In progress'], ['done', 'Past']];
  return html`${pageHead('Orders')}
  <div class="tabs" role="tablist" aria-label="Order status">${tabs.map(([k, l]) => html`<a role="tab" class="tab ${tab === k ? 'active' : ''}" aria-selected="${String(tab === k)}" href="#/vendor/orders?tab=${k}" data-testid="${`otab-${k}`}">${l}${counts[k] ? html` <span class="count">${counts[k]}</span>` : ''}</a>`)}</div>
  <div aria-live="polite">${list.length ? html`<div class="job-list" data-testid="order-list">${list.map(orderCard)}</div>`
    : emptyState({ iconName: 'receipt', title: tab === 'new' ? 'No new orders' : tab === 'active' ? 'Nothing in progress' : 'No past orders yet', body: 'Orders update live as customers and riders act.' })}</div>`;
}

export function vendorMenuView({ store, list, q, filter, counts, cats = [], cat = '' }) {
  const filters = [['all', `All (${counts.all})`], ['on', `Available (${counts.on})`], ['off', `Sold out (${counts.off})`]];
  const addAction = html`<a class="btn btn-primary btn-sm" href="#/vendor/menu/new" data-testid="add-product">${icon('plus')} Add product</a>`;
  return html`${pageHead('Menu & products', { sub: `${store.name} · changes show to customers instantly`, action: addAction })}
  <div class="search-box v-search">${icon('search')}<label class="sr-only" for="menu-q">Search your products</label><input id="menu-q" type="search" placeholder="Search your products" value="${q}" autocomplete="off" data-testid="menu-search"></div>
  <div class="tabs" role="tablist" aria-label="Filter products">${filters.map(([k, l]) => html`<button type="button" role="tab" class="tab ${filter === k ? 'active' : ''}" aria-selected="${String(filter === k)}" data-action="filter" data-f="${k}">${l}</button>`)}</div>
  ${cats.length > 1 ? html`<div class="chips-row menu-cats" role="group" aria-label="Filter by category">
    <button type="button" class="chip ${cat ? '' : 'active'}" aria-pressed="${String(!cat)}" data-action="cat" data-c="">All categories</button>
    ${cats.map((c) => html`<button type="button" class="chip ${cat === c.key ? 'active' : ''}" aria-pressed="${String(cat === c.key)}" data-action="cat" data-c="${c.key}">${icon(c.icon)}${c.label} <small>${c.n}</small></button>`)}
  </div>` : ''}
  ${list.length ? html`<ul class="menu-list" data-testid="menu-list">${list.map((p) => html`<li class="menu-row ${p.available ? '' : 'is-off'}" data-testid="menu-row" data-id="${p.id}">
      <a class="menu-thumb" href="#/vendor/menu/${p.id}/edit" aria-label="${`Edit ${p.name}`}" tabindex="-1">${img(p.image, '', 'menu-img')}</a>
      <div class="grow menu-main">
        <a class="menu-name" href="#/vendor/menu/${p.id}/edit">${p.name}</a>
        <small class="menu-meta"><span class="type-badge sm ${p.type}">${p.type === 'food' ? 'Food' : 'Item'}</span>${p.categoryLabel || 'No category'} · ${p.id}</small>
        <div class="menu-links">
          <button type="button" class="price-btn" data-action="price" data-id="${p.id}" aria-label="${`Edit price of ${p.name}, now ${peso(p.price)}`}" data-testid="edit-price">${peso(p.price)} ${icon('pencil')}</button>
          <a class="edit-link" href="#/vendor/menu/${p.id}/edit">Edit details</a>
        </div>
      </div>
      <label class="switch"><input type="checkbox" role="switch" data-action="avail" data-id="${p.id}" ${p.available ? raw('checked') : ''} aria-label="${`${p.name} available`}" data-testid="avail-toggle"><span aria-hidden="true"></span><small>${p.available ? 'Available' : 'Sold out'}</small></label>
    </li>`)}</ul>`
    : emptyState({
      title: counts.all ? 'No products match' : 'Your menu is empty',
      body: counts.all ? 'Try another search or filter.' : 'Add your first product so customers can order from you.',
      action: counts.all ? '' : html`<a class="btn btn-primary" href="#/vendor/menu/new">${icon('plus')} Add product</a>`,
    })}`;
}

/** Add/edit product form with device upload + rear-camera capture. */
export function vendorProductView({ store, mode, values, categories, errors = {}, back = '/vendor/menu' }) {
  const editing = mode === 'edit';
  const food = store.type === 'food';
  const err = (k) => html`<p class="err" ${errors[k] ? '' : raw('hidden')}>${errors[k] || ''}</p>`;
  const catOpts = categories.map((c) => html`<label class="cat-opt">
      <input type="radio" name="category" value="${c.key}" ${c.key === values.category ? raw('checked') : ''} data-testid="${`cat-${c.key}`}">
      <span>${icon(c.icon)}${c.label}</span>
    </label>`);
  return html`${pageHead(editing ? 'Edit product' : 'Add product', { back: `#${back}`, sub: store.name })}
  <form class="prod-form" novalidate data-testid="product-form">
    <section class="card prod-photo">
      <div class="img-drop">
        <div class="img-preview ${values.image ? '' : 'is-empty'}" data-testid="image-preview">
          ${values.image ? img(values.image, 'Product photo preview', 'preview-img') : html`<span class="preview-ico">${icon('image')}</span><small>No photo yet</small>`}
        </div>
        <div class="img-copy">
          <strong>Product photo</strong>
          <p class="hint">Choose a photo from your device or take one with the rear camera. We resize it for you.</p>
          <div class="img-btns">
            <button type="button" class="btn btn-soft btn-sm" data-action="pick-image" data-testid="pick-image">${icon('upload')} Choose from device</button>
            <button type="button" class="btn btn-soft btn-sm" data-action="take-photo" data-testid="take-photo">${icon('camera')} Use camera</button>
            <button type="button" class="link-btn" data-action="clear-image" data-testid="clear-image" ${values.image ? '' : raw('hidden')}>Remove</button>
          </div>
          <input type="file" id="prod-image" accept="image/jpeg,image/png,image/webp" hidden data-testid="product-image">
          <input type="file" id="prod-camera" accept="image/*" capture="environment" hidden data-testid="product-camera">
        </div>
      </div>
      ${err('image')}
    </section>
    <section class="card prod-type-note" data-testid="product-type">
      <span class="type-badge ${store.type}">${icon(food ? 'bowl' : 'bag')} ${food ? 'Food' : 'Item'}</span>
      <p><strong>${food ? 'Customers find this under Food in the Marketplace.' : 'Customers find this under Items in the Marketplace.'}</strong>
        <small>${food ? 'Your store is a food store, so every product you add is food (meals, snacks, drinks).' : 'Your store is a shop, so every product you add is an item (goods, not meals).'}</small></p>
    </section>
    <section class="card stack">
      <fieldset class="field cat-field ${errors.category ? 'has-error' : ''}">
        <legend>${food ? 'Food category' : 'Item category'}<span class="req" aria-hidden="true"> *</span></legend>
        <p class="hint">${editing ? 'Customers can filter the Marketplace by this category.' : `We picked your store's category (${store.categoryLabel}). Change it if this product is different.`}</p>
        <div class="cat-grid" data-testid="product-category">${catOpts}</div>
        ${err('category')}
      </fieldset>
      <div class="field ${errors.name ? 'has-error' : ''}">
        <label for="prod-name">Product name<span class="req" aria-hidden="true"> *</span></label>
        <input id="prod-name" name="name" type="text" value="${values.name}" placeholder="e.g. Chicken Adobo" maxlength="80" data-testid="product-name" ${errors.name ? raw('aria-invalid="true"') : ''}>
        ${err('name')}
      </div>
      <div class="field ${errors.price ? 'has-error' : ''}">
        <label for="prod-price">Price (₱)<span class="req" aria-hidden="true"> *</span></label>
        <input id="prod-price" name="price" type="number" inputmode="decimal" min="1" max="100000" step="0.01" value="${values.price}" placeholder="0.00" data-testid="product-price" ${errors.price ? raw('aria-invalid="true"') : ''}>
        ${err('price')}
      </div>
      <div class="field">
        <label for="prod-description">Description</label>
        <textarea id="prod-description" name="description" rows="3" maxlength="400" placeholder="What makes it good?" data-testid="product-description">${values.description}</textarea>
        <p class="hint">Optional, up to 400 characters.</p>
      </div>
      <div class="field">
        <label for="prod-tags">Tags</label>
        <input id="prod-tags" name="tags" type="text" value="${values.tags}" placeholder="${food ? 'e.g. Spicy, Rice Meals, Bestseller' : 'e.g. Waterproof, Gift Idea, Bestseller'}" data-testid="product-tags">
        <p class="hint">Separate tags with commas. They help customers find this product.</p>
      </div>
      <label class="check"><input type="checkbox" name="available" data-testid="product-available" ${values.available ? raw('checked') : ''}><span><strong>Available for sale</strong><small class="muted block">Customers can add it to their cart right away.</small></span></label>
    </section>
    <div class="form-actions">
      <button type="submit" class="btn btn-primary btn-block" data-testid="save-product">${icon('check')} ${editing ? 'Save changes' : 'Add product'}</button>
      <a class="btn btn-ghost btn-block" href="#${back}">Cancel</a>
      ${editing ? html`<button type="button" class="btn btn-danger-ghost btn-block" data-action="delete" data-testid="delete-product">${icon('trash')} Delete product</button>` : ''}
    </div>
  </form>`;
}

export function vendorSalesView({ store, sum }) {
  return html`${pageHead('Sales', { sub: `${store.name} · completed orders (demo data)` })}
  <section class="stat-row" aria-label="Sales summary">
    <div class="stat"><small>Today</small><strong>${peso(sum.todayRevenue)}</strong><span>${plural(sum.todayOrders, 'order')}</span></div>
    <div class="stat"><small>All time</small><strong data-testid="sales-all">${peso(sum.allRevenue)}</strong><span>${plural(sum.allOrders, 'order')}</span></div>
    <div class="stat"><small>Average order</small><strong>${peso(sum.avg)}</strong><span>${sum.rejected} rejected/cancelled</span></div>
  </section>
  <section class="card"><h2 class="card-title">Best sellers</h2>
    ${sum.top.length ? html`<ol class="top-list">${sum.top.map((t) => html`<li><span class="grow">${t.name}</span><small>${t.qty} sold</small><b>${peso(t.total)}</b></li>`)}</ol>` : html`<p class="muted">No completed orders yet.</p>`}
  </section>
  <section class="card"><h2 class="card-title">Recent completed orders</h2>
    ${sum.recent.length ? html`<ul class="earn-list">${sum.recent.map((b) => html`<li><span class="act-ico s-order">${icon('receipt')}</span><span class="grow"><strong>${b.id}</strong><small>${dateTime(b.createdAt)} · ${b.customerName}</small></span><b>${peso(b.subtotal)}</b></li>`)}</ul>` : html`<p class="muted">Nothing yet.</p>`}
  </section>
  <p class="hint">Sales are the item subtotal. Delivery fees go to the rider; the service fee goes to HatidKo (sample split).</p>`;
}

/** Store location card (Store profile page). */
export function storeLocationCard(store, addressLine) {
  const set = store.lat != null;
  return html`<section class="card store-loc" data-testid="store-location-card">
    <div class="card-title-row"><h2 class="card-title">Store location</h2>${store.locationSetByVendor ? html`<span class="pill pill-ok">Pinned by you</span>` : html`<span class="pill pill-live">Please confirm</span>`}</div>
    ${set ? html`<div class="store-loc-map" data-store-map aria-hidden="true"></div>` : ''}
    <p class="store-loc-addr">${icon('pin')} <span>${set ? addressLine : 'No location yet'}</span></p>
    ${store.address?.landmark ? html`<p class="hint">Landmark: ${store.address.landmark}</p>` : ''}
    <p class="hint">Customers see your store on the map, and riders navigate to this pin to pick up orders.</p>
    <a class="btn ${store.locationSetByVendor ? 'btn-ghost' : 'btn-primary'} btn-block" href="#/vendor/store/location" data-testid="edit-store-location">${icon('pin')} ${store.locationSetByVendor ? 'Update location' : 'Set store location'}</a>
  </section>`;
}

/** Store location picker: small map, search, GPS, draggable pin and address fields. */
export function vendorLocationView(store, back = '/vendor/store') {
  const a = store.address || {};
  const updating = store.locationSetByVendor;
  return html`${pageHead('Store location', { back: `#${back}`, sub: `${store.name} · riders navigate to this pin` })}
  <form class="stack" id="loc-form" novalidate data-testid="store-location-form">
    <section class="card">
      <div class="field place-field">
        <label for="loc-q">Find your store address</label>
        <div class="search-box loc-search">${icon('search')}<input id="loc-q" type="search" placeholder="Search a street, barangay or landmark" autocomplete="off"></div>
      </div>
      <div class="loc-map-wrap">
        <div class="loc-map" data-loc-map data-testid="store-location-map"></div>
        <button type="button" class="map-fab loc-gps" data-action="gps" aria-label="Use my current location">${icon('locate')}</button>
      </div>
      <p class="hint" id="loc-help">${icon('info')} Drag the pin or tap the map to place it exactly on your store's entrance.</p>
      <div class="grid-2 loc-coords">
        ${field({ id: 'lat', label: 'Latitude', value: store.lat ?? '', attrs: 'readonly inputmode="decimal"' })}
        ${field({ id: 'lng', label: 'Longitude', value: store.lng ?? '', attrs: 'readonly inputmode="decimal"' })}
      </div>
    </section>
    <section class="card">
      <h2 class="card-title">Address</h2>
      ${field({ id: 'street', label: 'House / unit no. and street', value: a.street, placeholder: 'e.g. 123 Mabini St.', attrs: 'autocomplete="address-line1"' })}
      <div class="grid-2">
        ${field({ id: 'barangay', label: 'Barangay', value: a.barangay, placeholder: 'e.g. Poblacion' })}
        ${field({ id: 'city', label: 'City / municipality', value: a.city, placeholder: 'e.g. Makati City', required: true, attrs: 'autocomplete="address-level2"' })}
        ${field({ id: 'province', label: 'Province', value: a.province, placeholder: 'e.g. Metro Manila', attrs: 'autocomplete="address-level1"' })}
        ${field({ id: 'postalCode', label: 'Postal code', value: a.postalCode, placeholder: '1210', attrs: 'inputmode="numeric" maxlength="4" autocomplete="postal-code"' })}
      </div>
      ${field({ id: 'landmark', label: 'Landmark (optional)', value: a.landmark, placeholder: 'e.g. Beside the 7-Eleven, blue gate', hint: 'Helps riders find your entrance.' })}
    </section>
    <div class="form-alert" aria-live="assertive"></div>
    <div class="sticky-cta"><a class="btn btn-ghost" href="#${back}">Cancel</a><button type="submit" class="btn btn-primary btn-lg grow" data-testid="save-store-location">${icon('check')} ${updating ? 'Update location' : 'Save location'}</button></div>
  </form>`;
}

export function vendorStoreView({ store, acc, productCount, addressLine, blockers = [] }) {
  return html`${pageHead('Store profile')}
  ${store.suspended ? suspendedAlert(store) : blockers.length ? setupChecklist(blockers) : ''}
  <section class="card store-cover-card" data-testid="store-cover-card">
    <div class="cover-preview ${store.photo ? '' : 'is-empty'}">${store.photo ? img(store.photo, `${store.name} cover photo`) : html`<span>${icon('image')}<small>Add a cover photo so customers recognise your store</small></span>`}</div>
    <div class="store-cover-body">
      <div><strong>${store.name}</strong><small class="muted block">${store.categoryLabel} · ${store.area}</small>${store.description ? html`<p class="store-about">${store.description}</p>` : ''}</div>
      <a class="btn btn-primary btn-sm" href="#/vendor/store/edit" data-testid="edit-store">${icon('pencil')} Edit store & cover</a>
    </div>
  </section>
  <section class="card store-row"><div><strong>Store status</strong><p class="muted">${store.suspended ? 'Suspended by HatidKo.' : store.isOpen ? 'Open: customers can order now.' : 'Closed: ordering is paused.'}</p></div>${store.suspended ? html`<span class="pill pill-bad">Suspended</span>` : storeSwitch(store)}</section>
  ${storeLocationCard(store, addressLine)}
  <section class="card">${summaryRows([['Store', store.name], ['Store ID', store.id], ['Category', store.categoryLabel], ['Area', store.area], ['Phone', store.phone || 'Not set'], ['Products', String(productCount)], ['Delivery', 'Paid by the customer · set by HatidKo by distance'], ['Prep + delivery', `${store.etaMin}–${store.etaMin + 10} min`], ['Rating', store.reviews ? `${store.rating} ★ (${store.reviews} reviews)` : 'New store · no reviews yet'], ['Hours (demo)', 'Daily 8:00 AM – 9:00 PM']])}</section>
  <section class="card my-stores" data-testid="my-stores"><h2 class="card-title">Your stores</h2><div data-my-stores><p class="muted">Loading your stores…</p></div></section>
  <section class="card profile-card"><span class="avatar lg">${acc.firstName[0]}</span><div><strong>${acc.firstName} ${acc.lastName}</strong><small class="muted block">${acc.contact}</small><small class="muted block">${acc.roleLabel || 'Store owner'}</small></div></section>
  <ul class="svc-list">
    <li><a class="svc" href="#/market/store/${store.id}"><span class="svc-ico">${icon('eye')}</span><span><strong>View storefront</strong><small>See your store as customers do</small></span>${icon('chev')}</a></li>
    <li><a class="svc" href="simulator.html" target="_top"><span class="svc-ico">${icon('monitor')}</span><span><strong>Open simulator</strong><small>Customer, vendor and driver side by side</small></span>${icon('chev')}</a></li>
    <li><button type="button" class="svc" data-action="sign-out"><span class="svc-ico">${icon('power')}</span><span><strong>Sign out</strong><small>Orders keep waiting until you return</small></span>${icon('chev')}</button></li>
  </ul>`;
}

export { statusLabel };

/** Shown to the vendor while an admin has suspended the store. */
export function suspendedAlert(store) {
  return html`<div class="alert alert-error" role="status" data-testid="store-suspended">${icon('alert')}<div><strong>HatidKo suspended this store.</strong> ${store.suspendReason || ''} Customers cannot see or order from it. Contact HatidKo support to reopen.</div></div>`;
}

/** Steps left before a store can open (shown on Dashboard and Store profile). */
export function setupChecklist(blockers) {
  return html`<section class="card setup-list" data-testid="setup-checklist">
    <h2 class="card-title">Get your store ready to open</h2>
    <p class="hint">Customers can order once these are done and you switch the store to Open.</p>
    <ol>${blockers.map((b) => html`<li><a href="${b.href}" data-testid="${`setup-${b.key}`}">${icon(b.key === 'location' ? 'pin' : 'plus')} ${b.label}</a></li>`)}</ol>
  </section>`;
}

/** The vendor's stores with a switch, plus "Add another store". */
export function myStoresList({ stores, current, max }) {
  return html`<ul class="my-store-list">${stores.map((s) => html`<li class="${s.id === current ? 'is-current' : ''}" data-testid="${`my-store-${s.id}`}">
      <span><strong>${s.name}</strong><small class="muted block">${s.id} · ${s.type === 'food' ? 'Food' : 'Items'} · ${s.products} product${s.products === 1 ? '' : 's'} · ${s.isOpen ? 'Open' : 'Closed'}</small></span>
      ${s.id === current ? html`<span class="pill pill-ok">Managing</span>` : html`<button type="button" class="btn btn-soft btn-sm" data-action="switch-store" data-id="${s.id}" data-testid="${`switch-${s.id}`}">Manage</button>`}
    </li>`)}</ul>
    ${stores.length < max ? html`<a class="btn btn-ghost btn-block" href="#/vendor/store/new" data-testid="add-store">${icon('plus')} Add another store</a>`
      : html`<p class="hint">You manage the maximum of ${max} stores.</p>`}`;
}

/** Create a store: name, food or items, category and preparation time. */
export function vendorNewStoreView({ values, categories, first, errors = {}, admin = null }) {
  const err = (k) => html`<p class="err" ${errors[k] ? '' : raw('hidden')}>${errors[k] || ''}</p>`;
  const ownerField = admin ? html`<div class="field ${errors.ownerId ? 'has-error' : ''}">
        <label for="store-owner">Vendor account (optional)</label>
        <select id="store-owner" name="ownerId" data-testid="store-owner-select"><option value="">No vendor yet: HatidKo manages it</option>
          ${admin.vendors.map((v) => html`<option value="${v.id}" ${String(values.ownerId) === String(v.id) ? raw('selected') : ''} ${v.stores >= admin.max ? raw('disabled') : ''}>${v.name} · ${v.contact || 'no contact'} · ${v.stores >= admin.max ? 'at the limit' : `${v.stores} of ${admin.max} stores`}${v.status !== 'active' ? ' · suspended' : ''}</option>`)}</select>
        <p class="hint">The vendor can then open the store, take orders and edit it from their app. You can leave this empty and assign one later.</p>
        ${err('ownerId')}
      </div>` : '';
  if (admin) {
    return html`${pageHead('New store', { back: '#/admin/stores', sub: 'Create a Marketplace store for a vendor or for HatidKo' })}
  <form class="prod-form" id="store-form" novalidate data-testid="new-store-form">
    <div class="form-alert" aria-live="assertive"></div>
    ${alertBoxInfo('The store starts closed. After creating it, set its location and add products: then it can open.')}
    ${storeFormFields(values, categories, err, errors, ownerField)}
    <div class="form-actions">
      <button type="submit" class="btn btn-primary btn-block" data-testid="create-store">${icon('check')} Create store</button>
      <a class="btn btn-ghost btn-block" href="#/admin/stores">Cancel</a>
    </div>
  </form>`;
  }
  return html`${pageHead(first ? 'Create your store' : 'Add a store', { back: first ? '' : '#/vendor/store' })}
  ${first ? alertBoxInfo('Welcome to HatidKo! Set up your first store. It starts closed, so you can add a location and products before customers see it open.') : ''}
  <form class="prod-form" id="store-form" novalidate data-testid="new-store-form">
    <div class="form-alert" aria-live="assertive"></div>
    ${storeFormFields(values, categories, err, errors, '')}
    <div class="form-actions">
      <button type="submit" class="btn btn-primary btn-block" data-testid="create-store">${icon('check')} Create store</button>
      ${first ? '' : html`<a class="btn btn-ghost btn-block" href="#/vendor/store">Cancel</a>`}
    </div>
  </form>`;
}

function storeFormFields(values, categories, err, errors, extra) {
  const typeOpt = (v, label, ico, hint) => html`<label class="cat-opt type-opt">
      <input type="radio" name="type" value="${v}" ${values.type === v ? raw('checked') : ''} data-testid="${`store-type-${v}`}">
      <span>${icon(ico)}<strong>${label}</strong><small>${hint}</small></span>
    </label>`;
  return html`<section class="card stack">
      <div class="field ${errors.name ? 'has-error' : ''}">
        <label for="store-name">Store name<span class="req" aria-hidden="true"> *</span></label>
        <input id="store-name" name="name" type="text" value="${values.name}" maxlength="60" placeholder="e.g. Aling Nena's Carinderia" data-testid="store-name" autocomplete="organization">
        <p class="hint">This is what customers see in the Marketplace. Add your area if you have branches.</p>
        ${err('name')}
      </div>
      <fieldset class="field cat-field ${errors.type ? 'has-error' : ''}">
        <legend>What do you sell?<span class="req" aria-hidden="true"> *</span></legend>
        <div class="cat-grid type-grid" data-testid="store-type">
          ${typeOpt('food', 'Food', 'bowl', 'Meals, snacks, drinks')}
          ${typeOpt('item', 'Items', 'bag', 'Goods, groceries, gadgets')}
        </div>
        ${err('type')}
      </fieldset>
      <fieldset class="field cat-field ${errors.category ? 'has-error' : ''}" data-cat-field>
        <legend>Store category<span class="req" aria-hidden="true"> *</span></legend>
        ${values.type ? html`<div class="cat-grid" data-testid="store-category">${categories.map((c) => html`<label class="cat-opt">
            <input type="radio" name="category" value="${c.key}" ${c.key === values.category ? raw('checked') : ''} data-testid="${`store-cat-${c.key}`}">
            <span>${icon(c.icon)}${c.label}</span>
          </label>`)}</div>` : html`<p class="hint">Choose Food or Items first.</p>`}
        ${err('category')}
      </fieldset>
      <div class="field ${errors.etaMin ? 'has-error' : ''}">
        <label for="store-eta">Usual preparation time</label>
        <select id="store-eta" name="etaMin" data-testid="store-eta">${[10, 15, 20, 30, 45, 60].map((m) => html`<option value="${m}" ${String(values.etaMin) === String(m) ? raw('selected') : ''}>${m} minutes</option>`)}</select>
        <p class="hint">Customers see this as the waiting time. You can set it per order when you accept.</p>
        ${err('etaMin')}
      </div>
      ${extra}
    </section>`;
}

const alertBoxInfo = (text) => html`<div class="alert alert-info" role="status">${icon('info')}<div>${text}</div></div>`;
