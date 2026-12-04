// Admin: every product with real ordered counts and ratings, badges
// (featured / new / popular), and review moderation (products and riders).
import { html, icon, raw } from '../core/html.js';
import { peso, plural, dateTime } from '../core/format.js';
import { pageHead, emptyState, img, badgePills, starLine, ratingChip } from './components.js';
import { auditList } from './admin.js';

export const isNew = (p) => p.newUntil != null && p.newUntil > Date.now();
export const isPopular = (p, rules) => p.sold >= rules.popularMin;
export const badgesOf = (p, rules) => [p.featured && 'featured', isNew(p) && 'new', isPopular(p, rules) && 'popular'].filter(Boolean);

/** Stores | Products tabs on both admin pages. */
export const storeTabs = (active) => html`<div class="tabs" role="tablist" aria-label="Marketplace">
  <a role="tab" class="tab ${active === 'stores' ? 'active' : ''}" aria-selected="${String(active === 'stores')}" href="#/admin/stores" data-testid="mtab-stores">Stores</a>
  <a role="tab" class="tab ${active === 'products' ? 'active' : ''}" aria-selected="${String(active === 'products')}" href="#/admin/products" data-testid="mtab-products">Products</a>
</div>`;

const FILTERS = [['all', 'All'], ['featured', 'Featured'], ['new', 'New'], ['popular', 'Popular'], ['reviewed', 'Has reviews'], ['low', 'Rated below 3'], ['soldout', 'Sold out']];
const SORTS = [['ordered', 'Most ordered'], ['rating', 'Top rated'], ['reviews', 'Most reviews'], ['newest', 'Newest'], ['name', 'Name']];

export function productMatches(p, f, rules) {
  const q = f.q.toLowerCase().trim();
  return (!q || `${p.id} ${p.name} ${p.storeName} ${p.vendorId} ${p.categoryLabel}`.toLowerCase().includes(q))
    && (!f.type || p.type === f.type)
    && (f.f === 'all' || (f.f === 'featured' && p.featured) || (f.f === 'new' && isNew(p)) || (f.f === 'popular' && isPopular(p, rules))
      || (f.f === 'reviewed' && p.ratingCount > 0) || (f.f === 'low' && p.ratingCount > 0 && p.rating < 3) || (f.f === 'soldout' && !p.available));
}

export function sortProducts(list, sort) {
  const by = {
    ordered: (a, b) => b.sold - a.sold, rating: (a, b) => (b.ratingCount ? b.rating : -1) - (a.ratingCount ? a.rating : -1) || b.ratingCount - a.ratingCount,
    reviews: (a, b) => b.ratingCount - a.ratingCount, newest: (a, b) => b.id.localeCompare(a.id), name: (a, b) => a.name.localeCompare(b.name),
  }[sort] || (() => 0);
  return [...list].sort(by);
}

export function adminProductsView({ f, rules, canEdit }) {
  return html`${pageHead('Products', { sub: 'Real ordered counts and customer ratings; feature products and manage badges and reviews' })}
  ${storeTabs('products')}
  <section class="card badge-rules" data-testid="badge-rules">
    <div class="card-title-row"><h2 class="card-title">Badge rules</h2></div>
    <form class="badge-rules-form" novalidate data-testid="badge-rules-form">
      <div class="field"><label for="br-pop"><span class="p-badge popular">Popular</span> from</label>
        <span class="amap-km"><input id="br-pop" name="popularMin" type="number" min="1" max="1000" value="${rules.popularMin}" ${canEdit ? '' : raw('disabled')} data-testid="rule-popular"> ordered</span><p class="err" hidden></p></div>
      <div class="field"><label for="br-new"><span class="p-badge new">New</span> for</label>
        <span class="amap-km"><input id="br-new" name="newDays" type="number" min="1" max="90" value="${rules.newDays}" ${canEdit ? '' : raw('disabled')} data-testid="rule-new"> days after adding</span><p class="err" hidden></p></div>
      ${canEdit ? html`<div class="badge-rules-actions"><button type="submit" class="btn btn-primary btn-sm" data-testid="save-rules">${icon('check')} Save rules</button>
        <button type="button" class="btn btn-ghost btn-sm" data-action="recalc" data-testid="recalc">Recalculate counts & ratings</button></div>` : ''}
    </form>
    <p class="hint"><span class="p-badge featured">Featured</span> products are picked by you below; they appear first on Home and in the Marketplace. Ordered counts include every order that was not cancelled; ratings come only from customers who received their order.</p>
  </section>
  <div class="admin-filters store-filters">
    <div class="search-box">${icon('search')}<label class="sr-only" for="pr-q">Search products</label>
      <input id="pr-q" type="search" placeholder="Product, ID, store or category" value="${f.q}" autocomplete="off" data-testid="product-search"></div>
    <label class="sr-only" for="pr-sort">Sort</label>
    <select id="pr-sort" data-testid="product-sort">${SORTS.map(([k, l]) => html`<option value="${k}" ${f.sort === k ? raw('selected') : ''}>${l}</option>`)}</select>
  </div>
  <div class="chips-row" role="group" aria-label="Show">${FILTERS.map(([k, l]) => html`<button type="button" class="chip ${f.f === k ? 'active' : ''}" aria-pressed="${String(f.f === k)}" data-action="filter" data-f="${k}" data-testid="${`pfilter-${k}`}">${l}</button>`)}</div>
  <div data-product-list><div class="admin-loading" role="status"><span class="load-dots"><i></i><i></i><i></i></span> Loading…</div></div>`;
}

