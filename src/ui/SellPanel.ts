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
    // 참고작: 위 = 가방 가치 + 전부 팔기, 가방 목록. 아래 = 울타리 동물 (싼 것부터)
    const bp = s.backpack ?? [];
    const total = bp.reduce((sum, p) => sum + sellValue(p, s.fenceTier), 0);
    const top = el('div', 'sell-top');
    const val = el('div', 'sell-val');
    val.append(el('div', 'sell-label outline', t('sell.bagValue')), el('div', 'sell-sum outline'));
    (val.lastElementChild as HTMLElement).append(icon('coin'), document.createTextNode(formatNum(total)));
    const all = button(t('sell.all', { n: bp.length }), () => void this.act(() => this.app.api.sellAllBag()), `btn green ${bp.length ? '' : 'off'}`);
    all.disabled = bp.length === 0;
    const row = el('div', 'sell-row');
    row.append(val, all);
    top.append(row);
    const bag = el('div', 'pen-list');
    bp.forEach((p, i) => bag.append(slotCard(p, s.fenceTier, button(t('pen.sell', { n: formatNum(sellValue(p, s.fenceTier)) }), () => void this.act(() => this.app.api.sellBag(i)), 'btn small red'))));
    if (bp.length === 0) bag.append(el('div', 'mdl-desc', t('sell.bagEmpty')));
    const list = el('div', 'pen-list');
    const order = s.pen.map((p, i) => ({ p, i, v: sellValue(p, s.fenceTier) })).sort((a, b) => a.v - b.v);
    for (const { p, i, v } of order) {
      list.append(slotCard(p, s.fenceTier, button(t('pen.sell', { n: formatNum(v) }), () => void this.act(async () => { const r = await this.app.api.sell(i); if (r.ok) this.app.penRemoved(i); return r; }), 'btn small red')));
    }
    if (order.length === 0) list.append(el('div', 'mdl-desc', t('pen.empty')));
    this.modal.body.replaceChildren(top, el('div', 'ma-head outline', t('pen.backpack')), bag, el('div', 'ma-head outline', t('pen.onPlot')), list);
  }

  private async act(call: () => Promise<{ state: import('../sim/state.ts').GameState }>): Promise<void> {
    if (this.busy) return;
    this.busy = true;
    try {
      const r = await call();
      this.app.setState(r.state);
    } catch {
      this.app.hud.toast(t('range.busy'));
    } finally {
      this.busy = false;
    }
  }
}
