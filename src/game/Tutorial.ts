/**
 * 처음 하는 사람 안내: 위에 한 줄 + 갈 곳 위에 통통 뛰는 노란 화살표 (DOM, 월드 위치를 화면에 투영).
 * 순서: 훈련 원 → 훈련 (사거리 +20) → 노란 출발선 → 동물 쏘기 → 울타리에 놓기 → 업그레이드 표지판.
 * 진행은 이 기기에만 저장 (localStorage). 이미 동물이 있는 사람(기존 플레이어)은 건너뜀.
 */
import * as THREE from 'three';
import { t } from '../i18n/i18n';
import { el, setText } from '../ui/dom';
import type { GameApp } from './GameApp';
import { BASE_LAYOUT as L } from './layout';

const KEY = 'dazepop-hunt.tutorial';
const LAST = 6;

export class Tutorial {
  private readonly app: GameApp;
  private step: number;
  private readonly bar: HTMLElement;
  private readonly arrow: HTMLElement;
  private rangeAt = 0;
  private stepAt = 0;
  private readonly v = new THREE.Vector3();

  constructor(app: GameApp) {
    this.app = app;
    let saved = -1;
    try { saved = Number(localStorage.getItem(KEY) ?? '-1'); } catch { /* 저장 안 됨 */ }
    // 기존 플레이어는 건너뜀
    this.step = saved >= 0 ? saved : app.state.pen.length > 0 || app.state.range > 200 ? LAST : 0;
    this.bar = el('div', 'tut-line outline');
    this.arrow = el('div', 'tut-point');
    app.hud.root.append(this.bar);
    app.ui.prepend(this.arrow);
    this.enter();
    app.stage.onFrame(() => this.update());
  }

  private save(): void {
    try { localStorage.setItem(KEY, String(this.step)); } catch { /* */ }
  }

  private enter(): void {
    this.rangeAt = this.app.state.range;
    this.stepAt = performance.now();
    this.save();
  }

  private next(): void {
    this.step++;
    this.enter();
  }

  /** 지금 단계의 화살표 자리 (없으면 null) */
  private target(): THREE.Vector3 | null {
    const d = L.dummy;
    switch (this.step) {
      case 0: return this.v.set(d.x + d.dx * d.seat, 1.6, d.z + d.dz * d.seat);
      case 2: return this.v.set(0, 1.6, L.gate.z + 1.4);
      case 4: return this.app.carry ? this.v.set(L.pen.x, 1.6, L.pen.z) : null;
      case 5: return this.v.set(L.signs[1]!.x, 4, L.signs[1]!.z);
      default: return null;
    }
  }

  private update(): void {
    const app = this.app;
    const s = app.state;
    if (this.step >= LAST) { this.bar.hidden = true; this.arrow.hidden = true; return; }
    // 단계 넘기기
    if (this.step === 0 && app.training) this.next();
    else if (this.step === 1 && (app.displayRange - this.rangeAt >= 20 || performance.now() - this.stepAt > 25_000)) this.next();
    else if (this.step === 2 && app.place === 'range') this.next();
    else if (this.step === 3 && (app.place === 'reveal' || app.carry)) this.next();
    else if (this.step === 4 && app.place === 'base' && !app.carry && performance.now() - this.stepAt > 1500) this.next();
    else if (this.step === 5 && ((s.targetTier ?? 0) > 0 || s.penCap > 6 || performance.now() - this.stepAt > 30_000)) this.next();
    if (this.step >= LAST) return;
    const show = !(this.step === 3 && app.place !== 'range') && !(this.step === 4 && !app.carry) && app.place !== 'transition';
    this.bar.hidden = !show;
    if (show) setText(this.bar, t(`tut.${this.step}`));
    const tg = app.place === 'base' ? this.target() : null;
    if (!tg) { this.arrow.hidden = true; return; }
    tg.project(app.stage.camera);
    this.arrow.hidden = tg.z >= 1;
    if (!this.arrow.hidden) this.arrow.style.transform = `translate(${(tg.x * 0.5 + 0.5) * innerWidth}px, ${(-tg.y * 0.5 + 0.5) * innerHeight}px) translate(-50%, -100%)`;
  }
}
