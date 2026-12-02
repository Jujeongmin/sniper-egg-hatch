/**
 * 브릭 모델 생성기: 템플릿(네발·새·총) + 종별 옵션 → src/models/{animals,guns}/<id>.json
 * 실행: node tools/genModels.ts  (결과 JSON은 커밋. 모델을 고칠 때는 여기 옵션을 고치고 다시 실행)
 * 좌표: x·z = 스터드(0.5 배수), y = 플레이트(브릭 = 3). 동물은 +z가 앞, 총은 -z가 총구.
 * 디자인: 데이즈팝 톤의 통통한 장난감. 참고작 동물 디자인을 따라 하지 않음.
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import type { BrickModelDef, BrickName, BrickPart, PartGroup } from '../src/models/modelDef.ts';
import { GUN_DESIGNS } from './gunDesigns.ts';
import { eggDesign } from './eggDesign.ts';

type P = Omit<BrickPart, 'color'> & { color?: string };
class B {
  parts: BrickPart[] = [];
  readonly color: string;
  constructor(color: string) { this.color = color; }
  add(brick: BrickName, x: number, y: number, z: number, o: { rot?: 0 | 1 | 2 | 3; color?: string; group?: PartGroup; scale?: number } = {}): this {
    const p: P = { brick, x, y, z };
    if (o.scale) p.scale = o.scale;
    if (o.rot) p.rotY = o.rot;
    if (o.group && o.group !== 'body') p.group = o.group;
    this.parts.push({ ...p, color: o.color ?? this.color } as BrickPart);
    return this;
  }
  /** 같은 브릭을 n개 쌓기 */
  stack(brick: BrickName, x: number, y: number, z: number, n: number, o: { rot?: 0 | 1 | 2 | 3; color?: string; group?: PartGroup } = {}): this {
    const h = brick.startsWith('plate') ? 1 : 3;
    for (let i = 0; i < n; i++) this.add(brick, x, y + i * h, z, o);
    return this;
  }
}

const BLACK = '#2b2b33';
const CHEEK = '#ff9eb5';
const EAR_IN = '#ffc2d1';
/** 색을 어둡게 (발굽·발바닥) */
function shade(hex: string, k: number): string {
  const n = parseInt(hex.slice(1), 16);
  const f = (v: number): string => Math.max(0, Math.min(255, Math.round(v * k))).toString(16).padStart(2, '0');
  return '#' + f(n >> 16) + f((n >> 8) & 255) + f(n & 255);
}
/** 눈 한 쌍: 흰자 + 눈동자 + 반짝임 (머리 앞면에 반쯤 박힘) */
function eyes(b: B, y: number, z: number, x = 0.5, big = false, group: PartGroup = 'head'): void {
  for (const sx of [-x, x]) {
    // 참고작 눈: 검은 눈알 + 위쪽에 작은 흰 반짝임 (흰자 판은 옆으로 삐져나와 이상해 보여서 뺌, 2026-12-02)
    b.add('round-1x1', sx, y + 0.25, z + 0.25, { color: BLACK, group, scale: big ? 0.6 : 0.5 });
    b.add('round-1x1', sx, y + 0.75, z + 0.5, { color: WHITE, group, scale: 0.25 });
  }
}
const WHITE = '#fffaf0';

interface Quad {
  color: string;
  belly?: string;
  legH?: number; // 다리 브릭 수
  legColor?: string;
  bodyH?: number; // 몸통 브릭 수
  long?: boolean; // 몸통 2x4(긴) / 2x2(짧은)
  headH?: number;
  headColor?: string;
  snout?: string | null;
  ears?: 'tall' | 'pointy' | 'round' | 'none';
  earColor?: string;
  tail?: 'puff' | 'long' | 'big' | 'curl' | 'stripe' | 'none';
  tailColor?: string;
  foot?: string;
  cheeks?: boolean;
  extra?: (b: B, k: { legTop: number; bodyTop: number; headY: number; headTop: number; front: number; back: number }) => void;
}

