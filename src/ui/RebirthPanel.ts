import { t } from '../i18n/i18n';
import type { GameApp } from '../game/GameApp';
import { ZONES } from '../sim/content.ts';
import { canRebirth, REBIRTH_MIN_ZONE, REBIRTH_PER_ZONE, rebirthGain, rebirthMult } from '../sim/econ.ts';
import type { GameState } from '../sim/state.ts';
import { button, el, setText } from './dom';
import { icon } from './icons';
import { Modal } from './Modal';

/**
 * 환생 창: REBIRTH_MIN_ZONE번 지역을 열면 처음부터 다시 + 영구 배율 (사용자 2026-12-02, 12-08 개편).
 * 버튼을 두 번 눌러야 함 (첫 번째 = "정말요?"), 되돌릴 수 없어서.
 */
export class RebirthPanel {
  private readonly modal: Modal;
  private readonly app: GameApp;
  private readonly countEl: HTMLElement;
  private readonly multEl: HTMLElement;
  private readonly needEl: HTMLElement;
  private readonly farEl: HTMLElement;
  private readonly go: HTMLButtonElement;
  private armed = false;
  private busy = false;

  constructor(app: GameApp) {
    this.app = app;
    this.modal = new Modal(app.ui, t('reb.title'));
    this.modal.body.parentElement?.classList.add('rb-panel');
    // 짧게: 큰 배율 하나 + 한 줄씩 (사용자 2026-12-02 "텍스트가 너무 많다")
    const head = el('div', 'rb-head');
    this.multEl = el('div', 'rb-mult outline');
    head.append(icon('reb'), this.multEl);
    this.countEl = el('div', 'rb-count');
    const lines = el('div', 'rb-lines');
    lines.append(el('div', 'rb-line reset', t('reb.reset')), el('div', 'rb-line keep', t('reb.keep')));
    this.farEl = el('div', 'rb-line keep');
    lines.append(this.farEl);
    this.needEl = el('div', 'rb-need');
    this.go = button(t('reb.go'), () => this.press(), 'btn rb-go');
    this.modal.body.append(head, this.countEl, lines, this.needEl, this.go);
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
    const now = rebirthMult(s);
    setText(this.multEl, t('reb.mult', { a: now.toFixed(1), b: (now + rebirthGain(s)).toFixed(1) }));
    const ok = canRebirth(s);
    this.needEl.hidden = ok;
    setText(this.needEl, t('reb.need', { zone: t(`zone.${ZONES[REBIRTH_MIN_ZONE - 1]!.key}`) }));
    setText(this.farEl, t('reb.far', { p: Math.round(REBIRTH_PER_ZONE * 100) }));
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
        this.app.hud.notify({ top: true, icon: 'star', title: t('reb.done'), body: t('reb.now', { a: rebirthMult(r.state).toFixed(1) }), ms: 3000 });
      } else {
        this.app.hud.toast(r.reason === 'full' ? t('reb.pending') : t('reb.need', { zone: t(`zone.${ZONES[ZONES.length - 1]!.key}`) }));
      }
    }).catch(() => this.app.hud.toast(t('range.busy'))).finally(() => { this.busy = false; this.disarm(); });
  }
}
