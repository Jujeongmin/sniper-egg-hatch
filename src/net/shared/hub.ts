// 기지 허브 멀티 공용 규칙 (서버·클라이언트, 순수 함수·데이터). Dazepop Rush net/shared/hub.ts를 이 게임에 맞게 고침.
// 허브 룸 = w<월드>-<번호>, 정원 8 (기지 자리 8칸). 서로 보이기만 함: 충돌 없음, 사냥·훈련은 각자.
// 서버는 물리가 없어 위치는 형식·범위·빈도·속도만 검사. 모든 값은 서버가 다시 검사 (sanitize*), 클라이언트 검사는 편의용.

import { ANIMALS, CHAR_IDS, GUNS, MUTATION_IDS, SIZE_IDS, type Mutation, type Size } from '../../sim/content.ts';
import { FENCE_TIER_MAX, PEN_CAP_MAX, TARGET_TIER_MAX, type PenSlot } from '../../sim/state.ts';

/** 룸 정원 = 기지 자리 수 (game/layout.ts PLOTS) */
export const HUB_MAX_PLAYERS = 8;
/** 지금 열린 월드 (룸 id의 월드 번호) */
export const HUB_OPEN_WORLDS: readonly number[] = [1];

export function hubRoomId(world: number, n: number): string {
  return `w${world}-${n}`;
}

export function isHubWorld(v: unknown): v is number {
  return typeof v === 'number' && Number.isInteger(v) && HUB_OPEN_WORLDS.includes(v);
}

export function hubWorldOf(roomId: string | null | undefined): number {
  if (typeof roomId !== 'string') return 0;
  const m = /^w(\d)-\d{1,4}$/.exec(roomId);
  const w = m ? Number(m[1]) : 0;
  return isHubWorld(w) ? w : 0;
}

export function isHubRoom(roomId: string | null | undefined): boolean {
  return hubWorldOf(roomId) > 0;
}

export const HUB_TIMING = {
  /** 위치 전송 최소 간격 (ms) ≈ 6회/초. 움직이지 않으면 보내지 않음 */
  sendIntervalMs: 166,
  /** remoteFunction throttle (전송 간격보다 짧게) */
  throttleMs: 140,
  /** 서버가 받는 최소 간격 */
  minAcceptMs: 70,
  /** 원격 보간 지연 */
  interpDelayMs: 280,
  /** hubFind 예약 유지 */
  reserveMs: 20_000,
  /** 끊김 재접속 대기 */
  graceMs: 30_000,
  /** hello 직후 늦게 온 onRoomLeave 무시 */
  leaveRaceMs: 2000,
  /** 이동이 계속 거절되면 이 시간 뒤 위치를 다시 맞춤 */
  resyncMs: 3000,
} as const;

/** 기지 걸을 수 있는 범위 (game/layout.ts HUB.walk와 같게, 여유 포함). 사격 중엔 가장자리(z ≈ -8.6)에 서 있음 */
export const HUB_AREA = { x0: -30, x1: 30, z0: -94, z1: -5, margin: 0.5 } as const;
/** 걷기 속도 7m/s × 여유 (빠른 사람이 멈춰 보이지 않게 넉넉히) */
export const HUB_MOVE = { maxSpeed: 12, slack: 1.5 } as const;

/** 위치 패킷: [순번, 보낸 시각(ms), x, z, 방향, vx, vz, 비트(1 걷기)] */
export type HubPacket = [number, number, number, number, number, number, number, number];

export type HubStatus = 'hub' | 'training' | 'range';
export const HUB_STATUSES: readonly HubStatus[] = ['hub', 'training', 'range'];

/** 남에게 보이는 내 정보 (짧은 키: 룸 상태 크기) */
export interface HubInfo {
  /** 캐릭터 */
  c: string;
  /** 든 총 번호 */
  gun: number;
  /** 초당 수익 (서버가 저장 기준으로 상한) */
  pw: number;
  s: HubStatus;
  /** 울타리 동물 (encodePen) */
  d: string;
  /** 울타리 재질 단계 */
  f: number;
  /** 훈련 과녁 단계 (남의 자리 과녁 색) */
  tt?: number;
  /** 안고 있는 동물 (encodePen 한 마리, '' = 없음): 남에게도 큰 동물을 들고 걷는 모습이 보이게 */
  h?: string;
}

/** 서버가 쓰는 칸까지 포함한 룸 사용자 상태 */
export interface HubUserState extends Partial<HubInfo> {
  /** 자리 (0..7, 서버가 배정) */
  g?: number;
  /** 닉네임 (서버) */
  n?: string;
  /** 마지막 위치 패킷 (서버) */
  p?: HubPacket;
  /** 서버 받은 시각 */
  t?: number;
  /** 숨김: 0 보임, 1 끊김, 2 나감 */
  x?: number;
  /** 희귀 포획 자랑 "animal|size|mutation|oneIn|시각" (서버) */
  b?: string;
}

