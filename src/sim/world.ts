/**
 * 낮·밤 + 이벤트 (참고작: 오른쪽 아래 해 아이콘 + 타이머, 밤이 되면 사격장이 잠깐 닫혔다가 낮이 되면 다시 열리고 동물이 새로 나옴).
 * 모든 사람 같은 시계 (서버 시각 기준). 클라이언트·서버 공유.
 */
import { hashSeed, mulberry32 } from './rng.ts';

export const DAY_MS = 10 * 60_000;
export const NIGHT_MS = 2 * 60_000;
export const CYCLE_MS = DAY_MS + NIGHT_MS;

export type WorldEvent = 'golden_sun' | null;

export interface WorldPhase {
  /** 몇 번째 날 (낮+밤 한 번) */
  period: number;
  night: boolean;
  /** 지금 낮/밤이 끝날 때까지 ms */
  msLeft: number;
  /** 0..1 이번 낮(또는 밤) 진행 */
  t: number;
  /** 이번 낮의 이벤트 (밤에는 없음) */
  event: WorldEvent;
}

export function worldEventOf(period: number): WorldEvent {
  // 낮 셋 중 하나꼴로 황금 태양
  return mulberry32(hashSeed('event', period))() < 0.33 ? 'golden_sun' : null;
}

export function worldPhase(now: number): WorldPhase {
  const period = Math.floor(now / CYCLE_MS);
  const into = now - period * CYCLE_MS;
  const night = into >= DAY_MS;
  return night
    ? { period, night, msLeft: CYCLE_MS - into, t: (into - DAY_MS) / NIGHT_MS, event: null }
    : { period, night, msLeft: DAY_MS - into, t: into / DAY_MS, event: worldEventOf(period) };
}
