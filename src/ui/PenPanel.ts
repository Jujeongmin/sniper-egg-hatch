import { t } from '../i18n/i18n';
import { animalById } from '../sim/content.ts';
import { sellValue, slotIncome } from '../sim/econ.ts';
import { formatNum } from '../sim/format.ts';
import type { PenSlot } from '../sim/state.ts';
import type { GameApp } from '../game/GameApp';
import { RARITY_COLOR } from '../game/Reveal';
import { button, el } from './dom';
import { Modal } from './Modal';

/** 동물 카드 한 장 (울타리 목록·대기 칸 공용) */
export function slotCard(slot: PenSlot, fenceTier: number, action?: HTMLElement): HTMLDivElement {
  const a = animalById(slot.animal)!;
  const card = el('div', 'pen-card');
  card.style.borderColor = RARITY_COLOR[a.rarity];
  const tags = [t(`rarity.${a.rarity}`), slot.size !== 'normal' ? t(`size.${slot.size}`) : '', slot.mutation !== 'none' ? t(`mut.${slot.mutation}`) : ''].filter(Boolean).join(' · ');
  card.append(el('div', 'nm', t(`animal.${a.id}`)), el('div', 'tg', tags), el('div', 'inc', t('hud.perSec', { n: formatNum(slotIncome(slot, fenceTier)) })));
  if (action) card.append(action);
  return card;
}

/** 내 동물 목록 (오른쪽 버튼): 칸마다 팔기 */
export class PenPanel {
  private readonly modal: Modal;
  private readonly app: GameApp;
  private busy = false;

  constructor(app: GameApp) {
    this.app = app;
    this.modal = new Modal(app.ui, t('pen.title'));
    app.onState(() => { if (this.modal.isOpen) this.render(); });
  }

  open(): void {
    this.render();
    this.modal.open();
  }

  private render(): void {
    const s = this.app.state;
    const head = el('div', 'mdl-desc', t('pen.slots', { n: s.pen.length, cap: s.penCap }));
    if (s.pen.length === 0) { this.modal.body.replaceChildren(head, el('div', 'mdl-desc', t('pen.empty'))); return; }
    const list = el('div', 'pen-list');
    s.pen.forEach((slot, i) => {
      list.append(slotCard(slot, s.fenceTier, button(t('pen.sell', { n: formatNum(sellValue(slot, s.fenceTier)) }), () => void this.sell(i), 'btn small')));
    });
    this.modal.body.replaceChildren(head, list);
  }

  private async sell(i: number): Promise<void> {
    if (this.busy) return;
    this.busy = true;
    try {
      const r = await this.app.api.sell(i);
      this.app.setState(r.state);
    } finally {
      this.busy = false;
    }
  }
}
