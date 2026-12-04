/**
 * 내 울타리: 잡은 동물이 칸마다 어슬렁 (AnimalCrowd 인스턴스), 머리 위 이름표(이름·크기·초당 수익),
 * 울타리 앞 3D 나무 표지판 2개 (칸 수, 울타리 재질) — 표지판의 가격 버튼을 탭(광선 판정)하면 구매.
 * 울타리 재질을 올리면 내 울타리 브릭 색이 바뀜 (내 울타리만 여기서 만들고 다시 만듦).
 */
import * as THREE from 'three';
import { fontFamily, t } from '../i18n/i18n';
import { bodyScale, type AnimalHandle } from '../models/brickModel';
import { penCapCost, slotIncome, targetTierCost } from '../sim/econ.ts';
import { formatNum } from '../sim/format.ts';
import { PEN_CAP_MAX, TARGET_TIER_MAX, type GameState, type PenSlot } from '../sim/state.ts';
import { el } from '../ui/dom';
import type { Tap } from '../core/Controls';
import { BrickBatch } from '../world/kit';
import { BUILD_SCALE, PALETTE } from './BaseScene';
import type { GameApp } from './GameApp';
import { BASE_LAYOUT as L, fenceBricks, PLOT_LOCAL, plotToWorld } from './layout';

interface Walker { key: string; h: AnimalHandle; slot: PenSlot; x: number; z: number; tx: number; tz: number; yaw: number; pause: number; tag: HTMLDivElement }
const _v = new THREE.Vector3();
const _v2 = new THREE.Vector3();
const _ndc = new THREE.Vector2();
const BRICK_H = 0.096 * BUILD_SCALE;

/** 울타리 재질 단계 (FENCE_TIER_MAX + 1개): [몸통, 윗줄, 기둥] 색 */
export const FENCE_LOOKS: ReadonlyArray<readonly [string, string, string]> = [
  ['#b98b5a', '#9c7246', '#6e4a2a'], ['#c0503a', '#a8432f', '#7a2f22'], ['#9aa0a8', '#868c95', '#5f646b'],
  ['#9bc26a', '#7fa856', '#5a7c3a'], ['#ff9ec4', '#ffffff', '#e05a8f'], ['#d9a066', '#f4d6a0', '#8b5a2b'],
  ['#bfe6ff', '#e8f7ff', '#7fb8e0'], ['#ff8a5b', '#ffd166', '#c0503a'], ['#4f9a8a', '#7fd1c0', '#2f6b5e'],
  ['#d00000', '#ffba08', '#370617'], ['#c77dff', '#e0aaff', '#7b2cbf'], ['#f2f5f8', '#ffffff', '#aab9cc'],
  ['#c0c0c8', '#e8e8f0', '#8a8a96'], ['#ffd23f', '#fff3b0', '#c99a00'], ['#e63946', '#ff8fa3', '#9d0208'],
  ['#3a86ff', '#8ecae6', '#023e8a'], ['#2d9a5b', '#80ed99', '#1b5e20'], ['#ff595e', '#8ac926', '#1982c4'],
  ['#ffe066', '#ffffff', '#f4a259'], ['#3c096c', '#c77dff', '#10002b'], ['#ffffff', '#ffd700', '#ffb703'],
];

/** 참고작 표지판 둘: 울타리 칸 (10 > 12), 훈련 과녁 단계 (KNIGHT > PIRATE) */
type SignKind = 'cap' | 'target';
interface Sign { kind: SignKind; mesh: THREE.Mesh<THREE.PlaneGeometry, THREE.MeshStandardMaterial>; canvas: HTMLCanvasElement; tex: THREE.CanvasTexture }

export class PenView {
  private readonly app: GameApp;
  private walkers: Walker[] = [];
  private readonly tagLayer: HTMLDivElement;
  private readonly signs: Sign[];
  private fence: THREE.Group | null = null;
  private fenceTier = -1;
  private busy = false;
  /** 표지판 가격·살 수 있음 (돈이 늘어 살 수 있게 되면 초록으로 다시 그리고 알림 카드) */
  private readonly signPrice: Array<number | null> = [null, null];
  private readonly signTitle: string[] = ['', ''];
  private readonly canAfford: boolean[] = [false, false];
  private readonly notified = new Set<string>();
  /** 아직 안고 오는 중인 칸 (울타리에 안 그림) */
  private carryIndex = -1;
  private readonly ray = new THREE.Raycaster();
  private readonly owned: Array<{ dispose(): void }> = [];

