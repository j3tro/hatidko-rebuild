// Shared view components (pure functions returning safe HTML).
import { html, icon, raw } from '../core/html.js';
import { peso, pesoShort } from '../core/format.js';
import { href } from '../core/router.js';
import { productBadges } from '../models/catalog.js';

export const NAV = [
  { key: 'ride', label: 'Ride', icon: 'ride', path: '/ride' },
  { key: 'pabili', label: 'Pabili', icon: 'bag', path: '/pabili' },
  { key: 'market', label: 'Marketplace', icon: 'store', path: '/market' },
  { key: 'padala', label: 'Padala', icon: 'box', path: '/padala' },
  { key: 'services', label: 'Other Services', icon: 'grid', path: '/services' },
];

export function topBar({ signedIn, firstName, cartCount, next }) {
  const cart = html`<a class="cart-btn" href="#/cart" aria-label="${`Shopping cart, ${cartCount} ${cartCount === 1 ? 'item' : 'items'}`}" data-testid="cart-link">
      ${icon('cart')}<span class="cart-badge" ${cartCount ? '' : raw('hidden')} data-testid="cart-count">${cartCount > 99 ? '99+' : cartCount}</span>
    </a>`;
  const auth = signedIn
    ? html`<span class="hello" title="Signed in">Hi, ${firstName}</span>
           <button type="button" class="btn btn-ghost btn-sm" data-action="sign-out" data-testid="sign-out">Sign Out</button>`
    : html`<a class="btn btn-ghost btn-sm" href="${href('/signin', { next })}" data-testid="sign-in-link">Sign In</a>
           <a class="btn btn-primary btn-sm" href="${href('/signup', { next })}" data-testid="sign-up-link">Sign Up</a>`;
  return html`
    <a class="brand" href="#/" aria-label="HatidKo home">
      <img src="assets/brand/hatidko-brand.webp" alt="" width="40" height="40">
      <span class="brand-word"><span class="g">Hatid</span><span class="o">Ko</span></span>
    </a>
    <div class="top-actions">${auth}${cart}</div>`;
}

export const DRIVER_NAV = [
  { key: 'd-home', label: 'Jobs', icon: 'grid', path: '/driver' },
  { key: 'd-earn', label: 'Earnings', icon: 'wallet', path: '/driver/earnings' },
  { key: 'd-active', label: 'Active job', icon: 'route', path: '/driver/active' },
  { key: 'd-trips', label: 'Trips', icon: 'history', path: '/driver/trips' },
  { key: 'd-account', label: 'Account', icon: 'user', path: '/driver/account' },
];

export const VENDOR_NAV = [
  { key: 'v-home', label: 'Dashboard', icon: 'grid', path: '/vendor' },
  { key: 'v-menu', label: 'Menu', icon: 'tag', path: '/vendor/menu' },
  { key: 'v-orders', label: 'Orders', icon: 'receipt', path: '/vendor/orders' },
  { key: 'v-sales', label: 'Sales', icon: 'wallet', path: '/vendor/sales' },
  { key: 'v-store', label: 'Store', icon: 'store', path: '/vendor/store' },
];

/** Top bar for the driver and vendor apps: brand, role badge, live status, sign out. */
export function partnerTopBar({ app, signedIn, firstName, status, badge = 0, sideOpen = false }) {
  const role = app === 'driver' ? 'Driver' : app === 'admin' ? 'Admin' : 'Vendor';
  const badgeHref = app === 'driver' ? 'driver' : app === 'admin' ? 'admin/topups' : 'vendor/orders';
  const badgeWhat = app === 'driver' ? 'requests' : app === 'admin' ? 'top-ups to review' : 'orders';
  return html`
    ${app === 'admin' && signedIn ? html`<button type="button" class="icon-btn side-toggle" data-action="toggle-side" aria-controls="bottom-nav" aria-expanded="${String(sideOpen)}" aria-label="Open menu" data-testid="side-toggle">${icon('menu')}</button>` : ''}
    <a class="brand" href="#/${app}" aria-label="${`HatidKo ${role} home`}">
      <img src="assets/brand/hatidko-brand.webp" alt="" width="40" height="40">
      <span class="brand-word"><span class="g">Hatid</span><span class="o">Ko</span></span>
      <span class="role-badge role-${app}">${role}</span>
    </a>
    <div class="top-actions">
      ${signedIn ? html`${status || ''}
        ${badge ? html`<a class="cart-btn" href="#/${badgeHref}" aria-label="${`${badge} new ${badgeWhat}`}" data-testid="partner-badge">${icon(app === 'admin' ? 'wallet' : 'alert')}<span class="cart-badge">${badge}</span></a>` : ''}
        <button type="button" class="btn btn-ghost btn-sm" data-action="sign-out" data-testid="sign-out" aria-label="${`Sign out ${firstName}`}">Sign Out</button>`
      : html`<a class="btn btn-ghost btn-sm" href="#/">Customer app</a>`}
    </div>`;
}

