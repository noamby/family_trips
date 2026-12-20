import assert from 'node:assert/strict';
import test from 'node:test';
import { stepQuantityValue } from '../src/shopping/quantity.js';

test('starts an empty quantity at one on either button', () => {
  assert.equal(stepQuantityValue('  ', 1), '1');
  assert.equal(stepQuantityValue(null, -1), '1');
});

test('steps quantities, preserving the suffix and its spacing', () => {
  assert.equal(stepQuantityValue(2, -1), '1');
  assert.equal(stepQuantityValue(' 2  ק"ג  ', 1), '3  ק"ג');
  assert.equal(stepQuantityValue('2kg', -1), '1kg');
});

test('rounds decimal steps to two places and never goes below one', () => {
  assert.equal(stepQuantityValue('1.235 ק"ג', 1), '2.24 ק"ג');
  assert.equal(stepQuantityValue('2.25 ליטר', -1), '1.25 ליטר');
  assert.equal(stepQuantityValue('1', -1), '1');
  assert.equal(stepQuantityValue('1.5 ק"ג', -1), '1 ק"ג');
});

test('adds a numeric prefix to a quantity composed solely of text', () => {
  assert.equal(stepQuantityValue('  שקית גדולה ', 1), '2 שקית גדולה');
  assert.equal(stepQuantityValue('שקית', -1), '1 שקית');
});
