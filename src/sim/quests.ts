/**
 * 일일 퀘스트 (참고작: 현상금 사냥꾼 NPC). 하루(UTC)마다 계정별로 3개, 각 퀘스트는 하루 한 번 무료 다시 뽑기.
 * 보상 단계: 1개 완료 = 돈(초당 수익 10분치), 2개 = 사거리(지금 총 500발치), 3개 = 행운 알(다음 포획 행운 x10).
 * 클라이언트·서버 공유. 진행은 서버가 포획 때 올림.
 */
import { ANIMALS, GUNS, MUTATION_IDS, SIZE_IDS, type Mutation, type Size } from './content.ts';
import { incomePerSec } from './econ.ts';
import { hashSeed, mulberry32 } from './rng.ts';
import type { GameState, PenSlot } from './state.ts';

export type QuestKind = 'size' | 'mut' | 'species';
export interface Quest { kind: QuestKind; n: number; have: number; species?: string; rerolled?: boolean }
export interface QuestBook { day: number; list: Quest[]; claimed: number; salt: number }

export const QUEST_TIERS = 3;
export const LUCK_EGG_MULT = 10;

export function questDay(now: number): number {
  return Math.floor(now / 86_400_000);
}

export function questResetMs(now: number): number {
  return (questDay(now) + 1) * 86_400_000 - now;
}

function makeQuest(kind: QuestKind, r: () => number, maxZone: number): Quest {
  if (kind === 'size') return { kind, n: 3 + Math.floor(r() * 3), have: 0 };
  if (kind === 'mut') return { kind, n: 4 + Math.floor(r() * 4), have: 0 };
  // 열린 지역의 흔한(앞쪽 4칸) 동물 중 하나: 낮은 지역일수록 자주
  const z = 1 + Math.floor(r() * r() * Math.max(1, maxZone));
  const pool = ANIMALS.filter((a) => a.zone === z).slice(0, 4);
  const sp = pool[Math.floor(r() * pool.length)] ?? ANIMALS[0]!;
  return { kind, n: 4 + Math.floor(r() * 3), have: 0, species: sp.id };
}

const KINDS: readonly QuestKind[] = ['size', 'mut', 'species'];

export function newQuestBook(account: string, now: number, maxZone: number, salt = 0): QuestBook {
  const day = questDay(now);
  const list = KINDS.map((k, i) => makeQuest(k, mulberry32(hashSeed('quest', account, day, salt, i)), maxZone));
  return { day, list, claimed: 0, salt };
}

/** 오늘 것이 아니면 새로 */
export function questBookFor(book: QuestBook | undefined, account: string, now: number, maxZone: number): QuestBook {
  return book && book.day === questDay(now) && Array.isArray(book.list) && book.list.length === QUEST_TIERS ? book : newQuestBook(account, now, maxZone);
}

export function rerollQuest(book: QuestBook, i: number, account: string, maxZone: number): QuestBook | null {
  const q = book.list[i];
  if (!q || q.rerolled || q.have >= q.n) return null;
  const nq = makeQuest(q.kind, mulberry32(hashSeed('quest-r', account, book.day, book.salt, i)), maxZone);
  const list = book.list.slice();
  list[i] = { ...nq, rerolled: true };
  return { ...book, list };
}

function matches(q: Quest, slot: PenSlot): boolean {
  if (q.kind === 'size') return SIZE_IDS.indexOf(slot.size as Size) >= 1;
  if (q.kind === 'mut') return MUTATION_IDS.indexOf(slot.mutation as Mutation) >= 1;
  return slot.animal === q.species;
}

export function progressQuests(book: QuestBook, slot: PenSlot): QuestBook {
  let changed = false;
  const list = book.list.map((q) => {
    if (q.have >= q.n || !matches(q, slot)) return q;
    changed = true;
    return { ...q, have: q.have + 1 };
  });
  return changed ? { ...book, list } : book;
}

export function questsDone(book: QuestBook): number {
  return book.list.filter((q) => q.have >= q.n).length;
}

export function questRewardCoins(s: GameState): number {
  return Math.max(1000, Math.round(incomePerSec(s) * 600));
}

export function questRewardRange(s: GameState): number {
  return Math.max(200, (GUNS[s.gun]?.rangePerShot ?? 1) * 500);
}

/** tier 1..3 받기. 못 받으면 null. luckEgg = 3단계 (서버가 따로 저장) */
export function claimQuestTier(book: QuestBook, tier: number, s: GameState): { book: QuestBook; state: GameState; luckEgg: boolean } | null {
  if (!Number.isInteger(tier) || tier < 1 || tier > QUEST_TIERS) return null;
  const bit = 1 << (tier - 1);
  if (book.claimed & bit || questsDone(book) < tier) return null;
  const next = { ...book, claimed: book.claimed | bit };
  if (tier === 1) return { book: next, state: { ...s, coins: s.coins + questRewardCoins(s) }, luckEgg: false };
  if (tier === 2) return { book: next, state: { ...s, range: s.range + questRewardRange(s) }, luckEgg: false };
  return { book: next, state: s, luckEgg: true };
}
