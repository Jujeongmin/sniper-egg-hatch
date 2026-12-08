import { test } from 'node:test';
import assert from 'node:assert/strict';
import { ANIMALS, GUNS, ZONES } from '../../src/sim/content.ts';
import {
  accrue, applyTraining, BOOST_COOLDOWN_MS, buyGun, canClaimBoost, equipGun, fenceTierCost, incomePerSec, maxShotDistance, maxZone, OFFLINE_CAP_MS, penCapCost,
  newHunter, placeCatch, rebirth, rebirthMult, resolvePending, sellSlot, shotGain, slotIncome, upgradeFence, upgradePenCap, zoneUnlocked,
} from '../../src/sim/econ.ts';
import { newState, normalizeState, type GameState, type PenSlot } from '../../src/sim/state.ts';

const A = ANIMALS[0]!;
const slot = (over: Partial<PenSlot> = {}): PenSlot => ({ animal: A.id, size: 'normal', mutation: 'none', ...over });
const st = (over: Partial<GameState> = {}): GameState => ({ ...newState(0), ...over });

test('training is capped by elapsed time', () => {
  const r = applyTraining(st(), 100, 1000);
  assert.equal(r.accepted, 12);
  assert.equal(r.state.range, 12 * GUNS[0]!.rangePerShot);
});
test('training with zero/negative elapsed accepts 0', () => {
  assert.equal(applyTraining(st(), 5, 0).accepted, 0);
  assert.equal(applyTraining(st(), 5, -500).accepted, 0);
});
test('training ignores negative/non-integer clicks', () => {
  assert.equal(applyTraining(st(), -4, 5000).accepted, 0);
  assert.equal(applyTraining(st(), 2.7, 5000).accepted, 2);
});
test('zone 2 unlocks at range 1000', () => {
  assert.equal(zoneUnlocked(st({ range: 999 }), 2), false);
  assert.equal(zoneUnlocked(st({ range: 1000 }), 2), true);
  assert.equal(maxZone(st({ range: 4500 })), 3);
});
test('max shot distance grows with range inside a zone', () => {
  assert.ok(maxShotDistance(0) >= 20);
  assert.ok(maxShotDistance(700) > maxShotDistance(100));
  assert.equal(maxShotDistance(999.9) <= 150, true);
  assert.equal(maxShotDistance(1e12), 3050);
});
test('buyGun rejects when poor and when owned', () => {
  assert.deepEqual(buyGun(st({ coins: 0 }), 1), { ok: false, reason: 'coins' });
  assert.deepEqual(buyGun(st({ coins: 1e9 }), 0), { ok: false, reason: 'owned' });
  const r = buyGun(st({ coins: 1000 }), 1);
  assert.ok(r.ok && r.state.coins === 1000 - GUNS[1]!.price && r.state.gunsOwned.includes(1) && r.state.gun === 1);
});
test('equipGun requires ownership', () => {
  assert.deepEqual(equipGun(st(), 3), { ok: false, reason: 'locked' });
});
test('placeCatch goes to pending when pen and backpack are full', () => {
  const full = st({ pen: Array.from({ length: 6 }, () => slot()), backpack: Array.from({ length: 30 }, () => slot()) });
  const s = placeCatch(full, slot({ mutation: 'gold' }));
  assert.equal(s.pen.length, 6);
  assert.deepEqual(s.pending, slot({ mutation: 'gold' }));
});
test('pending sell gives slotIncome*60 coins and clears pending', () => {
  const p = slot({ size: 'big' });
  const r = resolvePending(st({ pending: p }), { kind: 'sell' });
  assert.ok(r.ok);
  if (r.ok) { assert.equal(r.state.pending, null); assert.equal(r.state.coins, slotIncome(p, 0) * 60); }
});
test('replace puts pending into index and clears pending', () => {
  const p = slot({ mutation: 'silver' });
  const r = resolvePending(st({ pen: [slot(), slot()], pending: p }), { kind: 'replace', index: 1 });
  assert.ok(r.ok);
  if (r.ok) { assert.deepEqual(r.state.pen[1], p); assert.equal(r.state.pending, null); assert.ok(r.state.coins > 0); }
});
test('resolvePending without pending fails', () => assert.deepEqual(resolvePending(st(), { kind: 'sell' }), { ok: false, reason: 'empty' }));
test('sellSlot removes slot and pays', () => {
  const r = sellSlot(st({ pen: [slot()] }), 0);
  assert.ok(r.ok && r.state.pen.length === 0 && r.state.coins === slotIncome(slot(), 0) * 60);
  assert.deepEqual(sellSlot(st(), 0), { ok: false, reason: 'empty' });
});
test('offline (load) earnings pay OFFLINE_RATE', async () => {
  const { OFFLINE_RATE } = await import('../../src/sim/econ.ts');
  const s = st({ pen: [slot()], lastSeen: 0 });
  assert.equal(OFFLINE_RATE, 0.5);
  assert.equal(accrue(s, 3600_000, OFFLINE_RATE).gained, incomePerSec(s) * 3600 * 0.5);
});
test('accrue caps at 2h and ignores clock going backwards', () => {
  const s = st({ pen: [slot()], lastSeen: 10_000 });
  assert.equal(accrue(s, 9_000).gained, 0);
  const ten = accrue(s, 10_000 + 10 * 3600_000);
  assert.equal(OFFLINE_CAP_MS, 2 * 3600_000);
  assert.equal(ten.gained, incomePerSec(s) * 7200);
  assert.equal(ten.state.lastSeen, 10_000 + 10 * 3600_000);
});
test('gold colossal slot income = base * 15 * 3', () => {
  assert.equal(slotIncome(slot({ size: 'colossal', mutation: 'gold' }), 0), A.income * 45);
});
test('fence tier multiplies income', () => assert.equal(slotIncome(slot(), 4), A.income * 2));
test('upgrades cost coins and are geometric', () => {
  assert.ok(penCapCost(7) > penCapCost(6) * 1.5);
  assert.ok(fenceTierCost(1) > fenceTierCost(0) * 1.5);
  assert.deepEqual(upgradePenCap(st()), { ok: false, reason: 'coins' });
  const r = upgradePenCap(st({ coins: penCapCost(6) }));
  assert.ok(r.ok && r.state.penCap === 7 && r.state.coins === 0);
  assert.deepEqual(upgradePenCap(st({ coins: 1e300, penCap: 20 })), { ok: false, reason: 'max' });
  const f = upgradeFence(st({ coins: fenceTierCost(0) }));
  assert.ok(f.ok && f.state.fenceTier === 1);
});
test('econ functions do not mutate input', () => {
  const s = st({ coins: 1000 });
  const before = JSON.stringify(s);
  buyGun(s, 1); applyTraining(s, 3, 1000); placeCatch(s, slot()); accrue(s, 99999);
  assert.equal(JSON.stringify(s), before);
});

