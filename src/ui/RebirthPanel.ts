import { t } from '../i18n/i18n';
import type { GameApp } from '../game/GameApp';
import { ZONES } from '../sim/content.ts';
import { canRebirth, REBIRTH_BONUS, rebirthMult } from '../sim/econ.ts';
import type { GameState } from '../sim/state.ts';
import { button, el, setText } from './dom';
import { icon } from './icons';
import { Modal } from './Modal';

/**
 * 환생 창: 마지막 지역을 열면 처음부터 다시 + 영구 배율 (사용자 2026-12-02).
 * 버튼을 두 번 눌러야 함 (첫 번째 = "정말요?"), 되돌릴 수 없어서.
 */
export class RebirthPanel {
  private readonly modal: Modal;
  private readonly app: GameApp;
  private readonly countEl: HTMLElement;
  private readonly multEl: HTMLElement;
  private readonly needEl: HTMLElement;
  private readonly go: HTMLButtonElement;
  private armed = false;
  private busy = false;

  constructor(app: GameApp) {
    this.app = app;
    this.modal = new Modal(app.ui, t('reb.title'));
    this.modal.body.parentElement?.classList.add('reb-panel');
    const head = el('div', 'reb-head');
    this.countEl = el('div', 'reb-count outline');
    this.multEl = el('div', 'reb-mult outline');
    head.append(icon('reb'), this.countEl, this.multEl);
    const lists = el('div', 'reb-lists');
    const reset = el('div', 'reb-box reset');
    reset.append(el('b', '', t('reb.resetT')), el('div', '', t('reb.reset')));
    const keep = el('div', 'reb-box keep');
    keep.append(el('b', '', t('reb.keepT')), el('div', '', t('reb.keep')));
    lists.append(reset, keep);
    this.needEl = el('div', 'reb-need');
    this.go = button(t('reb.go'), () => this.press(), 'btn reb-go');
    this.modal.body.append(head, lists, this.needEl, this.go);
    this.modal.onClose = () => this.disarm();
    app.onState((s) => { if (this.modal.isOpen) this.sync(s); });
  }

  open(): void {
    this.disarm();
    this.sync(this.app.state);
    this.modal.open();
  }

  private sync(s: GameState): void {
    const n = s.rebirths ?? 0;
    setText(this.countEl, t('reb.count', { n }));
    const now = Math.round(rebirthMult(s) * 100);
    setText(this.multEl, t('reb.mult', { a: now, b: now + Math.round(REBIRTH_BONUS * 100) }));
    const ok = canRebirth(s);
    this.needEl.hidden = ok;
    setText(this.needEl, t('reb.need', { zone: t(`zone.${ZONES[ZONES.length - 1]!.key}`) }));
    this.go.disabled = !ok;
    this.go.classList.toggle('off', !ok);
  }

  private disarm(): void {
    this.armed = false;
    this.go.classList.remove('armed');
    setText(this.go, t('reb.go'));
  }

  private press(): void {
    if (this.busy || !canRebirth(this.app.state)) return;
    if (!this.armed) {
      this.armed = true;
      this.go.classList.add('armed');
      setText(this.go, t('reb.sure'));
      return;
    }
    this.busy = true;
    void this.app.api.rebirth().then((r) => {
      this.app.setState(r.state);
      if (r.ok) {
        this.modal.close();
        this.app.hud.notify({ top: true, icon: 'star', title: t('reb.done'), body: t('reb.mult', { a: Math.round(rebirthMult(r.state) * 100) - Math.round(REBIRTH_BONUS * 100), b: Math.round(rebirthMult(r.state) * 100) }), ms: 4000 });
      } else {
        this.app.hud.toast(r.reason === 'full' ? t('reb.pending') : t('reb.need', { zone: t(`zone.${ZONES[ZONES.length - 1]!.key}`) }));
      }
    }).catch(() => this.app.hud.toast(t('range.busy'))).finally(() => { this.busy = false; this.disarm(); });
  }
}
