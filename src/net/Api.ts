import type { AdBook } from '../sim/ads.ts';
import type { QuestBook } from '../sim/quests.ts';
import { lang } from '../i18n/i18n';
/**
 * 서버 RPC 타입 래퍼. Verse8 서버에 붙으면 NetClient, 아니면 같은 서버 코드를 브라우저에서 (LocalServer).
 * 응답 state는 normalizeState로 한 번 더 통과.
 */
import type { PenSlot, GameState } from '../sim/state.ts';
import { normalizeState } from '../sim/state.ts';
import { NetClient } from './NetClient';
import { installLocalRuntime } from './LocalServer';

export type ShootOk = { ok: true; slot: PenSlot; oneIn: number; luck: number; dice?: number[]; kinds?: string; distance: number; lucky?: boolean; luckyLeft?: number; state: GameState };
export type Fail = { ok: false; reason: string; state?: GameState };
export interface SessionInfo { id: string; seed: number; t0: number; maxZone: number; /** 입장 때 최대 사거리 (옛 서버면 없음) */ reach?: number; /** 오늘 이미 잡아서 비어 있는 자리 (fieldSlot) */ killed?: string[]; /** 신화 천장이 찬 지역 (그 지역에 신화가 한 마리 더) */ pity?: number[] }
export type StateReply = { ok: boolean; reason?: string; state: GameState };
export type PendingAction = { kind: 'replace'; index: number } | { kind: 'sell' };

type Caller = (name: string, args: unknown[]) => Promise<unknown>;

export class Api {
  mode: 'server' | 'local' = 'local';
  /** 게임 서버 연결 하나 (저장 RPC와 허브가 같이 씀) */
  readonly net = new NetClient();
  /** 서버 시각 − 내 시각 (ms, load 때 잼) */
  clockOffset = 0;
  private caller: Caller | null = null;

  /** 내 계정 (로컬 모드는 LocalServer와 같은 'local') */
  get account(): string { return this.mode === 'server' ? this.net.account : 'local'; }

  async init(): Promise<void> {
    const net = this.net;
    // 개발 서버에서 ?local 이면 서버 대신 브라우저 안 로컬 서버 (새 서버 코드를 푸시 전에 확인할 때)
    const forceLocal = import.meta.env.DEV && new URLSearchParams(location.search).has('local');
    if (net.hasVerse && !forceLocal) {
      // 배포판: 연결 실패해도 로컬 모드로 몰래 떨어지지 않음 (저장이 따로 놀고 치트 방지가 없어짐) → 부르는 쪽이 재연결 화면
      if (!(await net.connect().catch(() => false))) {
        // 개발 서버(로컬 미리보기)에서만 로컬 모드로 계속 (배포판은 재연결 화면)
        if (!import.meta.env.DEV) throw new Error('offline');
        return this.useLocal();
      }
      this.mode = 'server';
      this.caller = (name, args) => net.call(name, args);
      return;
    }
    return this.useLocal();
  }

  private async useLocal(): Promise<void> {
    installLocalRuntime();
    const { Server } = await import('../../server/src/server.ts');
    const srv = new Server() as unknown as Record<string, (...a: unknown[]) => Promise<unknown>>;
    this.mode = 'local';
    this.caller = (name, args) => srv[name]!(...args);
  }

  private async call<T>(name: string, ...args: unknown[]): Promise<T> {
    if (!this.caller) throw new Error('Api.init() 전');
    let r: T & { state?: unknown };
    try {
      r = (await this.caller(name, args)) as T & { state?: unknown };
    } catch (e) {
      // 서버에 아직 없는 함수 (코드는 올렸지만 Verse8 서버가 새 버전으로 안 바뀜) → 알아볼 수 있게
      const msg = e instanceof Error ? e.message : String(e);
      if (/nots*found|unknown function|no such/i.test(msg)) { console.warn('server function missing:', name); window.dispatchEvent(new CustomEvent('server-outdated', { detail: name })); }
      throw e;
    }
    if (r && typeof r === 'object' && 'state' in r && r.state !== undefined) r.state = normalizeState(r.state, Date.now() + this.clockOffset);
    return r;
  }

