/**
 * 총 12정 디자인 (브릭 조립). -z = 총구, +z = 개머리판, y = 플레이트(브릭 = 3), x = 스터드.
 * 공통 뼈대: 기관부 + 손잡이(비스듬히) + 방아쇠울 + 탄창 + 가는 총열 + 총구 + 덮개 + (조준경) + (개머리판).
 * 총마다 테마 장식을 따로 붙임. 정규화 후 손잡이가 뒤쪽 약 1/4에 오도록 개머리판 길이를 맞춤 (SNIPER_MOUNT).
 */
import type { BrickModelDef, BrickName, BrickPart } from '../src/models/modelDef.ts';

type Rot = 0 | 1 | 2 | 3;
class G {
  readonly parts: BrickPart[] = [];
  readonly id: string;
  constructor(id: string) { this.id = id; }
  b(brick: BrickName, x: number, y: number, z: number, color: string, o: { rot?: Rot; s?: number } = {}): this {
    const p: BrickPart = { brick, x, y, z, color };
    if (o.rot) p.rotY = o.rot;
    if (o.s && o.s !== 1) p.scale = o.s;
    this.parts.push(p);
    return this;
  }
  /** z 방향 둥근 브릭 줄 (0.5 스터드 간격) */
  rod(z0: number, z1: number, y: number, color: string | ((i: number) => string), s = 0.6, x = 0): this {
    let i = 0;
    for (let z = z0; z >= z1; z -= 0.5, i++) this.b('round-1x1', x, y, z, typeof color === 'function' ? color(i) : color, { s });
    return this;
  }
  def(): BrickModelDef { return { id: this.id, parts: this.parts }; }
}

interface Frame {
  body: string; dark: string; accent: string; grip?: string; wood?: string;
  barrel: number; barrelColor?: string | ((i: number) => string); barrelS?: number;
  muzzle?: string; muzzleS?: number;
  stock?: 'wood' | 'solid' | 'skeleton' | 'none'; stockLen?: number;
  mag?: 'box' | 'curved' | 'drum' | 'none'; magColor?: string;
  scope?: { color: string; lens: string; len: number } | null;
  handguard?: string;
}

