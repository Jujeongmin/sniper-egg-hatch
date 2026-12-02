/**
 * 기지 울타리: 잡은 동물이 칸마다 어슬렁 (AnimalCrowd 인스턴스), 머리 위 이름표(이름·크기·초당 수익),
 * 울타리 앞 업그레이드 표지판 2개 (칸 수, 울타리 등급) — 가까이 가서 탭하면 구매.
 */
import * as THREE from 'three';
import { t } from '../i18n/i18n';
import { SIZE_SCALE, type AnimalHandle } from '../models/brickModel';
import { fenceTierCost, penCapCost, slotIncome } from '../sim/econ.ts';
import { formatNum } from '../sim/format.ts';
import { FENCE_TIER_MAX, PEN_CAP_MAX, type GameState, type PenSlot } from '../sim/state.ts';
import { el } from '../ui/dom';
import { icon } from '../ui/icons';
import { BrickBatch } from '../world/kit';
import { BUILD_SCALE } from './BaseScene';
import type { GameApp } from './GameApp';
import { BASE_LAYOUT as L } from './layout';

interface Walker { key: string; h: AnimalHandle; slot: PenSlot; x: number; z: number; tx: number; tz: number; yaw: number; pause: number; tag: HTMLDivElement }
const _v = new THREE.Vector3();
const SIGN_REACH = 2.4;

export class PenView {
  private readonly app: GameApp;
  private walkers: Walker[] = [];
  private readonly tagLayer: HTMLDivElement;
  private readonly signs: Array<{ x: number; z: number; tag: HTMLDivElement; kind: 'cap' | 'fence' }>;
  private busy = false;

  constructor(app: GameApp) {
    this.app = app;
    this.tagLayer = el('div', 'r-ui');
    app.ui.prepend(this.tagLayer);
    this.signs = ([['cap', L.signs[0]!], ['fence', L.signs[1]!]] as const).map(([kind, at]) => {
      const x = at.x, sz = at.z;
      const tag = el('div', 'sign-tag outline ui-on');
      tag.addEventListener('pointerup', (e) => { e.preventDefault(); this.buy(kind); });
      this.tagLayer.append(tag);
      return { x, z: sz, tag, kind };
    });
    // 표지판 기둥 (브릭)
    const b = new BrickBatch();
    for (const s of this.signs) for (let i = 0; i < 4; i++) b.add('round-1x1', s.x, i * 0.096 * BUILD_SCALE, s.z, '#8b5a2b', 0, BUILD_SCALE);
    app.base.root.add(b.build(app.kit));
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
      const [x, z] = this.randomSpot();
      const tag = el('div', 'pen-tag outline');
      this.tagLayer.append(tag);
      next.push({ key, h, slot, x, z, tx: x, tz: z, yaw: Math.random() * 6, pause: Math.random() * 2, tag });
    });
    for (const w of old.values()) { this.app.baseCrowd.remove(w.h); w.tag.remove(); }
    this.walkers = next;
    for (const w of this.walkers) {
      const size = w.slot.size !== 'normal' ? `<div class="sz">${t(`size.${w.slot.size}`)}</div>` : '';
      w.tag.innerHTML = `<div>${t(`animal.${w.slot.animal}`)}</div>${size}<div class="inc">${t('hud.perSec', { n: formatNum(slotIncome(w.slot, s.fenceTier)) })}</div>`;
    }
    const [cap, fence] = this.signs;
    this.fillSign(cap!.tag, 'heart', s.penCap >= PEN_CAP_MAX ? `${s.penCap}` : `${s.penCap} > ${s.penCap + 1}`, s.penCap >= PEN_CAP_MAX ? null : penCapCost(s.penCap));
    this.fillSign(fence!.tag, 'star', s.fenceTier >= FENCE_TIER_MAX ? `Lv.${s.fenceTier + 1}` : `Lv.${s.fenceTier + 1} > ${s.fenceTier + 2}`, s.fenceTier >= FENCE_TIER_MAX ? null : fenceTierCost(s.fenceTier));
  }

  /** 표지판: 큰 아이콘 + 변화 숫자 + 가격(코인 아이콘). 글자 최소 */
  private fillSign(tag: HTMLDivElement, ico: 'heart' | 'star', change: string, price: number | null): void {
    const row = el('div', 'row');
    row.append(icon(ico), el('span', '', change));
    const p = el('span', `price${price === null ? ' max' : ''}`);
    if (price === null) p.textContent = t('pen.max');
    else p.append(icon('coin'), el('span', '', formatNum(price)));
    tag.replaceChildren(row, p);
  }

  private buy(kind: 'cap' | 'fence'): void {
    if (this.busy || this.app.place !== 'base') return;
    this.busy = true;
    const call = kind === 'cap' ? this.app.api.upgradePen() : this.app.api.upgradeFence();
    void call.then((r) => {
      this.app.setState(r.state);
      if (!r.ok) this.app.hud.toast(r.reason === 'coins' ? t('shop.noCoins') : r.reason === 'max' ? t('pen.max') : r.reason ?? '');
    }).catch(() => this.app.hud.toast(t('range.busy'))).finally(() => { this.busy = false; });
  }

  private randomSpot(): [number, number] {
    const p = L.pen;
    return [p.x + (Math.random() * 2 - 1) * (p.hx - 1.2), p.z + (Math.random() * 2 - 1) * (p.hz - 1.2)];
  }

  /** 가까운 표지판을 탭하면 구매. 처리했으면 true (훈련 탭으로 안 넘김) */
  handleTap(): boolean {
    const near = this.nearSign();
    if (!near || this.busy) return !!near;
    this.busy = true;
    const call = near.kind === 'cap' ? this.app.api.upgradePen() : this.app.api.upgradeFence();
    void call.then((r) => {
      this.app.setState(r.state);
      if (!r.ok) this.app.hud.toast(r.reason === 'coins' ? t('shop.noCoins') : r.reason === 'max' ? t('pen.max') : r.reason ?? '');
    }).finally(() => { this.busy = false; });
    return true;
  }

  private nearSign(): (typeof this.signs)[number] | null {
    const p = this.app.pos;
    for (const s of this.signs) if (Math.hypot(p.x - s.x, p.z - s.z) < SIGN_REACH) return s;
    return null;
  }

  update(dt: number): void {
    const app = this.app;
    const visible = app.place === 'base';
    this.tagLayer.hidden = !visible;
    if (!visible) return;
    const cam = app.stage.camera;
    const W = innerWidth, H = innerHeight;
    for (const w of this.walkers) {
      const scale = SIZE_SCALE[w.slot.size];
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
      _v.set(w.x, 1.5 * scale + 0.4, w.z).project(cam);
      const on = _v.z < 1;
      w.tag.style.display = on ? '' : 'none';
      if (on) w.tag.style.transform = `translate(${(_v.x * 0.5 + 0.5) * W}px, ${(-_v.y * 0.5 + 0.5) * H}px) translate(-50%, -100%)`;
    }
    const near = this.nearSign();
    for (const s of this.signs) {
      _v.set(s.x, 1.7, s.z).project(cam);
      const on = _v.z < 1;
      s.tag.style.display = on ? '' : 'none';
      s.tag.classList.toggle('near', s === near);
      if (on) { s.tag.style.left = `${(_v.x * 0.5 + 0.5) * W}px`; s.tag.style.top = `${(-_v.y * 0.5 + 0.5) * H}px`; }
    }
  }
}
