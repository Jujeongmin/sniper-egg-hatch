/** 경제 규칙 (클라이언트·서버 공유). 모든 함수는 입력 상태를 바꾸지 않고 새 상태를 돌려줌 */
import { ANIMALS, animalById, GUNS, MUTATIONS, RANGE_MAX, SIZES, ZONES } from './content.ts';
import { BACKPACK_MAX, FENCE_TIER_MAX, PEN_CAP_MAX, PEN_CAP_MIN, TARGET_TIER_MAX, type GameState, type PenSlot } from './state.ts';

export const TRAIN_MAX_CPS = 12;
/** 훈련 x2: 가끔 뜨는 버튼을 누르면 BOOST_MS 동안 사격 속도 2배 (한 발 사거리는 그대로, 서버는 초당 TRAIN_MAX_CPS로만 막음). 다시 받으려면 BOOST_COOLDOWN_MS */
export const BOOST_MS = 10_000;
export const BOOST_COOLDOWN_MS = 20_000;

export function canClaimBoost(lastClaimAt: number, now: number): boolean {
  return now - lastClaimAt >= BOOST_COOLDOWN_MS;
}
export const OFFLINE_CAP_MS = 2 * 3600_000;
/** 팔 때 = 초당 수익 × 이 초 */
export const SELL_SECONDS = 60;

export type EconFail = 'coins' | 'owned' | 'max' | 'locked' | 'empty' | 'full';
export type EconResult = { ok: true; state: GameState } | { ok: false; reason: EconFail };
const fail = (reason: EconFail): EconResult => ({ ok: false, reason });

export function slotIncome(slot: PenSlot, fenceTier: number): number {
  const a = animalById(slot.animal);
  if (!a) return 0;
  return a.income * SIZES[slot.size].mult * MUTATIONS[slot.mutation].mult * (1 + 0.25 * fenceTier);
}

export function incomePerSec(s: GameState): number {
  let sum = 0;
  for (const p of s.pen) sum += slotIncome(p, s.fenceTier);
  return sum * (1 + zoneBonus(s)) * rebirthMult(s);
}

/**
 * 첫 포획 전 유저: 밤에도 사격장이 열림 (사용자 2026-12-02). 처음 들어왔는데 마침 밤이면 40초 동안 할 게 없던 것.
 * 잡은 적이 한 번도 없으면(도감·울타리·가방 모두 비어 있음) 첫 포획까지만.
 */
export function newHunter(s: GameState): boolean {
  return Object.keys(s.dex).length === 0 && s.pen.length === 0 && (s.backpack?.length ?? 0) === 0 && !s.pending;
}

/**
 * 환생 (사용자 2026-12-08 개편: "모든 지역 해금해야 생기고 메리트가 부족"):
 * REBIRTH_MIN_ZONE번 지역부터 가능, 1회마다 수익·훈련 +100%, 그보다 먼 지역을 열고 할수록 지역 하나당 +20% 더.
 */
export const REBIRTH_MIN_ZONE = 5;
export const REBIRTH_BONUS = 1;
export const REBIRTH_PER_ZONE = 0.2;
export function rebirthMult(s: GameState): number {
  return 1 + (s.rebirthBonus ?? 0.5 * (s.rebirths ?? 0));
}

/** 지금 환생하면 더해지는 배율 */
export function rebirthGain(s: GameState): number {
  return REBIRTH_BONUS + REBIRTH_PER_ZONE * Math.max(0, maxZone(s) - REBIRTH_MIN_ZONE);
}

/** 환생 조건: REBIRTH_MIN_ZONE번 지역 해금 */
export function canRebirth(s: GameState): boolean {
  return maxZone(s) >= REBIRTH_MIN_ZONE;
}

/**
 * 환생: 사거리·돈·총·과녁·울타리·목장·가방을 처음으로. 도감·지역 보상(꼬리 포함)·캐릭터는 유지.
 * 대기 중인 동물이 있으면 먼저 정리해야 함 (울타리 정리 창이 막힌 채로 남지 않게).
 */