export function productRows(list, total, { rules, canEdit, shown }) {
  if (!list.length) return emptyState({ iconName: 'search', title: 'No products found', body: 'Try another search or filter.' });
  return html`<p class="muted result-line" data-testid="product-total">${list.length === total ? plural(total, 'product') : `${list.length} of ${plural(total, 'product')}`}</p>
  <ul class="acc-list" data-testid="admin-products">${list.slice(0, shown).map((p) => html`<li class="prod-row-wrap">
    ${canEdit ? html`<button type="button" class="icon-btn amap-star ${p.featured ? 'on' : ''}" data-action="feature" data-id="${p.id}" aria-pressed="${String(p.featured)}"
      aria-label="${p.featured ? `Remove ${p.name} from featured` : `Feature ${p.name}`}" data-testid="${`feature-${p.id}`}">${icon('star')}</button>` : ''}
    <a class="acc-row ${p.available ? '' : 'is-off'}" href="#/admin/products/${p.id}" data-testid="product-row" data-id="${p.id}">
      ${img(p.image, '', 'store-thumb')}
      <span class="acc-main"><strong>${p.name}</strong><small>${p.id} · ${p.storeName} · ${peso(p.price)}${p.available ? '' : ' · sold out'}</small>
        <span class="row-badges">${badgePills(badgesOf(p, rules))}</span></span>
      <span class="acc-side">${ratingChip(p.rating, p.ratingCount)}<small>${p.sold.toLocaleString('en-PH')} ordered</small></span>
      ${icon('chev')}
    </a></li>`)}</ul>
  ${list.length > shown ? html`<button type="button" class="btn btn-ghost btn-block" data-action="more" data-testid="products-more">Show more (${list.length - shown} left)</button>` : ''}`;
}

const dateInput = (ms) => (ms ? new Date(ms - new Date(ms).getTimezoneOffset() * 60000).toISOString().slice(0, 10) : '');