  constructor(app: GameApp) {
    this.app = app;
    this.tagLayer = el('div', 'r-ui');
    app.ui.prepend(this.tagLayer);
    // 표지판: 나무 기둥 2개(브릭) + 판(캔버스 텍스처). 판은 길 쪽을 봄
    const posts = new BrickBatch();
    const geo = new THREE.PlaneGeometry(3.6, 2.1);
    // 뒷판: 뒤에서 봐도 나무 판이 보이게 (앞면 그림은 한쪽 면 평면이라 뒤에선 안 보였음)
    const backGeo = new THREE.BoxGeometry(3.5, 2.0, 0.14);
    const backMat = new THREE.MeshStandardMaterial({ color: '#6e4a2a', roughness: 0.9 });
    this.owned.push(geo, backGeo, backMat);
    this.signs = (['cap', 'target'] as const).map((kind, i) => {
      const at = L.signs[i]!;
      // 길(x = 0) 쪽을 봄: 왼쪽 자리면 +x, 오른쪽 자리면 −x
      const face = at.x < 0 ? 1 : -1;
      for (const dz of [-1.5, 1.5]) for (let k = 0; k < 7; k++) posts.add('round-1x1', at.x - 0.34 * face, k * BRICK_H, at.z + dz, PALETTE.woodDark, 0, BUILD_SCALE);
      const canvas = document.createElement('canvas');
      canvas.width = 512;
      canvas.height = 300;
      const tex = new THREE.CanvasTexture(canvas);
      tex.colorSpace = THREE.SRGBColorSpace;
      tex.anisotropy = 4;
      const mat = new THREE.MeshStandardMaterial({ map: tex, roughness: 0.8, transparent: true });
      this.owned.push(tex, mat);
      const mesh = new THREE.Mesh(geo, mat);
      mesh.position.set(at.x, 2.15, at.z);
      mesh.rotation.y = face * Math.PI / 2;
      mesh.castShadow = true;
      app.base.root.add(mesh);
      const back = new THREE.Mesh(backGeo, backMat);
      back.position.set(at.x - 0.09 * face, 2.15, at.z);
      back.rotation.y = face * Math.PI / 2;
      back.castShadow = true;
      app.base.root.add(back);
      app.base.addOccluder(back);
      return { kind, mesh, canvas, tex };
    });
    const postMesh = posts.build(app.kit);
    app.base.root.add(postMesh);
    app.onState((s) => this.sync(s));
    this.sync(app.state);
  }

  private keyOf(s: PenSlot, i: number): string {
    return `${i}|${s.animal}|${s.size}|${s.mutation}`;
  }

  /** 바뀐 칸만 다시 만듦 */
  private sync(s: GameState): void {
    const next: Walker[] = [];
    const old = new Map(this.walkers.map((w) => [w.key, w]));
    s.pen.forEach((slot, i) => {
      const key = this.keyOf(slot, i);
      const w = old.get(key);
      if (w) { old.delete(key); w.slot = slot; next.push(w); return; }
      const h = this.app.baseCrowd.add(slot.animal, slot.mutation);
      // 같은 칸이 다른 동물로 바뀌면 (맞바꾸기) 그 자리에서 나타남
      const prev = this.walkers[i];
      const [x, z] = prev && old.has(prev.key) ? [prev.x, prev.z] : this.randomSpot();
      const tag = el('div', 'pen-tag outline');
      this.tagLayer.append(tag);
      next.push({ key, h, slot, x, z, tx: x, tz: z, yaw: Math.random() * 6, pause: Math.random() * 2, tag });
    });
    for (const w of old.values()) { this.app.baseCrowd.remove(w.h); w.tag.remove(); }
    this.walkers = next;
    for (const w of this.walkers) {
      const size = w.slot.size !== 'normal' ? `<div class="sz">${t(`size.${w.slot.size}`)}</div>` : '';
      const mut = w.slot.mutation !== 'none' ? `<div class="mu">${t(`mut.${w.slot.mutation}`)}</div>` : '';
      w.tag.innerHTML = `${mut}<div>${t(`animal.${w.slot.animal}`)}</div>${size}<div class="inc">${t('hud.perSec', { n: formatNum(slotIncome(w.slot, s.fenceTier)) })}</div>`;
    }
    const capMax = s.penCap >= PEN_CAP_MAX, tgtMax = (s.targetTier ?? 0) >= TARGET_TIER_MAX;
    const tt = s.targetTier ?? 0;
    this.signTitle[0] = capMax ? `${s.penCap}` : `${s.penCap} > ${s.penCap + 1}`;
    this.signPrice[0] = capMax ? null : penCapCost(s.penCap);
    this.signTitle[1] = tgtMax ? t(`target.${tt}`) : `${t(`target.${tt}`)} > ${t(`target.${tt + 1}`)}`;
    this.signPrice[1] = tgtMax ? null : targetTierCost(tt);
    for (let i = 0; i < 2; i++) this.redrawSign(i);
    if (s.fenceTier !== this.fenceTier) this.buildFence(s.fenceTier);
  }

