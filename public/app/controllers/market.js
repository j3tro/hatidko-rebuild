// Marketplace controller: product-only search with suggestions, tabs,
// category + tag filters, progressive rendering, product/vendor pages, cart, checkout.
import { $, $$, html, icon, escapeHtml } from '../core/html.js';
import { href, go } from '../core/router.js';
import { peso } from '../core/format.js';
import { state } from '../core/store.js';
import { createMap } from '../core/map.js';
import { getRoute, currentPosition, lastPosition, rememberPosition, reverseGeocode } from '../core/places.js';
import { distance, fmtDistance, fmtDuration } from '../core/geo.js';
import { wirePlaceInput, pickLocation } from './map-picker.js';
import { SAMPLE_SEARCHES } from '../data/tags.js';
import {
  catalog, getProduct, getStore, storeProducts, searchProducts, categoriesFor, tagsFor, tabType, featuredStores, featuredProducts,
} from '../models/catalog.js';
import { api } from '../core/api.js';
import { addToCart, qtyOf, setQty, removeLine, clearCart, cartSummary, checkout, quoteCheckout, MAX_QTY } from '../models/cart.js';
import { isMobile } from '../models/session.js';
import { marketView, filtersView, resultsView, moreFooter, productView, storeView, cartView, checkoutView, checkoutSummary, storeMapView, storeSheetView, reviewsView } from '../views/market.js';
import { productCard } from '../views/components.js';
import { toast, confirmDialog, readForm, showErrors, setLoading, wait, requireAuth, wireImageFallbacks } from './ui.js';

const PAGE = 24;
const TABS = ['all', 'food', 'items'];

/* ---------- shared: quick "add" buttons on product cards ---------- */
export function wireAddButtons(root) {
  root.addEventListener('click', (e) => {
    const btn = e.target.closest('[data-action=add]');
    if (!btn) return;
    e.preventDefault();
    const p = getProduct(btn.dataset.id);
    const res = addToCart(p.id);
    if (!res.ok) { toast(res.error, 'error'); return; }
    btn.classList.add('has-qty', 'bump');
    btn.innerHTML = `<span>${qtyOf(p.id)}</span>`;
    setTimeout(() => btn.classList.remove('bump'), 300);
    toast(`Added ${p.name} to cart`, 'success');
  });
}