/** 공통 뼈대 */
function frame(g: G, f: Frame): void {
  const grip = f.grip ?? f.dark;
  // 기관부: 1x4 두 겹 + 위 판
  g.b('brick-1x4', 0, 0, 0.5, f.body, { rot: 1 });
  g.b('plate-1x4', 0, 3, 0.5, f.accent, { rot: 1 });
  g.b('plate-1x2', 0, -1, -1, f.dark, { rot: 1 });
  // 손잡이 (굵은 1x2 두 칸을 뒤로 비스듬히 + 바닥판)
  g.b('brick-1x2', 0, -3, 1.5, grip, { rot: 1 });
  g.b('brick-1x2', 0, -6, 2, grip, { rot: 1 });
  g.b('plate-1x2', 0, -7, 2.5, f.dark, { rot: 1 });
  // 방아쇠울 + 방아쇠
  g.b('plate-1x2', 0, -3, 0, f.dark, { rot: 1, s: 0.8 });
  g.b('round-1x1', 0, -2, 0.5, '#2b2b33', { s: 0.35 });
  // 탄창
  const mc = f.magColor ?? f.dark;
  if (f.mag === 'box') { g.b('brick-1x2', 0, -3, -1.5, mc, { rot: 1, s: 0.8 }); g.b('brick-1x2', 0, -5, -1.5, mc, { rot: 1, s: 0.8 }); }
  if (f.mag === 'curved') { g.b('brick-1x2', 0, -3, -1.5, mc, { rot: 1, s: 0.8 }); g.b('brick-1x2', 0, -5, -2, mc, { rot: 1, s: 0.8 }); g.b('brick-1x2', 0, -7, -2.5, mc, { rot: 1, s: 0.8 }); }
  if (f.mag === 'drum') { g.b('round-1x1', 0, -4, -1.5, mc, { s: 1 }); g.b('round-1x1', -0.5, -4, -1.5, mc, { s: 0.9 }); g.b('round-1x1', 0.5, -4, -1.5, mc, { s: 0.9 }); }
  // 덮개 (총열 아래)
  const hg = f.handguard ?? f.body;
  g.b('plate-1x4', 0, 0, -3, hg, { rot: 1 });
  g.b('plate-1x2', 0, 1, -3.5, hg, { rot: 1, s: 0.9 });
  // 총열: 각진 마디(1x4를 가늘게) + 마디 사이 고리
  const segs = Math.max(2, Math.round(f.barrel / 2));
  const bs = f.barrelS ?? 0.55;
  const bc = f.barrelColor ?? f.dark;
  const colorAt = (i: number): string => (typeof bc === 'function' ? bc(i) : bc);
  for (let k = 0; k < segs; k++) {
    g.b('brick-1x4', 0, 1, -2.5 - k * 2, colorAt(k), { rot: 1, s: bs });
    if (k > 0) g.b('round-1x1', 0, 1, -1.5 - k * 2, f.accent, { s: Math.min(1, bs + 0.25) });
  }
  const end = -1.5 - segs * 2;
  // 총구: 굵은 마개 + 끝 고리
  g.b('brick-2x2', 0, 0, end - 0.5, f.muzzle ?? f.accent, { s: (f.muzzleS ?? 0.85) * 0.6 });
  g.b('round-1x1', 0, 1, end - 1, f.muzzle ?? f.accent, { s: f.muzzleS ?? 0.85 });
  // 가늠쇠
  g.b('round-1x1', 0, 3, end, f.dark, { s: 0.4 });
  // 개머리판
  const L = f.stockLen ?? 4;
  const wood = f.wood ?? f.body;
  if (f.stock === 'wood' || f.stock === 'solid') {
    g.b('brick-1x4', 0, -1, 2.5 + L / 2, wood, { rot: 1 });
    g.b('slope-2x4', 0, -3, 2.5 + L / 2 + 0.5, wood, { rot: 0, s: 0.5 });
    g.b('plate-1x2', 0, 2, 3 + L / 2, wood, { rot: 1 });
    g.b('plate-1x2', 0, -1, 2.5 + L, f.dark, { rot: 1, s: 0.9 });
  } else if (f.stock === 'skeleton') {
    g.rod(2.5 + L, 2.5, 1, f.dark, 0.45);
    g.rod(2.5 + L, 3, -2, f.dark, 0.45);
    g.b('plate-1x2', 0, -2, 2.5 + L, f.accent, { rot: 1 });
    g.b('plate-1x2', 0, 1, 2.5 + L, f.accent, { rot: 1 });
  }
  // 조준경
  if (f.scope) {
    const sc = f.scope;
    g.b('brick-1x2', 0, 4, 1.5, f.dark, { rot: 1, s: 0.5 });
    g.b('brick-1x2', 0, 4, -0.5, f.dark, { rot: 1, s: 0.5 });
    g.rod(2 + sc.len / 2, 2 - sc.len / 2 - 1, 5, sc.color, 0.75);
    g.b('round-1x1', 0, 5, 2 - sc.len / 2 - 1.5, sc.lens, { s: 0.8 });
    g.b('round-1x1', 0, 5, 2 + sc.len / 2 + 0.5, sc.lens, { s: 0.7 });
  }
}

const designs: Array<(g: G) => void> = [];
const ids: string[] = [];
function gun(id: string, fn: (g: G) => void): void { ids.push(id); designs.push(fn); }