/** Admin console sidebar: a fixed column on wide screens, a slide-in menu on phones. */
export function sideNav(active, items, counts = {}) {
  return html`<div class="side-head"><span>Admin console</span>
      <button type="button" class="icon-btn side-close" data-action="close-side" aria-label="Close menu">${icon('x')}</button></div>
    <ul>${items.map((n) => html`
    <li><a href="#${n.path}" class="${n.key === active ? 'active' : ''}" ${n.key === active ? raw('aria-current="page"') : ''} data-testid="nav-${n.key}">
      <span class="nav-ico">${icon(n.icon)}</span><span class="nav-label">${n.label}</span>${counts[n.key] ? html`<span class="side-count" aria-label="${`${counts[n.key]} pending`}">${counts[n.key]}</span>` : ''}
    </a></li>`)}</ul>`;
}

export function bottomNav(active, items = NAV) {
  return html`<ul>${items.map((n) => html`
    <li><a href="#${n.path}" class="${n.key === active ? 'active' : ''}" ${n.key === active ? raw('aria-current="page"') : ''} data-testid="nav-${n.key}">
      <span class="nav-ico">${icon(n.icon)}</span><span class="nav-label">${n.label}</span>
    </a></li>`)}</ul>`;
}

export function pageHead(title, { back, sub, action } = {}) {
  return html`<header class="page-head">
    ${back ? html`<a class="icon-btn" href="${back}" aria-label="Back">${icon('back')}</a>` : ''}
    <div class="page-head-text"><h1>${title}</h1>${sub ? html`<p>${sub}</p>` : ''}</div>
    ${action || ''}
  </header>`;
}

export function img(src, alt, cls = '') {
  return src
    ? html`<img class="${cls}" src="${src}" alt="${alt}" loading="lazy" decoding="async" data-fallback>`
    : html`<span class="${cls} img-fallback" role="img" aria-label="${alt}">${icon('image')}</span>`;
}

export function productCard(p, store, qty = 0) {
  return html`<article class="p-card ${p.available ? '' : 'is-off'}" data-testid="product-card" data-id="${p.id}">
    <a class="p-link" href="#/market/product/${p.id}" aria-label="${p.name}, ${peso(p.price)}">
      <div class="p-media">${img(p.image, '', 'p-img')}
        <span class="p-type ${p.type}">${p.type === 'food' ? 'Food' : 'Item'}</span>
        ${badgePills(productBadges(p))}
        ${p.available ? '' : html`<span class="p-off">Sold out</span>`}
      </div>
      <div class="p-body">
        <h3 class="p-name">${p.name}</h3>
        <p class="p-store">${store.name}</p>
        <div class="p-meta"><span class="p-price">${pesoShort(p.price)}</span>${ratingChip(p.rating, p.ratingCount)}</div>
        ${p.sold ? html`<p class="p-sold" data-testid="p-sold">${p.sold.toLocaleString('en-PH')} ordered</p>` : ''}
      </div>
    </a>
    ${p.available ? html`<button type="button" class="p-add ${qty ? 'has-qty' : ''}" data-action="add" data-id="${p.id}" aria-label="${`Add ${p.name} to cart`}">
      ${qty ? html`<span>${qty}</span>` : icon('plus')}</button>` : ''}
  </article>`;
}

const BADGE = { featured: 'Featured', new: 'New', popular: 'Popular' };
/** Small Featured / New / Popular pills over a product photo. */
export function badgePills(list) {
  return list.length ? html`<span class="p-badges">${list.map((b) => html`<span class="p-badge ${b}" data-testid="${`badge-${b}`}">${BADGE[b]}</span>`)}</span>` : '';
}
/** "★ 4.6 (12)", or "No ratings yet". */
export function ratingChip(rating, count) {
  return count ? html`<span class="p-rate" aria-label="${`Rated ${Number(rating).toFixed(1)} out of 5 from ${count} review${count === 1 ? '' : 's'}`}">${icon('star')}${Number(rating).toFixed(1)} <small>(${count})</small></span>`
    : html`<span class="p-rate is-new">No ratings yet</span>`;
}
/** Read-only stars, e.g. ★★★★☆. */
export const starLine = (n) => html`<span class="star-line" aria-label="${`${n} out of 5 stars`}">${'★'.repeat(n)}<span class="off">${'★'.repeat(5 - n)}</span></span>`;

