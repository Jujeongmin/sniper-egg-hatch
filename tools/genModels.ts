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
    b.add('round-1x1', sx, y, z, { color: WHITE, group, scale: big ? 0.7 : 0.55 });
    b.add('round-1x1', sx, y + 0.25, z + (big ? 0.25 : 0.25), { color: BLACK, group, scale: big ? 0.45 : 0.35 });
    b.add('round-1x1', sx + 0.25, y + 1, z + 0.5, { color: WHITE, group, scale: 0.25 });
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
    b.add('plate-1x2', 0, headY, front + 1.5, { color: o.snout ?? WHITE, group: 'head' });
    // 코: 주둥이 끝 위
    b.add('round-1x1', 0, headY + 1, front + 1.75, { color: BLACK, group: 'head', scale: 0.4 });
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
  b.add('plate-1x2', 0, top, 1.5, { rot: 1, color: o.beak ?? '#ff9f1c', group: 'head' });
  if (o.tuft) { b.add('round-1x1', -0.5, top + 3, 0, { color: o.tuft, group: 'head' }); b.add('round-1x1', 0.5, top + 3, -0.5, { color: o.tuft, group: 'head' }); }
  b.add('plate-1x2', 0, 3, -1.5, { color: o.color });
  return { id, parts: b.parts };
}


const animals: BrickModelDef[] = [
  // 지역 1: 사탕 초원
  quadruped('bunny', { color: WHITE, long: false, ears: 'tall', earColor: '#ffc2d1', snout: '#ffc2d1', tail: 'puff' }),
  bird('chick', { color: '#ffe066', beak: '#ff9f1c', bodyH: 1, tuft: '#ffe066' }),
  quadruped('piglet', { color: '#ffb3c6', snout: '#ff8fab', ears: 'pointy', tail: 'curl', tailColor: '#ff8fab' }),
  quadruped('fox', { color: '#ff8c42', belly: WHITE, legColor: BLACK, snout: WHITE, ears: 'pointy', tail: 'big' }),
  quadruped('deer', {
    color: '#b5835a', legH: 2, belly: '#e8cfa8', snout: '#e8cfa8', ears: 'round', tail: 'puff', tailColor: WHITE,
    extra: (b, k) => {
      b.stack('round-1x1', -1, k.headTop, k.front - 0.5, 2, { color: '#7a5230', group: 'head' });
      b.stack('round-1x1', 1, k.headTop, k.front - 0.5, 2, { color: '#7a5230', group: 'head' });
      b.add('round-1x1', -1.5, k.headTop + 6, k.front - 0.5, { color: '#7a5230', group: 'head' });
      b.add('round-1x1', 1.5, k.headTop + 6, k.front - 0.5, { color: '#7a5230', group: 'head' });
    },
  }),
  quadruped('rainbow_pony', {
    color: WHITE, legH: 2, snout: '#ffd6e0', ears: 'round', tail: 'long', tailColor: '#c77dff',
    extra: (b, k) => {
      const mane = ['#ff595e', '#ffca3a', '#8ac926', '#1982c4', '#6a4c93'];
      mane.forEach((c, i) => b.add('round-1x1', 0, k.bodyTop - 3 + (i < 2 ? 3 : 0), k.front - 0.5 - i * 0.5, { color: c, group: i < 2 ? 'head' : 'body' }));
      b.stack('round-1x1', 0, k.headTop, k.front + 1, 2, { color: '#ffd166', group: 'head' });
    },
  }),
  // 지역 2: 블록 숲
  quadruped('squirrel', {
    color: '#a0522d', long: false, belly: '#f4d6b0', snout: '#f4d6b0', ears: 'pointy', tail: 'none',
    extra: (b, k) => {
      b.stack('brick-2x2', 0, k.legTop, k.back - 1, 3, { color: '#c46a3a', group: 'tail' });
      b.add('brick-2x2', 0, k.legTop + 9, k.back - 0.5, { color: '#c46a3a', group: 'tail' });
    },
  }),
  quadruped('hedgehog', {
    color: '#c9a27e', long: false, snout: '#e6cfb5', ears: 'none', tail: 'none',
    extra: (b, k) => {
      b.add('slope-2x4', 0, k.bodyTop, -0.5, { color: '#6b4f3a' });
      b.add('round-1x1', -0.5, k.bodyTop + 3, -1, { color: '#4a3526' });
      b.add('round-1x1', 0.5, k.bodyTop + 3, 0, { color: '#4a3526' });
    },
  }),
  quadruped('raccoon', {
    color: '#8d8d99', belly: '#c8c8d0', snout: WHITE, ears: 'pointy', earColor: BLACK, tail: 'stripe', tailColor: '#8d8d99',
    extra: (b, k) => { b.add('plate-1x2', 0, k.headTop - 3, k.front + 1.5, { color: BLACK, group: 'head' }); },
  }),
  bird('owl', { color: '#8b5e3c', belly: '#e8cfa8', beak: '#ffb703', bodyH: 2, bigEyes: true, wing: '#6f4518', tuft: '#6f4518' }),
  quadruped('bear', { color: '#7b4b2a', bodyH: 2, legH: 1, headH: 2, snout: '#c49a6c', ears: 'round', tail: 'puff' }),
  quadruped('moon_stag', {
    color: '#3d3b8e', legH: 2, belly: '#6a67ce', snout: '#b8b5ff', ears: 'round', tail: 'puff', tailColor: '#e0e7ff',
    extra: (b, k) => {
      const glow = '#e0f2ff';
      b.stack('round-1x1', -1, k.headTop, k.front - 0.5, 3, { color: glow, group: 'head' });
      b.stack('round-1x1', 1, k.headTop, k.front - 0.5, 3, { color: glow, group: 'head' });
      b.add('round-1x1', -1.5, k.headTop + 6, k.front - 1, { color: glow, group: 'head' });
      b.add('round-1x1', 1.5, k.headTop + 6, k.front - 1, { color: glow, group: 'head' });
      b.add('round-1x1', 0, k.bodyTop, 0, { color: '#ffd166' });
    },
  }),
];

const guns: BrickModelDef[] = GUN_DESIGNS;

for (const [dir, list] of [['src/models/animals', animals], ['src/models/guns', guns]] as const) {
  mkdirSync(dir, { recursive: true });
  for (const def of list) writeFileSync(`${dir}/${def.id}.json`, JSON.stringify(def));
}
mkdirSync('src/models/props', { recursive: true });
writeFileSync('src/models/props/egg.json', JSON.stringify(eggDesign()));
console.log(`wrote ${animals.length} animals, ${guns.length} guns`);
