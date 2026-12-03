/**
 * 작은 브릭 동물 생성기 (시험, 사용자 2026-12-03 "작은 브릭 여러 개로 디테일, 원작처럼").
 * 도형(타원체·캡슐)으로 모양을 잡고 1/3 스터드 칸으로 채움 → 겉칸만 남김. 돌기는 없음 (오돌토돌해 징그러움). 눈은 둥근 브릭.
 * 색칠은 도형마다 함수로 (배·무늬·발굽), 코·볼은 칸을 덮어 칠함.
 * 실행: node tools/fineModels.ts  → src/models/animals/<id>_fine.json (시험용, 게임 목록에는 안 들어감)
 * 단위: 칸. x = 좌우, y = 위 (0 = 바닥), z = 앞(+)
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import { CELL, CELL_H, type BrickModelDef, type BrickPart, type PartGroup } from '../src/models/modelDef.ts';

type V3 = [number, number, number];
type Paint = (x: number, y: number, z: number) => string;
interface Shape { inside: (x: number, y: number, z: number) => boolean; paint: Paint; group: PartGroup }

const BLACK = '#2b2b33';
const WHITE = '#fffaf0';
const PINK = '#ff9eb5';

const solid = (c: string): Paint => () => c;
function ellipsoid(c: V3, r: V3, paint: Paint | string, group: PartGroup = 'body'): Shape {
  return { inside: (x, y, z) => ((x - c[0]) / r[0]) ** 2 + ((y - c[1]) / r[1]) ** 2 + ((z - c[2]) / r[2]) ** 2 <= 1, paint: typeof paint === 'string' ? solid(paint) : paint, group };
}
function capsule(a: V3, b: V3, r: number, paint: Paint | string, group: PartGroup = 'body'): Shape {
  const d: V3 = [b[0] - a[0], b[1] - a[1], b[2] - a[2]];
  const dd = d[0] ** 2 + d[1] ** 2 + d[2] ** 2;
  return {
    inside: (x, y, z) => {
      const t = Math.max(0, Math.min(1, ((x - a[0]) * d[0] + (y - a[1]) * d[1] + (z - a[2]) * d[2]) / dd));
      return (x - a[0] - d[0] * t) ** 2 + (y - a[1] - d[1] * t) ** 2 + (z - a[2] - d[2] * t) ** 2 <= r * r;
    },
    paint: typeof paint === 'string' ? solid(paint) : paint,
    group,
  };
}
/** 좌우 대칭 한 쌍 */
const pair = (f: (s: 1 | -1) => Shape): Shape[] => [f(-1), f(1)];

interface Mark { at: V3; color: string; group?: PartGroup }
/** 둥근 눈 (예전 모델처럼 round-1x1 작게): 칸 좌표 x(바깥쪽 +), y. 머리 앞면을 찾아 살짝 튀어나오게 붙임 */
interface Eye { x: number; y: number; size?: number; color?: string }