function quadruped(id: string, o: Quad): BrickModelDef {
  const b = new B(o.color);
  const legH = o.legH ?? 1;
  const bodyH = o.bodyH ?? 1;
  const headH = o.headH ?? 1;
  const long = o.long ?? true;
  const half = long ? 2 : 1; // 몸통 앞뒤 반길이 (스터드)
  const legZ = long ? 1.5 : 0.5;
  const legColor = o.legColor ?? o.color;
  // 다리: 앞왼·뒤오 = legA, 앞오·뒤왼 = legB
  const foot = o.foot ?? shade(legColor, 0.72);
  for (const [x, z, g] of [[-0.5, legZ, 'legA'], [0.5, -legZ, 'legA'], [0.5, legZ, 'legB'], [-0.5, -legZ, 'legB']] as const) {
    b.add('round-1x1', x, 0, z, { color: foot, group: g });
    if (legH > 1) b.stack('round-1x1', x, 3, z, legH - 1, { color: legColor, group: g });
  }
  const legTop = legH * 3;
  // 몸통
  for (let i = 0; i < bodyH; i++) {
    const c = i === 0 && o.belly ? o.belly : o.color;
    if (long) b.add('brick-2x4', 0, legTop + i * 3, 0, { rot: 1, color: c });
    else b.add('brick-2x2', 0, legTop + i * 3, 0, { color: c });
  }
  const bodyTop = legTop + bodyH * 3;
  // 머리: 몸통 앞 위
  const front = half;
  const headY = bodyTop - 2;
  const headColor = o.headColor ?? o.color;
  b.stack('brick-2x2', 0, headY, front + 0.5, headH, { color: headColor, group: 'head' });
  const headTop = headY + headH * 3;
  // 눈: 머리 앞면 위쪽에 1x1 둥근 검정 두 개를 반쯤 앞으로
  eyes(b, headTop - 2.25, front + 1.25);
  if (o.snout !== null) {
    b.add('plate-1x2', 0, headY, front + 2, { color: o.snout ?? WHITE, group: 'head' });
    // 코: 주둥이 끝 위
    b.add('round-1x1', 0, headY + 1, front + 2.25, { color: BLACK, group: 'head', scale: 0.4 });
  }
  if (o.cheeks !== false) for (const sx of [-0.75, 0.75]) b.add('round-1x1', sx, headY + 0.5, front + 1.5, { color: CHEEK, group: 'head', scale: 0.3 });
  // 귀
  const earC = o.earColor ?? headColor;
  switch (o.ears ?? 'round') {
    case 'tall':
      b.stack('round-1x1', -0.5, headTop, front, 3, { color: earC, group: 'head' });
      b.stack('round-1x1', 0.5, headTop, front, 3, { color: earC, group: 'head' });
      for (const sx of [-0.5, 0.5]) b.add('round-1x1', sx, headTop + 3, front + 0.25, { color: EAR_IN, group: 'head', scale: 0.6 });
      break;
    case 'pointy':
      b.add('plate-1x2', 0, headTop, front, { color: earC, group: 'head' });
      b.add('round-1x1', -0.5, headTop + 1, front, { color: earC, group: 'head' });
      b.add('round-1x1', 0.5, headTop + 1, front, { color: earC, group: 'head' });
      for (const sx of [-0.5, 0.5]) b.add('round-1x1', sx, headTop + 1.5, front + 0.25, { color: EAR_IN, group: 'head', scale: 0.5 });
      break;
    case 'round':
      b.add('round-1x1', -0.5, headTop, front, { color: earC, group: 'head' });
      b.add('round-1x1', 0.5, headTop, front, { color: earC, group: 'head' });
      break;
    case 'none':
      break;
  }
  // 꼬리
  const back = -half;
  const tc = o.tailColor ?? o.color;
  switch (o.tail ?? 'puff') {
    case 'puff': b.add('round-1x1', 0, bodyTop - 3, back - 0.5, { color: tc, group: 'tail' }); break;
    case 'curl': b.add('round-1x1', 0, bodyTop - 2, back - 0.5, { color: tc, group: 'tail' }); b.add('round-1x1', 0, bodyTop + 1, back - 0.5, { color: tc, group: 'tail' }); break;
    case 'long': b.add('brick-1x2', 0, bodyTop - 3, back - 1, { rot: 1, color: tc, group: 'tail' }); break;
    case 'big':
      b.add('brick-1x2', 0, bodyTop - 3, back - 1, { rot: 1, color: tc, group: 'tail' });
      b.add('brick-2x2', 0, bodyTop, back - 1.5, { color: tc, group: 'tail' });
      b.add('brick-1x2', 0, bodyTop + 3, back - 1.5, { rot: 1, color: WHITE, group: 'tail' });
      break;
    case 'stripe':
      b.add('round-1x1', 0, bodyTop - 3, back - 0.5, { color: tc, group: 'tail' });
      b.add('round-1x1', 0, bodyTop - 3, back - 1.5, { color: BLACK, group: 'tail' });
      b.add('round-1x1', 0, bodyTop - 3, back - 2.5, { color: tc, group: 'tail' });
      break;
    case 'none': break;
  }
  o.extra?.(b, { legTop, bodyTop, headY, headTop, front, back });
  return { id, parts: b.parts };
}

interface Bird { color: string; belly?: string; beak?: string; legColor?: string; bodyH?: number; tuft?: string; bigEyes?: boolean; wing?: string }
function bird(id: string, o: Bird): BrickModelDef {
  const b = new B(o.color);
  const legC = o.legColor ?? '#ff9f1c';
  b.add('round-1x1', -0.5, 0, 0, { color: legC, group: 'legA' });
  b.add('round-1x1', 0.5, 0, 0, { color: legC, group: 'legB' });
  const bodyH = o.bodyH ?? 2;
  for (let i = 0; i < bodyH; i++) b.add('brick-2x2', 0, 3 + i * 3, 0, { color: i === 0 && o.belly ? o.belly : o.color });
  const top = 3 + bodyH * 3;
  const wing = o.wing ?? o.color;
  b.add('brick-1x2', -1.5, top - 5, 0, { rot: 1, color: wing, group: 'tail' });
  b.add('brick-1x2', 1.5, top - 5, 0, { rot: 1, color: wing, group: 'tail' });
  b.add('brick-2x2', 0, top, 0, { color: o.color, group: 'head' });
  const eyeC = o.bigEyes ? '#ffd23f' : BLACK;
  if (o.bigEyes) for (const sx of [-0.5, 0.5]) b.add('round-1x1', sx, top + 0.75, 0.75, { color: eyeC, group: 'head', scale: 0.85 });
  eyes(b, top + 0.75, o.bigEyes ? 1 : 0.75, 0.5, !!o.bigEyes);
  for (const sx of [-0.75, 0.75]) b.add('round-1x1', sx, top + 0.25, 0.75, { color: CHEEK, group: 'head', scale: 0.3 });
  if (o.bigEyes) { b.add('plate-1x2', 0, top + 4, 1, { color: BLACK, group: 'head' }); }
  b.add('plate-1x2', 0, top, 2, { rot: 1, color: o.beak ?? '#ff9f1c', group: 'head' });
  if (o.tuft) { b.add('round-1x1', -0.5, top + 3, 0, { color: o.tuft, group: 'head' }); b.add('round-1x1', 0.5, top + 3, -0.5, { color: o.tuft, group: 'head' }); }
  b.add('plate-1x2', 0, 3, -1.5, { color: o.color });
  return { id, parts: b.parts };
}


// ---------- 추가 템플릿 (뱀·개구리·거북·벌레·고래·두발) ----------

