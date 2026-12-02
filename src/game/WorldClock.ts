/**
 * 낮·밤 화면 (참고작): 오른쪽 아래 해/달 아이콘 + 남은 시간, 이벤트가 있으면 그 위에 이벤트 카드 (예: 황금 태양).
 * 밤에는 화면 전체를 남색으로 어둡게(캔버스 위, HUD 아래 덮개) + 조명 약하게. 황금 태양이면 따뜻한 금빛.
 * 낮이 끝나면 onNight (사격장이 열려 있으면 닫게), 새 낮이 되면 onDay.
 */
import { t } from '../i18n/i18n';
import { worldPhase, type WorldPhase } from '../sim/world.ts';
import { el, setText } from '../ui/dom';
import { icon } from '../ui/icons';
import type { GameApp } from './GameApp';

export class WorldClock {
  private readonly app: GameApp;
  private readonly overlay: HTMLDivElement;
  private readonly box: HTMLElement;
  private readonly ico: HTMLElement;
  private readonly time: HTMLElement;
  private readonly card: HTMLElement;
  private readonly cardTitle: HTMLElement;
  private readonly cardBody: HTMLElement;
  private last: WorldPhase | null = null;
  private textAt = 0;
  private dark = 0;
  /** 이벤트 카드: 낮·밤이 바뀔 때 6초만, 해/달을 누르면 다시 5초 */
  private cardUntil = 0;
  onNight: (() => void) | null = null;
  onDay: (() => void) | null = null;

  constructor(app: GameApp) {
    this.app = app;
    this.overlay = el('div', 'night-veil');
    const canvas = app.stage.renderer.domElement;
    canvas.parentElement?.insertBefore(this.overlay, canvas.nextSibling);
    this.box = el('div', 'wc-box ui-on');
    this.box.addEventListener('pointerup', () => { this.cardUntil = performance.now() + 5000; });
    this.ico = el('div', 'wc-ico');
    this.time = el('div', 'wc-time outline');
    this.box.append(this.ico, this.time);
    this.card = el('div', 'wc-card');
    this.cardTitle = el('div', 'wc-card-title outline');
    this.cardBody = el('div', 'wc-card-body outline');
    this.card.append(this.cardTitle, this.cardBody);
    this.card.hidden = true;
    app.hud.root.append(this.card, this.box);
    app.stage.onFrame((dt) => this.update(dt));
  }

  get phase(): WorldPhase {
    return worldPhase(Date.now() + this.app.api.clockOffset);
  }

  private update(dt: number): void {
    const p = this.phase;
    const prev = this.last;
    this.last = p;
    if (!prev || prev.night !== p.night) this.cardUntil = performance.now() + 6000;
    if (prev && prev.night !== p.night) {
      if (p.night) this.onNight?.(); else this.onDay?.();
    }
    // 밤 어둠: 밤 시작·끝 6초 동안 서서히
    const goal = p.night ? Math.min(1, Math.min(p.t * 20, (1 - p.t) * 20)) : 0;
    this.dark += (goal - this.dark) * Math.min(1, dt * 3);
    this.overlay.style.opacity = String(this.dark * 0.55);
    this.overlay.classList.toggle('golden', !p.night && p.event === 'golden_sun');
    const st = this.app.stage;
    st.hemi.intensity = 1.6 * (1 - 0.45 * this.dark);
    st.sun.intensity = 2.2 * (1 - 0.7 * this.dark);
    const now = performance.now();
    if (now - this.textAt < 250) return;
    this.textAt = now;
    const s = Math.ceil(p.msLeft / 1000);
    setText(this.time, `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`);
    const want = p.night ? 'moon' : 'sun';
    if (this.ico.dataset.k !== want) { this.ico.dataset.k = want; this.ico.replaceChildren(icon(want)); }
    this.box.classList.toggle('night', p.night);
    this.card.hidden = !(p.night || p.event) || now > this.cardUntil;
    if (p.night) { setText(this.cardTitle, t('world.night')); setText(this.cardBody, t('world.nightDesc')); }
    else if (p.event === 'golden_sun') { setText(this.cardTitle, t('world.golden')); setText(this.cardBody, t('world.goldenDesc')); }
  }
}
