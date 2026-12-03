/**
 * HUD 상시 목표 한 줄 (사용자 2026-12-02 "처음 30분 목표 안내"): 지금 할 수 있는 것 중 가장 가까운 것 하나.
 * 순서: 첫 포획 → 환생 가능 → 지금 살 수 있는 것(총·과녁·울타리 칸) → 진행률이 가장 높은 것(지역·총·과녁·칸).
 */
import { GUNS, ZONES } from './content.ts';
import { canRebirth, maxZone, newHunter, penCapCost, targetTierCost } from './econ.ts';
import { PEN_CAP_MAX, TARGET_TIER_MAX, type GameState } from './state.ts';

export type GoalKind = 'firstCatch' | 'zone' | 'gun' | 'target' | 'pen' | 'rebirth';
/** unit: range = 사거리, coins = 돈 */
export interface Goal { kind: GoalKind; arg: string; have: number; need: number; unit: 'range' | 'coins' | 'none' }

export function nextGoal(s: GameState): Goal | null {
  if (newHunter(s)) return { kind: 'firstCatch', arg: '', have: 0, need: 1, unit: 'none' };
  if (canRebirth(s)) return { kind: 'rebirth', arg: '', have: 1, need: 1, unit: 'none' };
  const list: Goal[] = [];
  const mz = maxZone(s);
  const nz = ZONES[mz];
  if (nz) list.push({ kind: 'zone', arg: nz.key, have: s.range, need: nz.rangeNeed, unit: 'range' });
  const top = Math.max(...s.gunsOwned);
  const g = GUNS[top + 1];
  if (g) list.push({ kind: 'gun', arg: g.id, have: s.coins, need: g.price, unit: 'coins' });
  const tt = s.targetTier ?? 0;
  if (tt < TARGET_TIER_MAX) list.push({ kind: 'target', arg: '', have: s.coins, need: targetTierCost(tt), unit: 'coins' });
  if (s.pen.length >= s.penCap && s.penCap < PEN_CAP_MAX) list.push({ kind: 'pen', arg: '', have: s.coins, need: penCapCost(s.penCap), unit: 'coins' });
  if (list.length === 0) return null;
  // 지금 살 수 있는 게 있으면 그중 가장 비싼 것(가장 큰 한 걸음), 없으면 진행률이 가장 높은 것
  const buyable = list.filter((x) => x.unit === 'coins' && x.have >= x.need);
  if (buyable.length) return buyable.sort((a, b) => b.need - a.need)[0]!;
  return list.sort((a, b) => b.have / b.need - a.have / a.need)[0]!;
}
