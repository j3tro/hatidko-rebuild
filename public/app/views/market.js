import { html, icon, raw } from '../core/html.js';
import { peso, plural } from '../core/format.js';
import { productCard, storeCard, emptyState, pageHead, img, summaryRows, field, demoOutcome, badgePills, starLine } from './components.js';
import { productBadges } from '../models/catalog.js';
import { paymentField, placeField } from './booking-shared.js';
import { MARKET, marketDeliveryFrom, surgeOn, surgeLabel } from '../models/pricing.js';

/** "from ₱49" — delivery is priced by distance from the store to the customer. */
const deliveryFrom = () => `from ${peso(marketDeliveryFrom())}`;

export const TABS = [['all', 'All'], ['food', 'Food'], ['items', 'Items']];

export function marketView(s) {
  return html`<section class="market" data-testid="marketplace">
    <div class="market-head">
      <form class="search" id="search-form" role="search" data-testid="search-area">
        <div class="search-box">
          ${icon('search', 'search-ico')}
          <label class="sr-only" for="q">Search products</label>
          <input id="q" name="q" type="search" value="${s.q}" placeholder="${s.tab === 'items' ? 'Search items, e.g. power bank' : s.tab === 'food' ? 'Search food, e.g. chicken adobo' : 'Search food and items'}"
            role="combobox" aria-autocomplete="list" aria-expanded="false" aria-controls="search-list" autocomplete="off" enterkeyhint="search" data-testid="search-input">
          <button type="button" class="icon-btn clear-q" data-action="clear-q" aria-label="Clear search" ${s.q ? '' : raw('hidden')}>${icon('x')}</button>
          <button type="submit" class="btn btn-accent btn-sm search-go">Search</button>
        </div>
        <div class="search-pop" id="search-pop" hidden data-testid="search-dropdown">
          <p class="pop-title" id="pop-title"></p>
          <ul role="listbox" id="search-list" aria-labelledby="pop-title"></ul>
        </div>
      </form>
      <div class="market-tabs-row">
        <div class="tabs" role="tablist" aria-label="Product type">${TABS.map(([k, l]) => html`
          <button type="button" role="tab" class="tab ${s.tab === k ? 'active' : ''}" aria-selected="${String(s.tab === k)}" data-action="tab" data-tab="${k}" data-testid="tab-${k}">${l}</button>`)}
        </div>
        <a class="btn btn-ghost btn-sm map-toggle" href="#/market/map" data-testid="market-map-toggle">${icon('pin')} Map</a>
      </div>
    </div>
    <div class="filters" id="filters">${filtersView(s)}</div>
    <div id="results" aria-live="polite">${raw('')}</div>
  </section>`;
}

export function filtersView(s) {
  const groups = s.tab === 'all'
    ? [['Food', s.categories.filter((c) => c.type === 'food')], ['Items', s.categories.filter((c) => c.type === 'item')]]
    : [[s.tab === 'food' ? 'Food' : 'Items', s.categories]];
  return html`
  <div class="cat-row scroll-x" role="group" aria-label="Categories">
    <button type="button" class="cat ${!s.cat ? 'active' : ''}" data-action="cat" data-cat="" aria-pressed="${String(!s.cat)}">${icon('grid')}All categories</button>
    ${groups.map(([label, cats]) => html`<span class="cat-group" aria-hidden="true">${label}</span>${cats.map((c) => html`
      <button type="button" class="cat ${s.cat === c.key ? 'active' : ''}" data-action="cat" data-cat="${c.key}" aria-pressed="${String(s.cat === c.key)}" data-testid="cat-${c.key}">${icon(c.icon)}${c.label}</button>`)}`)}
  </div>
  <div class="tag-filter">
    <label for="tag-input" class="tag-label">${icon('tag')} Tags <small class="muted">${s.tab === 'all' ? '(food and item tags)' : s.tab === 'food' ? '(food tags)' : '(item tags)'}</small></label>
    <div class="tag-picker">
      <div class="tag-field" data-testid="tag-field">
        ${s.tags.map((t) => html`<button type="button" class="tag-chip" data-action="remove-tag" data-tag="${t}" aria-label="${`Remove tag ${t}`}">${t}${icon('x')}</button>`)}
        <input id="tag-input" type="text" role="combobox" aria-autocomplete="list" aria-expanded="false" aria-controls="tag-list" autocomplete="off"
          placeholder="${s.tags.length ? 'Add another tag' : 'Type a tag, e.g. Spicy Food'}" data-testid="tag-input">
      </div>
      <div class="tag-pop" hidden><ul role="listbox" id="tag-list" aria-label="Tag suggestions"></ul></div>
    </div>
  </div>`;
}

