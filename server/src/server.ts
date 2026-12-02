/**
 * Dazepop Hunt 서버 (스펙 6.9: 서버 권위 상태).
 * 모든 변경은 RPC로: $lock(save:<계정>) 안에서 읽기 → 순수 규칙(src/sim) → 저장. 클라이언트가 보낸 상태는 받지 않음.
 */
import { CHAR_IDS, GUNS } from '../../src/sim/content.ts';
import {
  accrue, applyTraining, buyGun, equipGun, maxZone, placeCatch, resolvePending, sellSlot, upgradeFence, upgradePenCap,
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
}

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
      const elapsed = typeof st.trainAt === 'number' ? now - st.trainAt : 1000;
      const r = applyTraining(s, n, elapsed);
      return { out: { ok: true, state: r.state, accepted: r.accepted }, save: r.state, extra: { trainAt: now } };
    });
  }

  async rangeEnter(): Promise<{ ok: true; session: { id: string; seed: number; t0: number; maxZone: number } } | Fail> {
    return withState<{ ok: true; session: { id: string; seed: number; t0: number; maxZone: number } } | Fail>((s, _st, now) => {
      if (s.pending) return { out: { ok: false, reason: 'pending', state: s } };
      const id = `${$sender.account}:${now}`;
      const sess: RangeSession = { id, seed: hashSeed($sender.account, now, Math.random()), t0: now, maxZone: maxZone(s), lastShotAt: 0 };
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
      return { out: { ...result, state: next }, save: next, extra: { sess: { ...sess, lastShotAt: now, killed: [...(sess.killed ?? []), fid].slice(-64) }, lastShot: { shotId, result } } };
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
