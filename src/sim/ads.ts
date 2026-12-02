/**
 * 광고 보상 (참고작 유료 상점 대신). 클라이언트·서버 공유 규칙.
 * 서버가 광고 확인(Verse8 광고 검증 서버) 뒤에만 지급하고, requestId 한 번만, 종류별 쿨다운·하루 횟수 제한.
 */
import { GUNS } from './content.ts';
import { incomePerSec } from './econ.ts';
import type { GameState } from './state.ts';

export type AdPlacement = 'cash-pack' | 'range-pack' | 'quest-skip';
export const AD_PLACEMENTS: readonly AdPlacement[] = ['cash-pack', 'range-pack', 'quest-skip'];
/** 상점 창에 카드로 보이는 것 (quest-skip은 퀘스트 창의 타이머 건너뛰기) */
export const SHOP_PLACEMENTS: readonly AdPlacement[] = ['cash-pack', 'range-pack'];

export const AD_RULES: Record<AdPlacement, { cooldownMs: number; daily: number }> = {
  // 돈 묶음: 지금 초당 수익 5분치 (최소 500)
  'cash-pack': { cooldownMs: 3 * 60_000, daily: 20 },
  // 사거리 묶음: 지금 총으로 300발 훈련한 만큼 (최소 100)
  'range-pack': { cooldownMs: 5 * 60_000, daily: 15 },
  // 일일 퀘스트 타이머 건너뛰기: 새 퀘스트 3개 (하루 3번)
  'quest-skip': { cooldownMs: 10 * 60_000, daily: 3 },
};

export function isAdPlacement(v: unknown): v is AdPlacement {
  return typeof v === 'string' && (AD_PLACEMENTS as readonly string[]).includes(v);
}

export function adCash(s: GameState): number {
  return Math.max(500, Math.round(incomePerSec(s) * 300));
}

export function adRange(s: GameState): number {
  return Math.max(100, (GUNS[s.gun]?.rangePerShot ?? 1) * 300);
}

export function applyAdReward(s: GameState, p: AdPlacement): GameState {
  if (p === 'cash-pack') return { ...s, coins: s.coins + adCash(s) };
  if (p === 'range-pack') return { ...s, range: s.range + adRange(s) };
  return s; // quest-skip: 서버가 퀘스트를 새로 뽑음
}

/** 하루 번호 (UTC) */
export function adDay(now: number): number {
  return Math.floor(now / 86_400_000);
}

export type AdBook = { day: number; n: Partial<Record<AdPlacement, number>>; at: Partial<Record<AdPlacement, number>>; ids: string[] };

/** 받을 수 있나: 쿨다운·하루 횟수. 남은 시간(ms) 또는 0 */
export function adWaitMs(book: AdBook | undefined, p: AdPlacement, now: number): number {
  const at = book?.at[p] ?? 0;
  return Math.max(0, at + AD_RULES[p].cooldownMs - now);
}

export function adLeftToday(book: AdBook | undefined, p: AdPlacement, now: number): number {
  const n = book && book.day === adDay(now) ? book.n[p] ?? 0 : 0;
  return Math.max(0, AD_RULES[p].daily - n);
}

export function recordAd(book: AdBook | undefined, p: AdPlacement, id: string, now: number): AdBook {
  const day = adDay(now);
  const n = book && book.day === day ? { ...book.n } : {};
  n[p] = (n[p] ?? 0) + 1;
  return { day, n, at: { ...(book?.at ?? {}), [p]: now }, ids: [...(book?.ids ?? []), id].slice(-50) };
}
