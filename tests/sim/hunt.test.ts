import { test } from 'node:test';
import assert from 'node:assert/strict';
import { animalById, ZONES } from '../../src/sim/content.ts';
import { maxShotDistance } from '../../src/sim/econ.ts';
import { ANIMALS_PER_OLD_ZONE, ANIMALS_PER_ZONE_ON_FIELD, checkShot, FIELD_HALF_WIDTH, fieldSlot, EPOCH_MS, fieldAt, fieldAtInto, GOLD_DIE, rollCatch, rollDice, WHITE_DIE, SESSION_TTL_MS, type FieldAnimal, type RangeSession } from '../../src/sim/hunt.ts';
import { mulberry32 } from '../../src/sim/rng.ts';

test('fieldAt is deterministic', () => assert.deepEqual(fieldAt(123, 3, 45_000), fieldAt(123, 3, 45_000)));
test('fieldAt: farthest zone gets more animals, older zones fewer, all inside zone distance', () => {
  for (const t of [0, 7_000, 63_000]) {
    const f = fieldAt(9, 2, t);
    assert.equal(f.length, ANIMALS_PER_OLD_ZONE + ANIMALS_PER_ZONE_ON_FIELD);
    assert.equal(f.filter((a) => a.zone === 2).length, ANIMALS_PER_ZONE_ON_FIELD);
    for (const a of f) {
      const z = ZONES[a.zone - 1]!;
      assert.ok(a.z >= z.distFrom && a.z <= z.distTo, `${a.fid} z=${a.z}`);
      assert.equal(animalById(a.species)!.zone, a.zone);
      assert.ok(Math.abs(a.x) <= FIELD_HALF_WIDTH);
    }
  }
});
test('fieldAtInto reuses objects', () => {
  const out: FieldAnimal[] = [];
  fieldAtInto(out, 1, 2, 0);
  const first = out[0];
  fieldAtInto(out, 1, 2, 500);
  assert.equal(out[0], first);
});
test('animals move over time', () => {
  const a = fieldAt(5, 1, 1000)[0]!, b = fieldAt(5, 1, 3000)[0]!;
  assert.equal(a.fid, b.fid);
  assert.ok(a.x !== b.x || a.z !== b.z);
});
test('a slot keeps the same animal all day (same seed): no swap every leg', () => {
  const a = fieldAt(5, 3, 1000), b = fieldAt(5, 3, EPOCH_MS * 37 + 4321);
  assert.deepEqual(a.map((x) => x.fid), b.map((x) => x.fid));
  assert.deepEqual(a.map((x) => x.species), b.map((x) => x.species));
});
test('a new day (seed) can bring different animals', () => {
  const day1 = fieldAt(5, 3, 1000).map((x) => x.species).join(), day2 = fieldAt(6, 3, 1000).map((x) => x.species).join();
  assert.notEqual(day1, day2);
});
test('animals walk on without jumping when a leg ends', () => {
  for (let leg = 1; leg < 6; leg++) {
    const a = fieldAt(5, 2, leg * EPOCH_MS - 1), b = fieldAt(5, 2, leg * EPOCH_MS + 1);
    for (let i = 0; i < a.length; i++) assert.ok(Math.hypot(a[i]!.x - b[i]!.x, a[i]!.z - b[i]!.z) < 0.5, `leg ${leg} #${i}`);
  }
});
test('rollDice: luck is the product of two gold dice and one white die', () => {
  let r = 7;
  const rng = (): number => { r = (r * 16807) % 2147483647; return r / 2147483647; };
  let sum = 0;
  for (let i = 0; i < 4000; i++) {
    const { dice, luck } = rollDice(rng);
    assert.ok(GOLD_DIE.includes(dice[0]) && GOLD_DIE.includes(dice[1]) && WHITE_DIE.includes(dice[2]));
    assert.equal(luck, dice[0] * dice[1] * dice[2]);
    sum += luck;
  }
  const avg = sum / 4000;
  assert.ok(avg > 9 && avg < 15, `avg ${avg}`);
});
function goldRate(luck: number, n: number): number {
  const r = mulberry32(77);
  let g = 0;
  for (let i = 0; i < n; i++) if (rollCatch(r, 'bunny', luck).slot.mutation === 'gold') g++;
  return g / n;
}
test('rollCatch with luck 1 matches base odds roughly', () => {
  const g = goldRate(1, 20000);
  assert.ok(Math.abs(g - 0.02) < 0.005, String(g));
});
test('higher luck raises rare size/mutation rate', () => assert.ok(goldRate(36, 20000) > goldRate(1, 20000) * 3));
test('rollCatch keeps species and gives oneIn >= 1', () => {
  const r = rollCatch(mulberry32(1), 'fox', 1);
  assert.equal(r.slot.animal, 'fox');
  assert.ok(Number.isInteger(r.oneIn) && r.oneIn >= 1);
});

