import { test } from 'node:test';
import assert from 'node:assert/strict';
import { hashSeed, mulberry32 } from '../../src/sim/rng.ts';

test('mulberry32 is deterministic', () => {
  const a = mulberry32(42), b = mulberry32(42);
  for (let i = 0; i < 5; i++) assert.equal(a(), b());
});
test('mulberry32 stays in [0,1)', () => {
  const r = mulberry32(7);
  for (let i = 0; i < 1000; i++) { const v = r(); assert.ok(v >= 0 && v < 1); }
});
test('hashSeed differs by part', () => assert.notEqual(hashSeed('s', 1), hashSeed('s', 2)));
test('hashSeed is uint32', () => { const h = hashSeed('abc', 99); assert.ok(Number.isInteger(h) && h >= 0 && h <= 0xffffffff); });