const highlight = (text, q) => {
  const safe = escapeHtml(text);
  const words = q.trim().split(/\s+/).filter((w) => w.length > 1).map((w) => w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'));
  return words.length ? safe.replace(new RegExp(`(${words.join('|')})`, 'gi'), '<mark>$1</mark>') : safe;
};

/* ---------- catalog page ---------- */
export function mountMarket(root, { query }) {
  const s = {
    tab: TABS.includes(query.tab) ? query.tab : 'all',
    q: (query.q || '').trim(),
    cat: query.cat || '',
    tags: (query.tags || '').split(',').map((t) => t.trim()).filter(Boolean),
    sort: query.sort || 'relevance',
    shown: PAGE,
  };
  // keep filters inside the active tab's scope
  const scopeFix = () => {
    const cats = categoriesFor(s.tab);
    if (s.cat && !cats.some((c) => c.key === s.cat)) s.cat = '';
    const allowed = new Set(tagsFor(s.tab).map((t) => t.tag));
    const dropped = s.tags.filter((t) => !allowed.has(t));
    s.tags = s.tags.filter((t) => allowed.has(t));
    return dropped;
  };
  scopeFix();
  const viewState = () => ({ ...s, categories: categoriesFor(s.tab), catLabel: categoriesFor(s.tab).find((c) => c.key === s.cat)?.label });

  root.innerHTML = marketView(viewState());
  const results = $('#results', root);
  const filters = $('#filters', root);

  const syncUrl = () => history.replaceState(null, '', href('/market', {
    tab: s.tab === 'all' ? '' : s.tab, q: s.q, cat: s.cat, tags: s.tags.join(','), sort: s.sort === 'relevance' ? '' : s.sort,
  }));

  let lastList = [];
  let io = null;
  const renderResults = () => {
    const list = searchProducts({ tab: s.tab, q: s.q, category: s.cat, tags: s.tags, sort: s.sort });
    lastList = list;
    const type = tabType(s.tab);
    const featured = featuredStores(type, 10);
    const featuredItems = featuredProducts(12).filter((p) => !type || p.type === type);
    results.innerHTML = resultsView({ s: viewState(), list, shown: s.shown, stores: catalog.stores.filter((st) => !st.suspended && (!type || st.type === type)).length, getStore, qtyOf, featured, featuredItems });
    wireImageFallbacks(results);
    watchMore();
  };

  /* ----- lazy loading: append the next page when the grid's end comes near ----- */
  const appendMore = ({ focus = false } = {}) => {
    const grid = $('[data-testid=product-grid]', results);
    const foot = $('[data-more-footer]', results);
    if (!grid || !foot || s.shown >= lastList.length) return;
    const from = s.shown;
    s.shown = Math.min(s.shown + PAGE, lastList.length);
    const tmp = document.createElement('div');
    tmp.innerHTML = lastList.slice(from, s.shown).map((p) => String(productCard(p, getStore(p.vendorId), qtyOf(p.id)))).join('');
    wireImageFallbacks(tmp);
    const first = tmp.firstElementChild;
    grid.append(...tmp.children);
    foot.innerHTML = String(moreFooter(s.shown, lastList.length));
    if (focus) first?.querySelector('a')?.focus({ preventScroll: true });
    watchMore();
  };
  function watchMore() {
    io?.disconnect();
    io = null;
    const zone = $('[data-testid=load-more-zone]', results);
    if (!zone || !('IntersectionObserver' in window)) return;
    // Start loading ~one screen before the end so scrolling rarely waits.
    io = new IntersectionObserver((entries) => {
      if (entries.some((e) => e.isIntersecting)) appendMore();
    }, { rootMargin: '0px 0px 700px 0px' });
    io.observe(zone);
  }
  let quietFocus = false;
  const renderFilters = (refocusTags = false) => {
    filters.innerHTML = filtersView(viewState());
    wireTagPicker();
    if (refocusTags) { quietFocus = true; $('#tag-input', root).focus(); quietFocus = false; }
  };
  const refresh = ({ filtersToo = false, refocusTags = false } = {}) => {
    s.shown = PAGE;
    if (filtersToo) renderFilters(refocusTags);
    renderResults();
    syncUrl();
  };

  /* ----- search combobox (product-only suggestions) ----- */
  const form = $('#search-form', root);
  const input = $('#q', root);
  const pop = $('#search-pop', root);
  const list = $('#search-list', root);
  const title = $('#pop-title', root);
  const clearBtn = $('[data-action=clear-q]', root);
  let options = [];
  let active = -1;

  const fitPop = () => {
    const nav = document.querySelector('.bottom-nav');
    const top = pop.getBoundingClientRect().top;
    pop.style.maxHeight = `${Math.max(180, window.innerHeight - top - (nav ? nav.offsetHeight : 0) - 12)}px`;
  };
  const build = () => {
    const q = input.value.trim();
    const scoped = s.cat || s.tags.length;
    if (!q) {
      title.textContent = `Try searching ${s.tab === 'food' ? 'food' : s.tab === 'items' ? 'items' : 'food and items'}`;
      options = SAMPLE_SEARCHES[s.tab].map((value) => ({ kind: 'sample', value }));
    } else {
      const matches = searchProducts({ tab: s.tab, q, category: s.cat, tags: s.tags }).slice(0, 8);
      title.textContent = matches.length ? `Products${scoped ? ' in your filters' : ''}` : `No products match “${q}”${scoped ? ' in your filters' : ''}`;
      options = matches.map((p) => ({ kind: 'product', p }));
      options.push({ kind: 'submit', value: q });
    }
    active = -1;
    input.removeAttribute('aria-activedescendant');
    list.innerHTML = options.map((o, i) => {
      if (o.kind === 'sample') return `<li role="option" id="sopt-${i}" class="opt opt-sample" aria-selected="false" data-i="${i}">${icon('search')}<span>${escapeHtml(o.value)}</span></li>`;
      if (o.kind === 'submit') return `<li role="option" id="sopt-${i}" class="opt opt-submit" aria-selected="false" data-i="${i}">${icon('arrow')}<span>See all results for “${escapeHtml(o.value)}”</span></li>`;
      const st = getStore(o.p.vendorId);
      return `<li role="option" id="sopt-${i}" class="opt opt-product" aria-selected="false" data-i="${i}" data-testid="suggestion">
        ${o.p.image ? `<img src="${o.p.image}" alt="" loading="lazy">` : `<span class="img-fallback">${icon('image')}</span>`}
        <span class="opt-text"><span class="opt-name">${highlight(o.p.name, q)}</span><small>${o.p.type === 'food' ? 'Food' : 'Item'} · ${escapeHtml(o.p.categoryLabel)} · ${escapeHtml(st.name)}</small></span>
        <span class="opt-price">${peso(o.p.price)}</span></li>`;
    }).join('');
  };
  const openPop = () => {
    build();
    pop.hidden = false;
    input.setAttribute('aria-expanded', 'true');
    fitPop();
  };
  const closePop = () => {
    pop.hidden = true;
    active = -1;
    input.setAttribute('aria-expanded', 'false');
    input.removeAttribute('aria-activedescendant');
  };
  const setActive = (i) => {
    const items = $$('[role=option]', list);
    items[active]?.setAttribute('aria-selected', 'false');
    active = i;
    const el = items[active];
    if (!el) return;
    el.setAttribute('aria-selected', 'true');
    input.setAttribute('aria-activedescendant', el.id);
    el.scrollIntoView({ block: 'nearest' });
  };
  const runSearch = (q) => {
    s.q = q.trim();
    input.value = s.q;
    clearBtn.hidden = !s.q;
    closePop();
    refresh();
    if (matchMedia('(pointer: coarse)').matches) input.blur();
    results.scrollIntoView({ behavior: 'smooth', block: 'start' });
  };
  const choose = (o) => {
    if (!o) return;
    if (o.kind === 'product') { closePop(); go(`/market/product/${o.p.id}`); return; }
    runSearch(o.value);
  };

  input.addEventListener('focus', openPop);
  input.addEventListener('click', () => { if (pop.hidden) openPop(); });
  input.addEventListener('input', () => { clearBtn.hidden = !input.value; openPop(); });
  input.addEventListener('blur', () => setTimeout(() => { if (!form.matches(':hover') || matchMedia('(pointer: coarse)').matches) closePop(); }, 120));
  form.addEventListener('mouseenter', () => { if (pop.hidden) openPop(); });
  form.addEventListener('mouseleave', () => { if (document.activeElement !== input) closePop(); });
  list.addEventListener('mousedown', (e) => e.preventDefault());
  list.addEventListener('click', (e) => {
    const li = e.target.closest('[role=option]');
    if (li) choose(options[Number(li.dataset.i)]);
  });
  list.addEventListener('mousemove', (e) => {
    const li = e.target.closest('[role=option]');
    if (li && Number(li.dataset.i) !== active) setActive(Number(li.dataset.i));
  });
  input.addEventListener('keydown', (e) => {
    if (e.isComposing) return;
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault();
      if (pop.hidden) openPop();
      if (!options.length) return;
      const dir = e.key === 'ArrowDown' ? 1 : -1;
      const next = active < 0 && dir < 0 ? options.length - 1 : active + dir;
      setActive((next + options.length) % options.length);
    } else if (e.key === 'Enter') {
      e.preventDefault();
      if (!pop.hidden && active >= 0) choose(options[active]);
      else runSearch(input.value);
    } else if (e.key === 'Escape') {
      if (!pop.hidden) { e.preventDefault(); closePop(); } else if (input.value) { input.value = ''; clearBtn.hidden = true; }
    } else if (e.key === 'Tab') closePop();
  });
  form.addEventListener('submit', (e) => { e.preventDefault(); runSearch(input.value); });
  window.addEventListener('resize', () => { if (!pop.hidden) fitPop(); });

  /* ----- tag picker ----- */
  let tagOpts = [];
  let tagActive = -1;
  function wireTagPicker() {
    const tInput = $('#tag-input', root);
    const tPop = $('.tag-pop', root);
    const tList = $('#tag-list', root);
    const closeTags = () => { tPop.hidden = true; tagActive = -1; tInput.setAttribute('aria-expanded', 'false'); tInput.removeAttribute('aria-activedescendant'); };
    const showTags = () => {
      const q = tInput.value.trim().toLowerCase();
      const base = searchProducts({ tab: s.tab, q: s.q, category: s.cat, tags: s.tags });
      tagOpts = tagsFor(s.tab)
        .filter((t) => !s.tags.includes(t.tag) && t.tag.toLowerCase().includes(q))
        .map((t) => ({ ...t, count: base.filter((p) => p.tags.includes(t.tag)).length }))
        .sort((a, b) => (a.group === b.group ? 0 : a.group === 'Food' ? -1 : 1)
          || Number(b.tag.toLowerCase().startsWith(q)) - Number(a.tag.toLowerCase().startsWith(q))
          || (b.count > 0) - (a.count > 0) || a.tag.localeCompare(b.tag));
      let lastGroup = '';
      tList.innerHTML = tagOpts.length ? tagOpts.map((t, i) => {
        const head = s.tab === 'all' && t.group !== lastGroup ? `<li role="presentation" class="opt-group">${t.group} tags</li>` : '';
        lastGroup = t.group;
        return `${head}<li role="option" id="topt-${i}" class="opt ${t.count ? '' : 'is-zero'}" aria-selected="false" data-i="${i}">${escapeHtml(t.tag)}<small>${t.count}</small></li>`;
      }).join('') : `<li role="presentation" class="opt-empty">${q ? 'No matching tags.' : 'All tags are selected.'}</li>`;
      tagActive = -1;
      tPop.hidden = false;
      tInput.setAttribute('aria-expanded', 'true');
      const nav = document.querySelector('.bottom-nav');
      tPop.style.maxHeight = `${Math.max(160, window.innerHeight - tPop.getBoundingClientRect().top - (nav ? nav.offsetHeight : 0) - 12)}px`;
    };
    const addTag = (tag) => {
      if (!tag || s.tags.includes(tag)) return;
      s.tags.push(tag);
      refresh({ filtersToo: true, refocusTags: true });
      toast(`Tag added: ${tag}`, 'info');
    };
    const setTagActive = (i) => {
      const items = $$('[role=option]', tList);
      items[tagActive]?.setAttribute('aria-selected', 'false');
      tagActive = i;
      const el = items[i];
      if (!el) return;
      el.setAttribute('aria-selected', 'true');
      tInput.setAttribute('aria-activedescendant', el.id);
      el.scrollIntoView({ block: 'nearest' });
    };
    tInput.addEventListener('focus', () => { if (!quietFocus) showTags(); });
    tInput.addEventListener('click', () => { if (tPop.hidden) showTags(); });
    tInput.addEventListener('input', showTags);
    tInput.addEventListener('blur', () => setTimeout(closeTags, 100));
    tList.addEventListener('mousedown', (e) => e.preventDefault());
    tList.addEventListener('click', (e) => {
      const li = e.target.closest('[role=option]');
      if (li) addTag(tagOpts[Number(li.dataset.i)].tag);
    });
    tInput.addEventListener('keydown', (e) => {
      if (e.isComposing) return;
      if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
        e.preventDefault();
        if (tPop.hidden) showTags();
        if (!tagOpts.length) return;
        const dir = e.key === 'ArrowDown' ? 1 : -1;
        const next = tagActive < 0 && dir < 0 ? tagOpts.length - 1 : tagActive + dir;
        setTagActive((next + tagOpts.length) % tagOpts.length);
      } else if (e.key === 'Enter') {
        e.preventDefault();
        const typed = tInput.value.trim().toLowerCase();
        if (tagActive >= 0) addTag(tagOpts[tagActive].tag);
        else if (typed) {
          const exact = tagOpts.find((t) => t.tag.toLowerCase() === typed);
          if (exact || tagOpts[0]) addTag((exact || tagOpts[0]).tag);
          else toast(`No tag matches “${tInput.value.trim()}”.`, 'error');
        }
      } else if (e.key === 'Escape') closeTags();
      else if (e.key === 'Backspace' && !tInput.value && s.tags.length) {
        const removed = s.tags.pop();
        refresh({ filtersToo: true, refocusTags: true });
        toast(`Tag removed: ${removed}`, 'info');
      }
    });
  }
  wireTagPicker();

  /* ----- clicks: tabs, categories, chips, sort, more, clear ----- */
  root.addEventListener('click', (e) => {
    const t = e.target.closest('[data-action]');
    if (!t) return;
    const a = t.dataset.action;
    if (a === 'tab' && t.dataset.tab !== s.tab) {
      s.tab = t.dataset.tab;
      const dropped = scopeFix();
      $$('[data-action=tab]', root).forEach((b) => { const on = b.dataset.tab === s.tab; b.classList.toggle('active', on); b.setAttribute('aria-selected', String(on)); });
      input.placeholder = s.tab === 'items' ? 'Search items, e.g. power bank' : s.tab === 'food' ? 'Search food, e.g. chicken adobo' : 'Search food and items';
      if (dropped.length) toast(`Removed ${dropped.join(', ')} (not used in ${s.tab === 'food' ? 'Food' : 'Items'})`, 'info');
      refresh({ filtersToo: true });
    }
    if (a === 'cat') { s.cat = t.dataset.cat; refresh({ filtersToo: true }); }
    if (a === 'remove-tag') { s.tags = s.tags.filter((x) => x !== t.dataset.tag); refresh({ filtersToo: true, refocusTags: true }); toast(`Tag removed: ${t.dataset.tag}`, 'info'); }
    if (a === 'clear-q') { input.value = ''; t.hidden = true; s.q = ''; refresh(); input.focus(); }
    if (a === 'clear-all') { s.q = ''; s.cat = ''; s.tags = []; s.sort = 'relevance'; input.value = ''; clearBtn.hidden = true; refresh({ filtersToo: true }); toast('Filters cleared', 'info'); }
    if (a === 'more') appendMore({ focus: true });
  });
  root.addEventListener('change', (e) => {
    if (e.target.matches('[data-action=sort]')) { s.sort = e.target.value; refresh(); }
  });
  wireAddButtons(root);
  renderResults();
  if (query.focus === '1') setTimeout(() => input.focus(), 50);
  return () => { io?.disconnect(); io = null; };
}

