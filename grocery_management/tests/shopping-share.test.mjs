import assert from 'node:assert/strict';
import test from 'node:test';
import { buildShoppingListShareText } from '../src/shopping/share.js';

test('copies only unpurchased items, sorted by creation time', () => {
  const items = new Map([
    ['late', { quantity: 2, name: 'חלב', createdAt: 30 }],
    ['checked', { quantity: 3, name: 'ביצים', checked: true, createdAt: 10 }],
    ['earlier', { quantity: 1, name: 'לחם', note: 'חיטה מלאה', checked: false, createdAt: 20 }],
  ]);
  assert.equal(buildShoppingListShareText(items.values()), '1 לחם (חיטה מלאה)\n2 חלב');
  assert.deepEqual([...items.keys()], ['late', 'checked', 'earlier']);
  assert.equal(items.get('checked').checked, true);
});

test('treats missing and zero creation times as tied and preserves their order', () => {
  assert.equal(buildShoppingListShareText([
    { name: 'last', createdAt: 7 }, { name: 'first' }, { name: 'second', createdAt: 0 },
    { name: 'third', createdAt: 0 },
  ]), 'first\nsecond\nthird\nlast');
});

test('coerces numbers, folds line breaks, trims fields and omits blank notes', () => {
  assert.equal(buildShoppingListShareText([
    { quantity: 0, name: '  חלב\r\nעיזים  ', note: '   \n  ', createdAt: 1 },
    { quantity: null, name: ' לחם ', note: '  קמח\nמלא ', createdAt: 2 },
  ]), '0 חלב עיזים\nלחם (קמח מלא)');
});

test('returns empty text for an empty list or a fully purchased list', () => {
  assert.equal(buildShoppingListShareText([]), '');
  assert.equal(buildShoppingListShareText([{ checked: true, name: 'bread' }]), '');
});
