/**
 * 월드 배치 (m). 한 줄 계곡: 뒤(-z)가 기지 구역, 앞(+z)이 사냥터.
 * 사냥터 좌표 = 저격대 눈 위치(0, 9.6, 0)에서 +z로 (sim/hunt.ts 거리와 같음).
 * 기지 자리 8칸: 가운데 길 양옆 4칸씩. 내 자리 = 0번 (왼쪽, 입구 쪽 첫 칸).
 */
export const HUB = {
  /** 기지 구역 바닥 범위 */
  x0: -32, x1: 32, z0: -96, z1: -6,
  /** 걸어 다닐 수 있는 범위 */
  walk: { x0: -29, x1: 29, z0: -92, z1: -7 },
  pathHalf: 5,
} as const;

/** 사냥터 바닥 높이: 기지(고원, y 0)보다 8m 아래. 기지 끝 절벽 가장자리(노란 빛 선)에서 내려다보며 쏨 */
export const RANGE_Y = -8;
/** 기지 끝 가장자리 (z): 여기 닿으면 사격 시작 */
export const EDGE_Z = -6;

/** 사냥터 입구 아치 (z), 기둥 x, 높이 */
/** 기둥 간격 = 큰 브릭(2x4, 길이 4.77m) 6개: 가로대가 틈·겹침 없이 맞물림 */
// 입구 폭: 참고작처럼 넓게 (기둥 간격 = 큰 브릭 4칸, 약 38m)
export const ENTRANCE = { z: 3, pillarX: 0.318 * 15 * 4, height: 17 } as const;

/** 기지 자리 중심 (x, z)와 방향: side -1 = 왼쪽(로컬 +x가 길 쪽 = 월드 +x), +1 = 오른쪽(반대) */
export const PLOTS: ReadonlyArray<{ x: number; z: number; side: -1 | 1 }> = [-34, -50, -66, -82].flatMap((z) => [
  { x: -17, z, side: -1 as const },
  { x: 17, z, side: 1 as const },
]);

/** 자리 로컬 좌표 → 월드 (로컬 +x = 길 쪽) */
export function plotToWorld(i: number, lx: number, lz: number): { x: number; z: number } {
  const p = PLOTS[i]!;
  return p.side === -1 ? { x: p.x + lx, z: p.z + lz } : { x: p.x - lx, z: p.z - lz };
}

/** 울타리 브릭 치수 (BUILD_SCALE 4: 1x4 브릭 길이 1.264m, 스터드 0.316m) */
export const FENCE_STUD = 0.079 * 4;
export const FENCE_LEN = FENCE_STUD * 4;
const FENCE_NX = 9;
const FENCE_NZ = 8;

/**
 * 울타리 브릭 자리 (로컬): 앞뒤 줄(alongX)은 x로 FENCE_NX개, 옆 줄은 z로 FENCE_NZ개. 줄끼리는 모서리 한 칸(스터드)에서 만나 겹치지 않음.
 * 길 쪽(+x) 옆 줄 가운데 두 개는 입구로 비움
 */
export function fenceBricks(): Array<{ lx: number; lz: number; alongX: boolean }> {
  const p = PLOT_LOCAL.pen;
  const out: Array<{ lx: number; lz: number; alongX: boolean }> = [];
  for (let i = 0; i < FENCE_NX; i++) {
    const x = p.x - p.hx + FENCE_STUD / 2 + FENCE_LEN / 2 + i * FENCE_LEN;
    out.push({ lx: x, lz: p.z - p.hz, alongX: true }, { lx: x, lz: p.z + p.hz, alongX: true });
  }
  for (let i = 0; i < FENCE_NZ; i++) {
    const z = p.z - p.hz + FENCE_STUD / 2 + FENCE_LEN / 2 + i * FENCE_LEN;
    out.push({ lx: p.x - p.hx, lz: z, alongX: false });
    if (i !== FENCE_NZ / 2 - 1 && i !== FENCE_NZ / 2) out.push({ lx: p.x + p.hx, lz: z, alongX: false });
  }
  return out;
}

