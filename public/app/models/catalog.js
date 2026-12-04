// Catalog model: the 50 demo stores and 500 products, loaded from the database
// (GET /api/v1/catalog) when the app starts, with product-only search. Vendor
// edits (open/closed, availability, price) arrive through core/sync.js.
import { FOOD_TAGS, ITEM_TAGS } from '../data/tags.js';
import { api } from '../core/api.js';
import { setCatalogRev, onCatalogChanges } from '../core/sync.js';

const res = await api.get('catalog');
if (!res.ok) {
  document.body.insertAdjacentHTML('afterbegin', '<div class="alert alert-error" role="alert" style="margin:1rem">HatidKo could not load the marketplace from the server. Check that the backend and database are running, then reload.</div>');
}
const stores = res.stores || [];
const products = (res.products || []).map((p) => ({ ...p, searchText: [p.name, p.categoryLabel, ...p.tags].join(' ').toLowerCase() }));
setCatalogRev(res.rev || 0);

const productById = new Map(products.map((p) => [p.id, p]));
const storeById = new Map(stores.map((s) => [s.id, s]));

function searchText(p) {
  return [p.name, p.categoryLabel, ...(p.tags || [])].join(' ').toLowerCase();
}

/** Upsert or remove vendor edits and newly created/deleted products. */
export function applyCatalogChanges(changes) {
  (changes?.removed || []).forEach((id) => {
    const i = products.findIndex((p) => p.id === id);
    if (i >= 0) products.splice(i, 1);
    productById.delete(id);
    stores.forEach((s) => { if (s.productIds) s.productIds = s.productIds.filter((x) => x !== id); });
  });
  Object.entries(changes?.products || {}).forEach(([id, o]) => {
    const existing = productById.get(id);
    if (existing) {
      Object.assign(existing, o);
      existing.searchText = searchText(existing);
      return;
    }
    if (!o?.name) return;
    const p = { ...o, searchText: searchText(o) };
    products.push(p);
    productById.set(id, p);
    const store = storeById.get(p.vendorId);
    if (store) {
      store.productIds = store.productIds || [];
      if (!store.productIds.includes(id)) store.productIds.push(id);
    }
  });
  Object.entries(changes?.stores || {}).forEach(([id, o]) => {
    const s = storeById.get(id);
    if (s) { Object.assign(s, o); return; }
    if (!o?.name) return;
    // A store a vendor just created.
    const store = { ...o, productIds: o.productIds || [] };
    stores.push(store);
    storeById.set(id, store);
  });
}
onCatalogChanges(applyCatalogChanges);

/** Drop a store an admin deleted (and its products) from this app's catalog. */
export function removeStore(id, productIds = []) {
  applyCatalogChanges({ removed: productIds });
  const i = stores.findIndex((s) => s.id === id);
  if (i >= 0) stores.splice(i, 1);
  storeById.delete(id);
}

/* ---------- badges & real ratings ---------- */
/** Admin rules: "Popular" from N ordered, "New" for N days. */
export const badgeRules = { popularMin: res.badges?.popularMin ?? 5, newDays: res.badges?.newDays ?? 14 };
export const isNewProduct = (p) => p.newUntil != null && p.newUntil > Date.now();
export const isPopularProduct = (p) => (p.sold || 0) >= badgeRules.popularMin;
/** Badges to show on a product, in display order. */
export const productBadges = (p) => [p.featured && 'featured', isNewProduct(p) && 'new', isPopularProduct(p) && 'popular'].filter(Boolean);
const visibleProduct = (p) => p.available && !storeById.get(p.vendorId)?.suspended;
/** Admin-featured products (their order), for Home and the Marketplace. */
export const featuredProducts = (limit = 10) => products.filter((p) => p.featured && visibleProduct(p))
  .sort((a, b) => (a.featuredSort - b.featuredSort) || (b.sold - a.sold)).slice(0, limit);
