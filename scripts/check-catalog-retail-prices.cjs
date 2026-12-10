'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs');
const { parseImport, mergePackages, runCatalogRetailPriceImport } = require('../src/catalog-retail-price-import');
const input = JSON.parse(fs.readFileSync(process.env.CATALOG_PRICE_TEST_FIXTURE));
assert.equal(parseImport(JSON.stringify(input)).products.length, 32);
assert.throws(() => parseImport(JSON.stringify({ ...input, products: [input.products[0], input.products[0]] })), /INVALID_CODE/);
assert.throws(() => parseImport(JSON.stringify({ ...input, products: [{ code: 'X', prices: [{ size: 'kg_20', priceRon: '60', pricePerKgRon: '10' }], removeSizes: [] }] })), /INCONSISTENT/);
const schema = require('../src/components/catalog/package-option.json');
assert.deepEqual(schema.attributes.pricePerKgRon.column.args, [12, 3]);
assert.equal(schema.attributes.priceRon.required, undefined);
const records = input.products.flatMap((entry, index) => ['hu', 'ro'].map((locale, offset) => ({
 id: index * 2 + offset + 1, productCode: entry.code, locale, availability: 'in_store',
 publishedAt: index % 2 ? null : '2026-01-01', image: [12], name: 'Preserve',
 packages: ['kg_5', 'kg_20', 'kg_25', 'bulk'].map((size, p) => ({ id: index * 20 + offset * 4 + p, size })),
})));
const initial = structuredClone(records);
const markers = new Map(), writes = [];
const app = {
 store: ({ key, name, type }) => { assert.equal(type, 'core'); assert.equal(name, 'catalog-retail-prices'); return { get: async () => markers.get(key), set: async ({ value }) => markers.set(key, structuredClone(value)) }; },
 entityService: {
  findMany: async (uid, query) => { assert.equal(uid, 'api::catalog-product.catalog-product'); assert.equal(query.locale, 'all'); assert.equal(query.publicationState, 'preview'); assert.equal(query.filters.availability, 'in_store'); return structuredClone(records); },
  update: async (uid, id, { data }) => { assert.deepEqual(Object.keys(data), ['packages']); writes.push(id); records.find(r => r.id === id).packages = structuredClone(data.packages); },
  findOne: async (uid, id) => structuredClone(records.find(r => r.id === id)),
 },
 log: { info() {} },
};
(async () => {
 delete process.env.CATALOG_RETAIL_PRICE_IMPORT_JSON;
 await runCatalogRetailPriceImport({}); // no configured import, no DB access
 process.env.CATALOG_RETAIL_PRICE_IMPORT_JSON = JSON.stringify(input);
 await runCatalogRetailPriceImport(app);
 assert.equal(writes.length, 64);
 for (const record of records) {
  const entry = input.products.find(p => p.code === record.productCode);
  for (const price of entry.prices) {
   const saved = record.packages.find(p => p.size === price.size);
   assert.equal(saved.priceRon, price.priceRon); assert.equal(saved.pricePerKgRon, price.pricePerKgRon);
  }
  assert.ok(record.packages.some(p => p.size === 'bulk'));
  assert.ok(record.packages.some(p => p.size === 'kg_25'));
  assert.ok(!record.packages.some(p => entry.removeSizes.includes(p.size)));
  const old = initial.find(p => p.id === record.id);
  for (const field of ['publishedAt', 'image', 'name']) assert.deepEqual(record[field], old[field]);
 }
 records[0].packages[0].priceRon = '999.99';
 await runCatalogRetailPriceImport(app);
 assert.equal(writes.length, 64, 'reruns must preserve manual CMS prices');
 assert.equal(records[0].packages[0].priceRon, '999.99');
 process.env.CATALOG_RETAIL_PRICE_IMPORT_JSON = JSON.stringify({ ...input, version: input.version + '-ambiguous' });
 records.push(structuredClone(records[0]));
 await assert.rejects(() => runCatalogRetailPriceImport(app), /AMBIGUOUS_OR_MISSING/);
 assert.equal(writes.length, 64, 'ambiguous matching must abort before any write');
 console.log('PASS 32-product source validation, exact 3-decimal prices, 64 localized imports, package removal, preserved content/status, preflight ambiguity and idempotence');
})().catch(error => { console.error(error); process.exitCode = 1; });