function build(id: string, shapes: Shape[], marks: Mark[] = [], eyes: Eye[] = []): BrickModelDef {
  const R = 30;
  const cells = new Map<string, { c: string; g: PartGroup }>();
  const key = (x: number, y: number, z: number): string => `${x},${y},${z}`;
  for (let x = -R; x <= R; x++) for (let y = 0; y <= 2 * R; y++) for (let z = -R; z <= R; z++) {
    // 칸 가운데 (y는 칸 바닥 + 0.5)
    const cy = y + 0.5;
    for (const s of shapes) if (s.inside(x, cy, z)) { cells.set(key(x, y, z), { c: s.paint(x, cy, z), g: s.group }); break; }
  }
  // 코·볼 등: 칸을 덮어 칠함 (없으면 그 자리에 새 칸)
  for (const m of marks) {
    const [x, y, z] = m.at.map(Math.round) as V3;
    const k = key(x, y, z);
    const prev = cells.get(k);
    cells.set(k, { c: m.color, g: m.group ?? prev?.g ?? 'head' });
  }
  const parts: BrickPart[] = [];
  const exposed = (x: number, y: number, z: number): boolean => !cells.has(key(x, y, z));
  for (const [k, v] of cells) {
    const [x, y, z] = k.split(',').map(Number) as V3;
    const surface = exposed(x + 1, y, z) || exposed(x - 1, y, z) || exposed(x, y + 1, z) || (y > 0 && exposed(x, y - 1, z)) || exposed(x, y, z + 1) || exposed(x, y, z - 1);
    if (!surface) continue;
    const part: BrickPart = { brick: 'cell', x: x * CELL, y: y * CELL_H, z: z * CELL, color: v.c };
    if (v.g !== 'body') part.group = v.g;
    parts.push(part);
  }
  // 눈: 검은 동그라미 + 위 바깥에 흰 반짝임 (네모 칸 눈은 무서워 보임, 사용자 2026-12-03 "징그럽다")
  const q = (v: number): number => Math.round(v * 4) / 4;
  for (const e of eyes) {
    for (const s of [-1, 1]) {
      const cx = Math.round(s * e.x), cy = Math.round(e.y);
      let zmax = -Infinity;
      for (let z = -R; z <= R; z++) if (cells.has(key(cx, cy, z))) zmax = z;
      if (!Number.isFinite(zmax)) throw new Error(`${id}: eye has no face at ${cx},${cy}`);
      const face = (zmax + 0.5) * CELL; // 앞면 (스터드)
      const sc = e.size ?? 0.55;
      const zc = Math.ceil((face - 0.15) * 4) / 4;
      const yc = (cy + 0.5) * CELL_H; // 눈 가운데 높이 (플레이트)
      parts.push({ brick: 'round-1x1', x: q(s * e.x * CELL), y: q(yc - 1.5 * sc), z: zc, scale: sc, color: e.color ?? BLACK, group: 'head' });
      // 반짝임: 눈 위 바깥쪽, 조금 더 앞
      parts.push({ brick: 'round-1x1', x: q(s * e.x * CELL), y: q(yc + 1.5 * sc * 0.35), z: zc + 0.25, scale: 0.25, color: WHITE, group: 'head' });
    }
  }
  // 숫자 깔끔하게
  for (const p of parts) { p.x = +p.x.toFixed(4); p.y = +p.y.toFixed(4); p.z = +p.z.toFixed(4); }
  return { id, parts };
}

/** 다리 넷: 앞왼·뒤오 = legA, 앞오·뒤왼 = legB */
function legs(x: number, z: number, top: number, r: number, color: string, hoof: string, hoofH = 1.5): Shape[] {
  const p: Paint = (_x, y) => (y < hoofH ? hoof : color);
  return [
    capsule([-x, 0.5, z], [-x, top, z], r, p, 'legA'), capsule([x, 0.5, -z], [x, top, -z], r, p, 'legA'),
    capsule([x, 0.5, z], [x, top, z], r, p, 'legB'), capsule([-x, 0.5, -z], [-x, top, -z], r, p, 'legB'),
  ];
}

/** 분홍 볼: 눈 아래 바깥쪽 칸 두 개씩 */
const cheeks = (x: number, y: number, z: number): Mark[] => [-1, 1].flatMap((s): Mark[] => [{ at: [s * x, y, z], color: PINK }, { at: [s * (x + 1), y, z - 1], color: PINK }]);

// ---------- 시험 3종 (꼬마 비율: 머리 크게, 다리 짧게) ----------