const T0 = 1_000_000;
const sess = (over: Partial<RangeSession> = {}): RangeSession => ({ id: 's', seed: 42, t0: T0, maxZone: 1, lastShotAt: 0, ...over });
function target(t: number): FieldAnimal { return fieldAt(42, 1, T0 + t)[0]!; }

test('checkShot accepts valid shot', () => {
  const t = 5_000, a = target(t);
  const r = checkShot(sess(), a.fid, T0 + t, T0 + t + 200, 1e9);
  assert.ok(r.ok, JSON.stringify(r));
});
test('checkShot rejects cooldown', () => {
  const t = 5_000, a = target(t);
  assert.deepEqual(checkShot(sess({ lastShotAt: T0 + t - 300 }), a.fid, T0 + t, T0 + t, 1e9), { ok: false, reason: 'cooldown' });
});
test('checkShot still accepts a visible animal when the device clock is off', () => {
  const t = 5_000, a = target(t);
  // 기기 시계가 몇 초 어긋나도 같은 20초 구간이면 잡힘
  assert.ok(checkShot(sess(), a.fid, T0 + t - 4000, T0 + t, 1e9).ok);
  assert.ok(checkShot(sess(), a.fid, T0 + t + 9000, T0 + t, 1e9).ok);
});
test('checkShot accepts an old client that sends time since entering', () => {
  const t = 5_000, a = target(t);
  assert.ok(checkShot(sess(), a.fid, t, T0 + t, 1e9).ok);
});
test('checkShot rejects out of range', () => {
  const t = 5_000;
  const far = fieldAt(42, 1, T0 + t).reduce((m, a) => (a.z > m.z ? a : m));
  assert.ok(far.z > maxShotDistance(-1), 'precondition: far animal beyond min reach');
  const r = checkShot(sess(), far.fid, T0 + t, T0 + t, -1);
  assert.deepEqual(r, { ok: false, reason: 'range' });
});
test('checkShot accepts an old client fid with a time suffix (zone-slot-epoch)', () => {
  const t = 5_000, a = target(t);
  assert.ok(checkShot(sess(), `${a.fid}-123`, T0 + t, T0 + t, 1e9).ok);
});
test('checkShot rejects an unknown slot', () => {
  assert.deepEqual(checkShot(sess(), '1-99', T0 + 5000, T0 + 5000, 1e9), { ok: false, reason: 'gone' });
});
test('checkShot rejects expired session', () => {
  const t = SESSION_TTL_MS + 10;
  assert.deepEqual(checkShot(sess(), 'x', T0 + t, T0 + t, 0), { ok: false, reason: 'session' });
});
test('checkShot rejects an animal already caught in this session', () => {
  const t = 5_000, a = target(t);
  assert.deepEqual(checkShot(sess({ killed: [a.fid] }), a.fid, T0 + t, T0 + t, 1e9), { ok: false, reason: 'gone' });
});

test('starter range reaches a good share of zone-1 animals', () => {
  let inReach = 0, total = 0;
  for (let seed = 1; seed <= 60; seed++) {
    for (const a of fieldAt(seed, 1, 5000)) { total++; if (Math.hypot(a.x, a.z) <= maxShotDistance(0)) inReach++; }
  }
  assert.ok(inReach / total >= 0.4, `only ${inReach}/${total} in reach`);
});

test('world cycle: night closes, new day = new field, golden sun forces gold half the time', async () => {
  const w = await import('../../src/sim/world.ts');
  const day = w.worldPhase(5 * w.CYCLE_MS + 1000);
  const night = w.worldPhase(5 * w.CYCLE_MS + w.DAY_MS + 1000);
  assert.equal(day.night, false);
  assert.equal(night.night, true);
  const h = await import('../../src/sim/hunt.ts');
  assert.notEqual(h.fieldSeed(5 * w.CYCLE_MS), h.fieldSeed(6 * w.CYCLE_MS));
  let r = 3;
  const rng = (): number => { r = (r * 16807) % 2147483647; return r / 2147483647; };
  let gold = 0;
  for (let i = 0; i < 4000; i++) if (h.rollCatch(rng, 'bunny', 1, true).slot.mutation === 'gold') gold++;
  assert.ok(gold / 4000 > 0.45, String(gold));
});

