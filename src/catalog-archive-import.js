'use strict';

const UID = 'api::catalog-product.catalog-product';
function fail(code) { const error = new Error(code); error.code = code; throw error; }
function parseArchiveImport(raw) {
  const input = JSON.parse(raw);
  if (!input || !/^[a-zA-Z0-9_-]{1,80}$/.test(input.version) || !Array.isArray(input.codes) || !input.codes.length || input.codes.length > 50) fail('INVALID_INPUT');
  if (new Set(input.codes).size !== input.codes.length || input.codes.some(code => typeof code !== 'string' || !/^[A-Za-z0-9._-]{1,40}$/.test(code))) fail('INVALID_CODES');
  return input;
}
async function runCatalogArchiveImport(strapi) {
  const raw = process.env.CATALOG_ARCHIVE_IMPORT_JSON;
  if (!raw) return;
  const input = parseArchiveImport(raw);
  const marker = strapi.store({ type: 'core', name: 'catalog-archive', key: input.version });
  if ((await marker.get())?.done) return;
  const records = await strapi.entityService.findMany(UID, {
    locale: 'all', publicationState: 'preview', limit: 200,
    filters: { productCode: { $in: input.codes } },
    fields: ['id', 'productCode', 'locale', 'archived', 'publishedAt'],
  });
  const targets = [];
  for (const code of input.codes) for (const locale of ['hu', 'ro']) {
    const matches = records.filter(record => record.productCode === code && record.locale === locale);
    if (matches.length !== 1) fail('AMBIGUOUS_OR_MISSING_' + code + '_' + locale);
    targets.push(matches[0]);
  }
  for (const record of targets) {
    const entry = strapi.store({ type: 'core', name: 'catalog-archive', key: input.version + '-' + record.id });
    let state = await entry.get();
    if (state?.done) continue;
    if (!state) {
      state = { archivedBefore: record.archived === true, publishedAtBefore: record.publishedAt, done: false };
      await entry.set({ value: state });
    }
    await strapi.entityService.update(UID, record.id, { data: { archived: true } });
    const saved = await strapi.entityService.findOne(UID, record.id, { fields: ['archived', 'publishedAt'] });
    if (saved.archived !== true || (saved.publishedAt ? new Date(saved.publishedAt).getTime() : null) !== (record.publishedAt ? new Date(record.publishedAt).getTime() : null)) fail('VERIFY_ARCHIVE_' + record.productCode + '_' + record.locale);
    await entry.set({ value: { ...state, done: true } });
  }
  await marker.set({ value: { done: true, codes: input.codes, records: targets.length } });
  strapi.log.info('[catalog-archive] verified ' + input.codes.join(', ') + ' archived in ' + targets.length + ' HU/RO records; content and publication state preserved.');
}
module.exports = { parseArchiveImport, runCatalogArchiveImport };
