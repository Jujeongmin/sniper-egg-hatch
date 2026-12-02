import { test } from 'node:test';
import assert from 'node:assert/strict';
import { ANIMALS } from '../../src/sim/content.ts';
import { newState, normalizeState } from '../../src/sim/state.ts';

test('newState defaults', () => {
  const s = newState(5);
  assert.equal(s.coins, 0); assert.equal(s.range, 0); assert.equal(s.gun, 0);
  assert.deepEqual(s.gunsOwned, [0]); assert.equal(s.penCap, 6); assert.equal(s.pending, null); assert.equal(s.lastSeen, 5);
});
test('normalize drops unknown animal and clamps penCap', () => {
  const s = normalizeState({ v: 1, coins: 5, pen: [{ animal: 'nope', size: 'big', mutation: 'none' }], penCap: 999 }, 0);
  assert.equal(s.pen.length, 0); assert.equal(s.penCap, 20); assert.equal(s.coins, 5);
});
test('normalize keeps valid slot', () => {
  const id = ANIMALS[0]!.id;
  const s = normalizeState({ pen: [{ animal: id, size: 'big', mutation: 'gold' }] }, 0);
  assert.deepEqual(s.pen, [{ animal: id, size: 'big', mutation: 'gold' }]);
});
test('normalize garbage -> newState', () => assert.deepEqual(normalizeState('x', 7), newState(7)));
test('normalize negative coins -> 0', () => assert.equal(normalizeState({ coins: -3 }, 0).coins, 0));
test('normalize non-finite coins -> 0', () => assert.equal(normalizeState({ coins: Infinity }, 0).coins, 0));
test('normalize gun must be owned', () => assert.equal(normalizeState({ gun: 5, gunsOwned: [0] }, 0).gun, 0));
test('normalize keeps last 32 shotIds', () => {
  const ids = Array.from({ length: 40 }, (_, i) => `s${i}`);
  const s = normalizeState({ shotIds: ids }, 0);
  assert.equal(s.shotIds.length, 32); assert.equal(s.shotIds[31], 's39');
});
