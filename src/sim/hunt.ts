/**
 * 사격장 시뮬레이션 (클라이언트·서버 공유, 스펙 6.9).
 * 동물 위치 = (세션 시드, 경과 ms)의 결정적 함수 → 서버가 발사 시각의 동물 위치를 다시 계산해 거리·사거리를 검증.
 */
import { ANIMALS, MUTATIONS, MUTATION_IDS, SIZES, SIZE_IDS, ZONES, animalById, type AnimalDef, type Mutation, type Size } from './content.ts';
import { maxShotDistance } from './econ.ts';
import { hashSeed, mulberry32 } from './rng.ts';
import { worldPhase } from './world.ts';
import type { PenSlot } from './state.ts';

export interface RangeSession { id: string; seed: number; t0: number; maxZone: number; /** 입장 때 최대 사거리(m): 가장 먼 지역 동물을 이 근처에 모음 */ reach?: number; lastShotAt: number; /** 신화 천장이 찬 지역 (입장 때 정함): 그 지역에 신화가 한 마리 더 나옴 (자리 PITY_SLOT) */ pity?: number[]; /** 잡은 자리 (fieldSlot). 같은 날(시드)이면 다음 입장에도 이어지고, 밤이 지나 시드가 바뀌면 다시 채워짐 */ killed?: string[] }

/** 지역마다 동물 수: 가장 먼(지금 넓히는) 지역은 많이, 지나온 지역은 적게.
 * 참고작 스코프처럼 동물이 드문드문 보이게 (예전엔 모든 지역 7마리 → 지역 10개면 70마리가 협곡에 몰림, 2026-12-02) */
export const ANIMALS_PER_ZONE_ON_FIELD = 5;
export const ANIMALS_PER_OLD_ZONE = 3;
export function fieldCount(zone: number, maxZone: number): number {
  return zone >= Math.min(maxZone, ZONES.length) ? ANIMALS_PER_ZONE_ON_FIELD : ANIMALS_PER_OLD_ZONE;
}
export const SHOT_COOLDOWN_MS = 700;
export const SHOT_T_SLACK_MS = 1500;
/**
 * 신화 천장 (사용자 2026-12-08 "신화 확률이 너무 낮아 도감을 못 채움"): 한 지역에서 신화 없이 PITY_CATCHES마리 잡으면
 * 다음 입장 때 그 지역에 신화가 한 마리 더 나옴 (자리 번호 PITY_SLOT). 잡으면 다시 0부터. 셈은 서버 저장(지역별).
 */
export const PITY_CATCHES = 100;
export const PITY_SLOT = 99;
/** 지역의 신화 종 */
export function mythicOf(zone: number): AnimalDef | undefined {
  return ANIMALS.find((a) => a.zone === zone && a.rarity === 'mythic');
}
export const SESSION_TTL_MS = 10 * 60_000;
/** 동물 한 걸음 구간 (다음 지점까지 걷고 쉼). 개체는 바뀌지 않음: 자리마다 낮 동안 같은 동물, 밤이 지나 시드가 바뀌면 새로
 * (사용자 2026-12-04 "낮에는 계속 똑같다가 밤되면 바뀌어야지". 예전엔 20초마다 새 개체) */
export const EPOCH_MS = 20_000;
/** 협곡 반폭(m) */
/** 사격 구역 반폭 (m): 참고작처럼 넓게 */
export const FIELD_HALF_WIDTH = 16;

/** 사격장 동물 배치 시드: 낮마다 하나 (참고작: 밤이 지나면 동물이 새로 나옴), 모든 사람 같음 */
export function fieldSeed(now: number): number {
  return hashSeed('field', worldPhase(now).period);
}
/** 내 사격장 배치: 유저마다 다름 (사용자 2026-12-03 "몬스터는 각자 보는 게 다 다르게"). 목장(울타리) 동물은 서버 공유 그대로 */
export function playerFieldSeed(now: number, account: string): number {
  return hashSeed(fieldSeed(now), account);
}

