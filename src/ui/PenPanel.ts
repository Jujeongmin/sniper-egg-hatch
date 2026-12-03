import { t } from '../i18n/i18n';
import { animalById } from '../sim/content.ts';
import { slotIncome } from '../sim/econ.ts';
import { formatNum } from '../sim/format.ts';
import type { PenSlot } from '../sim/state.ts';
import type { GameApp } from '../game/GameApp';
import { RARITY_COLOR } from '../game/Reveal';
import { button, el } from './dom';
import { Modal } from './Modal';
import { animalPortraits } from './portraits';
import type { BrickName, KitModel } from '../world/kit';

let kitRef: Record<BrickName, KitModel> | null = null;
export function setPortraitKit(k: Record<BrickName, KitModel>): void { kitRef = k; }
export function portraitImg(id: string, known = true): HTMLImageElement {
  const img = el('img', `pt${known ? '' : ' sil'}`);
  img.alt = '';
  img.src = kitRef ? animalPortraits(kitRef).get(id) ?? '' : '';
  return img;
}

/**
 * 기지 배지 얼굴 (사용자 2026-12-03): 가진 동물 중 가장 좋은 것(초당 수익이 가장 큰 것)의 그림. 동물이 없으면 null (캐릭터 얼굴을 씀).
 * img.src는 바뀔 때만 바꿈 (매 프레임 부름).
 */
export function setBestFace(img: HTMLImageElement, pen: ReadonlyArray<PenSlot | { slot: PenSlot }>, fenceTier: number, charUrl: string): void {
  let best: PenSlot | null = null, bi = -1;
  for (const e of pen) { const s = 'slot' in e ? e.slot : e; const v = slotIncome(s, fenceTier); if (v > bi) { bi = v; best = s; } }
  const src = best && kitRef ? animalPortraits(kitRef).get(best.animal) ?? charUrl : charUrl;
  if (img.dataset.src !== src) { img.dataset.src = src; img.src = src; img.classList.toggle('animal', !!best && src !== charUrl); }
}

/** 동물 카드 한 장 (울타리 목록·대기 칸 공용) */
export function slotCard(slot: PenSlot, fenceTier: number, action?: HTMLElement): HTMLDivElement {
  const a = animalById(slot.animal)!;
  const card = el('div', 'pen-card');
  const rc = RARITY_COLOR[a.rarity];
  card.style.background = `linear-gradient(180deg, ${rc}, ${rc}bb)`;
  const tags = [t(`rarity.${a.rarity}`), slot.size !== 'normal' ? t(`size.${slot.size}`) : '', slot.mutation !== 'none' ? t(`mut.${slot.mutation}`) : ''].filter(Boolean).join(' · ');
  card.append(portraitImg(a.id), el('div', 'nm', t(`animal.${a.id}`)), el('div', 'tg', tags), el('div', 'inc', t('hud.perSec', { n: formatNum(slotIncome(slot, fenceTier)) })));
  if (action) card.append(action);
  return card;
}

/** 내 동물 (참고작 My Animals): 위 = 울타리(꺼내기·팔기), 아래 = 가방(넣기·팔기), 맨 아래 = 가장 좋은 것 배치 */
export class PenPanel {
  private readonly modal: Modal;
  private readonly app: GameApp;
  private busy = false;

  constructor(app: GameApp) {
    this.app = app;
    setPortraitKit(app.kit);
    this.modal = new Modal(app.ui, t('pen.title'));
    this.modal.body.parentElement?.classList.add('my-animals');
    app.onState(() => { if (this.modal.isOpen) this.render(); });
  }

  open(): void {
    this.render();
    this.modal.open();
  }

  private render(): void {
    const s = this.app.state;
    const sec = (label: string, n: string): HTMLElement => { const h = el('div', 'ma-head outline'); h.append(el('span', '', label), el('b', '', n)); return h; };
    const two = (a: HTMLElement, b: HTMLElement): HTMLElement => { const d = el('div', 'ma-btns'); d.append(a, b); return d; };
    const plot = el('div', 'pen-list');
    s.pen.forEach((slot, i) => {
      plot.append(slotCard(slot, s.fenceTier, two(
        button(t('pen.pickUp'), () => void this.act(async () => { const r = await this.app.api.pickUp(i); if (r.ok) this.app.penRemoved(i); return r; }), 'btn small blue'),
        button(t('pen.sellShort'), () => void this.act(async () => { const r = await this.app.api.sell(i); if (r.ok) this.app.penRemoved(i); return r; }), 'btn small red'),
      )));
    });
    if (s.pen.length === 0) plot.append(el('div', 'mdl-desc', t('pen.empty')));
    const bag = el('div', 'pen-list');
    const bp = s.backpack ?? [];
    bp.forEach((slot, i) => {
      bag.append(slotCard(slot, s.fenceTier, two(
        button(t('pen.equip'), () => void this.act(() => this.app.api.equip(i)), `btn small ${s.pen.length < s.penCap ? 'blue' : 'gray'}`),
        button(t('pen.sellShort'), () => void this.act(() => this.app.api.sellBag(i)), 'btn small red'),
      )));
    });
    const best = button(t('pen.equipBest'), () => void this.act(() => this.app.api.equipBest()), 'btn green big ma-best');
    this.modal.body.replaceChildren(sec(t('pen.onPlot'), `${s.pen.length}/${s.penCap}`), plot, sec(t('pen.backpack'), String(bp.length)), bag, best);
  }

  private async act(call: () => Promise<{ ok?: boolean; reason?: string; state: import('../sim/state.ts').GameState }>): Promise<void> {
    if (this.busy) return;
    this.busy = true;
    try {
      const r = await call();
      this.app.setState(r.state);
      if (r.ok === false && r.reason === 'full') this.app.hud.toast(t('pen.full'));
    } catch {
      this.app.hud.toast(t('range.busy'));
    } finally {
      this.busy = false;
    }
  }
}