  async load(): Promise<{ state: GameState; now: number; offlineGained: number; luckyLeft?: number }> {
    const sent = Date.now();
    const r = await this.call<{ state: GameState; now: number; offlineGained: number; luckyLeft?: number }>('load');
    this.clockOffset = r.now - (sent + Date.now()) / 2;
    return r;
  }
  /** 서버 시각 차이 다시 재기 (낮·밤이 모든 유저에게 같게: 오래 켜 둔 기기 시계가 조금씩 어긋나는 것) */
  async resyncClock(): Promise<void> {
    if (this.mode !== 'server') return;
    const sent = Date.now();
    const r = await this.call<{ now: number }>('freeInfo');
    if (typeof r.now === 'number') this.clockOffset = r.now - (sent + Date.now()) / 2;
  }
  claimBoost() { return this.call<{ ok: boolean; boostUntil: number; state: GameState }>('claimBoost'); }
  train(clicks: number) { return this.call<{ ok: boolean; state: GameState; accepted: number }>('train', clicks); }
  rangeEnter() { return this.call<{ ok: true; session: SessionInfo } | Fail>('rangeEnter'); }
  shoot(shotId: string, fid: string, t: number) { return this.call<ShootOk | Fail>('shoot', shotId, fid, t); }
  buyGun(i: number) { return this.call<StateReply>('buyGun', i); }
  equipGun(i: number) { return this.call<StateReply>('equipGun', i); }
  upgradePen() { return this.call<StateReply>('upgradePen'); }
  claimZone(zone: number) { return this.call<StateReply>('claimZone', zone); }
  setTrail(zone: number) { return this.call<StateReply>('setTrail', zone); }
  upgradeTarget() { return this.call<StateReply>('upgradeTarget'); }
  rebirth() { return this.call<StateReply>('rebirth'); }
  upgradeFence() { return this.call<StateReply>('upgradeFence'); }
  sell(index: number) { return this.call<StateReply>('sell', index); }
  pickUp(index: number) { return this.call<StateReply>('pickUp', index); }
  equip(index: number) { return this.call<StateReply>('equip', index); }
  swapBag(bagIndex: number, penIndex: number) { return this.call<StateReply>('swapBag', bagIndex, penIndex); }
  equipBest() { return this.call<StateReply>('equipBest'); }
  sellBag(index: number) { return this.call<StateReply>('sellBag', index); }
  sellAllBag() { return this.call<StateReply>('sellAllBag'); }
  resolvePending(action: PendingAction) { return this.call<StateReply>('resolvePending', action); }
  hubGhosts() { return this.call<{ ok: boolean; ghosts?: Array<{ nick: string; c: string; d: string; gun: number; f: number; tt: number; pw: number }> }>('hubGhosts'); }
  rankTop() { return this.call<{ caught: Array<{ nick: string; v: number }>; best: Array<{ nick: string; v: number }>; income: Array<{ nick: string; v: number }> }>('rankTop'); }
  nickGet() { return this.call<{ ok: boolean; nick: string | null }>('nickGet', lang); }
  nickSet(nick: string) { return this.call<{ ok: boolean; nick?: string; reason?: string; retryMs?: number }>('nickSet', nick); }
  setChar(id: string) { return this.call<StateReply>('setChar', id); }
  adClaim(placement: string, requestId: string) { return this.call<{ ok: boolean; reason?: string; waitMs?: number; state?: GameState }>('adClaim', placement, requestId); }
  questInfo() { return this.call<{ ok: true; now: number; quests: QuestBook; luckEgg: number }>('questInfo'); }
  questReroll(i: number) { return this.call<{ ok: boolean; state?: GameState; quests?: QuestBook }>('questReroll', i); }
  questClaim(tier: number) { return this.call<{ ok: boolean; state?: GameState; quests?: QuestBook; luckEgg?: number }>('questClaim', tier); }
  freeInfo() { return this.call<{ ok: true; now: number; next: number }>('freeInfo'); }
  claimFree() { return this.call<{ ok: boolean; coins?: number; next: number; state?: GameState }>('claimFree'); }
  adInfo() { return this.call<{ ok: true; now: number; ads: AdBook | null }>('adInfo'); }
}