export type HubInfoField = keyof HubInfo;
export const HUB_FIELDS: readonly HubInfoField[] = ['c', 'gun', 'pw', 's', 'd', 'f', 'tt', 'h'];
export const HUB_DEFAULTS: HubInfo = { c: 'blue', gun: 0, pw: 0, s: 'hub', d: '', f: 0, tt: 0, h: '' };

const ANIMAL_INDEX = new Map(ANIMALS.map((a, i) => [a.id, i]));

/** 울타리 동물 → "동물번호.크기번호.변이번호,..." (최대 PEN_CAP_MAX마리) */
export function encodePen(pen: readonly PenSlot[]): string {
  return pen.slice(0, PEN_CAP_MAX).map((s) => `${ANIMAL_INDEX.get(s.animal) ?? 0}.${SIZE_IDS.indexOf(s.size)}.${MUTATION_IDS.indexOf(s.mutation)}`).join(',');
}

export function decodePen(s: string): PenSlot[] | null {
  if (s === '') return [];
  if (s.length > PEN_CAP_MAX * 9) return null;
  const out: PenSlot[] = [];
  for (const part of s.split(',')) {
    const m = /^(\d{1,3})\.(\d)\.(\d)$/.exec(part);
    if (!m) return null;
    const a = ANIMALS[Number(m[1])], size = SIZE_IDS[Number(m[2])], mut = MUTATION_IDS[Number(m[3])];
    if (!a || !size || !mut) return null;
    out.push({ animal: a.id, size: size as Size, mutation: mut as Mutation });
  }
  return out.length <= PEN_CAP_MAX ? out : null;
}

/** 칸 하나 검사 (잘못되면 undefined) */
export function sanitizeHubField(k: HubInfoField, v: unknown): HubInfo[HubInfoField] | undefined {
  switch (k) {
    case 'c': return typeof v === 'string' && (CHAR_IDS as readonly string[]).includes(v) ? v : undefined;
    case 'gun': return Number.isInteger(v) && (v as number) >= 0 && (v as number) < GUNS.length ? v as number : undefined;
    case 'pw': return typeof v === 'number' && Number.isFinite(v) && v >= 0 && v < 1e300 ? v : undefined;
    case 's': return typeof v === 'string' && (HUB_STATUSES as readonly string[]).includes(v) ? v as HubStatus : undefined;
    case 'd': return typeof v === 'string' && decodePen(v) !== null ? v : undefined;
    case 'f': return Number.isInteger(v) && (v as number) >= 0 && (v as number) <= FENCE_TIER_MAX ? v as number : undefined;
    case 'tt': return Number.isInteger(v) && (v as number) >= 0 && (v as number) <= TARGET_TIER_MAX ? v as number : undefined;
    case 'h': return typeof v === 'string' && (decodePen(v)?.length ?? 9) <= 1 ? v : undefined;
  }
}

const r3 = (v: number): number => Math.round(v * 1000) / 1000;
const r2 = (v: number): number => Math.round(v * 100) / 100;

/** 위치 패킷 검사: 범위 여유 안은 잘라 붙이고, 더 밖·너무 빠름·형식 오류는 null */
export function sanitizeHubPacket(pkt: unknown): HubPacket | null {
  if (!Array.isArray(pkt) || pkt.length !== 8) return null;
  if (!pkt.every((v) => typeof v === 'number' && Number.isFinite(v) && Math.abs(v) < 1e13)) return null;
  const [seq, t, x, z, yaw, vx, vz, f] = pkt as number[];
  const A = HUB_AREA;
  if (x! < A.x0 - A.margin || x! > A.x1 + A.margin || z! < A.z0 - A.margin || z! > A.z1 + A.margin) return null;
  if (Math.abs(yaw!) > 100) return null;
  if (Math.hypot(vx!, vz!) > HUB_MOVE.maxSpeed) return null;
  const cx = Math.min(A.x1, Math.max(A.x0, x!)), cz = Math.min(A.z1, Math.max(A.z0, z!));
  return [Math.floor(seq!), Math.floor(t!), r3(cx), r3(cz), r3(yaw!), r2(vx!), r2(vz!), Math.floor(f!) & 7];
}

/** 이동이 걷기로 가능한가 (처음이면 통과) */
export function hubMoveOk(prev: HubPacket | undefined, prevT: number, next: HubPacket, now: number): boolean {
  if (!prev) return true;
  const dt = Math.min(3, Math.max(0.05, (now - prevT) / 1000));
  return Math.hypot(next[2] - prev[2], next[3] - prev[3]) <= HUB_MOVE.maxSpeed * dt + HUB_MOVE.slack;
}

/** 자리 고르기: taken = 다른 사람 자리. 내 예전 자리가 비어 있으면 그대로, 아니면 가장 작은 빈 자리, 없으면 -1 */
export function pickSeat(taken: readonly number[], mine: number | undefined): number {
  if (mine !== undefined && mine >= 0 && mine < HUB_MAX_PLAYERS && !taken.includes(mine)) return mine;
  for (let i = 0; i < HUB_MAX_PLAYERS; i++) if (!taken.includes(i)) return i;
  return -1;
}
