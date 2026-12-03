import { test } from 'node:test';
import assert from 'node:assert/strict';
import { GUNS, ZONES } from '../../src/sim/content.ts';
import { newHunter } from '../../src/sim/econ.ts';
import { nextGoal } from '../../src/sim/goals.ts';
import { newState, type GameState } from '../../src/sim/state.ts';

const st = (over: Partial<GameState> = {}): GameState => ({ ...newState(0), ...over });
const caught = { dex: { bunny: 1 }, pen: [{ animal: 'bunny', size: 'normal' as const, mutation: 'none' as const }] };

test('new hunter until the first catch', () => {
  assert.equal(newHunter(st()), true);
  assert.equal(newHunter(st(caught)), false);
  assert.equal(nextGoal(st())!.kind, 'firstCatch');
});
test('goal: affordable purchase first, else closest progress', () => {
  assert.equal(nextGoal(st({ ...caught, coins: GUNS[1]!.price }))!.kind, 'gun');
  const g = nextGoal(st({ ...caught, range: ZONES[1]!.rangeNeed - 1 }))!;
  assert.equal(g.kind, 'zone');
  assert.equal(g.arg, ZONES[1]!.key);
});
test('goal: rebirth once the last zone is open', () => {
  assert.equal(nextGoal(st({ ...caught, range: ZONES[ZONES.length - 1]!.rangeNeed }))!.kind, 'rebirth');
});
