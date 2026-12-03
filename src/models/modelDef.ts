/** 브릭 모델 데이터 (three 없음: 생성기·테스트·게임 공용) */
/** world/kit.ts의 BrickName과 같아야 함 */
export type BrickName = 'brick-2x4' | 'brick-2x2' | 'brick-1x2' | 'brick-1x4' | 'brick-1x6' | 'slope-2x4' | 'corner-2x2' | 'plate-1x2' | 'plate-1x4' | 'plate-2x2' | 'plate-2x4' | 'round-1x1' | 'cell' | 'stud';
export const BRICK_NAMES: readonly BrickName[] = ['brick-2x4', 'brick-2x2', 'brick-1x2', 'brick-1x4', 'brick-1x6', 'slope-2x4', 'corner-2x2', 'plate-1x2', 'plate-1x4', 'plate-2x2', 'plate-2x4', 'round-1x1', 'cell', 'stud'];
/**
 * 작은 브릭 (사용자 2026-12-03 "작은 브릭 여러 개로 디테일"): cell = 한 변 1/3 스터드 정육면체 (모서리 깎음), stud = 그 위 작은 돌기.
 * 키트 GLB가 아니라 코드로 만든 지오메트리 (world/kit.ts). 위치는 CELL 격자 (x·z = 1/3 스터드, y = CELL_H 플레이트)
 */
export const CELL = 1 / 3;
export const CELL_H = (CELL * 0.079) / 0.032;
/** 움직임 그룹: legA/legB = 번갈아 흔드는 다리 쌍, head = 끄덕, tail = 좌우, body = 몸 */
export type PartGroup = 'body' | 'legA' | 'legB' | 'head' | 'tail';
export const PART_GROUPS: readonly PartGroup[] = ['body', 'legA', 'legB', 'head', 'tail'];

export interface BrickPart {
  brick: BrickName;
  /** 스터드 단위 (0.25 배수), 브릭 가운데 */
  x: number;
  z: number;
  /** 플레이트 단위 (정수, 브릭 = 3), 브릭 바닥 */
  y: number;
  /** 90° 단위 */
  rotY?: 0 | 1 | 2 | 3;
  color: string;
  group?: PartGroup;
  /** 0.25..1, 작은 장식(눈 등) */
  scale?: number;
}

export interface BrickModelDef { id: string; parts: BrickPart[] }

export function validateModel(def: BrickModelDef): string[] {
  const errs: string[] = [];
  if (!def || typeof def.id !== 'string' || !Array.isArray(def.parts)) return ['shape'];
  const fine = def.parts.some((p) => p.brick === 'cell');
  if (def.parts.length < 1 || def.parts.length > (fine ? 3000 : 400)) errs.push(`parts count ${def.parts.length}`);
  def.parts.forEach((p, i) => {
    if (!BRICK_NAMES.includes(p.brick)) errs.push(`${i}: brick ${p.brick}`);
    if (p.brick === 'cell' || p.brick === 'stud') {
      // 작은 브릭: CELL 격자 위
      const near = (v: number): boolean => Math.abs(v - Math.round(v)) < 1e-3;
      if (!near(p.x / CELL) || !near(p.z / CELL)) errs.push(`${i}: x/z not on cell grid`);
      if (!near((p.y / CELL_H) * 4)) errs.push(`${i}: y not on cell grid`);
    } else {
      if (!Number.isInteger(p.x * 4) || !Number.isInteger(p.z * 4)) errs.push(`${i}: x/z not quarter-stud`);
      if (!Number.isInteger(p.y * 4)) errs.push(`${i}: y not quarter-plate`);
    }
    if (!/^#[0-9a-f]{6}$/i.test(p.color)) errs.push(`${i}: color ${p.color}`);
    if (p.rotY !== undefined && ![0, 1, 2, 3].includes(p.rotY)) errs.push(`${i}: rotY`);
    if (p.group !== undefined && !PART_GROUPS.includes(p.group)) errs.push(`${i}: group`);
    if (p.scale !== undefined && !(p.scale >= 0.25 && p.scale <= 1)) errs.push(`${i}: scale`);
  });
  return errs;
}