/** Footer under the product grid: an auto-loading sentinel with a manual button as fallback. */
export function moreFooter(shown, total) {
  return shown < total
    ? html`<div class="load-more" data-testid="load-more-zone">
        <span class="load-dots" aria-hidden="true"><i></i><i></i><i></i></span>
        <button type="button" class="btn btn-soft" data-action="more" data-testid="load-more">Show more <span class="muted">(${shown} of ${total})</span></button>
      </div>`
    : html`<p class="end-note">You've seen all ${plural(total, 'product')}.</p>`;
}

export function resultsView({ s, list, shown, stores, getStore, qtyOf, featured, featuredItems = [] }) {
  const active = [s.q && `“${s.q}”`, s.cat && s.catLabel, ...s.tags].filter(Boolean);
  const filtered = active.length > 0;
  return html`
  <div class="result-bar">
    <p data-testid="result-count"><strong>${plural(list.length, 'product')}</strong>${filtered ? html` for ${active.join(' · ')}` : html` in ${s.tab === 'all' ? 'All' : s.tab === 'food' ? 'Food' : 'Items'}`}</p>
    <div class="result-tools">
      <label class="sr-only" for="sort">Sort products</label>
      <select id="sort" data-action="sort">${[['relevance', 'Best match'], ['popular', 'Most ordered'], ['rating', 'Top rated'], ['newest', 'Newest'], ['price-asc', 'Price: low to high'], ['price-desc', 'Price: high to low']].map(([v, l]) => html`<option value="${v}" ${s.sort === v ? raw('selected') : ''}>${l}</option>`)}</select>
      ${filtered ? html`<button type="button" class="btn btn-ghost btn-sm" data-action="clear-all" data-testid="clear-filters">Clear filters</button>` : ''}
    </div>
  </div>
  ${s.tags.length > 1 ? html`<p class="hint pad">Showing products that have all selected tags.</p>` : ''}
  ${!filtered && featuredItems.length ? html`<section class="section" data-testid="featured-products"><div class="section-head"><h2>Featured</h2></div>
    <div class="h-scroll" role="list">${featuredItems.map((p) => html`<div role="listitem" class="h-product">${productCard(p, getStore(p.vendorId), qtyOf(p.id))}</div>`)}</div></section>` : ''}
  ${!filtered && featured.length ? html`<section class="section"><div class="section-head"><h2>Featured stores</h2><span class="muted">${stores} stores</span></div>
    <div class="h-scroll" role="list">${featured.map((st) => html`<div role="listitem">${storeCard(st)}</div>`)}</div></section>` : ''}
  ${list.length
    ? html`<div class="p-grid" data-testid="product-grid">${list.slice(0, shown).map((p) => productCard(p, getStore(p.vendorId), qtyOf(p.id)))}</div>
      <div data-more-footer>${moreFooter(Math.min(shown, list.length), list.length)}</div>`
    : emptyState({ title: 'No products match', body: 'Try a different word, remove a tag, or switch to All.', action: html`<button type="button" class="btn btn-primary" data-action="clear-all">Reset filters</button>` })}`;
}