// 1. 코르크 뽕총: 나무 장난감 총, 빨간 코르크 마개 + 끈
gun('cork_popper', (g) => {
  // 한 손 권총 (참고작 첫 총처럼): 짧은 총열, 개머리판 없음
  frame(g, { body: '#d9a066', dark: '#8b5a2b', accent: '#f2c48d', barrel: 2, barrelColor: '#c68b59', barrelS: 0.8, muzzle: '#e63946', muzzleS: 1, stock: 'none', mag: 'none', scope: null });
  g.b('round-1x1', 0, 3, 1.5, '#ff6b6b', { s: 0.5 });
});
// 2. 완두콩 총: 초록 꼬투리 총열 + 콩알 줄
gun('pea_shooter', (g) => {
  // 한 손 권총 (리볼버 느낌: 콩알 실린더)
  frame(g, { body: '#55a630', dark: '#2b6b1f', accent: '#aacc00', grip: '#8b5a2b', barrel: 3, barrelColor: (i) => (i % 2 ? '#80b918' : '#55a630'), barrelS: 0.8, muzzle: '#2b9348', stock: 'none', mag: 'none', scope: null });
  for (let i = 0; i < 3; i++) g.b('round-1x1', 0, 3, 0.5 - i, '#b5e48c', { s: 0.5 });
});
// 3. 비눗방울 소총: 파란 몸 + 위 물탱크 + 비눗방울
gun('bubble_rifle', (g) => {
  frame(g, { body: '#4cc9f0', dark: '#3a0ca3', accent: '#b8f2ff', barrel: 6, barrelColor: '#4361ee', muzzle: '#caf0f8', muzzleS: 1, stock: 'skeleton', stockLen: 4, mag: 'drum', magColor: '#4895ef', scope: null });
  g.b('round-1x1', 0, 4, 1, '#caf0f8', { s: 1 });
  g.b('round-1x1', 0, 4, 0, '#caf0f8', { s: 1 });
  g.b('round-1x1', 0, 7, 0.5, '#ffffff', { s: 0.6 });
  g.b('round-1x1', 0.5, 2, -8.5, '#e0fbfc', { s: 0.5 });
  g.b('round-1x1', -0.5, 4, -9, '#e0fbfc', { s: 0.35 });
});
// 4. 나뭇가지 저격총: 나무 총열 + 잎사귀 + 조준경
gun('twig_sniper', (g) => {
  frame(g, { body: '#7f5539', dark: '#4a3526', accent: '#95d5b2', wood: '#9c6644', barrel: 8, barrelColor: '#7f5539', barrelS: 0.6, muzzle: '#52b788', stock: 'wood', stockLen: 5, mag: 'box', magColor: '#4a3526', scope: { color: '#40916c', lens: '#b7e4c7', len: 3 } });
  g.b('plate-1x2', 0.5, 2, -5, '#52b788', { s: 0.6 });
  g.b('plate-1x2', -0.5, 1, -7, '#74c69d', { s: 0.6 });
});
// 5. 사탕 카빈: 빨강·흰 줄무늬 총열, 사탕 탄창
gun('candy_carbine', (g) => {
  frame(g, { body: '#ff8fab', dark: '#c9184a', accent: '#ffffff', barrel: 6, barrelColor: (i) => (i % 2 ? '#ffffff' : '#e63946'), barrelS: 0.65, muzzle: '#ffb3c6', stock: 'solid', stockLen: 4, mag: 'curved', magColor: '#ffc8dd', scope: null, handguard: '#ffffff' });
  g.b('round-1x1', 0, -9, -3, '#ff4d6d', { s: 0.7 });
  g.b('round-1x1', 0, 3, 2.5, '#ffd6e0', { s: 0.6 });
});
// 6. 서리 장총: 얼음 몸 + 결정 장식 + 긴 조준경
gun('frost_longshot', (g) => {
  frame(g, { body: '#caf0f8', dark: '#0077b6', accent: '#90e0ef', barrel: 9, barrelColor: '#ade8f4', barrelS: 0.55, muzzle: '#48cae4', stock: 'solid', stockLen: 5, mag: 'box', magColor: '#00b4d8', scope: { color: '#0096c7', lens: '#e0fbfc', len: 4 } });
  for (const [x, y, z] of [[0.5, 2, -4], [-0.5, 2, -6], [0.5, 2, -8]] as const) g.b('corner-2x2', x, y, z, '#e0fbfc', { s: 0.35 });
});
// 7. 별빛 명사수: 남색 + 금색 별
gun('star_marksman', (g) => {
  frame(g, { body: '#22223b', dark: '#14142b', accent: '#ffd166', grip: '#4a4e69', barrel: 9, barrelColor: '#4a4e69', muzzle: '#ffd166', stock: 'solid', stockLen: 5, mag: 'box', magColor: '#ffd166', scope: { color: '#22223b', lens: '#ffe66d', len: 4 } });
  for (const z of [-3, -5, -7]) { g.b('round-1x1', 0.5, 2, z, '#ffd166', { s: 0.4 }); g.b('round-1x1', -0.5, 2, z, '#ffd166', { s: 0.4 }); }
});
// 8. 번개 볼트: 노랑·검정 지그재그
gun('thunder_bolt', (g) => {
  frame(g, { body: '#ffd60a', dark: '#1d1d1d', accent: '#ffc300', barrel: 8, barrelColor: (i) => (i % 3 === 0 ? '#1d1d1d' : '#ffd60a'), barrelS: 0.65, muzzle: '#fff3b0', muzzleS: 1, stock: 'skeleton', stockLen: 5, mag: 'curved', magColor: '#1d1d1d', scope: { color: '#1d1d1d', lens: '#fff3b0', len: 3 } });
  g.b('plate-1x2', 0.5, 4, -3, '#ffd60a', { s: 0.6 });
  g.b('plate-1x2', -0.5, 5, -4, '#ffd60a', { s: 0.6 });
  g.b('plate-1x2', 0.5, 6, -5, '#ffd60a', { s: 0.6 });
});
// 9. 혜성 랜서: 주황 꼬리 불꽃
gun('comet_lancer', (g) => {
  frame(g, { body: '#ff7b00', dark: '#3d1f00', accent: '#ffd000', barrel: 10, barrelColor: (i) => ['#ff7b00', '#ff9500', '#ffaa00'][i % 3]!, barrelS: 0.6, muzzle: '#ffea00', muzzleS: 1, stock: 'solid', stockLen: 5, mag: 'drum', magColor: '#ff5400', scope: { color: '#3d1f00', lens: '#ffea00', len: 4 } });
  g.b('round-1x1', 0, 6, 5.5, '#ffd000', { s: 0.5 });
  g.b('round-1x1', 0, 6, 6.5, '#ff9500', { s: 0.4 });
});
// 10. 용의 조준경: 빨간 비늘 + 턱 모양 총구 + 뿔
gun('dragon_scope', (g) => {
  frame(g, { body: '#9d0208', dark: '#370617', accent: '#ffba08', barrel: 9, barrelColor: (i) => (i % 2 ? '#9d0208' : '#6a040f'), barrelS: 0.7, muzzle: '#ffba08', muzzleS: 0.6, stock: 'solid', stockLen: 5, mag: 'curved', magColor: '#6a040f', scope: { color: '#370617', lens: '#ffba08', len: 4 } });
  const end = -1.5 - 9;
  g.b('corner-2x2', 0, 2, end - 1, '#ffba08', { s: 0.45 });
  g.b('corner-2x2', 0, -1, end - 1, '#ffba08', { s: 0.45, rot: 2 });
  g.b('corner-2x2', 0, 8, 2.5, '#ffba08', { s: 0.4 });
  for (const z of [-3, -5, -7]) g.b('plate-1x2', 0, 2, z, '#dc2f02', { s: 0.5 });
});
// 11. 은하 관통총: 보라·검정 + 빛나는 점
gun('galaxy_piercer', (g) => {
  frame(g, { body: '#3c096c', dark: '#10002b', accent: '#c77dff', barrel: 10, barrelColor: '#240046', barrelS: 0.6, muzzle: '#e0aaff', muzzleS: 1, stock: 'skeleton', stockLen: 5, mag: 'box', magColor: '#7b2cbf', scope: { color: '#10002b', lens: '#e0aaff', len: 5 } });
  for (const [x, y, z] of [[0.5, 1, -2.5], [-0.5, 2, -4.5], [0.5, 2, -6.5], [-0.5, 1, -8.5], [0, 4, 3]] as const) g.b('round-1x1', x, y, z, '#ffffff', { s: 0.3 });
});
// 12. 무지개 광선총: 무지개 고리 총열 + 큰 총구
gun('rainbow_ray', (g) => {
  const rb = ['#ff595e', '#ff924c', '#ffca3a', '#8ac926', '#1982c4', '#6a4c93'];
  frame(g, { body: '#ffffff', dark: '#3d405b', accent: '#ffca3a', barrel: 10, barrelColor: (i) => rb[i % rb.length]!, barrelS: 0.75, muzzle: '#ff4fa3', muzzleS: 1, stock: 'solid', stockLen: 5, mag: 'drum', magColor: '#c77dff', scope: { color: '#3d405b', lens: '#ffca3a', len: 4 } });
  g.b('round-1x1', 0, 1, -13, '#ffffff', { s: 0.6 });
  rb.forEach((c, i) => g.b('plate-1x2', 0, 3, 3 - i * 0.5, c, { rot: 1, s: 0.5 }));
});

