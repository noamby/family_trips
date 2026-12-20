import assert from 'node:assert/strict';
import test from 'node:test';
import { extractCatalogRecords } from '../src/catalog/records.js';
import { parseCatalogImport, planCatalogImportWrites, prepareCatalogImportRecords } from '../src/catalog/import.js';

test('catalog import detects JSON and still uses YAML for non-JSON files', () => {
  assert.deepEqual(parseCatalogImport(' ["Milk"] ', 'fixture.txt'), ['Milk']);
  assert.deepEqual(extractCatalogRecords(parseCatalogImport('Dairy:\n  - Milk', 'fixture.yaml')), [{name:'Milk', category:'Dairy'}]);
  assert.throws(() => parseCatalogImport('Dairy:\n  - Milk', 'fixture.JSON'), /קובץ ה-JSON אינו תקין/);
  assert.deepEqual(extractCatalogRecords(parseCatalogImport('---\n# empty', 'fixture.yaml')), []);
});

test('catalog import yields after each 250 raw records and keeps the last duplicate in first-seen order', () => {
  const raw = [{name:'Milk Powder',category:'initial'}, {name:'Cheese',category:'Dairy'}];
  while (raw.length < 500) raw.push({name:' ',category:'ignored'});
  raw.push({name:'milk  POWDER',category:'final'});
  const records = prepareCatalogImportRecords(raw);
  assert.deepEqual(records.next(), {done:false,value:undefined});
  assert.deepEqual(records.next(), {done:false,value:undefined});
  assert.deepEqual(records.next(), {done:true,value:[
    {name:'milk  POWDER',category:'final',normalizedName:'milk powder'},
    {name:'Cheese',category:'Dairy',normalizedName:'cheese'},
  ]});
});

test('catalog import retains the existing product ID and leaves new IDs to the writer', () => {
  const [milk, water] = [
    {name:'Milk',category:'Dairy',normalizedName:'milk'},
    {name:'Water',category:'',normalizedName:'water'},
  ];
  const catalog = new Map([['old',{id:'milk-old',normalizedName:'milk'}],['newer',{id:'milk-newer',normalizedName:'milk'}]]);
  assert.deepEqual(planCatalogImportWrites([milk, water], catalog.values()), {
    planned:[{existingId:'milk-newer',data:milk},{existingId:null,data:water}],
    addedCount:1, overwrittenCount:1,
  });
});
