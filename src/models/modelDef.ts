/** 브릭 모델 데이터 (three 없음: 생성기·테스트·게임 공용) */
/** world/kit.ts의 BrickName과 같아야 함 */
export type BrickName = 'brick-2x4' | 'brick-2x2' | 'brick-1x2' | 'brick-1x4' | 'brick-1x6' | 'slope-2x4' | 'corner-2x2' | 'plate-1x2' | 'plate-1x4' | 'plate-2x2' | 'plate-2x4' | 'round-1x1';
export const BRICK_NAMES: readonly BrickName[] = ['brick-2x4', 'brick-2x2', 'brick-1x2', 'brick-1x4', 'brick-1x6', 'slope-2x4', 'corner-2x2', 'plate-1x2', 'plate-1x4', 'plate-2x2', 'plate-2x4', 'round-1x1'];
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
  if (def.parts.length < 1 || def.parts.length > 400) errs.push(`parts count ${def.parts.length}`);
  def.parts.forEach((p, i) => {
    if (!BRICK_NAMES.includes(p.brick)) errs.push(`${i}: brick ${p.brick}`);
    if (!Number.isInteger(p.x * 4) || !Number.isInteger(p.z * 4)) errs.push(`${i}: x/z not quarter-stud`);
    if (!Number.isInteger(p.y * 4)) errs.push(`${i}: y not quarter-plate`);
    if (!/^#[0-9a-f]{6}$/i.test(p.color)) errs.push(`${i}: color ${p.color}`);
    if (p.rotY !== undefined && ![0, 1, 2, 3].includes(p.rotY)) errs.push(`${i}: rotY`);
    if (p.group !== undefined && !PART_GROUPS.includes(p.group)) errs.push(`${i}: group`);
    if (p.scale !== undefined && !(p.scale >= 0.25 && p.scale <= 1)) errs.push(`${i}: scale`);
  });
  return errs;
}
