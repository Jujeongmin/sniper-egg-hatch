/**
 * 유령 기지 (사용자 2026-12-03): 접속자가 적어 기지 자리가 비어 보이면, 최근에 잡은 유저들의 목장으로 빈 자리를 채움.
 * - 서버 모드: hubGhosts RPC (최근 포획 순, 나 제외, 계정 ID 없음). 로컬 모드: 가짜 목장.
 * - 1자리는 비워 둠 (진짜 유저가 들어올 자리처럼). 진짜 유저가 그 자리에 들어오면 유령은 빠짐 (release).
 * - 유령은 자기 목장 옆에 서 있다가 가끔 훈련(과녁 앞에서 쏨). HubPeers가 그대로 그림.
 */
import { HUB_MAX_PLAYERS, encodePen, type HubInfo } from '../net/shared/hub.ts';
import { HubBuffer, type HubSample } from '../net/hubBuffer';
import type { HubPeer } from '../net/HubClient';
import { ANIMALS, CHAR_IDS, GUNS, type Mutation, type Size } from '../sim/content.ts';
import { incomePerSec, maxZone } from '../sim/econ.ts';
import { newState, type PenSlot } from '../sim/state.ts';
import type { GameApp } from './GameApp';
import { layoutFor } from './layout';

interface GhostRow { nick: string; c: string; d: string; gun: number; f: number; tt: number; pw: number }

/** 유령 위치: 평소엔 목장 옆(길 쪽), 훈련 중엔 과녁 앞 자리 */
class GhostBuffer extends HubBuffer {
  private readonly seat: number;
  private readonly peer: () => HubPeer;
  constructor(seat: number, peer: () => HubPeer) { super(); this.seat = seat; this.peer = peer; }
  override sample(_t: number, out: HubSample): boolean {
    const L = layoutFor(this.seat);
    if (this.peer().info.s === 'training') {
      const d = L.dummy;
      out.x = d.x + d.dx * d.seat; out.z = d.z + d.dz * d.seat;
      out.yaw = Math.atan2(-d.dx, -d.dz);
    } else {
      const side = L.pen.x < 0 ? 1 : -1;
      out.x = L.pen.x + side * (L.pen.hx + 1.4); out.z = L.pen.z + 1.5;
      out.yaw = side > 0 ? -Math.PI / 2 : Math.PI / 2;
    }
    out.vx = 0; out.vz = 0; out.f = 0;
    return true;
  }
}

const FAKE_NICKS = ['토끼사냥꾼', 'erik55jkw', '별빛저격수', 'ELLELEpup', '하루하루', 'Urz_Beruu', '노을빛', 'maverick2061', 'pbl200902'];

export class GhostBases {
  private readonly app: GameApp;
  private readonly ghosts = new Map<number, { peer: HubPeer; nextFlip: number }>();
  private rows: GhostRow[] = [];

  constructor(app: GameApp) {
    this.app = app;
  }

  async start(): Promise<void> {
    try {
      this.rows = this.app.api.mode === 'server' ? (await this.app.api.hubGhosts()).ghosts ?? [] : this.fakeRows();
    } catch {
      this.rows = [];
    }
    this.fill();
  }

  /** 빈 자리 채우기 (1자리는 남김). 진짜 유저와 같은 닉네임은 건너뜀 */
  fill(): void {
    const app = this.app;
    const mine = app.mySeat();
    const real = new Set<number>([mine]);
    const nicks = new Set<string>();
    for (const p of app.hub?.peers.values() ?? []) { real.add(p.seat); nicks.add(p.nick); }
    const free: number[] = [];
    for (let i = 0; i < HUB_MAX_PLAYERS; i++) if (!real.has(i) && !this.ghosts.has(i)) free.push(i);
    const want = Math.max(0, free.length - 1);
    const rows = this.rows.filter((r) => !nicks.has(r.nick) && ![...this.ghosts.values()].some((g) => g.peer.nick === r.nick));
    for (let k = 0; k < want && k < rows.length; k++) {
      const seat = free[k]!, r = rows[k]!;
      const info: HubInfo = { c: r.c, gun: r.gun, pw: r.pw, s: 'hub', d: r.d, f: r.f, tt: r.tt };
      let peer!: HubPeer;
      peer = { account: `ghost:${seat}`, nick: r.nick, seat, info, brag: '', buffer: new GhostBuffer(seat, () => peer) };
      this.ghosts.set(seat, { peer, nextFlip: performance.now() + 8000 + Math.random() * 40000 });
      app.peers?.join(peer);
    }
  }

  /** 진짜 유저가 이 자리에 들어옴 → 유령 뺌 */
  release(seat: number): void {
    const g = this.ghosts.get(seat);
    if (!g) return;
    this.ghosts.delete(seat);
    this.app.peers?.leave(g.peer.account);
  }

  /** 가끔 훈련하러 가거나 돌아옴 (살아 있어 보이게) */
  update(): void {
    const now = performance.now();
    let busy = 0;
    for (const g of this.ghosts.values()) if (g.peer.info.s === 'training') busy++;
    for (const g of this.ghosts.values()) {
      if (now < g.nextFlip) continue;
      const training = g.peer.info.s !== 'training';
      // 동시에 훈련하는 유령은 2명까지 (과녁 숫자가 화면을 덮지 않게)
      if (training && busy >= 2) { g.nextFlip = now + 10000 + Math.random() * 20000; continue; }
      busy += training ? 1 : -1;
      g.peer.info = { ...g.peer.info, s: training ? 'training' : 'hub' };
      g.nextFlip = now + (training ? 15000 + Math.random() * 25000 : 25000 + Math.random() * 50000);
      this.app.peers?.change(g.peer);
    }
  }

  /** 로컬 모드: 내 진행에 맞춘 가짜 목장 */
  private fakeRows(): GhostRow[] {
    const top = Math.max(2, maxZone(this.app.state));
    const pick = <T,>(a: readonly T[]): T => a[Math.floor(Math.random() * a.length)]!;
    return FAKE_NICKS.slice(0, 7).map((nick) => {
      const n = 4 + Math.floor(Math.random() * 6);
      const pool = ANIMALS.filter((a) => a.zone <= top);
      const pen: PenSlot[] = Array.from({ length: n }, () => {
        const r = Math.random();
        const size: Size = r < 0.06 ? 'huge' : r < 0.25 ? 'big' : 'normal';
        const mutation: Mutation = Math.random() < 0.08 ? 'gold' : Math.random() < 0.15 ? 'silver' : 'none';
        return { animal: pick(pool).id, size, mutation };
      });
      const f = Math.floor(Math.random() * 4);
      const s = { ...newState(0), pen, fenceTier: f, penCap: 20 };
      return { nick, c: pick(CHAR_IDS), d: encodePen(pen), gun: Math.min(GUNS.length - 1, Math.floor(Math.random() * (top + 2))), f, tt: Math.floor(Math.random() * 4), pw: Math.round(incomePerSec(s)) };
    });
  }
}
