import assert from 'node:assert/strict';
import test from 'node:test';
import { parseSimpleYaml } from '../src/catalog/yaml.js';

test('supports the documented object list under a products key', () => {
  assert.deepEqual(parseSimpleYaml(`---\r\n# Catalog\r\nproducts:\r\n  - name: 'לחם'\r\n    category: 'מאפים'\r\n  -\r\n    name: חלב\r\n    category: מוצרי חלב\r\n`), [
    { name: 'לחם', category: 'מאפים' },
    { name: 'חלב', category: 'מוצרי חלב' },
  ]);
});

test('reads category-to-items mappings and quotes around category keys', () => {
  assert.deepEqual(parseSimpleYaml(`'ירקות':\n  - 'עגבנייה'\n  - מלפפון\nמאפים:\n  - לחם\n`), {
    ירקות: ['עגבנייה', 'מלפפון'], מאפים: ['לחם'],
  });
});

test('preserves an explicit category and fills an omitted one from the enclosing key', () => {
  assert.deepEqual(parseSimpleYaml(`ירקות:\n  - name: גזר\n  - קטגוריה: אחר\n    שם: פלפל\n`), [
    { name: 'גזר', category: 'ירקות' },
    { קטגוריה: 'אחר', שם: 'פלפל' },
  ]);
});

test('keeps scalar, inline object, and category-map ordering', () => {
  assert.deepEqual(parseSimpleYaml(`מוצרים:\n  - חלב\n  - {name: לחם,category: מאפים,ignored}\nגבינה: מוצרי חלב\nירקות:\n  - גזר\n`), [
    'חלב', { name: 'לחם', category: 'מאפים' },
    { name: 'גבינה', category: 'מוצרי חלב' }, { name: 'גזר', category: 'ירקות' },
  ]);
});

test('ignores empty files and lines without supported data', () => {
  assert.deepEqual(parseSimpleYaml(undefined), []);
  assert.deepEqual(parseSimpleYaml(`---\n# Comment\nunstructured line\n-\n`), []);
});
