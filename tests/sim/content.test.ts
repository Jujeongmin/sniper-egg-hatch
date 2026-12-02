import { test } from 'node:test';
import assert from 'node:assert/strict';
import { ANIMALS, GUNS, MUTATIONS, SIZES, ZONES } from '../../src/sim/content.ts';

test('8 zones x 8 animals, 12 guns', () => {
  assert.equal(ZONES.length, 8); assert.equal(ANIMALS.length, 64); assert.equal(GUNS.length, 12);
  for (const z of ZONES) assert.equal(ANIMALS.filter((a) => a.zone === z.id).length, 8);
});
test('zone rangeNeed matches spec', () => assert.deepEqual(ZONES.map((z) => z.rangeNeed), [0, 750, 3000, 12000, 50000, 200000, 800000, 3200000]));
test('zone distances are contiguous and start at 20', () => {
  assert.equal(ZONES[0]!.distFrom, 20);
  for (let i = 0; i < 7; i++) assert.equal(ZONES[i]!.distTo, ZONES[i + 1]!.distFrom);
  for (const z of ZONES) assert.ok(z.distTo > z.distFrom);
});
test('gun price and rangePerShot strictly increase, first is free', () => {
  assert.equal(GUNS[0]!.price, 0);
  for (let i = 1; i < 12; i++) {
    assert.ok(GUNS[i]!.price > GUNS[i - 1]!.price);
    assert.ok(GUNS[i]!.rangePerShot > GUNS[i - 1]!.rangePerShot);
  }
});
test('animal ids unique and every model name set', () => {
  assert.equal(new Set(ANIMALS.map((a) => a.id)).size, 64);
  for (const a of ANIMALS) assert.ok(a.model.length > 0);
});
test('rarity ladder per zone', () => {
  for (const z of ZONES) {
    const r = ANIMALS.filter((a) => a.zone === z.id).map((a) => a.rarity);
    assert.deepEqual(r, ['common', 'common', 'uncommon', 'uncommon', 'rare', 'epic', 'legendary', 'mythic']);
  }
});
test('size and mutation multipliers match spec', () => {
  assert.deepEqual(Object.values(SIZES).map((s) => s.mult), [1, 2, 5, 15]);
  assert.deepEqual(Object.values(MUTATIONS).map((m) => m.mult), [1, 1.5, 3]);
  const sw = Object.values(SIZES).reduce((a, s) => a + s.weight, 0);
  const mw = Object.values(MUTATIONS).reduce((a, m) => a + m.weight, 0);
  assert.ok(Math.abs(sw - 1) < 1e-9 && Math.abs(mw - 1) < 1e-9);
});