  private redrawSign(i: number): void {
    const p = this.signPrice[i]!;
    this.canAfford[i] = p !== null && this.app.displayCoins >= p;
    this.drawSign(this.signs[i]!, i === 0 ? 'paw' : 'target', this.signTitle[i]!, p, this.canAfford[i]!);
  }

  /** 돈이 늘어 표지판을 살 수 있게 됐는지 (매 프레임, 바뀔 때만 다시 그림). 새로 살 수 있게 되면 알림 카드 한 번 */
  private checkAfford(): void {
    for (let i = 0; i < 2; i++) {
      const p = this.signPrice[i];
      const now = p !== null && this.app.displayCoins >= p;
      if (now === this.canAfford[i]) continue;
      this.redrawSign(i);
      const key = `${i}:${p}`;
      if (now && p !== null && !this.notified.has(key) && this.app.place === 'base') {
        this.notified.add(key);
        const kind: SignKind = i === 0 ? 'cap' : 'target';
        this.app.hud.notify({
          top: true,
          icon: i === 0 ? 'heart' : 'target', title: t('up.ready'), body: `${t(i === 0 ? 'up.cap' : 'up.target')}  ${this.signTitle[i]}`,
          action: `${formatNum(p)}`, onAction: () => this.buy(kind), ms: 7000,
        });
      }
    }
  }

  /** 나무 판 + 제목(흰 외곽선 글자) + 가격 버튼 (살 수 있으면 초록, 모자라면 빨강: 참고작 표지판 구성, 그림은 새로) */
  private drawSign(sign: Sign, ico: 'paw' | 'target' | null, title: string, price: number | null, afford = false): void {
    const c = sign.canvas, g = c.getContext('2d')!;
    const W = c.width, H = c.height;
    g.clearRect(0, 0, W, H);
    const round = (x: number, y: number, w: number, h: number, r: number): void => {
      g.beginPath(); g.moveTo(x + r, y); g.arcTo(x + w, y, x + w, y + h, r); g.arcTo(x + w, y + h, x, y + h, r); g.arcTo(x, y + h, x, y, r); g.arcTo(x, y, x + w, y, r); g.closePath();
    };
    // 판
    round(6, 6, W - 12, H - 12, 26); g.fillStyle = '#6e4a2a'; g.fill();
    round(18, 18, W - 36, H - 36, 18); g.fillStyle = '#b98b5a'; g.fill();
    g.strokeStyle = 'rgba(110,74,42,.35)'; g.lineWidth = 4;
    for (const y of [100, 180]) { g.beginPath(); g.moveTo(30, y); g.lineTo(W - 30, y); g.stroke(); }
    // 제목
    g.font = `64px ${fontFamily}`;
    g.textAlign = 'center'; g.textBaseline = 'middle';
    let tx = W / 2;
    // 아이콘이 있으면 글자 칸을 줄이고, 아이콘은 판 가장자리에서 최소 64px 안쪽 (긴 제목이 줄어들어도 붙지 않게)
    const maxW = ico ? W - 190 : W - 70;
    const tw = Math.min(g.measureText(title).width, maxW);
    if (ico === 'paw') {
      const px = Math.max(64, W / 2 - tw / 2 - 34), py = 92;
      g.fillStyle = '#3a86ff';
      g.beginPath(); g.arc(px, py + 10, 20, 0, Math.PI * 2); g.fill();
      for (const [dx, dy] of [[-20, -16], [-7, -26], [7, -26], [20, -16]] as const) { g.beginPath(); g.arc(px + dx, py + dy, 8, 0, Math.PI * 2); g.fill(); }
      tx += 22;
    } else if (ico === 'target') {
      // 빨간 과녁 (훈련 과녁 단계)
      const px = Math.max(64, W / 2 - tw / 2 - 36), py = 92;
      for (const [r, c] of [[26, '#e2445c'], [18, '#ffffff'], [10, '#e2445c']] as const) { g.fillStyle = c; g.beginPath(); g.arc(px, py, r, 0, Math.PI * 2); g.fill(); }
      tx += 24;
    }
    g.lineWidth = 12; g.strokeStyle = '#2b3a67'; g.lineJoin = 'round';
    g.strokeText(title, tx, 92, maxW);
    g.fillStyle = '#ffffff';
    g.fillText(title, tx, 92, maxW);
    // 가격 버튼
    round(96, 166, W - 192, 92, 22);
    g.fillStyle = price === null ? '#8a93ab' : afford ? '#4cc94a' : '#e2445c'; g.fill();
    g.lineWidth = 6; g.strokeStyle = price === null ? '#5d6680' : afford ? '#23781f' : '#9d1f33'; g.stroke();
    const label = price === null ? t('pen.max') : formatNum(price);
    g.font = `56px ${fontFamily}`;
    let lx = W / 2;
    if (price !== null) {
      const cx = W / 2 - g.measureText(label).width / 2 - 14;
      g.fillStyle = '#ffd34d'; g.beginPath(); g.arc(cx, 212, 20, 0, Math.PI * 2); g.fill();
      g.strokeStyle = '#c99a00'; g.lineWidth = 4; g.stroke();
      lx += 18;
    }
    g.lineWidth = 8; g.strokeStyle = '#2b3a67';
    g.strokeText(label, lx, 214);
    g.fillStyle = '#ffffff';
    g.fillText(label, lx, 214);
    sign.tex.needsUpdate = true;
  }

