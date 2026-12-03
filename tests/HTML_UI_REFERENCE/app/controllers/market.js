// Marketplace controller: product-only search with suggestions, tabs,
// category + tag filters, progressive rendering, product/vendor pages, cart, checkout.
import { $, $$, html, icon, escapeHtml } from '../core/html.js';
import { href, go } from '../core/router.js';
import { peso } from '../core/format.js';
import { state } from '../core/store.js';
import { SAMPLE_SEARCHES } from '../data/tags.js';
import {
  catalog, getProduct, getStore, storeProducts, searchProducts, categoriesFor, tagsFor, tabType,
} from '../models/catalog.js';
import { addToCart, qtyOf, setQty, removeLine, clearCart, cartSummary, MAX_QTY } from '../models/cart.js';
import { createBooking } from '../models/bookings.js';
import { isMobile, maskPhone } from '../models/session.js';
import { marketView, filtersView, resultsView, productView, storeView, cartView, checkoutView } from '../views/market.js';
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

  const renderResults = () => {
    const list = searchProducts({ tab: s.tab, q: s.q, category: s.cat, tags: s.tags, sort: s.sort });
    const type = tabType(s.tab);
    const featured = catalog.stores.filter((st) => (!type || st.type === type)).filter((_, i) => i % 3 === 0).slice(0, 10);
    results.innerHTML = resultsView({ s: viewState(), list, shown: s.shown, stores: catalog.stores.filter((st) => !type || st.type === type).length, getStore, qtyOf, featured });
    wireImageFallbacks(results);
  };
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
    if (a === 'more') {
      s.shown += PAGE;
      const y = window.scrollY;
      renderResults();
      window.scrollTo({ top: y });
      $$('.p-card', results)[s.shown - PAGE]?.querySelector('a')?.focus({ preventScroll: true });
    }
  });
  root.addEventListener('change', (e) => {
    if (e.target.matches('[data-action=sort]')) { s.sort = e.target.value; refresh(); }
  });
  wireAddButtons(root);
  renderResults();
  if (query.focus === '1') setTimeout(() => input.focus(), 50);
}

/* ---------- product detail ---------- */
export function mountProduct(root, { params }) {
  const p = getProduct(params.id);
  if (!p) { root.innerHTML = String(html`<div class="empty"><h2>Product not found</h2><a class="btn btn-primary" href="#/market">Back to Marketplace</a></div>`); return; }
  const store = getStore(p.vendorId);
  const more = storeProducts(store.id).filter((x) => x.id !== p.id).slice(0, 4);
  root.innerHTML = productView(p, store, qtyOf(p.id), more, getStore, qtyOf);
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
    await wait(800);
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
    // One order per store: each vendor accepts and prepares its own order (legacy: one merchant per order).
    const orders = sum.groups.map((g, i) => createBooking('order', {
      storeId: g.store.id, vendorNames: [g.store.name],
      lines: g.lines.map((l) => ({ id: l.product.id, name: l.product.name, qty: l.qty, price: l.product.price, total: l.total })),
      subtotal: g.subtotal, pickup: `${g.store.name}, ${g.store.area}`, dropoff: d.address, phone: maskPhone(d.phone),
      delivery: g.store.deliveryFee, service_fee: i === 0 ? sum.service : 0,
      total: g.subtotal + g.store.deliveryFee + (i === 0 ? sum.service : 0), payment: d.payment, notes: d.notes,
    }));
    clearCart();
    toast(orders.length > 1 ? `${orders.length} orders placed, one per store. Track each in My Activity.` : 'Order placed! The store is confirming it.', 'success');
    go(orders.length > 1 ? '/history' : `/booking/${orders[0].id}`, orders.length > 1 ? { f: 'active' } : null);
  });
}
