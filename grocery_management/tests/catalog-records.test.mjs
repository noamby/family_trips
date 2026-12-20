import assert from 'node:assert/strict';
import test from 'node:test';
import { extractCatalogRecords } from '../src/catalog/records.js';
import { cleanDisplayText, normalizeProductName } from '../src/grocery-text.js';

test('normalizes spaces and case without conflating distinct names', () => {
  assert.equal(cleanDisplayText('  Green\tTea \n '), 'Green Tea');
  assert.equal(normalizeProductName('  Green\tTea \n '), 'green tea');
  assert.equal(normalizeProductName(' עגבנייה '), 'עגבנייה');
  assert.notEqual(normalizeProductName('עגבנייה'), normalizeProductName('עגבניות'));
  assert.equal(cleanDisplayText(0), '');
  assert.equal(normalizeProductName(null), '');
});

test('accepts flat arrays and ignores blank or unsupported entries', () => {
  assert.deepEqual(extractCatalogRecords([
    '  חלב ', { name: ' תפוחים ', category: ' פרי  טרי ' }, { product: 'כורכום', group: 'תבלינים' },
    { title: 'לחם' }, { מוצר: ' לימון ', קטגוריה: ' ללא  קטגוריה ' }, {}, ' ', null, 7,
  ]), [
    { name: 'חלב', category: '' }, { name: 'תפוחים', category: 'פרי טרי' },
    { name: 'כורכום', category: 'תבלינים' }, { name: 'לחם', category: '' }, { name: 'לימון', category: '' },
  ]);
});

test('accepts each supported wrapper using its original precedence', () => {
  for (const key of ['products', 'items', 'catalog', 'מוצרים']) {
    assert.deepEqual(extractCatalogRecords({ [key]: [{ שם: 'בצל' }] }), [{ name: 'בצל', category: '' }]);
  }
  assert.deepEqual(extractCatalogRecords({ products: [], items: ['Ignored'] }), []);
});

test('handles grouped values and name-to-category maps without changing their order', () => {
  assert.deepEqual(extractCatalogRecords({
    ירקות: ['בצל', { name: ' כרישה ' }, { שם: ' סלק ', קטגוריה: ' שורשים ' },
      { product: 'קישוא', category: ' ירוקים ' }, { מוצר: 'גזר' }, false, {}],
    לחם: ' מאפים ', bad: 4,
  }), [
    { name: 'בצל', category: 'ירקות' }, { name: 'כרישה', category: 'ירקות' },
    { name: 'סלק', category: 'שורשים' }, { name: 'קישוא', category: 'ירוקים' },
    { name: 'גזר', category: 'ירקות' }, { name: 'לחם', category: 'מאפים' },
  ]);
  assert.deepEqual(extractCatalogRecords(undefined), []);
  assert.deepEqual(extractCatalogRecords('not a list'), []);
});
