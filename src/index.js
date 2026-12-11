'use strict';

const { runCatalogEditorSetup } = require('./catalog-editor-setup');
const { runCatalogRetailPriceImport } = require('./catalog-retail-price-import');
const { runCatalogArchiveImport } = require('./catalog-archive-import');

module.exports = {
  register() {},
  async bootstrap({ strapi }) {
    try {
      await runCatalogEditorSetup(strapi);
    } catch (error) {
      // An optional editor-layout failure must not prevent the existing CMS
      // and its public API from starting. Editors can configure the new views
      // manually; no content, credentials or permissions are modified here.
      strapi.log.error('[catalog-editor] optional layout setup failed; existing CMS startup continues. Configure the new catalog views manually before editing.');
    }
    try {
      await runCatalogRetailPriceImport(strapi);
    } catch (error) {
      // A rejected optional price import must not take the existing CMS down.
      strapi.log.error('[catalog-retail-prices] import failed: ' + (error.code || 'UNEXPECTED') + '; prices were not fully imported. Existing CMS startup continues.');
    }
    try {
      await runCatalogArchiveImport(strapi);
    } catch (error) {
      strapi.log.error('[catalog-archive] import failed: ' + (error.code || 'UNEXPECTED') + '; existing CMS startup continues.');
    }
  },
};
