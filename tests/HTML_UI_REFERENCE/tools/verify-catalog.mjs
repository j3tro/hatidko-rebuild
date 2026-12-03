// Verifies the demo catalog: node tools/verify-catalog.mjs  (exit 1 on failure)
import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { catalogReport, catalog } from '../app/models/catalog.js';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const r = catalogReport();
const missingFiles = r.imageFiles.filter((f) => !existsSync(join(root, f)));
const checks = [
  ['exactly 50 stores', r.stores === 50],
  ['exactly 500 products', r.products === 500],
  ['300 food products', r.food === 300],
  ['200 non-food items', r.items === 200],
  ['unique product IDs', r.uniqueIds],
  ['unique product names', r.uniqueNames],
  ['every product has a valid vendor', r.validVendors],
  ['every store has products', r.everyStoreHasProducts],
  ['every product has an image reference', r.missingImages.length === 0],
  ['every referenced image file exists', missingFiles.length === 0],
  ['every product has tags, price, category', catalog.products.every((p) => p.tags.length && p.price > 0 && p.category)],
];
let failed = 0;
for (const [name, ok] of checks) { console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}`); if (!ok) failed += 1; }
if (missingFiles.length) console.log('Missing files:', missingFiles);
if (r.missingImages.length) console.log('Products without image:', r.missingImages.slice(0, 20));
console.log(JSON.stringify({ stores: r.stores, products: r.products, food: r.food, items: r.items, imageFiles: r.imageFiles.length }));
process.exit(failed ? 1 : 0);