interface Snake { color: string; belly?: string; spot?: string; segs?: number; heads?: number; crest?: string; horn?: string }
/** 뱀·지렁용·히드라: 2x2 마디가 위아래로 꿈틀 (마디마다 legA/legB 번갈아) */
function snake(id: string, o: Snake): BrickModelDef {
  const b = new B(o.color);
  const segs = o.segs ?? 5;
  for (let i = 0; i < segs; i++) {
    const g: PartGroup = i % 2 ? 'legA' : 'legB';
    b.add('brick-2x2', 0, 0, -i * 2, { color: i % 2 && o.belly ? o.belly : o.color, group: g });
    if (o.spot && i % 2 === 0) b.add('round-1x1', 0, 3, -i * 2, { color: o.spot, group: g, scale: 0.6 });
  }
  b.add('round-1x1', 0, 0, -segs * 2 + 0.5, { color: o.color, group: 'tail', scale: 0.8 });
  const heads = o.heads ?? 1;
  const xs = heads === 1 ? [0] : heads === 2 ? [-1, 1] : [-1.5, 0, 1.5];
  for (const hx of xs) {
    const hy = heads === 1 ? 2 : 4;
    if (heads > 1) b.stack('round-1x1', hx, 2, 1, 1, { color: o.color, group: 'head' });
    b.add('brick-2x2', hx, hy, 1.5, { color: o.color, group: 'head' });
    eyes(b, hy + 1, 2.25, 0.5);
    b.add('plate-1x2', hx, hy, 2.75, { color: '#ff4d6d', group: 'head', scale: 0.4 });
    if (o.crest) b.add('round-1x1', hx, hy + 3, 1, { color: o.crest, group: 'head', scale: 0.7 });
    if (o.horn) for (const sx of [-0.5, 0.5]) b.add('round-1x1', hx + sx, hy + 3, 1.25, { color: o.horn, group: 'head', scale: 0.45 });
  }
  return { id, parts: b.parts };
}

interface Frog { color: string; belly?: string; spot?: string; eye?: string }
/** 개구리·두꺼비: 납작한 넓은 몸, 큰 눈이 위로 */
function frog(id: string, o: Frog): BrickModelDef {
  const b = new B(o.color);
  for (const [x, z, g] of [[-1.5, 1, 'legA'], [1.5, -1, 'legA'], [1.5, 1, 'legB'], [-1.5, -1, 'legB']] as const) b.add('round-1x1', x, 0, z, { color: shade(o.color, 0.8), group: g });
  b.add('brick-2x4', 0, 1, 0, { color: o.belly ?? o.color });
  b.add('plate-2x4', 0, 4, 0, { color: o.color });
  if (o.spot) for (const [x, z] of [[-1, -0.5], [1, 0.5]] as const) b.add('round-1x1', x, 5, z, { color: o.spot, scale: 0.5 });
  for (const sx of [-1, 1]) {
    b.add('round-1x1', sx, 5, 1, { color: o.eye ?? o.color, group: 'head' });
    b.add('round-1x1', sx, 6.5, 1.5, { color: WHITE, group: 'head', scale: 0.55 });
    b.add('round-1x1', sx, 6.75, 1.75, { color: BLACK, group: 'head', scale: 0.35 });
  }
  b.add('plate-1x2', 0, 2, 1.5, { color: '#ff8fab', group: 'head', scale: 0.8 });
  return { id, parts: b.parts };
}

interface Shell { color: string; shell: string; band?: string; legColor?: string; long?: boolean }
/** 거북·아르마딜로: 등딱지(경사 브릭) + 작은 머리 */
function shelled(id: string, o: Shell): BrickModelDef {
  const b = new B(o.color);
  const lc = o.legColor ?? o.color;
  for (const [x, z, g] of [[-1, 1.5, 'legA'], [1, -1.5, 'legA'], [1, 1.5, 'legB'], [-1, -1.5, 'legB']] as const) b.add('round-1x1', x, 0, z, { color: lc, group: g });
  b.add('plate-2x4', 0, 3, 0, { color: o.color, rot: 1 });
  b.add('slope-2x4', 0, 4, 0, { color: o.shell });
  b.add('slope-2x4', 0, 4, 0, { color: o.shell, rot: 2 });
  if (o.band) for (const z of [-1, 0, 1]) b.add('plate-1x2', 0, 7, z, { color: o.band, scale: 0.6 });
  b.add('brick-2x2', 0, 2, 2.5, { color: o.color, group: 'head', scale: 0.8 });
  eyes(b, 4, 3.5, 0.5);
  b.add('round-1x1', 0, 3, -2.5, { color: o.color, group: 'tail', scale: 0.6 });
  return { id, parts: b.parts };
}

interface Bug { color: string; shell: string; glow?: string; tail?: boolean; claws?: boolean }
/** 벌레(풍뎅이·전갈): 6다리, 등껍질, 전갈은 말린 꼬리 + 집게 */
function bug(id: string, o: Bug): BrickModelDef {
  const b = new B(o.color);
  for (const z of [-1, 0, 1]) for (const sx of [-1.25, 1.25]) b.add('round-1x1', sx, 0, z, { color: shade(o.color, 0.7), group: (z + (sx > 0 ? 1 : 0)) % 2 ? 'legA' : 'legB', scale: 0.55 });
  b.add('brick-2x4', 0, 1, 0, { color: o.color, rot: 1 });
  b.add('plate-2x4', 0, 4, 0, { color: o.shell, rot: 1 });
  if (o.glow) for (const z of [-1, 1]) b.add('round-1x1', 0, 5, z, { color: o.glow, scale: 0.5 });
  b.add('brick-2x2', 0, 1, 2.5, { color: o.color, group: 'head', scale: 0.8 });
  eyes(b, 3, 3.25, 0.5);
  if (o.claws) for (const sx of [-1.25, 1.25]) { b.add('round-1x1', sx, 1, 3, { color: o.shell, group: 'head', scale: 0.7 }); b.add('plate-1x2', sx, 3, 3.5, { color: o.shell, group: 'head', scale: 0.6, rot: 1 }); }
  if (o.tail) {
    for (let i = 0; i < 4; i++) b.add('round-1x1', 0, 3 + i * 2, -2.5 - (i < 2 ? i * 0.5 : 1), { color: o.color, group: 'tail', scale: 0.75 });
    b.add('round-1x1', 0, 11, -2.5, { color: o.glow ?? '#ff4d6d', group: 'tail', scale: 0.6 });
  } else {
    for (const sx of [-0.5, 0.5]) b.add('round-1x1', sx, 4, 3, { color: o.shell, group: 'head', scale: 0.4 });
  }
  return { id, parts: b.parts };
}