/**
 * 동물 자리 번호 (지역-자리). fid = 지역-자리 (옛 클라는 지역-자리-epoch). 잡은 자리는 그날(시드) 밤이 지날 때까지 비워 둠 (사용자 2026-12-03 "밤까지 비워").
 * 이미 자리 번호인 문자열을 넣어도 같은 값.
 */
export function fieldSlot(fid: string): string {
  const i = fid.indexOf('-'), j = fid.indexOf('-', i + 1);
  return j < 0 ? fid : fid.slice(0, j);
}

export interface FieldAnimal { fid: string; zone: number; species: string; x: number; z: number; heading: number; moving: boolean }

const zoneAnimals: AnimalDef[][] = ZONES.map((z) => ANIMALS.filter((a) => a.zone === z.id));
const zoneWeight: number[] = zoneAnimals.map((list) => list.reduce((s, a) => s + a.weight, 0));

function pickSpecies(zone: number, r: number): AnimalDef {
  const list = zoneAnimals[zone - 1]!;
  let x = r * zoneWeight[zone - 1]!;
  for (const a of list) { x -= a.weight; if (x < 0) return a; }
  return list[list.length - 1]!;
}

/** out을 재사용해 채움 (매 프레임 호출용, 메모리 체크리스트). 반환 = 개수 */
/**
 * 가장 먼 지역은 유저가 최대 사거리 근처를 노리게 (사용자 2026-12-02): 동물을 지역 시작 ~ 최대 사거리 사이, 최대 사거리 쪽에 몰아서 둠.
 * 최대 사거리 너머엔 1마리만 (못 쏨, "더 키우면 잡는다"). reach를 모르면(옛 세션) 지역 전체에 퍼짐.
 */
export const FIELD_TEASERS = 1;
export function fieldAtInto(out: FieldAnimal[], seed: number, maxZone: number, tMs: number, reach = Infinity, pity?: readonly number[]): number {
  let n = 0;
  for (let zi = 0; zi < Math.min(maxZone, ZONES.length); zi++) {
    const zd = ZONES[zi]!;
    const pad = (zd.distTo - zd.distFrom) * 0.05;
    const zMin = zd.distFrom + pad;
    const zSpan = zd.distTo - zd.distFrom - pad * 2;
    const count = fieldCount(zd.id, maxZone);
    const frontier = zd.id >= Math.min(maxZone, ZONES.length);
    // 가장 먼 지역에서 사거리가 지역 끝에 못 미치면: 쏠 수 있는 구간(시작 ~ 사거리의 97%)과 너머(사거리 + 15m ~ 지역 끝)
    const cut = frontier && Number.isFinite(reach) && reach * 0.97 < zMin + zSpan - 20 ? Math.max(zMin + 5, reach * 0.97) : 0;
    const extra = pity?.includes(zd.id) ? 1 : 0;
    for (let kk = 0; kk < count + extra; kk++) {
      // 천장 신화는 맨 끝 자리(PITY_SLOT), 쏠 수 있는 구간 안
      const pityHere = kk >= count;
      const k = pityHere ? PITY_SLOT : kk;
      // 종·속도는 자리마다 하루 고정 (구간 번호 안 씀)
      const base = hashSeed(seed, zd.id, k);
      const r = mulberry32(base);
      // 자리마다 구간 시작을 엇갈리게 (플레이 피드백 2026-12-08 "모두 동시에 걷고 멈춰서 이질감")
      const tk = tMs + (base % 997) / 997 * EPOCH_MS;
      const leg = Math.floor(tk / EPOCH_MS);
      const local = (tk - leg * EPOCH_MS) / 1000;
      const spRoll = pickSpecies(zd.id, r());
      const sp = pityHere ? mythicOf(zd.id) ?? spRoll : spRoll;
      const speed = 1.5 + r() * 2.5;
      let lo = zMin, span = zSpan, nearFar = false;
      if (cut > 0) {
        if (!pityHere && k >= count - FIELD_TEASERS) { lo = Math.min(cut / 0.97 + 15, zMin + zSpan - 1); span = Math.max(1, zMin + zSpan - lo); }
        else { lo = zMin; span = cut - zMin; nearFar = true; }
      }
      // 집 자리: 보통은 지역 앞쪽에 더 많이 (r²: 처음 사거리로도 잡을 동물이 보이게), 최대 사거리 구간은 사거리 쪽에 몰림 (1 - r³)
      const hv = r();
      const hx = (r() * 2 - 1) * FIELD_HALF_WIDTH * 0.8;
      const hz = lo + (nearFar ? 1 - hv * hv * hv : hv * hv) * span;
      // 구간마다 집 근처 지점 하나: 지점 leg → leg+1로 걷고 남은 시간은 쉼 (구간이 바뀌어도 이어서 걸음, 순간이동 없음)
      waypoint(base, leg, hx, hz, lo, span, _p1);
      waypoint(base, leg + 1, hx, hz, lo, span, _p2);
      const x1 = _p1[0]!, z1 = _p1[1]!, x2 = _p2[0]!, z2 = _p2[1]!;
      const len = Math.hypot(x2 - x1, z2 - z1);
      // 걷는 시간: 속도대로, 단 구간의 80% 안에 도착 (먼 지점이면 빨리 걸음)
      const walk = Math.max(0.001, Math.min(len / speed, (EPOCH_MS / 1000) * 0.8));
      const moving = local < walk;
      const u = moving ? local / walk : 1;
      const a = out[n] ?? (out[n] = { fid: '', zone: 0, species: '', x: 0, z: 0, heading: 0, moving: false });
      a.fid = `${zd.id}-${k}`;
      a.zone = zd.id;
      a.species = sp.id;
      a.x = x1 + (x2 - x1) * u;
      a.z = z1 + (z2 - z1) * u;
      a.heading = Math.atan2(x2 - x1, z2 - z1);
      a.moving = moving;
      n++;
    }
  }
  out.length = n;
  return n;
}

