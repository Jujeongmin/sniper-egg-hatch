import { animalById, CHAR_IDS, GUNS, MUTATIONS, SIZES, ZONES, type Mutation, type Size } from './content.ts';

export interface PenSlot { animal: string; size: Size; mutation: Mutation }

export interface GameState {
  v: 1;
  coins: number;
  range: number;
  gun: number;
  gunsOwned: number[];
  pen: PenSlot[];
  /** 가방 (참고작 BACKPACK): 울타리가 꽉 찼을 때 잡은 동물·꺼낸 동물. 수익 없음, 팔거나 울타리에 넣음 */
  backpack: PenSlot[];
  penCap: number;
  fenceTier: number;
  /** 훈련 과녁 단계 (참고작 KNIGHT > PIRATE): 한 발 사거리 배율 */
  targetTier: number;
  /** 도감 지역 완성 보상 받은 지역 (비트: 지역 1 = 1) */
  zoneClaims: number;
  /** 총알 꼬리 (받은 지역 번호, 0 = 총 기본 색) */
  trail: number;
  /** 환생 횟수 (배율은 rebirthBonus) */
  rebirths: number;
  /** 환생으로 쌓인 영구 배율 합 (econ.rebirthMult = 1 + 이것). 옛 세이브는 환생 횟수 × 0.5로 옮김 (사용자 2026-12-08 환생 개편) */
  rebirthBonus: number;
  /** 울타리가 꽉 찼을 때 잡은 동물 (최대 1) */
  pending: PenSlot | null;
  /** 동물 id → 비트마스크: bit (sizeIndex*3 + mutationIndex) */
  dex: Record<string, number>;
  char: string;
  lastSeen: number;
  /** 최근 발사 id (멱등 처리용, 최대 32) */
  shotIds: string[];
}

export const PEN_CAP_MIN = 6;
export const PEN_CAP_MAX = 20;
export const BACKPACK_MAX = 30;
export const FENCE_TIER_MAX = 20;
export const TARGET_TIER_MAX = 20;
export const SHOT_IDS_MAX = 32;
const NUM_MAX = 1e300;

export function newState(now: number): GameState {
  return { v: 1, coins: 0, range: 0, gun: 0, gunsOwned: [0], pen: [], backpack: [], penCap: PEN_CAP_MIN, fenceTier: 0, targetTier: 0, zoneClaims: 0, trail: 0, rebirths: 0, rebirthBonus: 0, pending: null, dex: {}, char: 'blue', lastSeen: now, shotIds: [] };
}

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);
const num = (v: unknown, def: number, min: number, max: number): number =>
  typeof v === 'number' && Number.isFinite(v) ? Math.min(max, Math.max(min, v)) : def;
const int = (v: unknown, def: number, min: number, max: number): number => Math.floor(num(v, def, min, max));

export function normalizeSlot(v: unknown): PenSlot | null {
  if (!isObj(v)) return null;
  if (typeof v.animal !== 'string' || !animalById(v.animal)) return null;
  if (typeof v.size !== 'string' || !(v.size in SIZES)) return null;
  if (typeof v.mutation !== 'string' || !(v.mutation in MUTATIONS)) return null;
  return { animal: v.animal, size: v.size as Size, mutation: v.mutation as Mutation };
}

export function normalizeState(raw: unknown, now: number): GameState {
  const base = newState(now);
  if (!isObj(raw)) return base;
  const gunsOwned = Array.isArray(raw.gunsOwned)
    ? [...new Set([0, ...raw.gunsOwned.filter((g): g is number => Number.isInteger(g) && g >= 0 && g < GUNS.length)])].sort((a, b) => a - b)
    : base.gunsOwned;
  const gunRaw = int(raw.gun, 0, 0, GUNS.length - 1);
  const penCap = int(raw.penCap, PEN_CAP_MIN, PEN_CAP_MIN, PEN_CAP_MAX);
  const pen = Array.isArray(raw.pen) ? raw.pen.map(normalizeSlot).filter((s): s is PenSlot => s !== null).slice(0, penCap) : [];
  const backpack = Array.isArray(raw.backpack) ? raw.backpack.map(normalizeSlot).filter((s): s is PenSlot => s !== null).slice(0, BACKPACK_MAX) : [];
  const dex: Record<string, number> = {};
  if (isObj(raw.dex)) for (const [k, v] of Object.entries(raw.dex)) if (animalById(k) && Number.isInteger(v)) dex[k] = (v as number) & 0xfff;
  const shotIds = Array.isArray(raw.shotIds) ? raw.shotIds.filter((s): s is string => typeof s === 'string' && s.length <= 64).slice(-SHOT_IDS_MAX) : [];
  return {
    v: 1,
    coins: num(raw.coins, 0, 0, NUM_MAX),
    range: num(raw.range, 0, 0, NUM_MAX),
    gun: gunsOwned.includes(gunRaw) ? gunRaw : 0,
    gunsOwned,
    pen,
    penCap,
    fenceTier: int(raw.fenceTier, 0, 0, FENCE_TIER_MAX),
    targetTier: int(raw.targetTier, 0, 0, TARGET_TIER_MAX),
    zoneClaims: int(raw.zoneClaims, 0, 0, (1 << ZONES.length) - 1),
    trail: int(raw.trail, 0, 0, ZONES.length),
    rebirths: int(raw.rebirths, 0, 0, 1e6),
    rebirthBonus: num(raw.rebirthBonus, int(raw.rebirths, 0, 0, 1e6) * 0.5, 0, 1e6),
    backpack,
    pending: normalizeSlot(raw.pending),
    dex,
    char: typeof raw.char === 'string' && (CHAR_IDS as readonly string[]).includes(raw.char) ? raw.char : 'blue',
    lastSeen: num(raw.lastSeen, now, 0, NUM_MAX),
    shotIds,
  };
}