test('lucky snipe: every 25th catch is lucky, then resets', async () => {
  const h = await import('../../src/sim/hunt.ts');
  let left: number | undefined;
  let lucky = 0;
  for (let i = 0; i < 50; i++) { const r = h.luckyStep(left); if (r.lucky) lucky++; left = r.next; }
  assert.equal(lucky, 2);
  assert.equal(h.luckyStep(1).lucky, true);
  assert.equal(h.luckyStep(undefined).next, h.LUCKY_EVERY - 1);
});

test('frontier zone: shootable animals sit between zone start and max range (mostly near it), one teaser beyond', () => {
  const z2 = ZONES[1]!;
  const reach = z2.distFrom + (z2.distTo - z2.distFrom) * 0.5;
  let near = 0, total = 0;
  for (const t of [0, 21_000, 47_000, 90_000]) {
    const f = fieldAt(77, 2, t, reach).filter((a) => a.zone === 2);
    assert.equal(f.length, ANIMALS_PER_ZONE_ON_FIELD);
    const beyond = f.filter((a) => a.z > reach);
    assert.equal(beyond.length, 1);
    for (const a of f) if (a.z <= reach) { assert.ok(a.z <= reach * 0.97 + 1e-6); total++; if (a.z > reach - (reach - z2.distFrom) * 0.4) near++; }
  }
  assert.ok(near / total > 0.6, `near ${near}/${total}`);
});

test('dice per gun: starter rolls one white die, best gun five gold, luck is the product', async () => {
  const { GUNS } = await import('../../src/sim/content.ts');
  assert.equal(GUNS[0]!.dice, 'w');
  assert.equal(GUNS[GUNS.length - 1]!.dice, 'ggggg');
  for (let i = 1; i < GUNS.length; i++) assert.ok(GUNS[i]!.dice.length >= GUNS[i - 1]!.dice.length);
  const rng = mulberry32(7);
  for (let k = 0; k < 50; k++) {
    const one = rollDice(rng, 'w');
    assert.equal(one.dice.length, 1);
    assert.ok(WHITE_DIE.includes(one.dice[0]!));
    const five = rollDice(rng, 'ggggg');
    assert.equal(five.dice.length, 5);
    assert.equal(five.luck, five.dice.reduce((a, b) => a * b, 1));
  }
});
test('a caught slot stays empty for the rest of the day (later epochs too)', () => {
  const a = target(5_000);
  const t = 5_000 + EPOCH_MS * 3;
  const next = fieldAt(42, 1, T0 + t).find((b) => fieldSlot(b.fid) === fieldSlot(a.fid))!;
  assert.equal(next.fid, a.fid);
  assert.deepEqual(checkShot(sess({ killed: [fieldSlot(a.fid)] }), next.fid, T0 + t, T0 + t, 1e9), { ok: false, reason: 'gone' });
  assert.equal(fieldSlot('3-4-123'), '3-4');
  assert.equal(fieldSlot('3-4'), '3-4');
});

test('mythic pity: a pity zone gets one extra mythic slot that can be shot; other slots unchanged', async () => {
  const { PITY_SLOT, mythicOf } = await import('../../src/sim/hunt.ts');
  const reach = maxShotDistance(ZONES[0]!.rangeNeed + 1);
  const plain = fieldAt(77, 1, 30_000, reach);
  const withPity = fieldAt(77, 1, 30_000, reach, [1]);
  assert.equal(withPity.length, plain.length + 1);
  assert.deepEqual(withPity.filter((a) => a.fid !== `1-${PITY_SLOT}`), plain);
  const m = withPity.find((a) => a.fid === `1-${PITY_SLOT}`)!;
  assert.equal(m.species, mythicOf(1)!.id);
  assert.equal(animalById(m.species)!.rarity, 'mythic');
  assert.ok(Math.hypot(m.x, m.z) <= reach);
  const sess: RangeSession = { id: 's', seed: 77, t0: 0, maxZone: 1, reach, lastShotAt: -1e9, pity: [1] };
  const c = checkShot(sess, m.fid, 30_000, 30_000, ZONES[0]!.rangeNeed + 1);
  assert.ok(c.ok && c.animal.species === m.species);
  // 천장이 없는 세션에선 그 자리가 없음
  assert.equal(checkShot({ ...sess, pity: [] }, m.fid, 30_000, 30_000, ZONES[0]!.rangeNeed + 1).ok, false);
});
