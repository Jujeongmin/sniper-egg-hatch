import { Verse8Ads } from '@verse8/ads';
import { t } from '../i18n/i18n';
import type { GameApp } from '../game/GameApp';
import { animalById, ZONES } from '../sim/content.ts';
import { formatNum } from '../sim/format.ts';
import { questResetMs, rerollCost, questRewardCoins, questRewardRange, questsDone, QUEST_TIERS, type Quest, type QuestBook } from '../sim/quests.ts';
import { button, el, setText } from './dom';
import { icon } from './icons';
import { Modal } from './Modal';
import { portraitImg, setPortraitKit } from './PenPanel';

/** 일일 퀘스트 (참고작: 현상금 사냥꾼). 위 = 남은 시간 + 광고로 건너뛰기, 가운데 = 퀘스트 3개(다시 뽑기: 첫 번 무료, 다음 돈), 아래 = 보상 3단계 */
export class QuestPanel {
  private readonly modal: Modal;
  private readonly app: GameApp;
  private book: QuestBook | null = null;
  private offset = 0;
  private timer = 0;
  private busy = false;
  private readonly timeEl: HTMLElement;
  private readonly listEl: HTMLElement;
  private readonly tierEl: HTMLElement;
  private readonly doneEl: HTMLElement;
  private readonly barFill: HTMLElement;

  constructor(app: GameApp) {
    this.app = app;
    setPortraitKit(app.kit);
    this.modal = new Modal(app.ui, t('quest.title'));
    this.modal.body.parentElement?.classList.add('quest-shop');
    const top = el('div', 'q-top');
    this.timeEl = el('div', 'q-time');
    const skip = button('', () => void this.skip(), 'btn q-skip');
    skip.append(icon('tv'), el('span', 'outline', t('quest.skip')));
    top.append(this.timeEl, skip);
    this.listEl = el('div', 'q-list');
    const head = el('div', 'q-rhead');
    const bar = el('div', 'q-bar');
    this.barFill = el('i');
    bar.append(this.barFill);
    this.doneEl = el('div', 'q-done');
    head.append(el('span', '', t('quest.rewards')), bar, this.doneEl);
    this.tierEl = el('div', 'q-tiers');
    this.modal.body.append(top, this.listEl, head, this.tierEl);
    this.modal.onClose = () => clearInterval(this.timer);
  }

  open(): void {
    this.modal.open();
    clearInterval(this.timer);
    this.timer = window.setInterval(() => this.renderTime(), 1000);
    void this.load();
  }

  close(): void {
    this.modal.close();
  }

  private async load(): Promise<void> {
    try {
      const r = await this.app.api.questInfo();
      this.book = r.quests;
      this.offset = r.now - Date.now();
      this.render();
    } catch { this.app.hud.toast(t('range.busy')); }
  }

  private renderTime(): void {
    const ms = questResetMs(Date.now() + this.offset);
    const h = Math.floor(ms / 3_600_000), m = Math.floor((ms % 3_600_000) / 60_000);
    setText(this.timeEl, t('quest.reset', { h, m }));
  }

  private questText(q: Quest): string {
    if (q.kind === 'size') return t('quest.size', { n: q.n });
    if (q.kind === 'mut') return t('quest.mut', { n: q.n });
    const a = animalById(q.species ?? '');
    return t('quest.species', { n: q.n, name: t(`animal.${q.species}`), zone: a ? t(`zone.${ZONES[a.zone - 1]?.key ?? 'meadow'}`) : '' });
  }