const _p1: number[] = [0, 0], _p2: number[] = [0, 0];
/** 동물이 집에서 돌아다니는 반경 (m) */
const WANDER = 12;
/** 자리(base)의 i번째 지점: 집(hx, hz) 둘레 WANDER m 안, 협곡 폭·지역 구간 안 (결정적, 배열 재사용) */
function waypoint(base: number, i: number, hx: number, hz: number, lo: number, span: number, out: number[]): void {
  const r = mulberry32(hashSeed(base, i));
  out[0] = Math.max(-FIELD_HALF_WIDTH, Math.min(FIELD_HALF_WIDTH, hx + (r() * 2 - 1) * WANDER));
  out[1] = Math.max(lo, Math.min(lo + span, hz + (r() * 2 - 1) * WANDER));
}

export function fieldAt(seed: number, maxZone: number, tMs: number, reach = Infinity, pity?: readonly number[]): FieldAnimal[] {
  const out: FieldAnimal[] = [];
  fieldAtInto(out, seed, maxZone, tMs, reach, pity);
  return out;
}

/**
 * 행운 주사위 (참고작: 쏘면 금 주사위 둘 + 흰 주사위 하나를 굴려 나온 배율을 곱한 값이 행운).
 * 행운이 클수록 큰 크기·금/무지개 변이가 잘 나옴 (rollCatch). 거리는 행운이 아니라 어느 지역 동물을 맞히는지만 정함.
 * 기댓값 ≈ 2.67 × 2.67 × 1.67 ≈ x12, 최대 x75.
 */
export const GOLD_DIE: readonly number[] = [1, 2, 2, 3, 3, 5];
export const WHITE_DIE: readonly number[] = [1, 1, 1, 2, 2, 3];
/**
 * LUCKY SNIPE (참고작 오른쪽 위 "LUCKY SNIPE ⊙14"): 잡을 때마다 하나씩 줄고, 0이 되는 포획은 행운 x25 (확정 큰 행운), 다시 25부터.
 */
export const LUCKY_EVERY = 25;
export const LUCKY_MULT = 25;
export function luckyStep(left: number | undefined): { lucky: boolean; next: number } {
  const l = Number.isInteger(left) && (left as number) > 0 ? (left as number) : LUCKY_EVERY;
  return l <= 1 ? { lucky: true, next: LUCKY_EVERY } : { lucky: false, next: l - 1 };
}