/** 자리 안 배치 (로컬) */
export const PLOT_LOCAL = {
  /** 울타리: 브릭 길이의 정확한 배수 + 모서리 한 칸 (fenceBricks) → 틈·겹침 없이 모서리 기둥에서 맞물림 */
  pen: { x: -3.5, z: 0.5, hx: (FENCE_NX * FENCE_LEN + FENCE_STUD) / 2, hz: (FENCE_NZ * FENCE_LEN + FENCE_STUD) / 2 },
  /** 훈련 표적 (자리 안쪽), 앉는 자리는 길 쪽으로 TRAIN_SEAT만큼 (길에서 보면 내 등 너머로 표적이 보임) */
  // 표적: 울타리에서 떨어진 길 쪽 빈 땅. 자리(점선 원)는 표적 −z 5m, 사격장(+z) 쪽으로 쏨
  dummy: { x: 8, z: -1 },
  signs: [{ x: 4.2, z: 3.6 }, { x: 4.2, z: -2.6 }],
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
  /** 표적 위치, 앉는 자리까지 거리, 표적→자리 방향 (dx, dz) */
  dummy: { x: number; z: number; reach: number; seat: number; dx: number; dz: number };
  gate: { x: number; z: number; reach: number };
  /** 상점·판매 발판 가운데 (가판대는 발판 뒤 2.6m) */
  shop: { x: number; z: number; reach: number };
  sell: { x: number; z: number; reach: number };
  /** 현상금 사냥꾼 (일일 퀘스트): 사격장 가장자리 왼쪽 벽 앞 */
  quest: { x: number; z: number; reach: number };
  /** 무료 상자: 사격장 가장자리 오른쪽 */
  free: { x: number; z: number; reach: number };
}

export function layoutFor(i: number): BaseLayout {
  const pen = plotToWorld(i, PLOT_LOCAL.pen.x, PLOT_LOCAL.pen.z);
  const dummy = plotFeature(i, PLOT_LOCAL.dummy.x, PLOT_LOCAL.dummy.z);
  return {
    myPlot: i,
    spawn: { x: 0, z: PLOTS[i]!.z - 2 },
    pen: { x: pen.x, z: pen.z, hx: PLOT_LOCAL.pen.hx, hz: PLOT_LOCAL.pen.hz },
    signs: PLOT_LOCAL.signs.map((s) => plotFeature(i, s.x, s.z)),
    // 참고작: 표적 뒤에 서서 사격장(+z) 쪽으로 쏨 → 자리 = 표적 −z 쪽, 표적은 +z로 물러남
    dummy: { x: dummy.x, z: dummy.z, reach: 6, seat: 5, dx: 0, dz: -1 },
    /** 사격 시작: 가장자리 노란 선 앞 (x는 협곡 폭 안) */
    // 체크 띠(EDGE_Z − 3.2 ~ EDGE_Z)에 발을 들이면 바로 사격 시작
    gate: { x: 0, z: EDGE_Z - 3.2, reach: 18 },
    shop: { x: 9.6, z: -15, reach: 1.7 },
    // 동물 팔기: 입구 왼쪽 앞 (총 상점과 마주 봄)
    sell: { x: -9.6, z: -15, reach: 1.7 },
    // 출발선(체크 띠) 바로 뒤 양옆: 사격장으로 가며 보이게
    quest: { x: -7.6, z: -11, reach: 2.4 },
    free: { x: 7.6, z: -11, reach: 2.2 },
  };
}

/** 내 자리 기준 월드 배치 (GameApp·PenView·BaseScene이 씀). 멀티에서 자리를 받으면 setMyPlot으로 바뀜 (씬을 만들기 전에) */
export const BASE_LAYOUT: BaseLayout = layoutFor(0);

export function setMyPlot(i: number): void {
  if (i < 0 || i >= PLOTS.length) return;
  Object.assign(BASE_LAYOUT, layoutFor(i));
}