function deer(): BrickModelDef {
  const BODY = '#c08a5c', LIGHT = '#f0dcbc', DARK = '#7a5230', HOOF = '#5a3f2c';
  // 등에 큰 흰 점 몇 개 (꽃사슴). 자잘한 점은 잡음처럼 보여서 뺌
  const spots: V3[] = [[2.4, 9.6, 2], [2.6, 9, -1.5], [2.2, 9.9, -4], [1.4, 10.6, 0]];
  const body: Paint = (x, y, z) => {
    if (y < 6.6) return LIGHT;
    for (const [sx, sy, sz] of spots) if ((Math.abs(x) - sx) ** 2 + (y - sy) ** 2 + (z - sz) ** 2 < 0.9) return WHITE;
    return BODY;
  };
  return build('deer_fine', [
    ellipsoid([0, 13.4, 8.4], [1.7, 1.4, 1.3], LIGHT, 'head'),
    ellipsoid([0, 14.8, 5.8], [3.4, 3.1, 3.0], BODY, 'head'),
    ...pair((s) => ellipsoid([s * 3.9, 16.4, 5], [1.7, 0.75, 0.6], BODY, 'head')),
    ...pair((s) => capsule([s * 1.4, 17.2, 5.4], [s * 2, 19.6, 5.1], 0.6, DARK, 'head')),
    ...pair((s) => capsule([s * 1.9, 18.6, 5.2], [s * 3, 19.6, 5.8], 0.5, DARK, 'head')),
    capsule([0, 9.5, 3.2], [0, 12.4, 4.8], 1.7, BODY),
    ellipsoid([0, 8.6, -0.2], [3.2, 2.9, 5.2], body),
    ellipsoid([0, 9.8, -5.4], [0.9, 1.1, 0.9], WHITE, 'tail'),
    ...legs(1.8, 3.2, 6.4, 1.05, BODY, HOOF),
  ], [
    { at: [0, 13.8, 9.6], color: BLACK }, { at: [0, 13.8, 9.4], color: BLACK },
    ...cheeks(2.4, 13.6, 8.1),
  ], [{ x: 1.6, y: 15.2 }]);
}

function bunny(): BrickModelDef {
  const FUR = WHITE, IN = '#ffc2d1';
  return build('bunny_fine', [
    ellipsoid([0, 9.6, 5.1], [1.2, 1, 0.9], '#ffe4ea', 'head'),
    ellipsoid([0, 10.4, 2.4], [3.4, 3.1, 2.9], FUR, 'head'),
    // 귀: 앞면은 분홍 안쪽
    ...pair((s) => capsule([s * 1.3, 12.6, 1.8], [s * 2, 17.4, 1.1], 1, (_x, _y, z) => (z > 1.8 ? IN : FUR), 'head')),
    ellipsoid([0, 4.8, -0.8], [2.9, 2.9, 3.2], FUR),
    ellipsoid([0, 5.4, -4.2], [1.3, 1.3, 1.2], WHITE, 'tail'),
    ...legs(1.7, 1.6, 2.2, 1.05, FUR, '#ffe4ea', 0.9),
  ], [
    { at: [0, 10, 6], color: PINK },
    ...cheeks(2.2, 9.4, 4.8),
  ], [{ x: 1.5, y: 10.9 }]);
}

function badger(): BrickModelDef {
  const GREY = '#9a9aa6', DARK = '#3a3a44';
  // 얼굴: 흰 바탕에 눈 위로 지나는 진한 줄 두 개 (눈은 줄 위에 있어도 반짝임으로 보임)
  const face: Paint = (x, y) => (Math.abs(x) >= 1.1 && Math.abs(x) <= 2.2 && y > 7 ? DARK : WHITE);
  return build('badger_fine', [
    ellipsoid([0, 5.8, 9.2], [1.3, 1.1, 1.2], WHITE, 'head'),
    ellipsoid([0, 6.8, 6.6], [3.0, 2.8, 2.8], face, 'head'),
    ...pair((s) => ellipsoid([s * 2.4, 9.4, 5.8], [0.9, 0.7, 0.5], DARK, 'head')),
    ellipsoid([0, 5, -0.4], [3.2, 2.7, 5], (_x, y) => (y < 3.4 ? DARK : GREY)),
    ellipsoid([0, 5.8, -5.6], [1.1, 1, 1.2], GREY, 'tail'),
    ...legs(2, 3, 2.8, 1.05, DARK, DARK),
  ], [
    { at: [0, 6, 10.4], color: BLACK }, { at: [0, 6, 10.2], color: BLACK },
    ...cheeks(2.1, 5.8, 8.6),
  ], [{ x: 1.4, y: 7.4 }]);
}

const out = 'src/models/animals';
mkdirSync(out, { recursive: true });
for (const def of [deer(), bunny(), badger()]) {
  writeFileSync(`${out}/${def.id}.json`, JSON.stringify(def));
  console.log(def.id, def.parts.length, 'parts');
}