export function productView(p, store, qty, more, getStore, qtyOf) {
  return html`<div class="detail" data-testid="product-detail">
    <div class="detail-media">${img(p.image, p.name, 'detail-img')}
      <button type="button" class="icon-btn float-back" data-action="back" aria-label="Back">${icon('back')}</button>
      <span class="p-type ${p.type}">${p.type === 'food' ? 'Food' : 'Item'}</span></div>
    <div class="detail-body">
      <h1>${p.name}</h1>
      <p class="detail-price">${peso(p.price)}</p>
      ${badgePills(productBadges(p))}
      <p class="detail-meta" data-testid="detail-meta">${p.ratingCount ? html`${icon('star')} <strong>${p.rating.toFixed(1)}</strong> (${plural(p.ratingCount, 'review')})` : 'No ratings yet'} · ${p.sold ? `${p.sold.toLocaleString('en-PH')} ordered` : 'No orders yet'} · ${p.categoryLabel}</p>
      <a class="store-chip" href="#/market/store/${store.id}" data-testid="product-store-link">${img(store.photo, '', 'mini')}<span><strong>${store.name}</strong><small>Demo vendor · ${store.area}</small></span>${icon('chev')}</a>
      <p>${p.description}</p>
      <div class="tag-list">${p.tags.map((t) => html`<a class="tag" href="#/market?tab=${p.type === 'food' ? 'food' : 'items'}&tags=${encodeURIComponent(t)}">#${t}</a>`)}</div>
      ${!p.available ? html`<div class="alert alert-error" role="status">This product is sold out right now.</div>` : !store.isOpen ? html`<div class="alert alert-info" role="status">${store.name} is closed. You can still browse.</div>` : ''}
      ${p.available && store.isOpen ? html`<div class="buy-bar">
        <div class="stepper" role="group" aria-label="Quantity">
          <button type="button" class="icon-btn" data-action="dec" aria-label="Decrease quantity">${icon('minus')}</button>
          <output id="qty" aria-live="polite" data-testid="detail-qty">1</output>
          <button type="button" class="icon-btn" data-action="inc" aria-label="Increase quantity">${icon('plus')}</button>
        </div>
        <button type="button" class="btn btn-accent btn-lg grow" data-action="add-detail" data-testid="add-to-cart">${icon('cart')} Add to cart</button>
      </div>
      ${qty ? html`<p class="hint">${qty} already in your cart. <a href="#/cart">View cart</a></p>` : ''}` : ''}
    </div>
  </div>
  <section class="section reviews-section" data-testid="product-reviews"><div class="section-head"><h2>Reviews</h2></div><div data-reviews><p class="muted">Loading reviews…</p></div></section>
  <section class="section"><div class="section-head"><h2>More from ${store.name}</h2><a href="#/market/store/${store.id}">Visit store</a></div>
    <div class="p-grid">${more.map((m) => productCard(m, getStore(m.vendorId), qtyOf(m.id)))}</div></section>`;
}

export function storeView(store, products, getStore, qtyOf) {
  return html`<div class="store-hero" data-testid="store-detail">${img(store.photo, `${store.name} storefront (representative photo)`, 'store-img')}
    <button type="button" class="icon-btn float-back" data-action="back" aria-label="Back">${icon('back')}</button></div>
  <section class="store-info card">
    <span class="demo-badge inline">Demo vendor</span>
    <h1>${store.name}</h1>
    <p class="muted">${store.categoryLabel} · ${store.area}</p>
    ${store.description ? html`<p class="store-about" data-testid="store-about">${store.description}</p>` : ''}
    ${store.phone ? html`<p class="store-phone"><a href="tel:${store.phone}" data-testid="store-phone">${icon('phone')} ${store.phone}</a></p>` : ''}
    ${store.suspended ? html`<div class="alert alert-info" role="status">${icon('info')}<div>This store is not available right now.</div></div>` : ''}
    <ul class="store-stats">
      <li>${icon('star')}<strong>${store.reviews ? store.rating : 'New'}</strong><small>${store.reviews ? `${store.reviews} reviews` : 'No reviews yet'}</small></li>
      <li>${icon('clock')}<strong>${store.etaMin}–${store.etaMin + 10}</strong><small>minutes</small></li>
      <li>${icon('ride')}<strong>${peso(marketDeliveryFrom())}+</strong><small>delivery by distance</small></li>
      <li>${icon('store')}<strong class="${store.isOpen ? 'ok' : 'warn'}">${store.isOpen ? 'Open' : 'Closed'}</strong><small>today</small></li>
    </ul>
  </section>
  ${store.suspended ? '' : html`<section class="section"><div class="section-head"><h2>${products.length} products</h2></div>
    <div class="p-grid">${products.map((p) => productCard(p, getStore(p.vendorId), qtyOf(p.id)))}</div></section>`}`;
}

export function cartView(sum) {
  if (!sum.count) {
    return html`${pageHead('Your cart', { back: '#/market' })}${emptyState({ iconName: 'cart', title: 'Your cart is empty', body: 'Browse the marketplace and add food or items.', action: html`<a class="btn btn-primary" href="#/market">Start shopping</a>` })}`;
  }
  return html`${pageHead('Your cart', { sub: plural(sum.count, 'item'), back: '#/market' })}
  <div class="stack" data-testid="cart">
    ${sum.groups.map((g) => html`<section class="card cart-group">
      <a class="cart-store" href="#/market/store/${g.store.id}">${icon('store')}<strong>${g.store.name}</strong><span class="demo-badge inline">Demo vendor</span></a>
      <ul class="cart-lines">${g.lines.map((l) => html`<li class="cart-line" data-testid="cart-line" data-id="${l.product.id}">
        ${img(l.product.image, '', 'cart-img')}
        <div class="cl-main"><a href="#/market/product/${l.product.id}">${l.product.name}</a><small>${peso(l.product.price)} each</small>
          ${l.blocked ? html`<small class="line-warn" data-testid="line-blocked">${g.store.isOpen ? 'Sold out: remove to check out' : 'Store closed: remove to check out'}</small>` : ''}
          <div class="stepper sm" role="group" aria-label="${`Quantity for ${l.product.name}`}">
            <button type="button" class="icon-btn" data-action="dec" data-id="${l.product.id}" aria-label="${l.qty === 1 ? `Remove ${l.product.name}` : `Decrease ${l.product.name}`}">${icon(l.qty === 1 ? 'trash' : 'minus')}</button>
            <output data-testid="line-qty">${l.qty}</output>
            <button type="button" class="icon-btn" data-action="inc" data-id="${l.product.id}" aria-label="${`Increase ${l.product.name}`}">${icon('plus')}</button>
          </div></div>
        <div class="cl-side"><strong>${peso(l.total)}</strong><button type="button" class="link-btn" data-action="remove" data-id="${l.product.id}" data-testid="remove-line">Remove</button></div>
      </li>`)}</ul>
      <p class="cart-sub">Subtotal <strong>${peso(g.subtotal)}</strong> · Delivery ${deliveryFrom()}, by distance</p>
    </section>`)}
    <section class="card">${summaryRows([['Subtotal', html`<span data-testid="cart-subtotal">${peso(sum.subtotal)}</span>`], [`Delivery (${plural(sum.groups.length, 'store')})`, html`<span data-testid="cart-delivery">At checkout · ${deliveryFrom()} each</span>`], ['Service fee', peso(sum.service)]], 'Total before delivery', sum.total)}
      <p class="hint">Delivery depends on the distance from each store to your address. You'll see the exact fee before you place the order.</p></section>
    ${sum.blocked.length ? html`<div class="alert alert-error" role="alert" data-testid="cart-blocked">${icon('alert')}<div><strong>Some items can't be ordered right now.</strong><br>${sum.blocked.map((b) => `${b.name} (${b.reason})`).join(', ')}. Remove them to check out.</div></div>` : ''}
    ${sum.groups.length > 1 ? html`<p class="hint">${icon('info')} Each store prepares its own order, so you'll get ${sum.groups.length} separate orders and riders.</p>` : ''}
    <div class="sticky-cta"><button type="button" class="btn btn-ghost" data-action="clear-cart">Clear</button>${sum.blocked.length
      ? html`<button type="button" class="btn btn-primary btn-lg grow" disabled data-testid="checkout-btn">Checkout</button>`
      : html`<a class="btn btn-primary btn-lg grow" href="#/checkout" data-testid="checkout-btn">Checkout ${icon('arrow')}</a>`}</div>
  </div>`;
}

/* ---------- Customer store map (optional map view of the marketplace) ---------- */

export function storeMapView(stores) {
  const n = (f) => stores.filter(f).length;
  const chips = [['all', `All (${stores.length})`], ['food', `Food (${n((s) => s.type === 'food')})`], ['item', `Items (${n((s) => s.type === 'item')})`], ['open', `Open now (${n((s) => s.isOpen)})`], ['near', 'Within 3 km']];
  return html`<h1 class="sr-only">Stores near you</h1>
  <div class="map-page" data-testid="store-map-wrap">
    <div class="map-wrap">
      <div class="map-canvas" id="store-map"></div>
      <div class="store-map-top">
        <div class="seg-toggle" role="group" aria-label="Marketplace view">
          <a href="#/market" class="seg-btn">${icon('grid')} List</a><span class="seg-btn active" aria-current="page">${icon('pin')} Map</span>
        </div>
        <div class="search-box store-find">${icon('search')}<label class="sr-only" for="store-q">Find a store by name</label>
          <input id="store-q" type="search" placeholder="Find a store or area" autocomplete="off" data-testid="store-map-search"></div>
        <div class="store-map-filter" role="group" aria-label="Filter stores">${chips.map(([k, l], i) => html`
          <button type="button" class="chip ${i === 0 ? 'active' : ''}" data-action="map-filter" data-filter="${k}" aria-pressed="${String(i === 0)}" data-testid="map-filter-${k}">${l}</button>`)}</div>
      </div>
      <button type="button" class="map-fab store-locate" data-action="locate" aria-label="Show stores near me">${raw('<svg class="i" aria-hidden="true"><use href="#i-locate"></use></svg>')}</button>
      <p class="store-map-count" aria-live="polite" data-map-count></p>
      <section class="map-sheet store-sheet" hidden data-testid="store-sheet" aria-live="polite"></section>
    </div>
  </div>`;
}

export function storeSheetView(s, { distanceText = '', etaText = '' } = {}) {
  return html`<button type="button" class="sheet-close icon-btn" data-action="close-sheet" aria-label="Close">${icon('x')}</button>
  <div class="store-sheet-body">
    ${img(s.photo, '', 'store-sheet-img')}
    <div class="store-sheet-text">
      <strong id="sheet-store-name">${s.name}</strong>
      <small>${s.categoryLabel} · ${s.address?.barangay || s.area}</small>
      <div class="sheet-facts">
        <span class="chip ${s.isOpen ? 'on' : 'off'}">${s.isOpen ? 'Open now' : 'Closed'}</span>
        <span class="chip">${icon('star')} ${s.reviews ? Number(s.rating).toFixed(1) : 'New'}</span>
        ${distanceText ? html`<span class="chip" data-testid="sheet-distance">${icon('pin')} ${distanceText}</span>` : ''}
        <span class="chip">${icon('clock')} ${etaText || `${s.etaMin}–${s.etaMin + 10} min`}</span>
        <span class="chip">Delivery ${deliveryFrom()}</span>
      </div>
    </div>
  </div>
  <div class="sheet-actions">
    <a class="btn btn-primary grow" href="#/market/store/${s.id}" data-testid="sheet-store-link">${icon('store')} View store & products</a>
  </div>`;
}

/**
 * Checkout summary. Without a quote (no address yet) delivery is unknown; with one,
 * each store's delivery fee by distance is listed and the total is final.
 */
export function checkoutSummary(sum, quote, { loading = false } = {}) {
  const stores = quote ? Object.values(quote.stores) : [];
  const rows = sum.groups.map((g) => [g.store.name, `${plural(g.lines.reduce((n, l) => n + l.qty, 0), 'item')} · ${peso(g.subtotal)}`]);
  if (quote) stores.forEach((s) => rows.push([`Delivery · ${s.name} (${s.km} km)`, html`<span data-testid="checkout-delivery">${peso(s.delivery + (s.surge || 0))}</span>`]));
  else rows.push(['Delivery', html`<span class="muted" data-testid="checkout-delivery">${loading ? 'Calculating…' : 'Set your delivery address to see it'}</span>`]);
  if (quote && surgeOn() && stores.some((s) => s.surge)) rows.push([surgeLabel(), 'included in delivery']);
  rows.push(['Service fee', peso(quote ? quote.service : sum.service)]);
  return html`${summaryRows(rows, quote ? 'Total to pay' : 'Total before delivery', quote ? quote.total : sum.total)}`;
}

export function checkoutView(sum, session) {
  return html`${pageHead('Checkout', { back: '#/cart' })}
  <form id="checkout-form" class="stack" novalidate data-testid="checkout-form">
    <section class="card">
      <h2 class="card-title">Deliver to</h2>
      ${placeField({ id: 'address', label: 'Delivery address', placeholder: 'House no., street, barangay, city', pinLabel: 'Set on map', hint: 'Pick a suggestion or set the pin so the rider finds you.' })}
      <div class="trip-map trip-map-static checkout-map" data-checkout-map hidden></div>
      <p class="trip-meta" data-checkout-meta hidden></p>
      ${field({ id: 'phone', label: 'Mobile number for the rider', type: 'tel', placeholder: '09XXXXXXXXX', required: true, attrs: 'inputmode="tel" autocomplete="tel"' })}
      ${field({ id: 'notes', label: 'Notes (optional)', placeholder: 'Landmark, gate color, cutlery…', textarea: true })}
    </section>
    <section class="card">${paymentField('cash')}</section>
    <section class="card"><h2 class="card-title">Order summary</h2>
      <div data-checkout-summary>${checkoutSummary(sum, null)}</div>
      <p class="hint">Delivery is priced by distance from each store to your pin: ${peso(MARKET.deliveryBase)} for the first ${MARKET.includedKm} km, then ${peso(MARKET.perKm)} per km${surgeOn() ? ` (${surgeLabel()})` : ''}.</p>
      <p class="hint">Ordering as ${session.firstName} ${session.lastName}. This is a mock checkout. No payment is processed.</p>
    </section>
    ${demoOutcome('outcome', ['success', 'payment', 'network'])}
    <div class="form-alert" aria-live="assertive"></div>
    <div class="sticky-cta"><button class="btn btn-primary btn-block btn-lg" type="submit" data-testid="place-order">Place order</button></div>
  </form>`;
}

/** Product reviews: average, star breakdown and the latest comments. */
export function reviewsView(r) {
  if (!r?.count) return html`<p class="muted" data-testid="no-reviews">No reviews yet. Customers can rate this after their order is delivered.</p>`;
  const max = Math.max(...Object.values(r.breakdown), 1);
  return html`<div class="review-sum card">
      <div class="review-avg"><strong>${Number(r.rating).toFixed(1)}</strong>${starLine(Math.round(r.rating))}<small>${plural(r.count, 'review')}</small></div>
      <ul class="review-bars">${[5, 4, 3, 2, 1].map((n) => html`<li><span>${n}★</span><span class="bar"><i style="${`width:${Math.round((r.breakdown[n] / max) * 100)}%`}"></i></span><small>${r.breakdown[n]}</small></li>`)}</ul>
    </div>
    <ul class="review-list" data-testid="review-list">${r.reviews.map((v) => html`<li class="card">
      <div class="review-head">${starLine(v.stars)}<small class="muted">${v.name} · ${new Date(v.at).toLocaleDateString('en-PH', { month: 'short', day: 'numeric', year: 'numeric' })}</small></div>
      ${v.comment ? html`<p>${v.comment}</p>` : ''}
    </li>`)}</ul>`;
}
