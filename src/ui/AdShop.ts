import { Verse8Ads } from '@verse8/ads';
import { t } from '../i18n/i18n';
import type { GameApp } from '../game/GameApp';
import { adCash, adLeftToday, adRange, adWaitMs, SHOP_PLACEMENTS, type AdBook, type AdPlacement } from '../sim/ads.ts';
import { formatNum } from '../sim/format.ts';
import { button, el, setText } from './dom';
import { icon } from './icons';
import { Modal } from './Modal';

/**
 * 상점 (참고작의 유료 상점 대신 광고 보상): 돈 묶음 / 사거리 묶음. 카드를 누르면 광고 → 서버가 Verse8 검증 뒤 지급.
 * 광고를 못 띄우는 환경(unsupported_env)이면 그 세션 동안 버튼을 끔. 로컬 개발 모드는 광고 없이 바로 받음(서버도 검증 건너뜀).
 */
export class AdShop {
  private readonly modal: Modal;
  private readonly app: GameApp;
  private readonly cards = new Map<AdPlacement, { amount: HTMLElement; btn: HTMLButtonElement; note: HTMLElement }>();
  private book: AdBook | null = null;
  private offset = 0;
  private busy = false;
  private unsupported = false;
  private timer = 0;

  constructor(app: GameApp) {
    this.app = app;
    this.modal = new Modal(app.ui, t('ad.title'));
    this.modal.body.parentElement?.classList.add('ad-shop');
    const row = el('div', 'ad-row');
    for (const p of SHOP_PLACEMENTS) {
      const card = el('div', `ad-card ${p}`);
      const art = el('div', 'ad-art');
      art.append(icon(p === 'cash-pack' ? 'coin' : 'target'));
      const amount = el('div', 'ad-amount outline');
      const btn = button('', () => void this.watch(p), 'btn green ad-btn');
      btn.append(icon('tv'), el('span', 'outline', t('ad.watch')));
      const note = el('div', 'ad-note');
      card.append(el('div', 'ad-name outline', t(`ad.${p}`)), art, amount, btn, note);
      row.append(card);
      this.cards.set(p, { amount, btn, note });
    }
    this.modal.body.append(row, el('div', 'mdl-desc ad-foot', t('ad.foot')));
    this.modal.onClose = () => { clearInterval(this.timer); };
  }

  open(): void {
    this.modal.open();
    this.render();
    clearInterval(this.timer);
    this.timer = window.setInterval(() => this.render(), 1000);
    void this.app.api.adInfo().then((r) => { this.book = r.ads; this.offset = r.now - Date.now(); this.render(); }).catch(() => undefined);
  }

  private render(): void {
    const s = this.app.state;
    const now = Date.now() + this.offset;
    for (const [p, c] of this.cards) {
      setText(c.amount, p === 'cash-pack' ? `+${formatNum(adCash(s))}` : `+${formatNum(adRange(s))} ${t('hud.range')}`);
      const wait = adWaitMs(this.book ?? undefined, p, now);
      const left = adLeftToday(this.book ?? undefined, p, now);
      const off = this.busy || this.unsupported || wait > 0 || left <= 0;
      c.btn.disabled = off;
      c.btn.classList.toggle('off', off);
      setText(c.note, this.unsupported ? t('ad.unsupported') : left <= 0 ? t('ad.daily') : wait > 0 ? t('ad.wait', { s: Math.ceil(wait / 1000) }) : t('ad.left', { n: left }));
    }
  }

  private async watch(p: AdPlacement): Promise<void> {
    if (this.busy) return;
    this.busy = true;
    this.render();
    try {
      let requestId: string;
      if (this.app.api.mode === 'local') {
        // 로컬 개발: 광고 대신 바로 (로컬 서버가 검증을 건너뜀)
        requestId = `local-${Date.now()}-${Math.floor(Math.random() * 1e6)}`;
      } else {
        const r = await Verse8Ads.showRewarded({ placementId: p });
        if (r.status !== 'rewarded') {
          if (r.status === 'failed' && r.error.code === 'unsupported_env') this.unsupported = true;
          if (r.status === 'failed') this.app.hud.toast(t('ad.failed'));
          return;
        }
        requestId = r.requestId;
      }
      const res = await this.app.api.adClaim(p, requestId);
      if (res.state) this.app.setState(res.state);
      if (res.ok) {
        this.app.hud.notify({ icon: p === 'cash-pack' ? 'coin' : 'target', title: t('ad.got'), body: t(`ad.${p}`), ms: 3500 });
      } else {
        this.app.hud.toast(res.reason === 'cooldown' ? t('ad.wait', { s: Math.ceil((res.waitMs ?? 0) / 1000) }) : res.reason === 'daily' ? t('ad.daily') : t('ad.failed'));
      }
      const info = await this.app.api.adInfo().catch(() => null);
      if (info) { this.book = info.ads; this.offset = info.now - Date.now(); }
    } catch {
      this.app.hud.toast(t('range.busy'));
    } finally {
      this.busy = false;
      this.render();
    }
  }
}
