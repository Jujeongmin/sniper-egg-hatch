import { lang } from '../i18n/i18n';
/**
 * 기지 허브 세션 (Dazepop Rush LobbyHub를 줄여 옮김, three.js 모름):
 * 방 찾기 → 입장 → 구독 → 인사(자리 받음) → 위치(6회/초)·정보(바뀔 때, 0.5초 간격) 보내기 → 끊기면 다시 (2·4·8·15·30초).
 * 로컬 모드(서버 없음)면 아무것도 안 함 → 혼자 게임 그대로.
 */
import { HubBuffer } from './hubBuffer';
import type { NetClient } from './NetClient';
import { HUB_TIMING, sanitizeHubPacket, type HubInfo, type HubPacket, type HubUserState } from './shared/hub.ts';

export interface HubPeer {
  account: string;
  nick: string;
  seat: number;
  info: HubInfo;
  /** 마지막으로 본 자랑 (같은 자랑을 두 번 띄우지 않게) */
  brag: string;
  buffer: HubBuffer;
}

export interface HubEvents {
  onJoin(p: HubPeer): void;
  onChange(p: HubPeer): void;
  onLeave(account: string): void;
  /** 누군가(나 포함) 희귀 포획 자랑 */
  onBrag(nick: string, brag: string, mine: boolean): void;
  /** 내 자리 배정 (처음·재입장) */
  onSeat(seat: number): void;
}

const RETRY = [2000, 4000, 8000, 15000, 30000];
const INFO_MS = 500;

export class HubClient {
  readonly peers = new Map<string, HubPeer>();
  seat = -1;
  online = false;
  private readonly net: NetClient;
  private readonly ev: HubEvents;
  private info: HubInfo;
  private sentInfo: Partial<HubInfo> = {};
  private infoAt = 0;
  private seq = 0;
  private lastSend = 0;
  private lastPkt: HubPacket | null = null;
  private retry = 0;
  private stopped = false;
  private myBrag = '';
  private entering = false;

  constructor(net: NetClient, info: HubInfo, ev: HubEvents) {
    this.net = net;
    this.info = { ...info };
    this.ev = ev;
    net.listeners.add({ onDisconnect: () => this.lost(), onRoomDisconnect: () => this.lost() });
    window.addEventListener('pagehide', () => this.net.fire('hubBye'));
  }

  /** 입장 시도 (실패하면 뒤에서 다시). 자리를 받으면 true */
  async start(): Promise<boolean> {
    if (this.entering || this.stopped) return false;
    this.entering = true;
    try {
      const f = await this.net.call<{ ok: boolean; roomId?: string; reason?: string }>('hubFind', [1]);
      if (!f.ok || !f.roomId) throw new Error(f.reason ?? 'find');
      await this.net.joinRoom(f.roomId);
      this.net.subscribeUsers((states) => this.apply(states as Array<{ account: string } & HubUserState>));
      const h = await this.net.call<{ ok: boolean; seat?: number; reason?: string }>('hubHello', [this.info, lang]);
      if (!h.ok || h.seat === undefined) throw new Error(h.reason ?? 'hello');
      this.seat = h.seat;
      this.online = true;
      this.retry = 0;
      this.sentInfo = { ...this.info };
      this.ev.onSeat(h.seat);
      return true;
    } catch {
      this.online = false;
      this.net.leaveRoom();
      const wait = RETRY[Math.min(this.retry++, RETRY.length - 1)]!;
      setTimeout(() => void this.start(), wait);
      return false;
    } finally {
      this.entering = false;
    }
  }

  private lost(): void {
    if (!this.online) return;
    this.online = false;
    for (const a of [...this.peers.keys()]) { this.peers.delete(a); this.ev.onLeave(a); }
    this.net.dropRoom();
    setTimeout(() => void this.start(), RETRY[0]);
  }

  /** 보이는 정보 바꾸기 (바뀐 칸만 0.5초 간격으로) */
  setInfo(patch: Partial<HubInfo>): void {
    this.info = { ...this.info, ...patch };
  }

  /** 매 프레임: 위치·정보 보내기 */
  update(now: number, x: number, z: number, yaw: number, vx: number, vz: number): void {
    if (!this.online) return;
    if (now - this.lastSend >= HUB_TIMING.sendIntervalMs) {
      const moving = Math.hypot(vx, vz) > 0.05;
      const p = this.lastPkt;
      const changed = !p || Math.abs(p[2] - x) > 0.01 || Math.abs(p[3] - z) > 0.01 || Math.abs(p[4] - yaw) > 0.02 || moving !== ((p[7] & 1) === 1);
      if (changed) {
        const pkt = sanitizeHubPacket([++this.seq, Math.round(now), x, z, yaw, vx, vz, moving ? 1 : 0]);
        if (pkt) {
          this.lastPkt = pkt;
          // SDK가 비동기로 직렬화하므로 복사본을 보냄
          this.net.stream('hubMove', [[...pkt]], HUB_TIMING.throttleMs);
        }
        this.lastSend = now;
      }
    }
    if (now - this.infoAt >= INFO_MS) {
      const diff: Partial<HubInfo> = {};
      for (const k of Object.keys(this.info) as (keyof HubInfo)[]) if (this.info[k] !== this.sentInfo[k]) (diff as Record<string, unknown>)[k] = this.info[k];
      if (Object.keys(diff).length) {
        this.infoAt = now;
        this.sentInfo = { ...this.sentInfo, ...diff };
        void this.net.call<{ ok: boolean; reason?: string }>('hubInfo', [diff]).then((r) => { if (r.reason === 'not_joined') this.lost(); }).catch(() => undefined);
      }
    }
  }

  /** 룸 상태 푸시 반영 */
  private apply(states: Array<{ account: string } & HubUserState>): void {
    const me = this.net.account;
    const now = performance.now();
    const seen = new Set<string>();
    for (const s of states) {
      if (s.account === me) {
        if (s.b && s.b !== this.myBrag) { this.myBrag = s.b; this.ev.onBrag(s.n ?? '', s.b, true); }
        continue;
      }
      if (s.x !== 0 || typeof s.c !== 'string' || typeof s.g !== 'number') continue;
      seen.add(s.account);
      // tt·h도 받음 (예전엔 빠져 남의 과녁 단계가 늘 기본값이었음)
      const info: HubInfo = { c: s.c, gun: s.gun ?? 0, pw: s.pw ?? 0, s: s.s ?? 'hub', d: s.d ?? '', f: s.f ?? 0, tt: s.tt ?? 0, h: s.h ?? '' };
      let p = this.peers.get(s.account);
      if (!p) {
        p = { account: s.account, nick: s.n ?? '', seat: s.g, info, brag: s.b ?? '', buffer: new HubBuffer() };
        this.peers.set(s.account, p);
        if (s.p) p.buffer.push(s.p, now);
        this.ev.onJoin(p);
        continue;
      }
      if (s.p) p.buffer.push(s.p, now);
      const changed = p.nick !== (s.n ?? '') || p.seat !== s.g || JSON.stringify(p.info) !== JSON.stringify(info);
      p.nick = s.n ?? ''; p.seat = s.g; p.info = info;
      if (changed) this.ev.onChange(p);
      if (s.b && s.b !== p.brag) { p.brag = s.b; this.ev.onBrag(p.nick, s.b, false); }
    }
    for (const a of [...this.peers.keys()]) if (!seen.has(a)) { this.peers.delete(a); this.ev.onLeave(a); }
  }

  dispose(): void {
    this.stopped = true;
    this.net.fire('hubBye');
    this.net.leaveRoom();
  }
}