interface Whale { color: string; belly: string; lift?: number; tusk?: string; spout?: string; size?: number }
/** 고래·물범·바다코끼리: 지느러미 = legA/legB 펄럭, lift = 공중에 뜸(하늘 고래) */
function whale(id: string, o: Whale): BrickModelDef {
  const b = new B(o.color);
  const y0 = o.lift ?? 0;
  const big = (o.size ?? 1) > 1;
  b.add('brick-2x4', 0, y0, 0, { color: o.belly, rot: 1 });
  b.add('brick-2x4', 0, y0 + 3, 0, { color: o.color, rot: 1 });
  if (big) { b.add('brick-2x4', 0, y0 + 6, -0.5, { color: o.color, rot: 1 }); b.add('brick-2x2', 0, y0, 3, { color: o.belly }); b.add('brick-2x2', 0, y0 + 3, 3, { color: o.color }); }
  const front = big ? 4 : 2;
  b.add('brick-2x2', 0, y0 + 1, front + 1, { color: o.color, group: 'head' });
  eyes(b, y0 + 2.75, front + 1.75, 0.5);
  b.add('round-1x1', 0, y0 + 1, front + 2, { color: shade(o.color, 0.6), group: 'head', scale: 0.45 });
  if (o.tusk) for (const sx of [-0.5, 0.5]) b.add('round-1x1', sx, y0, front + 2, { color: o.tusk, group: 'head', scale: 0.4 });
  b.add('plate-2x2', -1.5, y0 + 1, 1, { color: o.color, group: 'legA', scale: 0.8 });
  b.add('plate-2x2', 1.5, y0 + 1, 1, { color: o.color, group: 'legB', scale: 0.8 });
  b.add('round-1x1', 0, y0 + 1, -2.5, { color: o.color, group: 'tail' });
  b.add('plate-2x2', 0, y0 + 2, -3.5, { color: o.color, group: 'tail' });
  if (o.spout) for (let i = 0; i < 3; i++) b.add('round-1x1', 0, y0 + (big ? 9 : 6) + i * 2, 0.5, { color: o.spout, scale: 0.6 - i * 0.12 });
  return { id, parts: b.parts };
}

interface Biped { color: string; face: string; belly?: string; tail?: boolean; ears?: 'round' | 'none'; long?: boolean }
/** 두발 (원숭이·미어캣·나무늘보): 다리 2, 팔 2 (반대 다리와 같이 흔듦) */
function biped(id: string, o: Biped): BrickModelDef {
  const b = new B(o.color);
  const legC = shade(o.color, 0.8);
  b.add('round-1x1', -0.5, 0, 0, { color: legC, group: 'legA' });
  b.add('round-1x1', 0.5, 0, 0, { color: legC, group: 'legB' });
  b.add('brick-2x2', 0, 3, 0, { color: o.belly ?? o.color });
  if (o.long) b.add('brick-2x2', 0, 6, 0, { color: o.color });
  const top = o.long ? 9 : 6;
  for (const [sx, g] of [[-1.25, 'legB'], [1.25, 'legA']] as const) { b.add('round-1x1', sx, top - 3, 0, { color: o.color, group: g, scale: 0.75 }); b.add('round-1x1', sx, top - 5.25, 0, { color: o.color, group: g, scale: 0.75 }); }
  b.add('brick-2x2', 0, top, 0.25, { color: o.color, group: 'head' });
  b.add('plate-1x2', 0, top + 0.5, 1, { color: o.face, group: 'head' });
  eyes(b, top + 1.5, 1.25, 0.5);
  b.add('round-1x1', 0, top + 1, 1.5, { color: BLACK, group: 'head', scale: 0.3 });
  if ((o.ears ?? 'round') === 'round') for (const sx of [-1.25, 1.25]) b.add('round-1x1', sx, top + 1, 0.25, { color: o.face, group: 'head', scale: 0.7 });
  if (o.tail) { b.add('round-1x1', 0, 3, -1.5, { color: o.color, group: 'tail', scale: 0.6 }); b.add('round-1x1', 0, 5, -2, { color: o.color, group: 'tail', scale: 0.6 }); b.add('round-1x1', 0, 7, -1.75, { color: o.color, group: 'tail', scale: 0.6 }); }
  return { id, parts: b.parts };
}

