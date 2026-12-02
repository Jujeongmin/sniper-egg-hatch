import { test } from 'node:test';
import assert from 'node:assert/strict';
import { animalById, ZONES } from '../../src/sim/content.ts';
import { maxShotDistance } from '../../src/sim/econ.ts';
import { checkShot, EPOCH_MS, fieldAt, fieldAtInto, luckMult, rollCatch, SESSION_TTL_MS, type FieldAnimal, type RangeSession } from '../../src/sim/hunt.ts';
import { mulberry32 } from '../../src/sim/rng.ts';

test('fieldAt is deterministic', () => assert.deepEqual(fieldAt(123, 3, 45_000), fieldAt(123, 3, 45_000)));
test('fieldAt spawns 4 per unlocked zone inside zone distance', () => {
  for (const t of [0, 7_000, 63_000]) {
    const f = fieldAt(9, 2, t);
    assert.equal(f.length, 8);
    for (const a of f) {
      const z = ZONES[a.zone - 1]!;
      assert.ok(a.z >= z.distFrom && a.z <= z.distTo, `${a.fid} z=${a.z}`);
      assert.equal(animalById(a.species)!.zone, a.zone);
      assert.ok(Math.abs(a.x) <= 12);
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
test('new epoch brings new fids', () => assert.notEqual(fieldAt(5, 1, 0)[0]!.fid, fieldAt(5, 1, EPOCH_MS)[0]!.fid));
test('luckMult grows with distance', () => {
  assert.equal(luckMult(20), 1);
  assert.ok(luckMult(1420) >= 30);
  let prev = 0;
  for (let d = 20; d <= 1300; d += 10) { const l = luckMult(d); assert.ok(l >= prev); prev = l; }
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
function target(t: number): FieldAnimal { return fieldAt(42, 1, t)[0]!; }

test('checkShot accepts valid shot', () => {
  const t = 5_000, a = target(t);
  const r = checkShot(sess(), a.fid, t, T0 + t + 200, 1e9);
  assert.ok(r.ok, JSON.stringify(r));
});
test('checkShot rejects cooldown', () => {
  const t = 5_000, a = target(t);
  assert.deepEqual(checkShot(sess({ lastShotAt: T0 + t - 300 }), a.fid, t, T0 + t, 1e9), { ok: false, reason: 'cooldown' });
});
test('checkShot rejects time skew > 1500ms', () => {
  const t = 5_000, a = target(t);
  assert.deepEqual(checkShot(sess(), a.fid, t, T0 + t + 1600, 1e9), { ok: false, reason: 'time' });
});
test('checkShot rejects out of range', () => {
  const t = 5_000;
  const far = fieldAt(42, 1, t).reduce((m, a) => (a.z > m.z ? a : m));
  assert.ok(far.z > maxShotDistance(-1), 'precondition: far animal beyond min reach');
  const r = checkShot(sess(), far.fid, t, T0 + t, -1);
  assert.deepEqual(r, { ok: false, reason: 'range' });
});
test('checkShot rejects animal from another epoch', () => {
  const old = fieldAt(42, 1, 1000)[0]!;
  const t = EPOCH_MS + 1000;
  assert.deepEqual(checkShot(sess(), old.fid, t, T0 + t, 1e9), { ok: false, reason: 'gone' });
});
test('checkShot rejects expired session', () => {
  const t = SESSION_TTL_MS + 10;
  assert.deepEqual(checkShot(sess(), 'x', t, T0 + t, 0), { ok: false, reason: 'session' });
});
test('checkShot rejects an animal already caught in this session', () => {
  const t = 5_000, a = target(t);
  assert.deepEqual(checkShot(sess({ killed: [a.fid] }), a.fid, t, T0 + t, 1e9), { ok: false, reason: 'gone' });
});
