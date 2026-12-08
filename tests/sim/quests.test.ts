import { test } from 'node:test';
import assert from 'node:assert/strict';
import { claimQuestTier, newQuestBook, progressQuests, questBookFor, questsDone, rerollCost, rerollQuest } from '../../src/sim/quests.ts';
import { newState } from '../../src/sim/state.ts';
import { incomePerSec } from '../../src/sim/econ.ts';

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

test('reroll: first free, then income-minute cost doubling', () => {
  const st = { ...newState(NOW), coins: 1_000_000 };
  const b = newQuestBook('acc', NOW, 3);
  assert.equal(rerollCost(b, st), 0);
  const r1 = rerollQuest(b, 0, 'acc', 3, st)!;
  assert.equal(r1.state.coins, st.coins);
  assert.equal(r1.book.rerolls, 1);
  const c1 = rerollCost(r1.book, st);
  assert.equal(c1, Math.max(100, Math.round(incomePerSec(st) * 60)));
  const r2 = rerollQuest(r1.book, 0, 'acc', 3, st)!;
  assert.equal(r2.state.coins, st.coins - c1);
  assert.equal(rerollCost(r2.book, st), c1 * 2);
  // 돈 모자람
  assert.equal(rerollQuest(r2.book, 1, 'acc', 3, { ...st, coins: 0 }), null);
  // 다음 날 새 책 = 다시 무료
  assert.equal(rerollCost(questBookFor(r2.book, 'acc', NOW + 86_400_000, 3), st), 0);
});
