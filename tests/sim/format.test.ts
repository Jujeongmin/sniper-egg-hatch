import { test } from 'node:test';
import assert from 'node:assert/strict';
import { formatMult, formatNum, formatPct } from '../../src/sim/format.ts';

test('formatNum', () => {
  assert.equal(formatNum(0), '0');
  assert.equal(formatNum(999), '999');
  assert.equal(formatNum(12.7), '12');
  assert.equal(formatNum(1234), '1.23K');
  assert.equal(formatNum(45_600_000), '45.6M');
  assert.equal(formatNum(7.8e9), '7.80B');
  assert.equal(formatNum(1.5e12), '1.50T');
  assert.equal(formatNum(2e15), '2.00aa');
  assert.equal(formatNum(3e18), '3.00ab');
  assert.equal(formatNum(1e15 * 1000 ** 26), '1.00ba');
  assert.equal(formatNum(Infinity), '∞');
  assert.equal(formatNum(NaN), '0');
  assert.equal(formatNum(-5), '0');
});

test('formatMult keeps small decimals', () => {
  assert.equal(formatMult(2.5), '2.5');
  assert.equal(formatMult(1.15), '1.15');
  assert.equal(formatMult(15.625), '15.6');
  assert.equal(formatMult(3), '3');
  assert.equal(formatMult(2500), '2.50K');
});

test('formatPct: 1/n as a percent, 2 significant digits under 1%', () => {
  assert.equal(formatPct(1), '100');
  assert.equal(formatPct(3), '33');
  assert.equal(formatPct(20), '5');
  assert.equal(formatPct(40), '2.5');
  assert.equal(formatPct(4000), '0.025');
  assert.equal(formatPct(15000), '0.0067');
  assert.equal(formatPct(2e9), '0.00000005');
});