// ---------- 장식 도우미 (네발 extra에서 씀) ----------
type K = { legTop: number; bodyTop: number; headY: number; headTop: number; front: number; back: number };
const wings = (color: string, tip?: string) => (b: B, k: K): void => {
  for (const sx of [-1.75, 1.75]) {
    b.add('plate-2x4', sx, k.bodyTop - 1, -0.5, { color, rot: 1 });
    b.add('plate-2x2', sx > 0 ? 2.25 : -2.25, k.bodyTop, -1, { color: tip ?? color });
  }
};
const antlers = (color: string, wide = false) => (b: B, k: K): void => {
  for (const sx of [-1, 1]) {
    b.stack('round-1x1', sx, k.headTop, k.front - 0.5, 2, { color, group: 'head' });
    b.add('round-1x1', sx * 1.5, k.headTop + 6, k.front - 0.5, { color, group: 'head' });
    if (wide) { b.add('plate-2x2', sx * 2, k.headTop + 6, k.front - 0.5, { color, group: 'head' }); b.add('round-1x1', sx * 2.5, k.headTop + 7, k.front - 1, { color, group: 'head', scale: 0.7 }); }
  }
};
const horns = (color: string, curl = false) => (b: B, k: K): void => {
  for (const sx of [-1, 1]) {
    b.add('round-1x1', sx, k.headTop - 1, k.front, { color, group: 'head', scale: 0.8 });
    if (curl) { b.add('round-1x1', sx * 1.5, k.headTop - 2.5, k.front - 0.5, { color, group: 'head', scale: 0.7 }); b.add('round-1x1', sx * 1.5, k.headTop - 4.5, k.front + 0.25, { color, group: 'head', scale: 0.6 }); }
    else b.add('round-1x1', sx * 1.25, k.headTop + 1.5, k.front - 0.25, { color, group: 'head', scale: 0.55 });
  }
};
const mane = (color: string) => (b: B, k: K): void => {
  for (const [x, y] of [[-1.25, 0], [1.25, 0], [-1.25, 2.5], [1.25, 2.5], [0, 3.5], [-0.75, 4], [0.75, 4]] as const) b.add('round-1x1', x, k.headY + y, k.front, { color, group: 'head' });
};
const trunk = (color: string, tusk?: string) => (b: B, k: K): void => {
  for (let i = 0; i < 3; i++) b.add('round-1x1', 0, k.headY - 1 - i * 2.5, k.front + 2 - i * 0.25, { color, group: 'head', scale: 0.8 - i * 0.1 });
  for (const sx of [-1.5, 1.5]) b.add('plate-2x2', sx, k.headY + 1, k.front + 0.25, { color: shade(color, 0.9), group: 'head' });
  if (tusk) for (const sx of [-0.75, 0.75]) b.add('round-1x1', sx, k.headY - 2, k.front + 2, { color: tusk, group: 'head', scale: 0.5 });
};
const stripes = (color: string) => (b: B, k: K): void => {
  for (const z of [-1.5, 0, 1.5]) b.add('plate-1x2', 0, k.bodyTop, z, { color, scale: 0.9 });
};
const hump = (color: string, n = 1) => (b: B, k: K): void => {
  for (let i = 0; i < n; i++) b.add('brick-2x2', 0, k.bodyTop, n === 1 ? 0 : i * 2 - 1, { color, scale: 0.8 });
};
const wool = (color: string) => (b: B, k: K): void => {
  for (const [x, z] of [[-0.5, -1], [0.5, 0], [-0.5, 1], [0.5, -1.5], [0, 0.5]] as const) b.add('round-1x1', x, k.bodyTop, z, { color });
};
const combine = (...fs: Array<(b: B, k: K) => void>) => (b: B, k: K): void => { for (const f of fs) f(b, k); };

