/**
 * 월드 배치 (m). 한 줄 계곡: 뒤(-z)가 기지 구역, 앞(+z)이 사냥터.
 * 사냥터 좌표 = 저격대 눈 위치(0, 9.6, 0)에서 +z로 (sim/hunt.ts 거리와 같음).
 * 기지 자리 8칸: 가운데 길 양옆 4칸씩. 내 자리 = 0번 (왼쪽, 입구 쪽 첫 칸).
 */
export const HUB = {
  /** 기지 구역 바닥 범위 */
  x0: -32, x1: 32, z0: -86, z1: -6,
  /** 걸어 다닐 수 있는 범위 */
  walk: { x0: -29, x1: 29, z0: -82, z1: -7 },
  pathHalf: 5,
} as const;

/** 저격대 x: 입구 왼쪽 옆 (가운데를 비워 기지에서 사냥터가 쭉 보이게) */
export const PERCH_X = -8;

/** 사냥터 입구 아치 (z), 기둥 x, 높이 */
export const ENTRANCE = { z: 3, pillarX: 13.5, height: 17 } as const;

/** 기지 자리 중심 (x, z)와 방향: side -1 = 왼쪽(로컬 +x가 길 쪽 = 월드 +x), +1 = 오른쪽(반대) */
export const PLOTS: ReadonlyArray<{ x: number; z: number; side: -1 | 1 }> = [-18, -34, -50, -66].flatMap((z) => [
  { x: -17, z, side: -1 as const },
  { x: 17, z, side: 1 as const },
]);

/** 자리 로컬 좌표 → 월드 (로컬 +x = 길 쪽) */
export function plotToWorld(i: number, lx: number, lz: number): { x: number; z: number } {
  const p = PLOTS[i]!;
  return p.side === -1 ? { x: p.x + lx, z: p.z + lz } : { x: p.x - lx, z: p.z - lz };
}

/** 자리 안 배치 (로컬) */
export const PLOT_LOCAL = {
  pen: { x: -3.5, z: 0.5, hx: 5.5, hz: 5 },
  dummy: { x: 6, z: -5.5 },
  signs: [{ x: 3.5, z: 3.2 }, { x: 3.5, z: -1.2 }],
  spawn: { x: 6.5, z: 2 },
} as const;

const MY = 0;
const pen = plotToWorld(MY, PLOT_LOCAL.pen.x, PLOT_LOCAL.pen.z);
const dummy = plotToWorld(MY, PLOT_LOCAL.dummy.x, PLOT_LOCAL.dummy.z);
const spawn = plotToWorld(MY, PLOT_LOCAL.spawn.x, PLOT_LOCAL.spawn.z);

/** 내 자리 기준 월드 배치 (GameApp·PenView·BaseScene이 씀) */
export const BASE_LAYOUT = {
  myPlot: MY,
  spawn,
  pen: { x: pen.x, z: pen.z, hx: PLOT_LOCAL.pen.hx, hz: PLOT_LOCAL.pen.hz },
  signs: PLOT_LOCAL.signs.map((s) => plotToWorld(MY, s.x, s.z)),
  dummy: { x: dummy.x, z: dummy.z, reach: 6, seat: 3.8 },
  /** 저격대 계단 아래: 여기 닿으면 사냥 시작 */
  gate: { x: PERCH_X, z: -9.5, reach: 2.8 },
  shop: { x: 0, z: -74, reach: 3.4 },
} as const;
