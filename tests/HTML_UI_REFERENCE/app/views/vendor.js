// Vendor (merchant) app views.
import { html, icon, raw } from '../core/html.js';
import { peso, dateTime, plural } from '../core/format.js';
import { statusLabel } from '../models/bookings.js';
import { pageHead, emptyState, summaryRows, img } from './components.js';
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
    ${actions}
  </article>`;
}

export function vendorHomeView({ store, sum, fresh, active, acc }) {
  return html`<section class="v-hero" data-testid="vendor-home">
    ${img(store.photo, '', 'v-hero-img')}
    <div class="v-hero-body">
      <small>Hi, ${acc.firstName} · ${store.id}</small>
      <h1>${store.name}</h1>
      <p>${store.categoryLabel} · ${store.area}</p>
    </div>
    ${storeSwitch(store)}
  </section>
  ${store.isOpen ? '' : html`<div class="alert alert-info" role="status">${icon('info')}<div>Your store is closed. Customers can browse but cannot add your products to their cart.</div></div>`}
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

export function vendorMenuView({ store, list, q, filter, counts }) {
  const filters = [['all', `All (${counts.all})`], ['on', `Available (${counts.on})`], ['off', `Sold out (${counts.off})`]];
  return html`${pageHead('Menu & products', { sub: `${store.name} · changes show to customers instantly` })}
  <div class="search-box v-search">${icon('search')}<label class="sr-only" for="menu-q">Search your products</label><input id="menu-q" type="search" placeholder="Search your products" value="${q}" autocomplete="off" data-testid="menu-search"></div>
  <div class="tabs" role="tablist" aria-label="Filter products">${filters.map(([k, l]) => html`<button type="button" role="tab" class="tab ${filter === k ? 'active' : ''}" aria-selected="${String(filter === k)}" data-action="filter" data-f="${k}">${l}</button>`)}</div>
  ${list.length ? html`<ul class="menu-list" data-testid="menu-list">${list.map((p) => html`<li class="menu-row ${p.available ? '' : 'is-off'}" data-testid="menu-row" data-id="${p.id}">
      ${img(p.image, '', 'menu-img')}
      <div class="grow menu-main"><strong>${p.name}</strong><small>${p.id} · ${p.categoryLabel}</small>
        <button type="button" class="price-btn" data-action="price" data-id="${p.id}" aria-label="${`Edit price of ${p.name}, now ${peso(p.price)}`}" data-testid="edit-price">${peso(p.price)} ${icon('pencil')}</button></div>
      <label class="switch"><input type="checkbox" role="switch" data-action="avail" data-id="${p.id}" ${p.available ? raw('checked') : ''} aria-label="${`${p.name} available`}" data-testid="avail-toggle"><span aria-hidden="true"></span><small>${p.available ? 'Available' : 'Sold out'}</small></label>
    </li>`)}</ul>`
    : emptyState({ title: 'No products match', body: 'Try another search or filter.' })}`;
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

export function vendorStoreView({ store, acc, productCount }) {
  return html`${pageHead('Store profile')}
  <section class="card store-row"><div><strong>Store status</strong><p class="muted">${store.isOpen ? 'Open: customers can order now.' : 'Closed: ordering is paused.'}</p></div>${storeSwitch(store)}</section>
  <section class="card">${summaryRows([['Store', store.name], ['Store ID', store.id], ['Category', store.categoryLabel], ['Area', store.area], ['Products', String(productCount)], ['Delivery fee', peso(store.deliveryFee)], ['Prep + delivery', `${store.etaMin}–${store.etaMin + 10} min`], ['Rating', `${store.rating} ★ (${store.reviews} reviews)`], ['Hours (demo)', 'Daily 8:00 AM – 9:00 PM']])}</section>
  <section class="card profile-card"><span class="avatar lg">${acc.firstName[0]}</span><div><strong>${acc.firstName} ${acc.lastName}</strong><small class="muted block">${acc.contact}</small><small class="muted block">Store manager · Demo account</small></div></section>
  <ul class="svc-list">
    <li><a class="svc" href="#/market/store/${store.id}"><span class="svc-ico">${icon('eye')}</span><span><strong>View storefront</strong><small>See your store as customers do</small></span>${icon('chev')}</a></li>
    <li><a class="svc" href="simulator.html" target="_top"><span class="svc-ico">${icon('monitor')}</span><span><strong>Open simulator</strong><small>Customer, vendor and driver side by side</small></span>${icon('chev')}</a></li>
    <li><button type="button" class="svc" data-action="sign-out"><span class="svc-ico">${icon('power')}</span><span><strong>Sign out</strong><small>Orders keep waiting until you return</small></span>${icon('chev')}</button></li>
  </ul>`;
}

export { statusLabel };