/** Most ordered products (real orders only). */
export const popularProducts = (limit = 8) => products.filter((p) => visibleProduct(p) && p.sold > 0).sort((a, b) => b.sold - a.sold).slice(0, limit);
export const newProducts = (limit = 8) => products.filter((p) => visibleProduct(p) && isNewProduct(p)).sort((a, b) => b.newUntil - a.newUntil).slice(0, limit);
const storeOrdered = (s) => (s.productIds || []).reduce((n, id) => n + (productById.get(id)?.sold || 0), 0);
/** Admin-featured stores; when none are picked, the most ordered open stores. */
export function featuredStores(type = null, limit = 10) {
  const list = stores.filter((s) => !s.suspended && (!type || s.type === type));
  const picked = list.filter((s) => s.featured);
  if (picked.length) return picked.slice(0, limit);
  return list.filter((s) => s.isOpen).sort((a, b) => (storeOrdered(b) - storeOrdered(a)) || (b.reviews - a.reviews)).slice(0, limit);
}

export const catalog = {
  stores, products,
  foodCategories: res.foodCategories || [],
  itemCategories: res.itemCategories || [],
  areas: res.areas || [],
};

export const getProduct = (id) => productById.get(id) || null;
export const getStore = (id) => storeById.get(id) || null;
export const storeProducts = (id) => (storeById.get(id)?.productIds || []).map(getProduct).filter(Boolean);

/** Tabs: 'all' | 'food' | 'items'. Maps to product.type. */
export const tabType = (tab) => (tab === 'food' ? 'food' : tab === 'items' ? 'item' : null);

export function categoriesFor(tab) {
  if (tab === 'food') return catalog.foodCategories;
  if (tab === 'items') return catalog.itemCategories;
  return [...catalog.foodCategories, ...catalog.itemCategories];
}

/** Tags that actually occur in products of the given tab, using the reference vocabularies. */
export function tagsFor(tab) {
  const used = new Set();
  products.forEach((p) => { if (!tabType(tab) || p.type === tabType(tab)) p.tags.forEach((t) => used.add(t)); });
  const food = FOOD_TAGS.filter((t) => used.has(t)).map((t) => ({ tag: t, group: 'Food' }));
  const items = ITEM_TAGS.filter((t) => used.has(t)).map((t) => ({ tag: t, group: 'Items' }));
  if (tab === 'food') return food;
  if (tab === 'items') return items;
  return [...food, ...items];
}

/**
 * Product-only search. Matches name, category label and tags (every query
 * word must match). Respects tab, category and tags (all selected tags).
 */
export function searchProducts({ tab = 'all', q = '', category = '', tags = [], sort = 'relevance' } = {}) {
  const type = tabType(tab);
  const words = q.toLowerCase().trim().split(/\s+/).filter(Boolean);
  let list = products.filter((p) =>
    !storeById.get(p.vendorId)?.suspended
    && (!type || p.type === type)
    && (!category || p.category === category)
    && tags.every((t) => p.tags.includes(t))
    && words.every((w) => p.searchText.includes(w)));

  const score = (p) => {
    const n = p.name.toLowerCase();
    const full = words.join(' ');
    return (full && n.startsWith(full) ? 4 : 0) + (full && n.includes(full) ? 2 : 0) + (p.available ? 1 : 0);
  };
  if (sort === 'price-asc') list = [...list].sort((a, b) => a.price - b.price);
  else if (sort === 'price-desc') list = [...list].sort((a, b) => b.price - a.price);
  else if (sort === 'popular') list = [...list].sort((a, b) => b.sold - a.sold);
  else if (sort === 'rating') list = [...list].sort((a, b) => (b.ratingCount ? b.rating : -1) - (a.ratingCount ? a.rating : -1) || b.ratingCount - a.ratingCount);
  else if (sort === 'newest') list = [...list].sort((a, b) => (b.newUntil || 0) - (a.newUntil || 0) || b.id.localeCompare(a.id));
  else if (words.length) list = [...list].sort((a, b) => score(b) - score(a));
  return list;
}

/** Integrity report used by the QA checks. */
export function catalogReport() {
  const ids = new Set(products.map((p) => p.id));
  const names = new Set(products.map((p) => p.name.toLowerCase()));
  return {
    stores: stores.length,
    products: products.length,
    food: products.filter((p) => p.type === 'food').length,
    items: products.filter((p) => p.type === 'item').length,
    uniqueIds: ids.size === products.length,
    uniqueNames: names.size === products.length,
    validVendors: products.every((p) => storeById.has(p.vendorId)),
    everyStoreHasProducts: stores.every((s) => s.productIds.length > 0),
    missingImages: products.filter((p) => !p.image).map((p) => p.id),
    imageFiles: [...new Set([...products.map((p) => p.image), ...stores.map((s) => s.photo)].filter(Boolean))],
  };
}
