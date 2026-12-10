'use strict';

const UID = 'api::catalog-product.catalog-product';
const sizes = new Set(['kg_1', 'kg_5', 'kg_20', 'kg_25']);
function fail(code) { const error = new Error(code); error.code = code; throw error; }
function parseImport(raw) {
  const input = JSON.parse(raw);
  if (!input || !/^[a-zA-Z0-9_-]{1,80}$/.test(input.version) || !Array.isArray(input.products) || input.products.length < 1 || input.products.length > 200) fail('INVALID_INPUT');
  const codes = new Set();
  for (const product of input.products) {
    if (typeof product.code !== 'string' || !/^[A-Za-z0-9._-]{1,40}$/.test(product.code) || codes.has(product.code)) fail('INVALID_CODE');
    codes.add(product.code);
    if (!Array.isArray(product.prices) || product.prices.length < 1 || product.prices.length > 4 || !Array.isArray(product.removeSizes)) fail('INVALID_PACKAGES');
    const seen = new Set();
    for (const price of product.prices) {
      if (!sizes.has(price.size) || seen.has(price.size)) fail('INVALID_PRICE_SIZE');
      seen.add(price.size);
      if (!/^\d+(?:\.\d{1,2})?$/.test(String(price.priceRon)) || !(Number(price.priceRon) > 0) || Number(price.priceRon) > 999999) fail('INVALID_PRICE');
      if (!/^\d+(?:\.\d{1,3})?$/.test(String(price.pricePerKgRon)) || !(Number(price.pricePerKgRon) > 0) || Number(price.pricePerKgRon) > 999999) fail('INVALID_UNIT_PRICE');
      const kg = Number(price.size.slice(3));
      if (Math.abs(Number(price.priceRon) / kg - Number(price.pricePerKgRon)) > 0.00501) fail('INCONSISTENT_UNIT_PRICE');
    }
    if (product.removeSizes.some(size => !sizes.has(size) || seen.has(size)) || new Set(product.removeSizes).size !== product.removeSizes.length) fail('INVALID_REMOVALS');
  }
  return input;
}
function mergePackages(current, entry) {
  const next = current.filter(pkg => !entry.removeSizes.includes(pkg.size)).map(pkg => ({ ...pkg }));
  for (const price of entry.prices) {
    const found = next.find(pkg => pkg.size === price.size);
    if (found) Object.assign(found, price);
    else next.push({ ...price });
  }
  return next;
}
async function runCatalogRetailPriceImport(strapi) {
  const raw = process.env.CATALOG_RETAIL_PRICE_IMPORT_JSON;
  if (!raw) return;
  const input = parseImport(raw);
  const marker = strapi.store({ type: 'core', name: 'catalog-retail-prices', key: input.version });
  if ((await marker.get())?.done) return;
  const products = await strapi.entityService.findMany(UID, {
    locale: 'all', publicationState: 'preview', limit: 500,
    filters: { productCode: { $in: input.products.map(product => product.code) }, availability: 'in_store' },
    populate: { packages: true },
  });
  const targets = [];
  // Validate all matches before touching any package or price.
  for (const entry of input.products) for (const locale of ['hu', 'ro']) {
    const matches = products.filter(product => product.productCode === entry.code && product.locale === locale && product.availability === 'in_store');
    if (matches.length !== 1) fail('AMBIGUOUS_OR_MISSING_' + entry.code + '_' + locale);
    const product = matches[0];
    const packageSizes = (product.packages || []).map(pkg => pkg.size);
    if (new Set(packageSizes).size !== packageSizes.length) fail('DUPLICATE_PACKAGE_' + entry.code + '_' + locale);
    targets.push({ entry, product });
  }
  let updated = 0;
  for (const { entry, product } of targets) {
    const record = strapi.store({ type: 'core', name: 'catalog-retail-prices', key: input.version + '-' + product.id });
    let state = await record.get();
    if (state?.done) continue;
    if (!state) {
      state = { before: product.packages || [], done: false };
      await record.set({ value: state });
    }
    const packages = mergePackages(product.packages || [], entry);
    await strapi.entityService.update(UID, product.id, { data: { packages } });
    const saved = await strapi.entityService.findOne(UID, product.id, { populate: { packages: true } });
    for (const price of entry.prices) {
      const actual = saved.packages.find(pkg => pkg.size === price.size);
      if (!actual || Number(actual.priceRon) !== Number(price.priceRon) || Number(actual.pricePerKgRon) !== Number(price.pricePerKgRon)) fail('VERIFY_PRICE_' + entry.code + '_' + product.locale);
    }
    if (saved.packages.some(pkg => entry.removeSizes.includes(pkg.size))) fail('VERIFY_REMOVAL_' + entry.code + '_' + product.locale);
    await record.set({ value: { ...state, done: true } });
    updated++;
  }
  await marker.set({ value: { done: true, products: input.products.length, records: targets.length } });
  strapi.log.info('[catalog-retail-prices] verified ' + input.products.length + ' products / ' + targets.length + ' HU/RO records; updated ' + updated + '. Future CMS edits are preserved.');
}
module.exports = { parseImport, mergePackages, runCatalogRetailPriceImport };