export function storeCard(s) {
  return html`<a class="s-card" href="#/market/store/${s.id}" data-testid="store-card">
    <div class="s-media">${img(s.photo, '', 's-img')}<span class="demo-badge">Demo vendor</span></div>
    <div class="s-body">
      <h3>${s.name}</h3>
      <p>${s.categoryLabel} · ${s.area.split(',')[0]}</p>
      <p class="s-meta">${icon('star')} ${s.reviews ? `${Number(s.rating).toFixed(1)} (${s.reviews})` : 'No ratings yet'} · ${s.etaMin}–${s.etaMin + 10} min · ${s.isOpen ? html`<span class="ok">Open</span>` : html`<span class="warn">Closed</span>`}</p>
    </div>
  </a>`;
}

export function emptyState({ title, body, action, iconName = 'search' }) {
  return html`<div class="empty" role="status" data-testid="empty-state">
    <div class="empty-ico">${icon(iconName)}</div>
    <h2>${title}</h2><p>${body}</p>${action || ''}
  </div>`;
}

export function field({ id, label, type = 'text', value = '', placeholder = '', hint = '', error = '', required = false, attrs = '', textarea = false }) {
  const describedBy = [hint && `${id}-hint`, error && `${id}-err`].filter(Boolean).join(' ');
  const common = raw(`id="${id}" name="${id}" ${required ? 'required aria-required="true"' : ''} ${error ? 'aria-invalid="true"' : ''} ${describedBy ? `aria-describedby="${describedBy}"` : ''} ${attrs}`);
  return html`<div class="field ${error ? 'has-error' : ''}">
    <label for="${id}">${label}${required ? html`<span class="req" aria-hidden="true"> *</span>` : ''}</label>
    ${textarea
      ? html`<textarea ${common} placeholder="${placeholder}" rows="3">${value}</textarea>`
      : html`<input type="${type}" ${common} value="${value}" placeholder="${placeholder}">`}
    ${hint ? html`<p class="hint" id="${id}-hint">${hint}</p>` : ''}
    <p class="err" id="${id}-err" ${error ? '' : raw('hidden')}>${error}</p>
  </div>`;
}

export function summaryRows(rows, totalLabel, total) {
  return html`<dl class="summary">
    ${rows.filter(Boolean).map(([k, v]) => html`<div><dt>${k}</dt><dd>${v}</dd></div>`)}
    ${totalLabel ? html`<div class="total"><dt>${totalLabel}</dt><dd data-testid="total">${peso(total)}</dd></div>` : ''}
  </dl>`;
}

export function steps(labels, current) {
  return html`<ol class="steps" aria-label="Progress">${labels.map((l, i) => html`
    <li class="${i < current ? 'done' : i === current ? 'now' : ''}" ${i === current ? raw('aria-current="step"') : ''}>
      <span class="dot">${i < current ? icon('check') : i + 1}</span><span class="lbl">${l}</span></li>`)}</ol>`;
}

const OUTCOMES = { success: 'Success', no_rider: 'No rider found', network: 'Network error', payment: 'Payment declined' };

export function demoOutcome(name = 'outcome', options = ['success', 'no_rider', 'network']) {
  return html`<details class="demo-box">
    <summary>${icon('flask')} Demo controls</summary>
    <label for="${name}">Simulated result</label>
    <select id="${name}" name="${name}" data-testid="demo-outcome">
      ${options.map((o) => html`<option value="${o}">${OUTCOMES[o]}</option>`)}
    </select>
    <p class="hint">Prototype only. Lets QA check failure states without a server.</p>
  </details>`;
}

export function alertBox(kind, text, extra = '') {
  return html`<div class="alert alert-${kind}" role="${kind === 'error' ? 'alert' : 'status'}">${icon(kind === 'error' ? 'alert' : kind === 'success' ? 'check' : 'info')}<div>${text}${extra}</div></div>`;
}
