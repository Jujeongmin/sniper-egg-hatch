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

/** 사냥터 바닥 높이: 기지(고원, y 0)보다 8m 아래. 기지 끝 절벽 가장자리(노란 빛 선)에서 내려다보며 쏨 */
export const RANGE_Y = -8;
/** 기지 끝 가장자리 (z): 여기 닿으면 사격 시작 */
export const EDGE_Z = -6;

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
  signs: [{ x: 2.4, z: 3.4 }, { x: 2.4, z: -1.4 }],
  spawn: { x: 6.5, z: 2 },
} as const;

/** 자리 로컬 → 월드, x만 좌우 반전 (훈련 자리·표지판: 양쪽 자리 모두 +z 쪽이 앉는 자리) */
export function plotFeature(i: number, lx: number, lz: number): { x: number; z: number } {
  const p = PLOTS[i]!;
  return { x: p.side === -1 ? p.x + lx : p.x - lx, z: p.z + lz };
}

export interface BaseLayout {
  myPlot: number;
  spawn: { x: number; z: number };
  pen: { x: number; z: number; hx: number; hz: number };
  signs: Array<{ x: number; z: number }>;
  dummy: { x: number; z: number; reach: number; seat: number };
  gate: { x: number; z: number; reach: number };
  shop: { x: number; z: number; reach: number };
}

function layoutFor(i: number): BaseLayout {
  const pen = plotToWorld(i, PLOT_LOCAL.pen.x, PLOT_LOCAL.pen.z);
  const dummy = plotFeature(i, PLOT_LOCAL.dummy.x, PLOT_LOCAL.dummy.z);
  return {
    myPlot: i,
    spawn: { x: 0, z: PLOTS[i]!.z - 2 },
    pen: { x: pen.x, z: pen.z, hx: PLOT_LOCAL.pen.hx, hz: PLOT_LOCAL.pen.hz },
    signs: PLOT_LOCAL.signs.map((s) => plotFeature(i, s.x, s.z)),
    dummy: { x: dummy.x, z: dummy.z, reach: 6, seat: 3.8 },
    /** 사격 시작: 가장자리 노란 선 앞 (x는 협곡 폭 안) */
    gate: { x: 0, z: -7.6, reach: 12 },
    shop: { x: 0, z: -74, reach: 3.4 },
  };
}

/** 내 자리 기준 월드 배치 (GameApp·PenView·BaseScene이 씀). 멀티에서 자리를 받으면 setMyPlot으로 바뀜 (씬을 만들기 전에) */
export const BASE_LAYOUT: BaseLayout = layoutFor(0);

export function setMyPlot(i: number): void {
  if (i < 0 || i >= PLOTS.length) return;
  Object.assign(BASE_LAYOUT, layoutFor(i));
}
