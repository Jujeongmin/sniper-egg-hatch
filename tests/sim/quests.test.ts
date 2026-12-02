import { test } from 'node:test';
import assert from 'node:assert/strict';
import { claimQuestTier, newQuestBook, progressQuests, questBookFor, questsDone, rerollQuest } from '../../src/sim/quests.ts';
import { newState } from '../../src/sim/state.ts';

const NOW = 1_800_000_000_000;

test('three quests per day, same for the same account and day', () => {
  const a = newQuestBook('acc', NOW, 2);
  assert.equal(a.list.length, 3);
  assert.deepEqual(newQuestBook('acc', NOW + 1000, 2), a);
  assert.notDeepEqual(questBookFor(a, 'acc', NOW + 86_400_000, 2).day, a.day);
});

test('catches advance matching quests and tiers unlock in order', () => {
  let b = newQuestBook('acc', NOW, 1);
  const sp = b.list[2]!.species!;
  for (let i = 0; i < 10; i++) b = progressQuests(b, { animal: sp, size: 'big', mutation: 'silver' });
  assert.equal(questsDone(b), 3);
  const s = newState(NOW);
  assert.equal(claimQuestTier(newQuestBook('acc', NOW, 1), 1, s), null);
  const c1 = claimQuestTier(b, 1, s)!;
  assert.ok(c1.state.coins >= 1000);
  assert.equal(claimQuestTier(c1.book, 1, c1.state), null);
  const c3 = claimQuestTier(c1.book, 3, c1.state)!;
  assert.equal(c3.luckEgg, true);
});

test('free reroll once per quest', () => {
  const b = newQuestBook('acc', NOW, 3);
  const r = rerollQuest(b, 0, 'acc', 3)!;
  assert.equal(r.list[0]!.rerolled, true);
  assert.equal(rerollQuest(r, 0, 'acc', 3), null);
});
