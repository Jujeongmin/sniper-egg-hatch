/** 기지 배치 (월드 m). 플레이어 시작 = 원점, +z = 앞 */
export const BASE_LAYOUT = {
  spawn: { x: 0, z: 4 },
  /** 울타리: 가운데, 반폭(x), 반깊이(z) */
  pen: { x: -11, z: 2, hx: 6, hz: 4.5 },
  dummy: { x: 7, z: -2, reach: 6, seat: 3.8 },
  gate: { x: 0, z: -12, reach: 2.6 },
  shop: { x: 14, z: 12, reach: 3.2 },
  /** 걸어 다닐 수 있는 범위 (반경) */
  walkRadius: 26,
} as const;
