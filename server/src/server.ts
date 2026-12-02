/**
 * 동물 저격왕 서버 (스펙 6.9: 서버 권위 상태).
 * 모든 변경은 RPC로: $lock(save:<계정>) 안에서 읽기 → 순수 규칙(src/sim) → 저장. 클라이언트가 보낸 상태는 받지 않음.
 */
import { CHAR_IDS, GUNS } from '../../src/sim/content.ts';
import {
  accrue, applyTraining, BOOST_MS, buyGun, canClaimBoost, equipGun, maxZone, placeCatch, resolvePending, sellSlot, upgradeFence, upgradePenCap,
  type EconResult,
} from '../../src/sim/econ.ts';
import { checkShot, luckMult, rollCatch, type RangeSession } from '../../src/sim/hunt.ts';
import { hashSeed, mulberry32 } from '../../src/sim/rng.ts';
import { MUTATION_IDS, SIZE_IDS } from '../../src/sim/content.ts';
import { newState, normalizeState, SHOT_IDS_MAX, type GameState, type PenSlot } from '../../src/sim/state.ts';

type Fail = { ok: false; reason: string; state?: GameState };
type ShootOk = { ok: true; slot: PenSlot; oneIn: number; luck: number; distance: number; state: GameState };
interface Stored {
  save?: unknown;
  trainAt?: number;
  sess?: RangeSession;
  lastShot?: { shotId: string; result: Omit<ShootOk, 'state'> };
  /** 마지막 발사 시각: 계정 단위 (사격장에 다시 들어가도 쿨다운 유지) */
  lastShotAt?: number;
  /** 훈련 x2: 마지막으로 받은 시각, 끝나는 시각 */
  boostAt?: number;
  boostUntil?: number;
}

/** 훈련 한 번에 인정하는 최대 경과 시간 (클라이언트는 1초마다 보냄) */
const TRAIN_WINDOW_MS = 3000;

const isStr = (v: unknown, max = 64): v is string => typeof v === 'string' && v.length > 0 && v.length <= max;
const isNum = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);
const isIdx = (v: unknown): v is number => Number.isInteger(v) && (v as number) >= 0 && (v as number) < 64;

async function readMine(now: number): Promise<{ st: Stored; state: GameState }> {
  const st = ((await $global.getMyState()) || {}) as Stored;
  const state = st.save ? normalizeState(st.save, now) : newState(now);
  return { st, state };
}

/** 계정 잠금 안에서: 읽고 → 수익 정산 → fn → 저장 */
async function withState<T>(fn: (s: GameState, st: Stored, now: number) => { out: T; save?: GameState; extra?: Partial<Stored> }): Promise<T> {
  const account = $sender.account;
  return $lock(`save:${account}`, async () => {
    const now = Date.now();
    const { st, state } = await readMine(now);
    const accrued = accrue(state, now).state;
    const { out, save, extra } = fn(accrued, st, now);
    // 거부된 호출은 저장하지 않음 (연타 때 저장소를 매번 쓰지 않게). 수익 정산은 다음 저장 때 같은 lastSeen 기준으로 다시 계산됨
    if (save === undefined && extra === undefined) return out;
    const next = save ?? accrued;
    await $global.updateMyState({ save: next, ...(extra ?? {}) });
    return out;
  });
}

function econ(r: EconResult, s: GameState): { out: { ok: boolean; reason?: string; state: GameState }; save?: GameState } {
  return r.ok ? { out: { ok: true, state: r.state }, save: r.state } : { out: { ok: false, reason: r.reason, state: s } };
}

export class Server {
  async load(): Promise<{ state: GameState; now: number; offlineGained: number }> {
    const account = $sender.account;
    return $lock(`save:${account}`, async () => {
      const now = Date.now();
      const { state } = await readMine(now);
      const { state: next, gained } = accrue(state, now);
      await $global.updateMyState({ save: next });
      return { state: next, now, offlineGained: gained };
    });
  }

  async train(clicks: unknown): Promise<{ ok: boolean; state: GameState; accepted: number }> {
    const n = isNum(clicks) ? clicks : 0;
    return withState((s, st, now) => {
      // 쉬는 동안 훈련 시간이 쌓이지 않게: 마지막 훈련 뒤 최대 TRAIN_WINDOW_MS까지만 인정
      const elapsed = typeof st.trainAt === 'number' ? Math.min(now - st.trainAt, TRAIN_WINDOW_MS) : 1000;
      const r = applyTraining(s, n, elapsed, typeof st.boostUntil === 'number' && now < st.boostUntil);
      return { out: { ok: true, state: r.state, accepted: r.accepted }, save: r.state, extra: { trainAt: now } };
    });
  }

