/**
 * 작은 브릭 동물 생성기 (시험, 사용자 2026-12-03 "작은 브릭 여러 개로 디테일, 원작처럼").
 * 도형(타원체·캡슐)으로 모양을 잡고 1/3 스터드 칸으로 채움 → 겉칸만 남김 → 윗면이 드러난 칸에 작은 돌기.
 * 색칠은 도형마다 함수로 (배·무늬·발굽), 눈·코는 마지막에 칸을 덮어 칠함.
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
/** 눈: 검은 칸 2×2 + 위 바깥쪽에 흰 반짝임 1칸 */
function eyes(x: number, y: number, z: number): Mark[] {
  const m: Mark[] = [];
  for (const s of [-1, 1]) {
    for (const dy of [0, 1]) m.push({ at: [s * x, y + dy, z], color: BLACK }, { at: [s * (x + 1), y + dy, z - 1], color: BLACK });
    m.push({ at: [s * x, y + 1, z], color: WHITE });
  }
  return m;
}

function build(id: string, shapes: Shape[], marks: Mark[] = []): BrickModelDef {
  const R = 30;
  const cells = new Map<string, { c: string; g: PartGroup }>();
  const key = (x: number, y: number, z: number): string => `${x},${y},${z}`;
  for (let x = -R; x <= R; x++) for (let y = 0; y <= 2 * R; y++) for (let z = -R; z <= R; z++) {
    // 칸 가운데 (y는 칸 바닥 + 0.5)
    const cy = y + 0.5;
    for (const s of shapes) if (s.inside(x, cy, z)) { cells.set(key(x, y, z), { c: s.paint(x, cy, z), g: s.group }); break; }
  }
  // 눈·코 등: 가장 가까운 겉칸을 덮어 칠함 (없으면 그 자리에 새 칸)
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
    // 윗면이 드러난 칸에 작은 돌기 (2칸마다 하나: 너무 촘촘하면 오돌토돌 잡음처럼 보임)
    if (exposed(x, y + 1, z) && (x + z) % 2 === 0) {
      const st: BrickPart = { brick: 'stud', x: x * CELL, y: (y + 1) * CELL_H, z: z * CELL, color: v.c };
      if (v.g !== 'body') st.group = v.g;
      parts.push(st);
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

// ---------- 시험 3종 ----------

function deer(): BrickModelDef {
  const BODY = '#b5835a', LIGHT = '#e8cfa8', DARK = '#7a5230', HOOF = '#4a3426';
  // 등에 흰 반점 (꽃사슴)
  const body: Paint = (x, y, z) => (y < 8.6 ? LIGHT : y > 11.5 && (Math.abs(x) + z * 3) % 5 === 0 && Math.abs(z) < 5 ? WHITE : BODY);
  return build('deer_fine', [
    // 머리 (앞에 있는 것부터: 겹치면 먼저 것 색)
    ellipsoid([0, 16.2, 10.6], [1.5, 1.3, 1.6], LIGHT, 'head'),
    ellipsoid([0, 17.5, 8.3], [2.4, 2.3, 2.5], BODY, 'head'),
    ...pair((s) => ellipsoid([s * 3, 19, 7.4], [1.5, 0.7, 0.6], BODY, 'head')),
    ...pair((s) => capsule([s * 1.2, 19.5, 7.5], [s * 2.2, 24, 7], 0.55, DARK, 'head')),
    ...pair((s) => capsule([s * 1.8, 22, 7.2], [s * 3.6, 23.2, 8.2], 0.5, DARK, 'head')),
    capsule([0, 12, 5], [0, 16, 7.5], 1.7, (x, y, z) => (z > 6 && y < 14.5 ? LIGHT : BODY)),
    ellipsoid([0, 10.5, 0], [3.1, 2.9, 6.6], body),
    ellipsoid([0, 11.6, -6.8], [1, 1.3, 1], WHITE, 'tail'),
    ...legs(1.9, 4.2, 9, 1.05, BODY, HOOF),
  ], [
    ...eyes(1.6, 17.5, 10),
    { at: [0, 16, 12.2], color: BLACK }, { at: [-1, 16, 12], color: BLACK }, { at: [1, 16, 12], color: BLACK },
  ]);
}

function bunny(): BrickModelDef {
  const FUR = WHITE, IN = '#ffc2d1';
  return build('bunny_fine', [
    ellipsoid([0, 9.6, 4.6], [1.2, 1, 1], '#ffd6e0', 'head'),
    ellipsoid([0, 10, 2.4], [3, 2.7, 2.6], FUR, 'head'),
    // 긴 귀: 앞면은 분홍 안쪽
    ...pair((s) => capsule([s * 1.2, 12, 1.8], [s * 1.8, 18.5, 1], 0.95, (_x, _y, z) => (z > 1.7 ? IN : FUR), 'head')),
    ellipsoid([0, 5.2, -0.6], [3.1, 3.2, 3.6], FUR),
    ellipsoid([0, 5.6, -4.4], [1.4, 1.4, 1.3], WHITE, 'tail'),
    ...legs(1.8, 1.8, 2.6, 1.1, FUR, '#ffd6e0', 0.9),
  ], [
    ...eyes(1.5, 10.2, 4.4),
    { at: [0, 9.7, 5.6], color: PINK },
    ...[-1, 1].map((s): Mark => ({ at: [s * 2.4, 9, 4.2], color: PINK })),
  ]);
}

function badger(): BrickModelDef {
  const GREY = '#8a8a96', DARK = BLACK;
  // 얼굴: 흰 바탕에 눈을 지나는 검은 줄 두 개 (가운데는 흰 줄)
  const face: Paint = (x) => (Math.abs(x) >= 0.6 && Math.abs(x) <= 1.6 ? DARK : WHITE);
  return build('badger_fine', [
    ellipsoid([0, 5.6, 9.4], [1.3, 1.1, 1.5], face, 'head'),
    ellipsoid([0, 6.4, 7], [2.5, 2.3, 2.6], face, 'head'),
    ...pair((s) => ellipsoid([s * 2.2, 8.6, 6.2], [0.8, 0.6, 0.5], DARK, 'head')),
    ellipsoid([0, 5.2, 0], [3.3, 2.7, 6], (_x, y) => (y < 3.8 ? DARK : GREY)),
    ellipsoid([0, 6, -6.4], [1.1, 1, 1.4], GREY, 'tail'),
    ...legs(2.1, 3.6, 3.4, 1.1, DARK, DARK),
  ], [
    { at: [0, 5.6, 11], color: BLACK },
    ...[-1, 1].map((s): Mark => ({ at: [s * 1.6, 7, 9.2], color: '#111118' })),
  ]);
}

const out = 'src/models/animals';
mkdirSync(out, { recursive: true });
for (const def of [deer(), bunny(), badger()]) {
  writeFileSync(`${out}/${def.id}.json`, JSON.stringify(def));
  console.log(def.id, def.parts.length, 'parts');
}