/* ---------- product detail ---------- */
export function mountProduct(root, { params }) {
  const p = getProduct(params.id);
  if (!p) { root.innerHTML = String(html`<div class="empty"><h2>Product not found</h2><a class="btn btn-primary" href="#/market">Back to Marketplace</a></div>`); return; }
  const store = getStore(p.vendorId);
  const more = storeProducts(store.id).filter((x) => x.id !== p.id).slice(0, 4);
  root.innerHTML = productView(p, store, qtyOf(p.id), more, getStore, qtyOf);
  api.get(`products/${encodeURIComponent(p.id)}/reviews`).then((r) => {
    const slot = root.querySelector('[data-reviews]');
    if (slot) slot.innerHTML = r.ok ? String(reviewsView(r)) : '<p class="muted">Reviews could not load.</p>';
  });
  let qty = 1;
  const out = $('#qty', root);
  root.addEventListener('click', (e) => {
    const t = e.target.closest('[data-action]');
    if (!t) return;
    if (t.dataset.action === 'inc') qty = Math.min(MAX_QTY, qty + 1);
    if (t.dataset.action === 'dec') qty = Math.max(1, qty - 1);
    if (out) out.textContent = qty;
    if (t.dataset.action === 'add-detail') {
      const res = addToCart(p.id, qty);
      if (!res.ok) { toast(res.error, 'error'); return; }
      toast(`Added ${qty} × ${p.name} to cart`, 'success');
      let note = $('.in-cart-note', root);
      if (!note) { note = document.createElement('p'); note.className = 'hint in-cart-note'; $('.buy-bar', root).after(note); }
      note.innerHTML = `${qtyOf(p.id)} in your cart. <a href="#/cart">View cart</a>`;
      qty = 1; if (out) out.textContent = qty;
    }
  });
  wireAddButtons(root);
}