  /** 내 울타리 (재질 단계 색으로). 바뀔 때만 다시 만듦: 옛 InstancedMesh는 인스턴스 버퍼만 해제 (키트 지오메트리·재질 공유) */
  private buildFence(tier: number): void {
    this.fenceTier = tier;
    if (this.fence) {
      this.fence.traverse((o) => { if ((o as THREE.InstancedMesh).isInstancedMesh) (o as THREE.InstancedMesh).dispose(); });
      this.fence.removeFromParent();
    }
    const [body, top, post] = FENCE_LOOKS[Math.min(tier, FENCE_LOOKS.length - 1)]!;
    const b = new BrickBatch();
    const p = PLOT_LOCAL.pen;
    const put = (lx: number, lz: number, row: number, alongX: boolean): void => {
      const w = plotToWorld(L.myPlot, lx, lz);
      b.add('brick-1x4', w.x, row * BRICK_H, w.z, row ? top : body, alongX ? 0 : Math.PI / 2, BUILD_SCALE);
    };
    for (let row = 0; row < 2; row++) for (const f of fenceBricks()) put(f.lx, f.lz, row, f.alongX);
    for (const [cx, cz] of [[-1, -1], [1, -1], [-1, 1], [1, 1]] as const) {
      const w = plotToWorld(L.myPlot, p.x + cx * p.hx, p.z + cz * p.hz);
      for (let i = 0; i < 3; i++) b.add('round-1x1', w.x, i * BRICK_H, w.z, post, 0, BUILD_SCALE);
    }
    this.fence = b.build(this.app.kit);
    this.app.base.root.add(this.fence);
  }

  private buy(kind: SignKind): void {
    if (this.busy || this.app.place !== 'base') return;
    this.busy = true;
    const call = kind === 'cap' ? this.app.api.upgradePen() : this.app.api.upgradeTarget();
    void call.then((r) => {
      this.app.setState(r.state);
      if (!r.ok) this.app.hud.toast(r.reason === 'coins' ? t('shop.noCoins') : r.reason === 'max' ? t('pen.max') : r.reason ?? '');
    }).catch(() => this.app.hud.toast(t('range.busy'))).finally(() => { this.busy = false; });
  }

  private randomSpot(): [number, number] {
    const p = L.pen;
    return [p.x + (Math.random() * 2 - 1) * (p.hx - 1.2), p.z + (Math.random() * 2 - 1) * (p.hz - 1.2)];
  }