const animals: BrickModelDef[] = [
  // 1. 사탕 초원
  quadruped('bunny', { color: WHITE, long: false, ears: 'tall', earColor: '#ffc2d1', snout: '#ffc2d1', tail: 'puff' }),
  bird('chick', { color: '#ffe066', beak: '#ff9f1c', bodyH: 1, tuft: '#ffe066' }),
  quadruped('piglet', { color: '#ffb3c6', snout: '#ff8fab', ears: 'pointy', tail: 'curl', tailColor: '#ff8fab' }),
  quadruped('lamb', { color: '#fffaf0', headColor: '#3d3d46', legColor: '#3d3d46', long: false, ears: 'round', snout: null, tail: 'puff', extra: wool('#ffffff') }),
  quadruped('fox', { color: '#ff8c42', belly: WHITE, legColor: BLACK, snout: WHITE, ears: 'pointy', tail: 'big' }),
  quadruped('deer', { color: '#b5835a', legH: 2, belly: '#e8cfa8', snout: '#e8cfa8', ears: 'round', tail: 'puff', tailColor: WHITE, extra: antlers('#7a5230') }),
  quadruped('rainbow_pony', {
    color: WHITE, legH: 2, snout: '#ffd6e0', ears: 'round', tail: 'long', tailColor: '#c77dff',
    extra: (b, k) => {
      ['#ff595e', '#ffca3a', '#8ac926', '#1982c4', '#6a4c93'].forEach((c, i) => b.add('round-1x1', 0, k.bodyTop - 3 + (i < 2 ? 3 : 0), k.front - 0.5 - i * 0.5, { color: c, group: i < 2 ? 'head' : 'body' }));
      b.stack('round-1x1', 0, k.headTop, k.front + 1, 2, { color: '#ffd166', group: 'head' });
    },
  }),
  bird('golden_goose', { color: '#ffd23f', belly: '#fff3b0', beak: '#ff8c00', bodyH: 2, wing: '#f4a259', tuft: '#ffe066' }),
  // 2. 블록 숲
  quadruped('squirrel', { color: '#a0522d', long: false, belly: '#f4d6b0', snout: '#f4d6b0', ears: 'pointy', tail: 'none',
    extra: (b, k) => { b.stack('brick-2x2', 0, k.legTop, k.back - 1, 3, { color: '#c46a3a', group: 'tail' }); b.add('brick-2x2', 0, k.legTop + 9, k.back - 0.5, { color: '#c46a3a', group: 'tail' }); } }),
  quadruped('hedgehog', { color: '#c9a27e', long: false, snout: '#e6cfb5', ears: 'none', tail: 'none',
    extra: (b, k) => { b.add('slope-2x4', 0, k.bodyTop, -0.5, { color: '#6b4f3a' }); b.add('round-1x1', -0.5, k.bodyTop + 3, -1, { color: '#4a3526' }); b.add('round-1x1', 0.5, k.bodyTop + 3, 0, { color: '#4a3526' }); } }),
  quadruped('raccoon', { color: '#8d8d99', belly: '#c8c8d0', snout: WHITE, ears: 'pointy', earColor: BLACK, tail: 'stripe', tailColor: '#8d8d99',
    extra: (b, k) => { b.add('plate-1x2', 0, k.headTop - 3, k.front + 1.5, { color: BLACK, group: 'head', scale: 0.9 }); } }),
  quadruped('badger', { color: '#6c6c78', belly: '#2b2b33', snout: WHITE, ears: 'round', tail: 'puff',
    extra: (b, k) => { b.add('plate-1x2', 0, k.headTop, k.front + 0.5, { color: WHITE, group: 'head', rot: 1 }); } }),
  bird('owl', { color: '#8b5e3c', belly: '#e8cfa8', beak: '#ffb703', bodyH: 2, bigEyes: true, wing: '#6f4518', tuft: '#6f4518' }),
  quadruped('bear', { color: '#7b4b2a', bodyH: 2, headH: 2, snout: '#c49a6c', ears: 'round', tail: 'puff' }),
  quadruped('moon_stag', { color: '#3d3b8e', legH: 2, belly: '#6a67ce', snout: '#b8b5ff', ears: 'round', tail: 'puff', tailColor: '#e0e7ff',
    extra: combine(antlers('#e0f2ff'), (b, k) => b.add('round-1x1', 0, k.bodyTop, 0, { color: '#ffd166' })) }),
  quadruped('crown_moose', { color: '#6b4226', legH: 2, bodyH: 2, headH: 2, snout: '#a47148', ears: 'round', tail: 'puff',
    extra: combine(antlers('#e9c46a', true), (b, k) => { for (const x of [-0.5, 0.5]) b.add('round-1x1', x, k.headTop, k.front + 0.5, { color: '#ffd700', group: 'head', scale: 0.6 }); }) }),
  // 3. 쿠키 사막
  quadruped('lizard', { color: '#9bc53d', belly: '#e9f5db', legH: 1, snout: null, ears: 'none', tail: 'long', tailColor: '#7aa22d' }),
  biped('meerkat', { color: '#d4a373', face: '#faedcd', belly: '#faedcd', long: true, tail: true, ears: 'none' }),
  quadruped('camel', { color: '#d4a373', legH: 2, snout: '#e9c46a', ears: 'round', tail: 'puff', extra: hump('#c18c5d', 2) }),
  quadruped('fennec', { color: '#f4c28c', belly: WHITE, snout: WHITE, ears: 'tall', earColor: '#f4c28c', tail: 'big' }),
  bug('scorpion', { color: '#b5651d', shell: '#7f4f24', glow: '#ff4d6d', tail: true, claws: true }),
  shelled('armadillo', { color: '#c9a27e', shell: '#8d7b68', band: '#a4907c' }),
  quadruped('sphinx_cat', { color: '#e9c46a', long: false, snout: '#f4e3b2', ears: 'pointy', tail: 'long',
    extra: (b, k) => { for (const sx of [-1.25, 1.25]) b.stack('plate-1x2', sx, k.headY, k.front + 0.5, 3, { color: '#1d4e89', group: 'head' }); b.add('round-1x1', 0, k.headTop, k.front + 0.5, { color: '#ffd700', group: 'head', scale: 0.6 }); } }),
  snake('sand_wyrm', { color: '#c8a165', belly: '#e9d8a6', spot: '#8d6a3f', segs: 7, crest: '#e76f51', horn: '#fff3b0' }),
  // 4. 젤리 정글
  frog('frog', { color: '#52b788', belly: '#d8f3dc', spot: '#2d6a4f' }),
  bird('parrot', { color: '#e63946', belly: '#ffd166', beak: '#2b2b33', bodyH: 2, wing: '#1d70b8', tuft: '#ffd166' }),
  biped('monkey', { color: '#7f5539', face: '#e6ccb2', tail: true }),
  biped('sloth', { color: '#a68a64', face: '#ede0d4', long: true, ears: 'none' }),
  quadruped('elephant', { color: '#a5a5b5', legH: 2, bodyH: 2, headH: 2, snout: null, ears: 'none', tail: 'long', extra: trunk('#a5a5b5', WHITE) }),
  quadruped('tiger', { color: '#ff8c1a', belly: WHITE, snout: WHITE, ears: 'round', tail: 'stripe', tailColor: '#ff8c1a', extra: stripes('#2b2b33') }),
  bird('peacock', { color: '#1d4e89', belly: '#2a9d8f', beak: '#ffd166', bodyH: 2, wing: '#2a9d8f', tuft: '#2a9d8f' }),
  snake('emerald_serpent', { color: '#2d9a5b', belly: '#b7e4c7', spot: '#ffd700', segs: 7, crest: '#ffd700' }),
  // 5. 솜사탕 설원
  bird('penguin', { color: '#2b2d42', belly: WHITE, beak: '#ff9f1c', bodyH: 2, wing: '#2b2d42' }),
  whale('seal', { color: '#adb5bd', belly: '#dee2e6' }),
  quadruped('arctic_hare', { color: WHITE, long: false, ears: 'tall', earColor: WHITE, snout: '#f8edeb', tail: 'puff' }),
  whale('walrus', { color: '#9c6644', belly: '#b08968', tusk: WHITE }),
  quadruped('polar_bear', { color: '#f8f9fa', bodyH: 2, headH: 2, snout: '#e9ecef', ears: 'round', tail: 'puff' }),
  quadruped('snow_yak', { color: '#6f4e37', bodyH: 2, legH: 1, snout: '#a98467', ears: 'round', tail: 'long', extra: combine(horns('#f1faee'), wool('#8d6e63')) }),
  quadruped('crystal_reindeer', { color: '#bde0fe', legH: 2, belly: WHITE, snout: WHITE, ears: 'round', tail: 'puff', extra: antlers('#a2d2ff', true) }),
  quadruped('frost_mammoth', { color: '#8d6e63', legH: 2, bodyH: 2, headH: 2, snout: null, ears: 'none', tail: 'long', extra: combine(trunk('#8d6e63', '#e0fbfc'), wool('#a1887f'), hump('#cfe8ff')) }),
  // 6. 초코 늪
  quadruped('newt', { color: '#ff8c42', belly: '#ffd6a5', snout: null, ears: 'none', tail: 'long', extra: stripes('#2b2b33') }),
  bird('duck', { color: '#ffffff', belly: '#f1f1f1', beak: '#ffb703', bodyH: 2, wing: '#e9ecef', tuft: '#2d6a4f' }),
  shelled('turtle', { color: '#80b918', shell: '#55a630', band: '#aacc00' }),
  quadruped('beaver', { color: '#7f5539', long: false, snout: '#ddb892', ears: 'round', tail: 'none',
    extra: (b, k) => { b.add('plate-2x2', 0, k.legTop - 2, k.back - 1, { color: '#3d2b1f', group: 'tail' }); for (const sx of [-0.25, 0.25]) b.add('round-1x1', sx, k.headY - 1, k.front + 1.75, { color: WHITE, group: 'head', scale: 0.3 }); } }),
  bird('heron', { color: '#adb5bd', belly: WHITE, beak: '#ffb703', bodyH: 2, wing: '#6c757d', tuft: '#2b2b33' }),
  quadruped('crocodile', { color: '#4f772d', belly: '#90a955', snout: '#4f772d', ears: 'none', tail: 'long',
    extra: (b, k) => { b.add('plate-1x4', 0, k.headY, k.front + 2.5, { color: '#4f772d', group: 'head', rot: 1 }); for (const z of [-1.5, -0.5, 0.5]) b.add('round-1x1', 0, k.bodyTop, z, { color: '#31572c', scale: 0.5 }); } }),
  quadruped('hippo', { color: '#9d8189', bodyH: 2, headH: 2, snout: '#d8b4bd', ears: 'round', tail: 'puff',
    extra: (b, k) => { b.add('brick-2x2', 0, k.headY, k.front + 2, { color: '#d8b4bd', group: 'head', scale: 0.9 }); } }),
  snake('swamp_hydra', { color: '#386641', belly: '#a7c957', spot: '#6a994e', segs: 5, heads: 3, crest: '#bc4749' }),
  // 7. 구름 섬
  quadruped('cloud_sheep', { color: '#ffffff', headColor: '#cde7ff', legColor: '#cde7ff', long: false, snout: null, ears: 'round', tail: 'puff', extra: wool('#eaf4ff') }),
  bird('bluebird', { color: '#4895ef', belly: '#caf0f8', beak: '#ffb703', bodyH: 1, wing: '#3a0ca3', tuft: '#4895ef' }),
  quadruped('cloud_bat', { color: '#5a189a', long: false, snout: '#c77dff', ears: 'pointy', earColor: '#3c096c', tail: 'none', extra: wings('#7b2cbf', '#c77dff') }),
  quadruped('star_bunny', { color: '#fff3b0', long: false, ears: 'tall', earColor: '#ffd166', snout: '#ffd6e0', tail: 'puff', tailColor: '#ffd166',
    extra: (b, k) => b.add('round-1x1', 0, k.headTop, k.front + 0.5, { color: '#ffd700', group: 'head', scale: 0.6 }) }),
  quadruped('pegasus', { color: WHITE, legH: 2, snout: '#f8edeb', ears: 'round', tail: 'long', tailColor: '#a2d2ff', extra: combine(wings(WHITE, '#a2d2ff'), mane('#bde0fe')) }),
  quadruped('griffin', { color: '#d4a373', headColor: WHITE, legH: 2, snout: '#ffb703', ears: 'pointy', earColor: '#8d6e63', tail: 'long', extra: wings('#8d6e63', WHITE) }),
  bird('thunder_eagle', { color: '#3a0ca3', belly: '#ffd60a', beak: '#ffd60a', bodyH: 2, wing: '#ffd60a', tuft: '#4361ee' }),
  whale('sky_whale', { color: '#4cc9f0', belly: '#e0fbfc', lift: 6, spout: '#caf0f8', size: 2 }),
  // 8. 용암 화산
  frog('lava_toad', { color: '#d00000', belly: '#ffba08', spot: '#ffba08', eye: '#370617' }),
  bug('magma_beetle', { color: '#370617', shell: '#6a040f', glow: '#ff7b00' }),
  quadruped('ember_boar', { color: '#6a040f', snout: '#9d0208', ears: 'pointy', tail: 'curl', tailColor: '#ff7b00',
    extra: combine(mane('#ff7b00'), (b, k) => { for (const sx of [-0.75, 0.75]) b.add('round-1x1', sx, k.headY, k.front + 2, { color: WHITE, group: 'head', scale: 0.4 }); }) }),
  quadruped('fire_salamander', { color: '#2b2b33', belly: '#ff7b00', snout: null, ears: 'none', tail: 'long', extra: stripes('#ffd000') }),
  quadruped('flame_ram', { color: '#fff3e0', headColor: '#6a040f', legColor: '#6a040f', snout: null, ears: 'none', tail: 'puff', extra: combine(horns('#ff7b00', true), wool('#ffe8d6')) }),
  quadruped('obsidian_drake', { color: '#22223b', belly: '#4a4e69', legH: 2, snout: '#4a4e69', ears: 'none', tail: 'long', tailColor: '#22223b', extra: combine(wings('#4a4e69', '#ff7b00'), horns('#ff7b00')) }),
  quadruped('sun_lion', { color: '#ffb703', belly: '#ffe8a3', legH: 2, snout: '#ffe8a3', ears: 'round', tail: 'long', tailColor: '#fb8500', extra: mane('#fb8500') }),
  quadruped('jelly_dragon', { color: '#ff4fa3', belly: '#ffc2e2', legH: 2, bodyH: 2, snout: '#ffc2e2', ears: 'none', tail: 'long', tailColor: '#c77dff', extra: combine(wings('#c77dff', '#80ffdb'), horns('#80ffdb')) }),
  // 9. 사탕 왕국
  quadruped('gummy_bear', { color: '#ff5d73', belly: '#ff8fa3', long: false, snout: '#ffb3c1', ears: 'round', tail: 'puff' }),
  bird('lolli_bird', { color: '#ff70a6', belly: WHITE, beak: '#ffd670', bodyH: 1, wing: '#70d6ff', tuft: '#ffd670' }),
  shelled('cookie_turtle', { color: '#c68b59', shell: '#a0662f', band: '#3d2314' }),
  quadruped('cotton_lamb', { color: '#ffc8dd', headColor: '#bde0fe', legColor: '#bde0fe', long: false, snout: null, ears: 'round', tail: 'puff', extra: wool('#ffafcc') }),
  quadruped('donut_pig', { color: '#f9c784', snout: '#ff8fab', ears: 'pointy', tail: 'curl', tailColor: '#ff8fab',
    extra: (b, k) => { b.add('plate-2x4', 0, k.bodyTop, 0, { color: '#ff8fc7', rot: 1 }); for (const [x, z, c] of [[-0.5, -1, '#70d6ff'], [0.5, 0, '#ffd670'], [-0.5, 1, '#80ed99']] as const) b.add('round-1x1', x, k.bodyTop + 1, z, { color: c, scale: 0.35 }); } }),
  quadruped('mint_fox', { color: '#2ec4a0', belly: WHITE, legColor: '#1d7f66', snout: WHITE, ears: 'pointy', tail: 'big', tailColor: '#ff4d6d' }),
  quadruped('candy_unicorn', {
    color: WHITE, legH: 2, snout: '#ffd6e0', ears: 'round', tail: 'long', tailColor: '#ff8fc7',
    extra: combine(mane('#ff8fc7'), (b, k) => { ['#ff4d6d', WHITE, '#ff4d6d'].forEach((c, i) => b.add('round-1x1', 0, k.headTop + i * 2, k.front + 1, { color: c, group: 'head', scale: 0.7 - i * 0.12 })); }),
  }),
  quadruped('gummy_king', { color: '#9b5de5', belly: '#c77dff', bodyH: 2, headH: 2, snout: '#e0aaff', ears: 'round', tail: 'puff',
    extra: (b, k) => { for (const x of [-0.75, 0, 0.75]) b.add('round-1x1', x, k.headTop, k.front + 0.5, { color: '#ffd700', group: 'head', scale: 0.6 }); b.add('plate-2x2', 0, k.headTop, k.front + 0.5, { color: '#ffd700', group: 'head', scale: 0.9 }); } }),
  // 10. 우주
  quadruped('moon_rabbit', { color: '#d9d9e3', long: false, ears: 'tall', earColor: '#f1f1f6', snout: '#ffd6e0', tail: 'puff', tailColor: WHITE }),
  bird('comet_bird', { color: '#4361ee', belly: '#caf0f8', beak: '#ffd60a', bodyH: 1, wing: '#ff9e00', tuft: '#ffd60a' }),
  frog('ufo_frog', { color: '#80ed99', belly: '#c7f9cc', spot: '#38a3a5', eye: '#57cc99' }),
  quadruped('astro_pup', { color: WHITE, long: false, ears: 'round', earColor: '#ffb703', snout: '#e9ecef', tail: 'curl', tailColor: '#ffb703',
    extra: (b, k) => { b.add('plate-2x2', 0, k.headTop, k.front + 0.5, { color: '#90e0ef', group: 'head' }); b.add('round-1x1', 0, k.headTop + 1, k.front + 0.5, { color: '#ff4d6d', group: 'head', scale: 0.4 }); } }),
  bug('meteor_beetle', { color: '#3d348b', shell: '#7678ed', glow: '#f7b801' }),
  quadruped('nebula_cat', { color: '#7209b7', belly: '#f72585', long: false, snout: '#f8c4e8', ears: 'pointy', tail: 'long', tailColor: '#4cc9f0',
    extra: (b, k) => { for (const [x, z] of [[-0.5, -0.5], [0.5, 0.5]] as const) b.add('round-1x1', x, k.bodyTop, z, { color: '#fff3b0', scale: 0.35 }); } }),
  shelled('planet_turtle', { color: '#48cae4', shell: '#f4a261', band: '#e76f51' }),
  whale('star_whale', { color: '#3a0ca3', belly: '#7209b7', lift: 6, spout: '#fff3b0', size: 2 }),
];

const guns: BrickModelDef[] = GUN_DESIGNS;

for (const [dir, list] of [['src/models/animals', animals], ['src/models/guns', guns]] as const) {
  mkdirSync(dir, { recursive: true });
  for (const def of list) writeFileSync(`${dir}/${def.id}.json`, JSON.stringify(def));
}
mkdirSync('src/models/props', { recursive: true });
writeFileSync('src/models/props/egg.json', JSON.stringify(eggDesign()));
console.log(`wrote ${animals.length} animals, ${guns.length} guns`);