export function adminProductView({ p, reviews, breakdown, audit, rules, canEdit }) {
  const today = new Date().toISOString().slice(0, 10);
  return html`${pageHead(p.name, { back: '#/admin/products', sub: `${p.id} · ${p.storeName} · ${peso(p.price)}`,
    action: html`<a class="btn btn-ghost btn-sm" href="#/market/product/${p.id}" data-testid="view-product">${icon('eye')} Storefront</a>` })}
  <div class="admin-cols">
    <div class="stack">
      <section class="card prod-admin-hero">
        ${img(p.image, p.name, 'prod-admin-img')}
        <div>
          <span class="row-badges">${badgePills(badgesOf(p, rules))}</span>
          <ul class="prod-stats">
            <li><strong data-testid="stat-ordered">${p.sold.toLocaleString('en-PH')}</strong><small>ordered</small></li>
            <li><strong data-testid="stat-rating">${p.ratingCount ? p.rating.toFixed(1) : '–'}</strong><small>${p.ratingCount ? plural(p.ratingCount, 'rating') : 'no ratings yet'}</small></li>
            <li><strong>${p.available ? 'Yes' : 'No'}</strong><small>available</small></li>
          </ul>
          ${canEdit ? html`<div class="img-btns"><a class="btn btn-primary btn-sm" href="#/admin/stores/${p.vendorId}/products/${p.id}" data-testid="edit-product-details">${icon('pencil')} Edit details & photo</a>
            <a class="btn btn-ghost btn-sm" href="#/admin/stores/${p.vendorId}">${icon('store')} Store</a></div>` : ''}
        </div>
      </section>
      <form class="card stack" novalidate data-testid="badges-form">
        <h2 class="card-title">Badges</h2>
        <fieldset ${canEdit ? '' : raw('disabled')} class="stack">
          <label class="check"><input type="checkbox" name="featured" ${p.featured ? raw('checked') : ''} data-testid="set-featured"><span><strong>Featured</strong><small class="muted block">Shown first on Home and in the Marketplace “Featured” row.</small></span></label>
          <div class="field"><label for="b-sort">Featured order</label><input id="b-sort" name="featuredSort" type="number" min="0" max="999" value="${p.featuredSort}" data-testid="set-sort"><p class="hint">Lower numbers come first.</p><p class="err" hidden></p></div>
          <div class="field"><label for="b-new">“New” badge until</label>
            <input id="b-new" name="newUntil" type="date" min="${today}" value="${isNew(p) ? dateInput(p.newUntil) : ''}" data-testid="set-new">
            <p class="hint">${isNew(p) ? `Shows “New” until ${new Date(p.newUntil).toLocaleDateString('en-PH', { month: 'long', day: 'numeric' })}.` : 'Not shown as new.'} Clear the date to remove it. New products get ${rules.newDays} days automatically.</p><p class="err" hidden></p></div>
          <p class="hint">“Popular” is automatic: ${isPopular(p, rules) ? html`<strong>on</strong> (${p.sold} ordered, rule: ${rules.popularMin}+)` : `off until ${rules.popularMin} ordered (now ${p.sold}).`}</p>
          ${canEdit ? html`<button type="submit" class="btn btn-primary" data-testid="save-badges">${icon('check')} Save badges</button>` : ''}
        </fieldset>
      </form>
      <section class="card"><h2 class="card-title">Admin activity on this product</h2>${auditList(audit)}</section>
    </div>
    <div class="stack">
      <section class="card" data-testid="admin-reviews"><h2 class="card-title">Customer reviews</h2>${adminReviews({ reviews, breakdown, canEdit })}</section>
    </div>
  </div>`;
}

/** Reviews with hide / show / delete, shared by products and riders. */
export function adminReviews({ reviews, breakdown, canEdit }) {
  if (!reviews.length) return html`<p class="muted" data-testid="no-admin-reviews">No reviews yet.</p>`;
  const visible = Object.values(breakdown).reduce((n, x) => n + x, 0);
  const avg = visible ? Object.entries(breakdown).reduce((n, [s, c]) => n + Number(s) * c, 0) / visible : 0;
  return html`<p class="review-avg-line">${visible ? html`<strong>${avg.toFixed(1)}</strong> ${starLine(Math.round(avg))} · ${plural(visible, 'visible review')}` : 'No visible reviews'}${reviews.length > visible ? html` · ${reviews.length - visible} hidden` : ''}</p>
  <ul class="review-list admin-review-list">${reviews.map((v) => html`<li class="card ${v.hidden ? 'is-hidden' : ''}" data-testid="admin-review" data-id="${v.id}">
    <div class="review-head">${starLine(v.stars)}<small class="muted">${v.name} · ${dateTime(v.at)}${v.bookingId ? ` · ${v.bookingId}` : ''}</small></div>
    ${v.comment ? html`<p>${v.comment}</p>` : html`<p class="muted small">No comment</p>`}
    ${v.hidden ? html`<p class="warn small" data-testid="hidden-note">Hidden: ${v.hiddenReason}</p>` : ''}
    ${canEdit ? html`<div class="review-actions">
      ${v.hidden ? html`<button type="button" class="btn btn-soft btn-sm" data-action="review-show" data-id="${v.id}" data-testid="review-show">Show again</button>`
        : html`<button type="button" class="btn btn-ghost btn-sm" data-action="review-hide" data-id="${v.id}" data-testid="review-hide">Hide</button>`}
      <button type="button" class="btn btn-danger-ghost btn-sm" data-action="review-delete" data-id="${v.id}" data-testid="review-delete">${icon('trash')} Delete</button>
    </div>` : ''}
  </li>`)}</ul>`;
}