/* ---------- vendor detail ---------- */
export function mountStore(root, { params }) {
  const st = getStore(params.id);
  if (!st) { root.innerHTML = String(html`<div class="empty"><h2>Store not found</h2><a class="btn btn-primary" href="#/market">Back to Marketplace</a></div>`); return; }
  root.innerHTML = storeView(st, storeProducts(st.id), getStore, qtyOf);
  wireAddButtons(root);
}

/* ---------- customer store map (map view of the marketplace) ---------- */
// Stores are one clustered GeoJSON layer (fast with many stores). The main
// marketplace search stays product-only; this page has its own store finder.
export function mountStoreMap(root) {
  const stores = catalog.stores.filter((s) => s.lat != null && !s.suspended);
  root.innerHTML = storeMapView(stores);
  const sheet = $('[data-testid=store-sheet]', root);
  const countEl = $('[data-map-count]', root);
  let map = null;
  let me = lastPosition();
  let filter = 'all';
  let q = '';
  let selected = null;
  let seq = 0;

  const visible = () => stores.filter((s) => {
    if (filter === 'food' && s.type !== 'food') return false;
    if (filter === 'item' && s.type !== 'item') return false;
    if (filter === 'open' && !s.isOpen) return false;
    if (filter === 'near' && (!me || distance(me, [s.lat, s.lng]) > 3000)) return false;
    if (q && !`${s.name} ${s.area} ${s.categoryLabel}`.toLowerCase().includes(q)) return false;
    return true;
  });

  const geojson = (list) => ({
    type: 'FeatureCollection',
    features: list.map((s) => ({ type: 'Feature', geometry: { type: 'Point', coordinates: [s.lng, s.lat] }, properties: { id: s.id, name: s.name, kind: s.isOpen ? s.type : 'closed' } })),
  });

  function refresh({ fit = false } = {}) {
    const list = visible();
    countEl.textContent = list.length ? `${list.length} store${list.length === 1 ? '' : 's'}${filter === 'near' ? ' within 3 km' : ''}` : (filter === 'near' && !me ? 'Turn on location to see stores near you' : 'No stores match. Try another filter.');
    if (!map) return;
    map.map.getSource('stores')?.setData(geojson(list));
    if (fit && list.length) map.fit([...list.map((s) => [s.lat, s.lng]), filter === 'near' ? me : null], { padding: { top: 170, bottom: 60, left: 40, right: 40 }, maxZoom: 15 });
  }

  async function showStore(s) {
    selected = s;
    const my = ++seq;
    const straight = me ? distance(me, [s.lat, s.lng]) : null;
    sheet.innerHTML = String(storeSheetView(s, { distanceText: straight != null ? `${fmtDistance(straight)} away` : '' }));
    sheet.hidden = false;
    wireImageFallbacks(sheet);
    map?.map.easeTo({ center: [s.lng, s.lat], zoom: Math.max(map.map.getZoom(), 14.5), padding: { bottom: 200, top: 120 }, duration: 500 });
    map?.marker('selected', [s.lat, s.lng], { kind: 'store', tone: s.isOpen ? (s.type === 'food' ? 'orange' : 'green') : 'gray', z: 9 });
    if (!me) return;
    // Road distance and delivery time to you (route preview).
    const r = await getRoute([[s.lat, s.lng], me]);
    if (my !== seq || r.ok === false || !map) return;
    map.route('store-route', r.geometry, r.estimated ? 'muted' : 'next');
    sheet.innerHTML = String(storeSheetView(s, { distanceText: `${fmtDistance(r.distance)}${r.estimated ? ' (est.)' : ' by road'}`, etaText: `${fmtDuration(r.duration + s.etaMin * 60)} delivery` }));
    wireImageFallbacks(sheet);
  }

  function closeSheet() { sheet.hidden = true; selected = null; map?.removeMarker('selected'); map?.removeRoute('store-route'); }

  createMap($('#store-map', root), { center: me || undefined, zoom: me ? 14 : 11, compass: false }).then(async (m) => {
    map = m;
    await m.ready;
    if (m.destroyed) return;
    m.map.addSource('stores', { type: 'geojson', data: geojson(visible()), cluster: true, clusterRadius: 46, clusterMaxZoom: 14 });
    m.map.addLayer({ id: 'store-clusters', type: 'circle', source: 'stores', filter: ['has', 'point_count'], paint: { 'circle-color': '#0e7a3d', 'circle-opacity': 0.9, 'circle-radius': ['step', ['get', 'point_count'], 17, 10, 21, 25, 26], 'circle-stroke-width': 3, 'circle-stroke-color': '#ffffff' } });
    m.map.addLayer({ id: 'store-count', type: 'symbol', source: 'stores', filter: ['has', 'point_count'], layout: { 'text-field': '{point_count_abbreviated}', 'text-font': ['Noto Sans Bold'], 'text-size': 13 }, paint: { 'text-color': '#ffffff' } });
    m.map.addLayer({ id: 'store-points', type: 'circle', source: 'stores', filter: ['!', ['has', 'point_count']], paint: { 'circle-color': ['match', ['get', 'kind'], 'food', '#e36a0c', 'item', '#0e7a3d', '#9aa59f'], 'circle-radius': 9, 'circle-stroke-width': 3, 'circle-stroke-color': '#ffffff' } });
    m.map.addLayer({ id: 'store-names', type: 'symbol', source: 'stores', filter: ['!', ['has', 'point_count']], minzoom: 13.5, layout: { 'text-field': ['get', 'name'], 'text-font': ['Noto Sans Regular'], 'text-size': 12, 'text-offset': [0, 1.3], 'text-anchor': 'top', 'text-optional': true }, paint: { 'text-color': '#15211a', 'text-halo-color': '#ffffff', 'text-halo-width': 1.6 } });
    m.on('click', 'store-clusters', async (e) => {
      const f = e.features[0];
      const zoom = await m.map.getSource('stores').getClusterExpansionZoom(f.properties.cluster_id);
      m.map.easeTo({ center: f.geometry.coordinates, zoom: zoom + 0.3 });
    });
    m.on('click', 'store-points', (e) => { const s = stores.find((x) => x.id === e.features[0].properties.id); if (s) showStore(s); });
    ['store-clusters', 'store-points'].forEach((l) => {
      m.on('mouseenter', l, () => { m.map.getCanvas().style.cursor = 'pointer'; });
      m.on('mouseleave', l, () => { m.map.getCanvas().style.cursor = ''; });
    });
    if (me) m.marker('me', me, { kind: 'user' });
    refresh({ fit: !me });
    // Location already allowed: show "you" and road distances without asking.
    if (!me) navigator.permissions?.query({ name: 'geolocation' }).then(async (p) => {
      if (p.state !== 'granted' || m.destroyed) return;
      const f = await currentPosition().catch(() => null);
      if (!f || m.destroyed || me) return;
      me = f.ll; rememberPosition(me);
      m.marker('me', me, { kind: 'user' });
      refresh();
    }).catch(() => {});
  }).catch(() => { countEl.textContent = 'The map could not load. Use the list view instead.'; });

  async function locate(btn) {
    btn?.classList.add('busy');
    try {
      const f = await currentPosition();
      me = f.ll; rememberPosition(me);
      map?.marker('me', me, { kind: 'user' });
      map?.map.flyTo({ center: [me[1], me[0]], zoom: 14, duration: 700 });
      refresh();
    } catch (err) { toast(err.message, 'error'); }
    btn?.classList.remove('busy');
  }

  let qTimer = null;
  $('#store-q', root).addEventListener('input', (e) => { clearTimeout(qTimer); qTimer = setTimeout(() => { q = e.target.value.trim().toLowerCase(); refresh({ fit: true }); }, 200); });
  root.addEventListener('click', async (e) => {
    const t = e.target.closest('[data-action]');
    if (!t) return;
    if (t.dataset.action === 'map-filter') {
      filter = t.dataset.filter;
      $$('[data-action=map-filter]', root).forEach((c) => { c.classList.toggle('active', c === t); c.setAttribute('aria-pressed', String(c === t)); });
      if (filter === 'near' && !me) await locate();
      refresh({ fit: true });
    }
    if (t.dataset.action === 'locate') locate(t);
    if (t.dataset.action === 'close-sheet') closeSheet();
  });
  const onKey = (e) => { if (e.key === 'Escape' && selected) closeSheet(); };
  document.addEventListener('keydown', onKey);
  return () => { document.removeEventListener('keydown', onKey); clearTimeout(qTimer); map?.destroy(); };
}