  /** 탭 위치에서 광선을 쏴 표지판을 맞혔으면 구매. 처리했으면 true (훈련 탭으로 안 넘김) */
  handleTap(tap: Tap): boolean {
    const cam = this.app.stage.camera;
    _ndc.set((tap.x / innerWidth) * 2 - 1, -(tap.y / innerHeight) * 2 + 1);
    this.ray.setFromCamera(_ndc, cam);
    for (const s of this.signs) {
      if (this.ray.intersectObject(s.mesh, false).length > 0) { this.buy(s.kind); return true; }
    }
    return false;
  }

  /** 탭이 울타리 동물을 맞혔으면 그 칸 번호, 아니면 -1 (화면에 투영한 몸 중심과의 거리) */
  pickAnimal(tap: Tap): number {
    const cam = this.app.stage.camera;
    const W = innerWidth, H = innerHeight;
    let best = -1, bestD = Infinity;
    for (let i = 0; i < this.walkers.length; i++) {
      if (i === this.carryIndex) continue;
      const w = this.walkers[i]!;
      const sc = bodyScale(w.slot.animal, w.slot.size);
      _v.set(w.x, 0.6 * sc + 0.2, w.z).project(cam);
      if (_v.z > 1) continue;
      const px = (_v.x * 0.5 + 0.5) * W, py = (-_v.y * 0.5 + 0.5) * H;
      // 맞힘 반경: 몸 크기를 화면에 투영 (최소 40px)
      _v2.set(w.x, 1.2 * sc + 0.2, w.z).project(cam);
      const r = Math.max(40, Math.abs((-_v2.y * 0.5 + 0.5) * H - py) * 1.1);
      const d = Math.hypot(tap.x - px, tap.y - py);
      if (d < r && d < bestD) { best = i; bestD = d; }
    }
    return best;
  }

  /** 안고 오는 동물 칸: 내려놓을 때까지 숨김 */
  hideSlot(index: number): void {
    this.carryIndex = index;
  }

  /** 내려놓음: 그 자리에서 나타나 어슬렁 */
  dropSlot(index: number, x: number, z: number): void {
    if (this.carryIndex === index) this.carryIndex = -1;
    const w = this.walkers[index];
    if (w) { w.x = x; w.z = z; w.tx = x; w.tz = z; w.pause = 1; }
  }

  update(dt: number): void {
    const app = this.app;
    const visible = app.place === 'base';
    this.tagLayer.hidden = !visible;
    if (!visible) return;
    this.checkAfford();
    const cam = app.stage.camera;
    const W = innerWidth, H = innerHeight;
    for (let wi = 0; wi < this.walkers.length; wi++) {
      const w = this.walkers[wi]!;
      const scale = wi === this.carryIndex ? 0.0001 : bodyScale(w.slot.animal, w.slot.size);
      w.tag.style.visibility = wi === this.carryIndex ? 'hidden' : '';
      if (w.pause > 0) {
        w.pause -= dt;
        app.baseCrowd.setMoving(w.h, 0);
        if (w.pause <= 0) [w.tx, w.tz] = this.randomSpot();
      } else {
        const dx = w.tx - w.x, dz = w.tz - w.z, d = Math.hypot(dx, dz);
        if (d < 0.1) w.pause = 1.5 + Math.random() * 3;
        else {
          const step = Math.min(d, dt * 1.1);
          w.x += (dx / d) * step; w.z += (dz / d) * step;
          w.yaw = Math.atan2(dx, dz);
        }
        app.baseCrowd.setMoving(w.h, w.pause > 0 ? 0 : 1);
      }
      app.baseCrowd.setTransform(w.h, w.x, 0, w.z, w.yaw, scale);
      if (wi !== this.carryIndex) app.rarityFx.add(w.x, w.z, scale, w.slot.animal, w.slot.mutation);
      _v.set(w.x, 1.5 * scale + 0.4, w.z);
      // 표지판·가판대 뒤에 있으면 이름표도 숨김 (HTML이라 3D 물체에 안 가려짐)
      const hidden = app.base.occluded(cam.position, _v);
      _v.project(cam);
      const on = _v.z < 1 && !hidden;
      w.tag.style.display = on ? '' : 'none';
      if (on) w.tag.style.transform = `translate(${(_v.x * 0.5 + 0.5) * W}px, ${(-_v.y * 0.5 + 0.5) * H}px) translate(-50%, -100%)`;
    }
  }
}
