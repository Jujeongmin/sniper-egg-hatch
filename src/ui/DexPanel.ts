import { t } from '../i18n/i18n';
import { ANIMALS, MUTATION_IDS, SIZE_IDS, ZONES } from '../sim/content.ts';
import { formatNum } from '../sim/format.ts';
import type { GameApp } from '../game/GameApp';
import { RARITY_COLOR } from '../game/Reveal';
import { el } from './dom';
import { Modal } from './Modal';
import { portraitImg, setPortraitKit } from './PenPanel';

/** 도감: 지역 탭 → 동물 6칸 (못 잡은 건 ???), 크기 4 × 변이 3 수집 칸, 지역 안 출현 확률 */
export class DexPanel {
  private readonly modal: Modal;
  private readonly app: GameApp;
  private zone = 1;

  constructor(app: GameApp) {
    this.app = app;
    setPortraitKit(app.kit);
    this.modal = new Modal(app.ui, t('dex.title'));
    app.onState(() => { if (this.modal.isOpen) this.render(); });
  }

  open(): void {
    this.render();
    this.modal.open();
  }

  private render(): void {
    const s = this.app.state;
    const found = ANIMALS.filter((a) => (s.dex[a.id] ?? 0) > 0).length;
    const tabs = el('div', 'dex-tabs');
    for (const z of ZONES) {
      const b = el('button', `dex-tab ui-on${z.id === this.zone ? ' on' : ''}${s.range < z.rangeNeed ? ' locked' : ''}`, t(`zone.${z.key}`));
      b.type = 'button';
      b.addEventListener('pointerup', () => { this.zone = z.id; this.render(); });
      tabs.append(b);
    }
    const zd = ZONES[this.zone - 1]!;
    const list = ANIMALS.filter((a) => a.zone === this.zone);
    const total = list.reduce((sum, a) => sum + a.weight, 0);
    const grid = el('div', 'dex-grid');
    for (const a of list) {
      const bits = s.dex[a.id] ?? 0;
      const known = bits > 0;
      const card = el('div', `dex-card${known ? '' : ' unknown'}`);
      card.style.background = `linear-gradient(180deg, ${RARITY_COLOR[a.rarity]}, ${RARITY_COLOR[a.rarity]}bb)`;
      const rr = el('div', 'rr', t(`rarity.${a.rarity}`));
      rr.style.color = RARITY_COLOR[a.rarity];
      card.append(portraitImg(a.id, known), el('div', 'nm', known ? t(`animal.${a.id}`) : t('dex.unknown')), rr, el('div', 'od', t('dex.odds', { n: formatNum(Math.round(total / a.weight)) })));
      const marks = el('div', 'dex-marks');
      SIZE_IDS.forEach((sz, si) => {
        marks.append(el('span', '', sz === 'normal' ? '·' : t(`size.${sz}`)));
        MUTATION_IDS.forEach((mu, mi) => {
          const on = (bits >> (si * 3 + mi)) & 1;
          marks.append(el('i', on ? `on ${mu === 'silver' ? 's' : mu === 'gold' ? 'g' : ''}` : ''));
        });
      });
      card.append(marks);
      grid.append(card);
    }
    const head = el('div', 'mdl-desc', s.range < zd.rangeNeed ? t('dex.locked', { n: formatNum(zd.rangeNeed) }) : t('dex.count', { n: found, all: ANIMALS.length }));
    this.modal.body.replaceChildren(tabs, head, grid);
  }
}
