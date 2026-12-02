import { t } from '../i18n/i18n';
import { sellValue } from '../sim/econ.ts';
import { formatNum } from '../sim/format.ts';
import type { GameApp } from '../game/GameApp';
import { button, el } from './dom';
import { icon } from './icons';
import { Modal } from './Modal';
import { setPortraitKit, slotCard } from './PenPanel';

/** 동물 팔기 (SELL 가판대 발판): 싼 것부터, 칸마다 팔기. 위에 울타리 전체 가치 */
export class SellPanel {
  private readonly modal: Modal;
  private readonly app: GameApp;
  private busy = false;

  constructor(app: GameApp) {
    this.app = app;
    setPortraitKit(app.kit);
    this.modal = new Modal(app.ui, t('sell.head'));
    this.modal.body.parentElement?.classList.add('sell-shop');
    app.onState(() => { if (this.modal.isOpen) this.render(); });
  }

  close(): void {
    this.modal.close();
  }

  open(): void {
    this.render();
    this.modal.open();
  }

  private render(): void {
    const s = this.app.state;
    const total = s.pen.reduce((sum, p) => sum + sellValue(p, s.fenceTier), 0);
    const top = el('div', 'sell-top');
    const val = el('div', 'sell-val');
    val.append(el('div', 'sell-label outline', t('sell.value')), el('div', 'sell-sum outline'));
    (val.lastElementChild as HTMLElement).append(icon('coin'), document.createTextNode(formatNum(total)));
    top.append(val, el('div', 'mdl-desc', t('sell.hint')));
    const list = el('div', 'pen-list');
    const order = s.pen.map((p, i) => ({ p, i, v: sellValue(p, s.fenceTier) })).sort((a, b) => a.v - b.v);
    for (const { p, i, v } of order) {
      list.append(slotCard(p, s.fenceTier, button(t('pen.sell', { n: formatNum(v) }), () => void this.sell(i), 'btn small red')));
    }
    if (order.length === 0) list.append(el('div', 'mdl-desc', t('pen.empty')));
    this.modal.body.replaceChildren(top, list);
  }

  private async sell(i: number): Promise<void> {
    if (this.busy) return;
    this.busy = true;
    try {
      const r = await this.app.api.sell(i);
      this.app.setState(r.state);
    } catch {
      this.app.hud.toast(t('range.busy'));
    } finally {
      this.busy = false;
    }
  }
}
