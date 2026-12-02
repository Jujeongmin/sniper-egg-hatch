import { t } from '../i18n/i18n';
import { sellValue } from '../sim/econ.ts';
import { formatNum } from '../sim/format.ts';
import type { GameApp } from '../game/GameApp';
import type { PendingAction } from '../net/Api';
import { button, el } from './dom';
import { Modal } from './Modal';
import { slotCard } from './PenPanel';

/** 울타리가 꽉 찬 상태로 잡았을 때: 바꿀 칸 고르기 / 새 동물 팔기 (Review Focus 2) */
export class PendingPanel {
  private readonly modal: Modal;
  private readonly app: GameApp;
  private busy = false;

  constructor(app: GameApp) {
    this.app = app;
    this.modal = new Modal(app.ui, t('pending.title'));
    app.onState((s) => { if (this.modal.isOpen) { if (s.pending) this.render(); else this.modal.close(); } });
  }

  /** 대기 동물이 있으면 열고 true */
  openIfPending(): boolean {
    if (!this.app.state.pending) return false;
    this.render();
    this.modal.open();
    return true;
  }

  private render(): void {
    const s = this.app.state;
    const p = s.pending;
    if (!p) return;
    const top = el('div', 'pen-new');
    top.append(slotCard(p, s.fenceTier, button(t('pending.sellNew', { n: formatNum(sellValue(p, s.fenceTier)) }), () => void this.act({ kind: 'sell' }), 'btn small pink')));
    const list = el('div', 'pen-list');
    s.pen.forEach((slot, i) => list.append(slotCard(slot, s.fenceTier, button(t('pending.replace'), () => void this.act({ kind: 'replace', index: i }), 'btn small'))));
    this.modal.body.replaceChildren(el('div', 'mdl-desc', t('pending.desc')), top, list);
  }

  private async act(a: PendingAction): Promise<void> {
    if (this.busy) return;
    this.busy = true;
    try {
      const r = await this.app.api.resolvePending(a);
      this.app.setState(r.state);
    } catch {
      this.app.hud.toast(t('range.busy'));
    } finally {
      this.busy = false;
    }
  }
}