  async claimBoost(): Promise<{ ok: boolean; boostUntil: number; state: GameState }> {
    return withState<{ ok: boolean; boostUntil: number; state: GameState }>((s, st, now) => {
      if (!canClaimBoost(st.boostAt ?? 0, now)) return { out: { ok: false, boostUntil: st.boostUntil ?? 0, state: s } };
      const until = now + BOOST_MS;
      return { out: { ok: true, boostUntil: until, state: s }, extra: { boostAt: now, boostUntil: until } };
    });
  }

  async rangeEnter(): Promise<{ ok: true; session: { id: string; seed: number; t0: number; maxZone: number } } | Fail> {
    return withState<{ ok: true; session: { id: string; seed: number; t0: number; maxZone: number } } | Fail>((s, st, now) => {
      if (s.pending) return { out: { ok: false, reason: 'pending', state: s } };
      const id = `${$sender.account}:${now}`;
      const sess: RangeSession = { id, seed: hashSeed($sender.account, now, Math.random()), t0: now, maxZone: maxZone(s), lastShotAt: st.lastShotAt ?? 0 };
      return { out: { ok: true, session: { id, seed: sess.seed, t0: sess.t0, maxZone: sess.maxZone } }, extra: { sess } };
    });
  }

  async shoot(shotId: unknown, fid: unknown, t: unknown): Promise<ShootOk | Fail> {
    if (!isStr(shotId) || !isStr(fid) || !isNum(t)) return { ok: false, reason: 'bad' };
    return withState<ShootOk | Fail>((s, st, now) => {
      if (st.lastShot?.shotId === shotId) return { out: { ...st.lastShot.result, state: s } };
      if (s.shotIds.includes(shotId)) return { out: { ok: false, reason: 'dup', state: s } };
      const sess = st.sess;
      if (!sess) return { out: { ok: false, reason: 'session', state: s } };
      if (s.pending) return { out: { ok: false, reason: 'pending', state: s } };
      const c = checkShot(sess, fid, t, now, s.range);
      if (!c.ok) return { out: { ok: false, reason: c.reason, state: s } };
      const luck = luckMult(c.distance);
      const roll = rollCatch(mulberry32(hashSeed(sess.seed, shotId, now)), c.animal.species, luck);
      let next = placeCatch(s, roll.slot);
      const bit = 1 << (SIZE_IDS.indexOf(roll.slot.size) * 3 + MUTATION_IDS.indexOf(roll.slot.mutation));
      next = { ...next, dex: { ...next.dex, [roll.slot.animal]: (next.dex[roll.slot.animal] ?? 0) | bit }, shotIds: [...next.shotIds, shotId].slice(-SHOT_IDS_MAX) };
      const result = { ok: true as const, slot: roll.slot, oneIn: roll.oneIn, luck, distance: c.distance };
      return { out: { ...result, state: next }, save: next, extra: { lastShotAt: now, sess: { ...sess, lastShotAt: now, killed: [...(sess.killed ?? []), fid].slice(-64) }, lastShot: { shotId, result } } };
    });
  }

  async buyGun(i: unknown) {
    if (!isIdx(i) || i >= GUNS.length) return { ok: false, reason: 'bad' };
    return withState((s) => econ(buyGun(s, i), s));
  }

  async equipGun(i: unknown) {
    if (!isIdx(i)) return { ok: false, reason: 'bad' };
    return withState((s) => econ(equipGun(s, i), s));
  }

  async upgradePen() {
    return withState((s) => econ(upgradePenCap(s), s));
  }

  async upgradeFence() {
    return withState((s) => econ(upgradeFence(s), s));
  }

  async sell(index: unknown) {
    if (!isIdx(index)) return { ok: false, reason: 'bad' };
    return withState((s) => econ(sellSlot(s, index), s));
  }

  async resolvePending(action: unknown) {
    const a = action as { kind?: unknown; index?: unknown } | null;
    if (!a || (a.kind !== 'sell' && !(a.kind === 'replace' && isIdx(a.index)))) return { ok: false, reason: 'bad' };
    const act = a.kind === 'sell' ? { kind: 'sell' as const } : { kind: 'replace' as const, index: a.index as number };
    return withState((s) => econ(resolvePending(s, act), s));
  }

  async setChar(id: unknown) {
    if (!isStr(id) || !(CHAR_IDS as readonly string[]).includes(id)) return { ok: false, reason: 'bad' };
    return withState((s) => {
      const next = { ...s, char: id };
      return { out: { ok: true, state: next }, save: next };
    });
  }
}