export function rollDice(rng: () => number, kinds = 'ggw'): { dice: number[]; luck: number } {
  const dice: number[] = [];
  let luck = 1;
  for (const k of kinds) {
    const d = k === 'w' ? WHITE_DIE : GOLD_DIE;
    const v = d[Math.min(d.length - 1, Math.floor(rng() * d.length))]!;
    dice.push(v);
    luck *= v;
  }
  return { dice, luck };
}

function pickWeighted<K extends string>(ids: readonly K[], table: Record<K, { weight: number }>, luck: number, r: number): K {
  const boost = Math.sqrt(Math.max(1, luck));
  let total = 0;
  for (let i = 0; i < ids.length; i++) total += table[ids[i]!].weight * (i === 0 ? 1 : boost);
  let x = r * total;
  for (let i = 0; i < ids.length; i++) {
    x -= table[ids[i]!].weight * (i === 0 ? 1 : boost);
    if (x < 0) return ids[i]!;
  }
  return ids[ids.length - 1]!;
}

/** 맞힌 종의 크기·변이 뽑기. oneIn = 1 / (지역 안 종 확률 × 크기 기본 확률 × 변이 기본 확률) */
/** golden = 황금 태양 이벤트: 잡은 동물 절반은 최소 금 (참고작 "Half of all catches are at least Gold") */
export function rollCatch(rng: () => number, species: string, luck: number, golden = false): { slot: PenSlot; oneIn: number } {
  const a = animalById(species);
  if (!a) throw new Error(`unknown species ${species}`);
  const size: Size = pickWeighted(SIZE_IDS, SIZES, luck, rng());
  let mutation: Mutation = pickWeighted(MUTATION_IDS, MUTATIONS, luck, rng());
  if (golden && rng() < 0.5 && MUTATION_IDS.indexOf(mutation) < MUTATION_IDS.indexOf('gold')) mutation = 'gold';
  const p = (a.weight / zoneWeight[a.zone - 1]!) * SIZES[size].weight * MUTATIONS[mutation].weight;
  return { slot: { animal: species, size, mutation }, oneIn: Math.max(1, Math.round(1 / p)) };
}

export type ShotCheck = { ok: true; animal: FieldAnimal; distance: number } | { ok: false; reason: 'session' | 'cooldown' | 'time' | 'gone' | 'range' };

export function checkShot(sess: RangeSession, fid: string, tClient: number, nowServer: number, range: number): ShotCheck {
  const elapsed = nowServer - sess.t0;
  if (elapsed < 0 || elapsed > SESSION_TTL_MS || !Number.isFinite(tClient)) return { ok: false, reason: 'session' };
  if (nowServer - sess.lastShotAt < SHOT_COOLDOWN_MS) return { ok: false, reason: 'cooldown' };
  // 화면에 보인 동물이면 잡히게, 시계 차이로 거절하지 않음 (사용자 2026-12-03 "총알은 나가는데 안 죽는다"):
  // tClient = 서버 절대 시각(ms). 옛 클라(입장 후 경과 시간)도 받아 줌. 기기 시계가 많이 어긋났으면 서버 시각으로 판정.
  let t = tClient < 1e12 ? sess.t0 + tClient : tClient;
  if (Math.abs(nowServer - t) > SHOT_T_SLACK_MS) t = nowServer;
  // 자리로 찾음 (개체는 하루 고정. 옛 클라가 보낸 지역-자리-epoch도 같은 자리)
  const slot = fieldSlot(fid);
  const animal = fieldAt(sess.seed, sess.maxZone, t, sess.reach ?? Infinity, sess.pity).find((a) => a.fid === slot);
  if (!animal || sess.killed?.some((f) => fieldSlot(f) === fieldSlot(fid))) return { ok: false, reason: 'gone' };
  const distance = Math.hypot(animal.x, animal.z);
  // 판정 시각이 조금 달라 동물이 움직였을 수 있어 3% 여유 (클라는 사거리 98% 안만 고름)
  if (distance > maxShotDistance(range) * 1.03) return { ok: false, reason: 'range' };
  return { ok: true, animal, distance };
}