test('training gain per shot is fixed (x2 boost only doubles fire rate on the client)', () => {
  const r = applyTraining(st(), 10, 1000);
  assert.equal(r.accepted, 10);
  assert.equal(r.state.range, 10 * GUNS[0]!.rangePerShot);
});
test('boost can be claimed only after its cooldown', () => {
  assert.equal(canClaimBoost(0, 100_000), true);
  assert.equal(canClaimBoost(100_000, 100_000 + BOOST_COOLDOWN_MS - 1), false);
  assert.equal(canClaimBoost(100_000, 100_000 + BOOST_COOLDOWN_MS), true);
});

test('target upgrade multiplies training gain', async () => {
  const { upgradeTarget, shotGain, targetTierCost } = await import('../../src/sim/econ.ts');
  const s0 = { ...st(), coins: targetTierCost(0) };
  const r = upgradeTarget(s0);
  assert.equal(r.ok, true);
  if (r.ok) {
    assert.equal(r.state.targetTier, 1);
    assert.equal(shotGain(r.state), shotGain(s0) * 1.5);
    assert.equal(applyTraining(r.state, 3, 1000).state.range, r.state.range + 3 * shotGain(r.state));
  }
});

test('target goes up to 20 tiers; cost grows x6 to tier 10, then x4', async () => {
  const { upgradeTarget, targetTierCost, targetMult } = await import('../../src/sim/econ.ts');
  const { TARGET_TIER_MAX } = await import('../../src/sim/state.ts');
  assert.equal(TARGET_TIER_MAX, 20);
  assert.equal(targetTierCost(9), Math.round(500 * 6 ** 9));
  assert.equal(targetTierCost(10), targetTierCost(9) * 4);
  assert.equal(targetTierCost(19), targetTierCost(18) * 4);
  assert.equal(targetMult(20), 11);
  const at19 = { ...st(), targetTier: 19, coins: targetTierCost(19) };
  const r = upgradeTarget(at19);
  assert.equal(r.ok, true);
  if (r.ok) {
    assert.equal(r.state.targetTier, 20);
    assert.equal(upgradeTarget({ ...r.state, coins: 1e30 }).ok, false);
  }
});