export function rebirth(s: GameState): EconResult {
  if (!canRebirth(s)) return fail('locked');
  if (s.pending) return fail('full');
  return {
    ok: true,
    state: {
      ...s, coins: 0, range: 0, gun: 0, gunsOwned: [0], pen: [], backpack: [], penCap: PEN_CAP_MIN, fenceTier: 0, targetTier: 0,
      rebirths: (s.rebirths ?? 0) + 1,
      rebirthBonus: (s.rebirthBonus ?? 0.5 * (s.rebirths ?? 0)) + rebirthGain(s),
    },
  };
}

/** 도감 지역 완성 보상 (참고작: 지역마다 꼬리 + 수익 %): 지역 n = +2n% 수익 */
export function zoneRewardPct(zone: number): number {
  return zone * 2;
}

export function zoneBonus(s: GameState): number {
  let b = 0;
  for (let z = 1; z <= ZONES.length; z++) if ((s.zoneClaims ?? 0) & (1 << (z - 1))) b += zoneRewardPct(z) / 100;
  return b;
}

/** 지역 동물 8종 중 찾은 수 */
export function zoneFound(s: GameState, zone: number): { found: number; all: number } {
  const list = ANIMALS.filter((a) => a.zone === zone);
  return { found: list.filter((a) => (s.dex[a.id] ?? 0) > 0).length, all: list.length };
}

/** 다 찾은 지역 보상 받기: 수익 보너스 + 그 지역 총알 꼬리를 바로 씀 */
export function claimZone(s: GameState, zone: number): EconResult {
  if (!Number.isInteger(zone) || zone < 1 || zone > ZONES.length) return fail('locked');
  const bit = 1 << (zone - 1);
  if ((s.zoneClaims ?? 0) & bit) return fail('owned');
  const z = zoneFound(s, zone);
  if (z.found < z.all) return fail('locked');
  return { ok: true, state: { ...s, zoneClaims: (s.zoneClaims ?? 0) | bit, trail: zone } };
}

/** 받은 꼬리 중 하나로 바꾸기 (0 = 총 기본) */
export function setTrail(s: GameState, zone: number): EconResult {
  if (!Number.isInteger(zone) || zone < 0 || zone > ZONES.length) return fail('locked');
  if (zone > 0 && !((s.zoneClaims ?? 0) & (1 << (zone - 1)))) return fail('locked');
  return { ok: true, state: { ...s, trail: zone } };
}

export function applyTraining(s: GameState, clicks: number, elapsedMs: number): { state: GameState; accepted: number } {
  const want = Number.isFinite(clicks) ? Math.max(0, Math.floor(clicks)) : 0;
  const cap = Number.isFinite(elapsedMs) && elapsedMs > 0 ? Math.floor((elapsedMs / 1000) * TRAIN_MAX_CPS) : 0;
  const accepted = Math.min(want, cap);
  if (accepted === 0) return { state: s, accepted };
  return { state: { ...s, range: s.range + accepted * shotGain(s) }, accepted };
}

export function zoneUnlocked(s: GameState, zone: number): boolean {
  const z = ZONES[zone - 1];
  return !!z && s.range >= z.rangeNeed;
}

export function maxZone(s: GameState): number {
  return maxZoneFor(s.range);
}

export function maxZoneFor(range: number): number {
  let z = 1;
  for (const d of ZONES) if (range >= d.rangeNeed) z = d.id;
  return z;
}

/** 지금 사거리로 닿는 최대 거리(m): 가장 먼 열린 지역 안에서 다음 지역 기준까지의 진행만큼 (최소 그 지역의 25%) */
export function maxShotDistance(range: number): number {
  const z = maxZoneFor(range);
  const d = ZONES[z - 1]!;
  const next = ZONES[z]?.rangeNeed ?? RANGE_MAX;
  const frac = Math.min(1, Math.max(0.4, (range - d.rangeNeed) / (next - d.rangeNeed)));
  return d.distFrom + (d.distTo - d.distFrom) * frac;
}

export function penCapCost(cap: number): number {
  return Math.round(100 * 3 ** (cap - 6));
}

/** 과녁 단계 배율: 단계마다 한 발 사거리 +50% */
export function targetMult(tier: number): number {
  return 1 + 0.5 * tier;
}

