'use strict';
const assert = require('node:assert/strict');
const { parseArchiveImport, runCatalogArchiveImport } = require('../src/catalog-archive-import');
assert.throws(() => parseArchiveImport('{"version":"x","codes":["X","X"]}'), /INVALID_CODES/);
assert.throws(() => parseArchiveImport('{"version":"x","codes":[]}'), /INVALID_INPUT/);
const records = [
 { id: 1, productCode: 'TEST', locale: 'hu', archived: false, publishedAt: new Date('2026-01-01'), name: 'Preserve HU', image: [1,2] },
 { id: 2, productCode: 'TEST', locale: 'ro', archived: false, publishedAt: null, name: 'Preserve RO', image: [3] },
 { id: 3, productCode: 'OTHER', locale: 'hu', archived: false, publishedAt: null },
];
const initial = structuredClone(records), markers = new Map(), writes = [];
const app = {
 store: ({ type, name, key }) => { assert.equal(type,'core');assert.equal(name,'catalog-archive');return { get:async()=>markers.get(key),set:async({value})=>markers.set(key,structuredClone(value)) }; },
 entityService: {
  findMany:async(uid,params)=>{assert.equal(uid,'api::catalog-product.catalog-product');assert.equal(params.locale,'all');return structuredClone(records);},
  update:async(uid,id,{data})=>{assert.deepEqual(Object.keys(data),['archived']);assert.equal(data.archived,true);writes.push(id);Object.assign(records.find(r=>r.id===id),data);},
  findOne:async(uid,id)=>{const copy=structuredClone(records.find(r=>r.id===id));if(copy.publishedAt)copy.publishedAt=copy.publishedAt.toISOString();return copy;},
 },
 log:{info(){}},
};
(async()=>{
 delete process.env.CATALOG_ARCHIVE_IMPORT_JSON;await runCatalogArchiveImport({});
 process.env.CATALOG_ARCHIVE_IMPORT_JSON='{"version":"test-v1","codes":["TEST"]}';
 await runCatalogArchiveImport(app);
 assert.deepEqual(writes,[1,2]);assert.equal(records[0].archived,true);assert.equal(records[1].archived,true);assert.equal(records[2].archived,false);
 for(let i=0;i<records.length;i++){const copy={...records[i],archived:initial[i].archived};assert.deepEqual(copy,initial[i]);}
 records[0].archived=false;await runCatalogArchiveImport(app);assert.deepEqual(writes,[1,2]);assert.equal(records[0].archived,false,'manual reactivation survives restart');
 process.env.CATALOG_ARCHIVE_IMPORT_JSON='{"version":"test-v2","codes":["TEST"]}';records.push({...records[0],id:4});
 await assert.rejects(()=>runCatalogArchiveImport(app),/AMBIGUOUS_OR_MISSING/);assert.deepEqual(writes,[1,2]);
 console.log('PASS archive only target HU/RO, preserve media/content/publication, no deletion, default-off, ambiguity preflight, idempotence and manual reactivation');
})().catch(error=>{console.error(error);process.exitCode=1;});