  private render(): void {
    const b = this.book;
    if (!b) return;
    this.renderTime();
    const s = this.app.state;
    const cost = rerollCost(b, s);
    const rows = b.list.map((q, i) => {
      const row = el('div', 'q-row');
      const art = el('div', 'q-art');
      if (q.kind === 'species' && q.species) art.append(portraitImg(q.species));
      else art.append(icon(q.kind === 'size' ? 'star' : 'gem'));
      const mid = el('div', 'q-mid');
      const bar = el('div', 'q-pbar');
      const fill = el('i');
      fill.style.width = `${Math.min(100, (q.have / q.n) * 100)}%`;
      bar.append(fill, el('span', 'outline', `${Math.min(q.have, q.n)} / ${q.n}`));
      mid.append(el('div', 'q-text outline', this.questText(q)), bar);
      const done = q.have >= q.n;
      const poor = !done && s.coins < cost;
      const btn = button(done ? t('quest.done') : cost > 0 ? t('quest.rerollCost', { n: formatNum(cost) }) : t('quest.reroll'), () => void this.reroll(i), `btn q-reroll${done || poor ? ' off' : ''}`);
      btn.disabled = done || poor;
      row.append(art, mid, btn);
      return row;
    });
    this.listEl.replaceChildren(...rows);
    const done = questsDone(b);
    setText(this.doneEl, t('quest.doneN', { n: done, m: QUEST_TIERS }));
    this.barFill.style.width = `${(done / QUEST_TIERS) * 100}%`;
    const tiers = [1, 2, 3].map((tier) => {
      const claimed = (b.claimed & (1 << (tier - 1))) !== 0;
      const ready = done >= tier && !claimed;
      const card = el('div', `q-tier${ready ? ' ready' : ''}${claimed ? ' claimed' : ''}`);
      const ico = icon(tier === 1 ? 'coin' : tier === 2 ? 'target' : 'capsule');
      const label = tier === 1 ? `+${formatNum(questRewardCoins(s))}` : tier === 2 ? `+${formatNum(questRewardRange(s))} ${t('hud.range')}` : t('quest.egg');
      card.append(el('b', 'q-num outline', String(tier)), ico, el('div', 'q-lbl outline', label),
        el('div', 'q-need', claimed ? t('quest.claimed') : ready ? t('quest.claim') : t('quest.need', { n: tier })));
      if (ready) card.addEventListener('pointerup', () => void this.claim(tier));
      return card;
    });
    this.tierEl.replaceChildren(...tiers);
  }

  private async reroll(i: number): Promise<void> {
    if (this.busy) return;
    this.busy = true;
    try {
      const r = await this.app.api.questReroll(i);
      if (r.state) this.app.setState(r.state);
      if (r.quests) this.book = r.quests;
      if (!r.ok) this.app.hud.toast(t('quest.rerollNo'));
      this.render();
    } catch { this.app.hud.toast(t('range.busy')); } finally { this.busy = false; }
  }

  private async claim(tier: number): Promise<void> {
    if (this.busy) return;
    this.busy = true;
    try {
      const r = await this.app.api.questClaim(tier);
      if (r.state) this.app.setState(r.state);
      if (r.quests) this.book = r.quests;
      if (r.ok) this.app.hud.notify({ top: true, icon: tier === 1 ? 'coin' : tier === 2 ? 'target' : 'capsule', title: t('quest.got'), body: tier === 3 ? t('quest.eggDesc') : t('ad.got'), ms: 3500 });
      this.render();
    } catch { this.app.hud.toast(t('range.busy')); } finally { this.busy = false; }
  }

  /** 타이머 건너뛰기 = 광고 보고 새 퀘스트 (참고작은 유료) */
  private async skip(): Promise<void> {
    if (this.busy) return;
    this.busy = true;
    try {
      let requestId: string;
      if (this.app.api.mode === 'local') requestId = `local-${Date.now()}-${Math.floor(Math.random() * 1e6)}`;
      else {
        const r = await Verse8Ads.showRewarded({ placementId: 'quest-skip' });
        if (r.status !== 'rewarded') { this.app.hud.toast(r.status === 'failed' && r.error.code === 'unsupported_env' ? t('ad.unsupported') : t('ad.failed')); return; }
        requestId = r.requestId;
      }
      const res = await this.app.api.adClaim('quest-skip', requestId);
      if (!res.ok) this.app.hud.toast(res.reason === 'cooldown' ? t('ad.wait', { s: Math.ceil((res.waitMs ?? 0) / 1000) }) : res.reason === 'daily' ? t('ad.daily') : t('ad.failed'));
      this.busy = false;
      await this.load();
    } catch { this.app.hud.toast(t('range.busy')); } finally { this.busy = false; }
  }
}
