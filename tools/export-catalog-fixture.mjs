// Exports the prototype's deterministic demo catalog to a JSON fixture that the
// CodeIgniter seeders read, so the database holds exactly the same 50 stores and
// 500 products (IDs, relationships, names, prices, tags, availability, images).
//
//   node tools/export-catalog-fixture.mjs
//
// Source of truth: tests/HTML_UI_REFERENCE/app/models/catalog.js (frozen reference).
import { writeFileSync, mkdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { catalog, catalogReport } from '../tests/HTML_UI_REFERENCE/app/models/catalog.js';
import { AREAS } from '../tests/HTML_UI_REFERENCE/app/data/catalog-source.js';
import { FOOD_TAGS, ITEM_TAGS } from '../tests/HTML_UI_REFERENCE/app/data/tags.js';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const out = join(root, 'app', 'Database', 'Seeds', 'data', 'catalog.json');

const report = catalogReport();
if (report.stores !== 50 || report.products !== 500 || !report.uniqueIds || !report.validVendors) {
  console.error('Catalog report failed', report);
  process.exit(1);
}

const fixture = {
  generatedFrom: 'tests/HTML_UI_REFERENCE/app/models/catalog.js',
  categories: [...catalog.foodCategories, ...catalog.itemCategories].map((c, i) => ({ key: c.key, label: c.label, icon: c.icon, type: c.type, sort: i + 1 })),
  areas: AREAS,
  tags: [...FOOD_TAGS.map((t) => ({ tag: t, group: 'food' })), ...ITEM_TAGS.map((t) => ({ tag: t, group: 'item' }))],
  stores: catalog.stores.map((s) => ({
    id: s.id, name: s.name, type: s.type, category: s.category, area: s.area, rating: s.rating, reviews: s.reviews,
    etaMin: s.etaMin, deliveryFee: s.deliveryFee, isOpen: s.isOpen, photo: s.photo,
  })),
  products: catalog.products.map((p) => ({
    id: p.id, storeId: p.vendorId, name: p.name, type: p.type, category: p.category, tags: p.tags, price: p.price,
    available: p.available, image: p.image, rating: p.rating, sold: p.sold, description: p.description,
  })),
};

mkdirSync(dirname(out), { recursive: true });
writeFileSync(out, JSON.stringify(fixture, null, 1) + '\n');
console.log(`Wrote ${out}: ${fixture.stores.length} stores, ${fixture.products.length} products, ${fixture.categories.length} categories, ${fixture.areas.length} areas, ${fixture.tags.length} tags`);