test('full pen sends catches to the backpack; pick up, equip, equip best, sell all', async () => {
  const e = await import('../../src/sim/econ.ts');
  const slot = (animal: string): import('../../src/sim/state.ts').PenSlot => ({ animal, size: 'normal', mutation: 'none' });
  let s: import('../../src/sim/state.ts').GameState = { ...st(), penCap: 6, pen: Array.from({ length: 6 }, () => slot('bunny')), backpack: [] };
  s = e.placeCatch(s, slot('golden_goose'));
  assert.equal(s.backpack.length, 1);
  assert.equal(s.pending, null);
  const best = e.equipBest(s);
  assert.ok(best.ok && best.state.pen.some((p) => p.animal === 'golden_goose') && best.state.backpack[0]!.animal === 'bunny');
  const up = e.pickUp(s, 0);
  assert.ok(up.ok && up.state.pen.length === 5 && up.state.backpack.length === 2);
  if (up.ok) { const eq = e.equipFromBackpack(up.state, 0); assert.ok(eq.ok && eq.state.pen.length === 6); }
  const all = e.sellAllBackpack(s);
  assert.ok(all.ok && all.state.backpack.length === 0 && all.state.coins > s.coins);
});

test('swapBagPen swaps a carried bag animal with a pen animal in place', async () => {
  const e = await import('../../src/sim/econ.ts');
  const s: GameState = { ...st(), penCap: 2, pen: [slot({ animal: 'bunny' }), slot({ animal: 'fox' })], backpack: [slot({ animal: 'tiger' })] };
  const r = e.swapBagPen(s, 0, 1);
  assert.ok(r.ok);
  if (r.ok) {
    assert.deepEqual(r.state.pen.map((p) => p.animal), ['bunny', 'tiger']);
    assert.deepEqual(r.state.backpack.map((p) => p.animal), ['fox']);
  }
  assert.deepEqual(e.swapBagPen(s, 1, 0), { ok: false, reason: 'empty' });
  assert.deepEqual(e.swapBagPen(s, 0, 5), { ok: false, reason: 'empty' });
});

test('zone completion reward: needs all 8, adds income bonus once', async () => {
  const e = await import('../../src/sim/econ.ts');
  const c = await import('../../src/sim/content.ts');
  const s0 = st();
  assert.equal(e.claimZone(s0, 1).ok, false);
  const dex: Record<string, number> = {};
  for (const a of c.ANIMALS.filter((x) => x.zone === 1)) dex[a.id] = 1;
  const s1 = { ...s0, dex, pen: [{ animal: 'bunny', size: 'normal' as const, mutation: 'none' as const }] };
  const r = e.claimZone(s1, 1);
  assert.ok(r.ok);
  if (r.ok) {
    assert.equal(r.state.trail, 1);
    assert.ok(Math.abs(e.incomePerSec(r.state) - e.incomePerSec(s1) * 1.02) < 1e-9);
    assert.equal(e.claimZone(r.state, 1).ok, false);
  }
});

test('rebirth: opens at zone 5, resets progress, keeps dex and rewards, +100% (+20% per farther zone)', () => {
  const z5 = ZONES[4]!.rangeNeed;
  const last = ZONES[ZONES.length - 1]!.rangeNeed;
  assert.deepEqual(rebirth(st({ range: z5 - 1 })), { ok: false, reason: 'locked' });
  assert.deepEqual(rebirth(st({ range: z5, pending: slot() })), { ok: false, reason: 'full' });
  const before = st({ range: z5, coins: 5e9, gun: 3, gunsOwned: [0, 1, 2, 3], pen: [slot()], backpack: [slot()], penCap: 9, fenceTier: 4, targetTier: 5, dex: { [A.id]: 1 }, zoneClaims: 3, trail: 2, char: 'pink' });
  const r = rebirth(before);
  assert.ok(r.ok);
  const s = r.state;
  assert.equal(s.rebirths, 1);
  assert.deepEqual([s.range, s.coins, s.gun, s.gunsOwned, s.pen, s.backpack, s.penCap, s.fenceTier, s.targetTier], [0, 0, 0, [0], [], [], 6, 0, 0]);
  assert.deepEqual([s.dex, s.zoneClaims, s.trail, s.char], [{ [A.id]: 1 }, 3, 2, 'pink']);
  assert.equal(rebirthMult(s), 2);
  assert.equal(shotGain(s), GUNS[0]!.rangePerShot * 2);
  assert.equal(incomePerSec({ ...s, pen: [slot()] }), incomePerSec({ ...s, pen: [slot()], rebirthBonus: 0 }) * 2);
  // 마지막 지역(10)에서 하면 +100% + 5지역 x 20% = +200%
  const far = rebirth(st({ range: last }));
  assert.ok(far.ok && Math.abs(rebirthMult(far.state) - 3) < 1e-9);
  // 옛 세이브: 환생 2회 = x2.0 그대로 (rebirthBonus 없음 -> 횟수 x 0.5)
  assert.equal(normalizeState({ rebirths: 2 }, 0).rebirthBonus, 1);
});

test('new hunter until the first catch (range open at night until then)', () => {
  assert.equal(newHunter(st()), true);
  assert.equal(newHunter(st({ pen: [slot()], dex: { [A.id]: 1 } })), false);
  assert.equal(newHunter(st({ pending: slot() })), false);
});
