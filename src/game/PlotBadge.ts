/**
 * 기지 자리 위에 떠 있는 주인 배지 (참고작: 큰 원형 얼굴 + 초당 수익). 지금은 내 자리만,
 * 멀티(M2)에서 다른 플레이어 자리도 같은 모양으로 씀.
 */
import * as THREE from 'three';
import { t } from '../i18n/i18n';
import { incomePerSec } from '../sim/econ.ts';
import { formatNum } from '../sim/format.ts';
import { el, setText } from '../ui/dom';
import { packUrl } from '../ui/uiPack';
import { setBestFace } from '../ui/PenPanel';
import type { GameApp } from './GameApp';
import { BASE_LAYOUT as L } from './layout';

const _v = new THREE.Vector3();

export class PlotBadge {
  private readonly app: GameApp;
  private readonly root: HTMLDivElement;
  private readonly img: HTMLImageElement;
  private readonly income: HTMLElement;

  constructor(app: GameApp) {
    this.app = app;
    this.root = el('div', 'plot-badge');
    this.img = el('img');
    this.img.alt = '';
    this.income = el('div', 'inc outline');
    // 그림은 전신이라 동그라미 안에서 얼굴 쪽만 크게 (.pb-face가 잘라 냄)
    const face = el('div', 'pb-face');
    face.append(this.img);
    this.root.append(face, this.income);
    app.ui.prepend(this.root);
  }

  update(): void {
    const app = this.app;
    const on = app.place === 'base';
    this.root.hidden = !on;
    if (!on) return;
    setText(this.income, t('hud.perSec', { n: formatNum(incomePerSec(app.state)) }));
    // 얼굴 = 가진 동물 중 가장 좋은 것 (실시간)
    setBestFace(this.img, app.state.pen, app.state.fenceTier, packUrl(`chars/${app.state.char}`) ?? `${import.meta.env.BASE_URL}ui/chars/${app.state.char}.webp`);
    _v.set(L.pen.x, 7.5, L.pen.z).project(app.stage.camera);
    const vis = _v.z < 1;
    this.root.style.display = vis ? '' : 'none';
    if (vis) this.root.style.transform = `translate(${(_v.x * 0.5 + 0.5) * innerWidth}px, ${(-_v.y * 0.5 + 0.5) * innerHeight}px) translate(-50%, -100%)`;
  }
}