/** 훈련 한 발에 오르는 사거리 = 총 × 과녁 */
export function shotGain(s: GameState): number {
  return (GUNS[s.gun]?.rangePerShot ?? 1) * targetMult(s.targetTier ?? 0) * rebirthMult(s);
}

/** 과녁 업그레이드 값: 10단계까지 ×6씩, 그 뒤(11~20단계, 사용자 2026-12-04 "20단계로")는 ×4씩 */
export function targetTierCost(tier: number): number {
  return tier <= 9 ? Math.round(500 * 6 ** tier) : Math.round(500 * 6 ** 9 * 4 ** (tier - 9));
}

export function upgradeTarget(s: GameState): EconResult {
  if ((s.targetTier ?? 0) >= TARGET_TIER_MAX) return fail('max');
  const c = targetTierCost(s.targetTier ?? 0);
  if (s.coins < c) return fail('coins');
  return { ok: true, state: { ...s, coins: s.coins - c, targetTier: (s.targetTier ?? 0) + 1 } };
}

/** 무료 상자 (참고작 FREE): 15분마다, 초당 수익 5분치 (최소 300) */
export const FREE_CHEST_MS = 15 * 60_000;
export function freeChestCoins(s: GameState): number {
  return Math.max(300, Math.round(incomePerSec(s) * 300));
}

export function fenceTierCost(tier: number): number {
  return Math.round(500 * 4 ** tier);
}

export function buyGun(s: GameState, i: number): EconResult {
  const g = GUNS[i];
  if (!g) return fail('locked');
  if (s.gunsOwned.includes(i)) return fail('owned');
  if (s.coins < g.price) return fail('coins');
  return { ok: true, state: { ...s, coins: s.coins - g.price, gunsOwned: [...s.gunsOwned, i].sort((a, b) => a - b), gun: i } };
}

export function equipGun(s: GameState, i: number): EconResult {
  if (!s.gunsOwned.includes(i)) return fail('locked');
  return { ok: true, state: { ...s, gun: i } };
}

export function upgradePenCap(s: GameState): EconResult {
  if (s.penCap >= PEN_CAP_MAX) return fail('max');
  const c = penCapCost(s.penCap);
  if (s.coins < c) return fail('coins');
  return { ok: true, state: { ...s, coins: s.coins - c, penCap: s.penCap + 1 } };
}

export function upgradeFence(s: GameState): EconResult {
  if (s.fenceTier >= FENCE_TIER_MAX) return fail('max');
  const c = fenceTierCost(s.fenceTier);
  if (s.coins < c) return fail('coins');
  return { ok: true, state: { ...s, coins: s.coins - c, fenceTier: s.fenceTier + 1 } };
}

/** 칸이 남으면 울타리에, 꽉 찼으면 대기 칸에 (대기 칸이 이미 차 있는 경우는 서버가 사격장 입장에서 막음) */
export function placeCatch(s: GameState, slot: PenSlot): GameState {
  if (s.pen.length < s.penCap) return { ...s, pen: [...s.pen, slot] };
  // 울타리가 꽉 차면 가방으로 (참고작), 가방도 꽉 차면 대기 칸
  if ((s.backpack?.length ?? 0) < BACKPACK_MAX) return { ...s, backpack: [...(s.backpack ?? []), slot] };
  return { ...s, pending: slot };
}

export function sellValue(slot: PenSlot, fenceTier: number): number {
  return slotIncome(slot, fenceTier) * SELL_SECONDS;
}

export function sellSlot(s: GameState, index: number): EconResult {
  const slot = s.pen[index];
  if (!slot) return fail('empty');
  const pen = s.pen.slice();
  pen.splice(index, 1);
  return { ok: true, state: { ...s, pen, coins: s.coins + sellValue(slot, s.fenceTier) } };
}

/** 울타리 → 가방 (PICK UP) */
export function pickUp(s: GameState, index: number): EconResult {
  const slot = s.pen[index];
  if (!slot) return fail('empty');
  if ((s.backpack?.length ?? 0) >= BACKPACK_MAX) return fail('full');
  const pen = s.pen.slice();
  pen.splice(index, 1);
  return { ok: true, state: { ...s, pen, backpack: [...(s.backpack ?? []), slot] } };
}

