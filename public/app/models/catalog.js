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
  Object.entries(changes?.stores || {}).forEach(([id, o]) => { const s = storeById.get(id); if (s) Object.assign(s, o); });
}
onCatalogChanges(applyCatalogChanges);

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
    (!type || p.type === type)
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