// 13. 사탕 대포: 줄무늬 사탕 총열 + 둥근 사탕 총구
gun('candy_cannon', (g) => {
  frame(g, { body: '#ff4d6d', dark: '#590d22', accent: '#ffffff', barrel: 10, barrelColor: (i) => (i % 2 ? '#ffffff' : '#ff4d6d'), barrelS: 0.8, muzzle: '#ff8fc7', muzzleS: 1, stock: 'solid', stockLen: 5, mag: 'drum', magColor: '#70d6ff', scope: { color: '#590d22', lens: '#ffd670', len: 4 } });
  for (const [x, y, z, c] of [[0.5, 4, -2, '#ffd670'], [-0.5, 4, -4, '#80ed99'], [0.5, 4, -6, '#70d6ff']] as const) g.b('round-1x1', x, y, z, c, { s: 0.4 });
});
// 14. 노바 블래스터: 남색 + 빛나는 별 총구
gun('nova_blaster', (g) => {
  frame(g, { body: '#1b1b3a', dark: '#0b0b1f', accent: '#4cc9f0', barrel: 11, barrelColor: (i) => (i % 3 === 0 ? '#4cc9f0' : '#2d2d6b'), barrelS: 0.7, muzzle: '#fff3b0', muzzleS: 1, stock: 'skeleton', stockLen: 5, mag: 'box', magColor: '#7209b7', scope: { color: '#0b0b1f', lens: '#4cc9f0', len: 5 } });
  for (const [x, y, z] of [[0.5, 1, -3], [-0.5, 2, -5], [0.5, 1, -7], [-0.5, 2, -9]] as const) g.b('round-1x1', x, y, z, '#fff3b0', { s: 0.3 });
});

export const GUN_DESIGNS: BrickModelDef[] = designs.map((fn, i) => { const g = new G(ids[i]!); fn(g); return g.def(); });