/** 가방 → 울타리 (EQUIP) */
export function equipFromBackpack(s: GameState, index: number): EconResult {
  const bp = s.backpack ?? [];
  const slot = bp[index];
  if (!slot) return fail('empty');
  if (s.pen.length >= s.penCap) return fail('full');
  const backpack = bp.slice();
  backpack.splice(index, 1);
  return { ok: true, state: { ...s, backpack, pen: [...s.pen, slot] } };
}

/** 가방 칸 ↔ 울타리 칸 맞바꿈 (울타리가 꽉 찼을 때 안고 있는 동물을 울타리 동물과 바꿈, 사용자 2026-12-04). 같은 칸 번호 유지 */
export function swapBagPen(s: GameState, bagIndex: number, penIndex: number): EconResult {
  const bp = s.backpack ?? [];
  const b = bp[bagIndex], p = s.pen[penIndex];
  if (!b || !p) return fail('empty');
  const backpack = bp.slice(), pen = s.pen.slice();
  backpack[bagIndex] = p;
  pen[penIndex] = b;
  return { ok: true, state: { ...s, backpack, pen } };
}

/** 가장 좋은 것 배치 (EQUIP BEST): 울타리 + 가방 전부에서 수익 높은 순으로 울타리를 채우고 나머지는 가방 */
export function equipBest(s: GameState): EconResult {
  const all = [...s.pen, ...(s.backpack ?? [])].sort((a, b) => slotIncome(b, s.fenceTier) - slotIncome(a, s.fenceTier));
  return { ok: true, state: { ...s, pen: all.slice(0, s.penCap), backpack: all.slice(s.penCap, s.penCap + BACKPACK_MAX) } };
}

export function sellBackpack(s: GameState, index: number): EconResult {
  const bp = s.backpack ?? [];
  const slot = bp[index];
  if (!slot) return fail('empty');
  const backpack = bp.slice();
  backpack.splice(index, 1);
  return { ok: true, state: { ...s, backpack, coins: s.coins + sellValue(slot, s.fenceTier) } };
}

/** 가방 전부 팔기 (SELL ALL) */
export function sellAllBackpack(s: GameState): EconResult {
  const bp = s.backpack ?? [];
  if (bp.length === 0) return fail('empty');
  const sum = bp.reduce((a, p) => a + sellValue(p, s.fenceTier), 0);
  return { ok: true, state: { ...s, backpack: [], coins: s.coins + sum } };
}

/** 대기 칸 처리: replace = 그 칸의 동물을 팔고 대기 동물을 넣음, sell = 대기 동물을 팖 */
export function resolvePending(s: GameState, action: { kind: 'replace'; index: number } | { kind: 'sell' }): EconResult {
  const p = s.pending;
  if (!p) return fail('empty');
  if (action.kind === 'sell') return { ok: true, state: { ...s, pending: null, coins: s.coins + sellValue(p, s.fenceTier) } };
  const old = s.pen[action.index];
  if (!old) return fail('empty');
  const pen = s.pen.slice();
  pen[action.index] = p;
  return { ok: true, state: { ...s, pen, pending: null, coins: s.coins + sellValue(old, s.fenceTier) } };
}

/** 꺼 둔 동안(방치 보상) 수익 비율 (사용자 2026-12-08 "방치보상이 커서 중반엔 다음날 들어와 총 하나 사고 끝") */
export const OFFLINE_RATE = 0.5;

/**
 * 지난 접속 뒤 수익 (시계가 뒤로 가면 0, 상한 2시간 (사용자 2026-12-04)). lastSeen = now.
 * rate: 들어올 때(load) 받는 방치 보상은 OFFLINE_RATE, 켜 둔 동안의 정산은 1.
 */
export function accrue(s: GameState, now: number, rate = 1): { state: GameState; gained: number } {
  const dt = Math.min(OFFLINE_CAP_MS, Math.max(0, now - s.lastSeen));
  const gained = (incomePerSec(s) * dt * rate) / 1000;
  return { state: { ...s, coins: s.coins + gained, lastSeen: Math.max(s.lastSeen, now) }, gained };
}
