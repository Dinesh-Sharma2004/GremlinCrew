import test from 'node:test';
import assert from 'node:assert/strict';
import { matches } from '../src/precision.mjs';

test('accepts negative half-gamma rounding', () => {
  assert.equal(matches(-3.544907701810479, -3.544907701811032), true);
});

test('rejects sign and near-zero mismatches', () => {
  assert.equal(matches(3.544907701810479, -3.544907701811032), false);
  assert.equal(matches(0, 1e-20), false);
  assert.equal(matches(1.000000000000001, 1), false);
});