/* ---------- cart ---------- */
export function mountCart(root) {
  const render = () => { root.innerHTML = cartView(cartSummary()); wireImageFallbacks(root); };
  render();
  root.addEventListener('click', async (e) => {
    const t = e.target.closest('[data-action]');
    if (!t) return;
    const id = t.dataset.id;
    const a = t.dataset.action;
    if (a === 'inc') { if (qtyOf(id) >= MAX_QTY) toast(`Maximum ${MAX_QTY} per item.`, 'info'); setQty(id, qtyOf(id) + 1); render(); }
    if (a === 'dec') { const name = getProduct(id).name; setQty(id, qtyOf(id) - 1); if (!qtyOf(id)) toast(`Removed ${name}`, 'info'); render(); }
    if (a === 'remove') { const name = getProduct(id).name; removeLine(id); toast(`Removed ${name}`, 'info'); render(); }
    if (a === 'clear-cart') {
      if (await confirmDialog({ title: 'Clear your cart?', body: 'All items will be removed.', confirm: 'Clear cart', danger: true })) { clearCart(); render(); }
    }
  });
}

/* ---------- checkout (mock) ---------- */
export function mountCheckout(root) {
  if (!cartSummary().count || cartSummary().blocked.length) { go('/cart', null, { replace: true }); return; }
  if (!requireAuth('#/checkout')) return;
  root.innerHTML = checkoutView(cartSummary(), state.session);
  const form = $('#checkout-form', root);
  // Delivery pin: suggestions or the map picker; the stores' saved pins are the pickups.
  let addressLL = null;
  let mini = null;
  // Delivery is priced by distance on the server; `quote` is what the customer sees and confirms.
  let quote = null;
  let quoteKey = '';
  let quoteSeq = 0;
  const keyOf = () => `${form.address.value.trim()}|${addressLL ? addressLL.join(',') : ''}|${JSON.stringify(state.cart.map((l) => [l.id, l.qty]))}`;
  const placeBtn = $('[data-testid=place-order]', root);
  const drawSummary = (loading = false) => {
    $('[data-checkout-summary]', root).innerHTML = String(checkoutSummary(cartSummary(), quote, { loading }));
    if (!placeBtn.disabled) placeBtn.textContent = quote ? `Place order · ${peso(quote.total)}` : 'Place order';
  };
  const requote = async () => {
    const key = keyOf();
    if (!form.address.value.trim() && !addressLL) { quote = null; quoteKey = ''; drawSummary(); return null; }
    const seq = ++quoteSeq;
    quote = null; drawSummary(true);
    const res = await quoteCheckout({ address: form.address.value.trim(), addressLL });
    if (seq !== quoteSeq) return null; // a newer address replaced this one
    quote = res.ok ? res.quote : null;
    quoteKey = res.ok ? key : '';
    drawSummary();
    return res;
  };
  const mapEl = $('[data-checkout-map]', root);
  const metaEl = $('[data-checkout-meta]', root);
  const showPin = async () => {
    if (!addressLL) { mapEl.hidden = true; metaEl.hidden = true; return; }
    mapEl.hidden = false;
    const groups = cartSummary().groups.map((g) => g.store).filter((st) => st.lat != null);
    try { mini ||= await createMap(mapEl, { center: addressLL, zoom: 14, interactive: false, controls: false }); } catch { mapEl.hidden = true; return; }
    mini.marker('dropoff', addressLL, { kind: 'home', tone: 'orange' });
    groups.forEach((st) => mini.marker(`store-${st.id}`, [st.lat, st.lng], { kind: 'store', tone: st.type === 'food' ? 'orange' : 'green', title: st.name }));
    mini.fit([addressLL, ...groups.map((st) => [st.lat, st.lng])], { padding: 36, duration: 0 });
    if (groups[0]) {
      const r = await getRoute([[groups[0].lat, groups[0].lng], addressLL]);
      if (r.ok !== false) { mini.route('deliver', r.geometry, r.estimated ? 'muted' : 'next'); metaEl.hidden = false; metaEl.className = 'trip-meta is-ok'; metaEl.innerHTML = `${icon('route')} ${escapeHtml(groups[0].name)} → you: <strong>${fmtDistance(r.distance)}</strong> · about <strong>${fmtDuration(r.duration)}</strong> ride`; }
    }
  };
  const unwire = wirePlaceInput(form.address, {
    current: true,
    onType: () => { addressLL = null; showPin(); if (quote) { quote = null; quoteKey = ''; drawSummary(); } },
    onPick: (p) => { if (p.error) { toast(p.error, 'error'); return; } addressLL = p.ll; form.address.value = p.name; showPin(); requote(); },
  });
  root.addEventListener('click', async (e) => {
    if (!e.target.closest('[data-action=pin]')) return;
    const res = await pickLocation({ title: 'Set delivery location', kind: 'dropoff', initial: addressLL ? { ll: addressLL, label: form.address.value } : null, near: lastPosition(), confirm: 'Deliver here' });
    if (res) { addressLL = res.ll; form.address.value = res.label; form.address.closest('.field').classList.remove('has-error'); showPin(); requote(); }
  });
  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    const d = readForm(form);
    const errors = {};
    if (!d.address || d.address.length < 6) errors.address = 'Enter a complete delivery address.';
    if (!isMobile(d.phone)) errors.phone = 'Enter a valid PH mobile number (09XXXXXXXXX).';
    if (!showErrors(form, errors)) return;
    const alert = $('.form-alert', form);
    alert.innerHTML = '';
    const btn = $('[data-testid=place-order]', form);
    setLoading(btn, true, 'Placing order…');
    await wait(300);
    if (d.outcome === 'network' || d.outcome === 'payment') {
      setLoading(btn, false);
      alert.innerHTML = d.outcome === 'network'
        ? '<div class="alert alert-error" role="alert"><strong>Order not placed.</strong> Connection lost (simulated). Your cart is safe. Try again.</div>'
        : '<div class="alert alert-error" role="alert"><strong>Payment declined (simulated).</strong> Choose another payment method or try again.</div>';
      alert.scrollIntoView({ behavior: 'smooth', block: 'center' });
      return;
    }
    const sum = cartSummary();
    if (sum.blocked.length) {
      setLoading(btn, false);
      alert.innerHTML = '<div class="alert alert-error" role="alert"><strong>Your cart changed.</strong> A store closed or an item sold out while you were checking out. Review your cart.</div>';
      return;
    }
    // One order per store, split on the server: each vendor accepts and prepares its own order (legacy: one merchant per order).
    if (!addressLL && d.address) {
      // Typed but not picked: use the best match so the rider gets a pin.
      const { searchPlaces } = await import('../core/places.js');
      const r = await searchPlaces(d.address, lastPosition());
      if (Array.isArray(r) && r[0]) { addressLL = [r[0].lat, r[0].lng]; showPin(); }
    }
    if (!quote || quoteKey !== keyOf()) {
      // The customer hasn't seen the delivery fee for this address yet: show it first, never charge an unseen fee.
      const q = await requote();
      setLoading(btn, false);
      drawSummary();
      if (q && !q.ok) { if (q.fields) showErrors(form, q.fields); alert.innerHTML = `<div class="alert alert-error" role="alert">${escapeHtml(q.error)}</div>`; return; }
      alert.innerHTML = `<div class="alert alert-info" role="status" data-testid="delivery-quoted"><strong>Delivery: ${peso(quote.delivery)}.</strong> Check the total, then tap Place order.</div>`;
      $('[data-checkout-summary]', root).scrollIntoView({ behavior: 'smooth', block: 'center' });
      return;
    }
    const res = await checkout({ address: d.address, addressLL, phone: d.phone, payment: d.payment, notes: d.notes, quotedTotal: quote.total });
    if (!res.ok && res.reason === 'price_changed') {
      setLoading(btn, false);
      quote = res.quote; quoteKey = keyOf();
      drawSummary();
      $('[data-checkout-summary]', root).closest('.card').classList.add('fare-updated');
      alert.innerHTML = `<div class="alert alert-error" role="alert" data-testid="price-changed"><strong>Fares were updated.</strong> ${escapeHtml(res.error)}</div>`;
      return;
    }
    if (!res.ok) {
      setLoading(btn, false);
      if (res.fields) showErrors(form, res.fields);
      alert.innerHTML = res.reason === 'cart_changed'
        ? '<div class="alert alert-error" role="alert"><strong>Your cart changed.</strong> A store closed or an item sold out while you were checking out. Review your cart.</div>'
        : `<div class="alert alert-error" role="alert"><strong>Order not placed.</strong> ${escapeHtml(res.error)}</div>`;
      alert.scrollIntoView({ behavior: 'smooth', block: 'center' });
      return;
    }
    const orders = res.orders;
    toast(orders.length > 1 ? `${orders.length} orders placed, one per store. Track each in My Activity.` : 'Order placed! The store is confirming it.', 'success');
    go(orders.length > 1 ? '/history' : `/booking/${orders[0].id}`, orders.length > 1 ? { f: 'active' } : null);
  });
  return () => { unwire(); mini?.destroy(); };
}
