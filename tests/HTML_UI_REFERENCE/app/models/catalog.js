// Catalog model: builds exactly 50 demo vendors and 500 products from
// app/data/catalog-source.js, deterministically, and provides product-only search.
import { FOOD_CATEGORIES, ITEM_CATEGORIES, AREAS } from '../data/catalog-source.js';
import { FOOD_TAGS, ITEM_TAGS } from '../data/tags.js';
import { PHOTOS } from '../data/photos.js';
import { hash, roundTo } from '../core/format.js';

const STORE_PHOTOS = Object.keys(PHOTOS).filter((k) => k.startsWith('store-'));
const photo = (slot) => (PHOTOS[slot] ? PHOTOS[slot].file : null);

const stores = [];
const products = [];

function buildType(categories, type, perStore) {
  categories.forEach((cat) => {
    const rows = cat.rows.map((r) => {
      const [name, price, tags] = r.split('|');
      return { name, price: Number(price), tags: tags ? tags.split(',').filter(Boolean) : [] };
    });
    cat.stores.forEach((storeName, si) => {
      const idx = stores.length + 1;
      const id = 'S' + String(idx).padStart(3, '0');
      const h = hash(storeName);
      const store = {
        id, name: storeName, type, category: cat.key, categoryLabel: cat.label,
        area: AREAS[h % AREAS.length],
        rating: Math.round((4.1 + (h % 9) / 10) * 10) / 10,
        reviews: 40 + (h % 900),
        etaMin: type === 'food' ? 20 + (h % 4) * 5 : 35 + (h % 4) * 10,
        deliveryFee: type === 'food' ? 39 + (h % 3) * 10 : 49 + (h % 3) * 10,
        isOpen: h % 11 !== 0,
        // storefront photo if one exists, otherwise the category photo
        photo: (si === 0 && STORE_PHOTOS.length) ? photo(STORE_PHOTOS[h % STORE_PHOTOS.length]) : photo(`${type === 'food' ? 'food' : 'item'}-${cat.key}-${(si % 2) + 1}`),
        demo: true,
        productIds: [],
      };
      stores.push(store);

      // Store 0 sells rows 0-9, store 1 rows 10-19, store 2 (food only) sells
      // rows 0-9 as larger "Barkada Pack" portions so every name stays unique.
      const start = si === 1 ? 10 : 0;
      for (let k = 0; k < perStore; k += 1) {
        const row = rows[start + k];
        const pack = si === 2;
        const name = pack ? `${row.name} Barkada Pack` : row.name;
        const pid = 'P' + String(products.length + 1).padStart(4, '0');
        const ph = hash(pid + name);
        const tags = [...new Set([...cat.baseTags, ...row.tags])];
        const price = pack ? roundTo(row.price * 3.4, 5) - 1 : row.price;
        products.push({
          id: pid, vendorId: id, name, type, category: cat.key, categoryLabel: cat.label, tags,
          price, available: ph % 13 !== 0,
          image: photo(`${type === 'food' ? 'food' : 'item'}-${cat.key}-${(k % 2) + 1}`),
          rating: Math.round((4 + (ph % 10) / 10) * 10) / 10,
          sold: 10 + (ph % 2400),
          description: describe(name, type, cat.label, tags, pack),
          searchText: [name, cat.label, ...tags].join(' ').toLowerCase(),
        });
        store.productIds.push(pid);
      }
    });
  });
}

function describe(name, type, catLabel, tags, pack) {
  if (type === 'food') {
    return pack
      ? `${name.replace(' Barkada Pack', '')} in a sharing tray good for 3–4. Packed hot from the kitchen.`
      : `${name}, freshly prepared to order. ${catLabel} favorite${tags.includes('Spicy Food') ? ' with a spicy kick' : ''}.`;
  }
  return `${name}. Sold by a local demo vendor; brand-new and ready for same-day HatidKo delivery.`;
}

buildType(FOOD_CATEGORIES, 'food', 10);
buildType(ITEM_CATEGORIES, 'item', 10);

const productById = new Map(products.map((p) => [p.id, p]));
const storeById = new Map(stores.map((s) => [s.id, s]));

export const catalog = {
  stores, products,
  foodCategories: FOOD_CATEGORIES.map(({ key, label, icon }) => ({ key, label, icon, type: 'food' })),
  itemCategories: ITEM_CATEGORIES.map(({ key, label, icon }) => ({ key, label, icon, type: 'item' })),
};

export const getProduct = (id) => productById.get(id) || null;
export const getStore = (id) => storeById.get(id) || null;
export const storeProducts = (id) => (storeById.get(id)?.productIds || []).map(getProduct);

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

/** Integrity report used by the QA checks and tools/verify-catalog.mjs. */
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
